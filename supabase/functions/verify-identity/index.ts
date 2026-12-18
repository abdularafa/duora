import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return toHex(hash);
}

async function hmacSha256(key: ArrayBuffer | Uint8Array, message: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message));
}

async function getAwsSigningKey(secretKey: string, dateStamp: string, region: string, service: string) {
  const kSecret = new TextEncoder().encode(`AWS4${secretKey}`);
  const kDate = await hmacSha256(kSecret, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, "aws4_request");
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function invokeRekognitionCompareFaces(
  sourceBytes: ArrayBuffer,
  targetBytes: ArrayBuffer,
  accessKeyId: string,
  secretAccessKey: string,
  region: string,
) {
  const service = "rekognition";
  const host = `${service}.${region}.amazonaws.com`;
  const endpoint = `https://${host}/`;
  const amzTarget = "RekognitionService.CompareFaces";
  const payload = JSON.stringify({
    SourceImage: { Bytes: arrayBufferToBase64(sourceBytes) },
    TargetImage: { Bytes: arrayBufferToBase64(targetBytes) },
    SimilarityThreshold: 0,
    QualityFilter: "AUTO",
  });

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = await sha256Hex(payload);

  const canonicalHeaders =
    `content-type:application/x-amz-json-1.1\n` +
    `host:${host}\n` +
    `x-amz-date:${amzDate}\n` +
    `x-amz-target:${amzTarget}\n`;
  const signedHeaders = "content-type;host;x-amz-date;x-amz-target";
  const canonicalRequest = `POST\n/\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${await sha256Hex(canonicalRequest)}`;
  const signingKey = await getAwsSigningKey(secretAccessKey, dateStamp, region, service);
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Date": amzDate,
      "X-Amz-Target": amzTarget,
      Authorization: authorization,
    },
    body: payload,
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data?.Message || data?.message || `AWS Rekognition error ${response.status}`);
  }
  const topMatch = Array.isArray(data?.FaceMatches) ? data.FaceMatches[0] : null;
  const similarity = typeof topMatch?.Similarity === "number" ? topMatch.Similarity : 0;
  return {
    configured: true,
    provider: "aws_rekognition",
    similarity: Number((similarity / 100).toFixed(4)),
    matched_faces: Array.isArray(data?.FaceMatches) ? data.FaceMatches.length : 0,
    unmatched_faces: Array.isArray(data?.UnmatchedFaces) ? data.UnmatchedFaces.length : 0,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const awsKey = Deno.env.get("AWS_ACCESS_KEY_ID") ?? "";
    const awsSecret = Deno.env.get("AWS_SECRET_ACCESS_KEY") ?? "";
    const awsRegion = Deno.env.get("AWS_REGION") ?? "";
    const cloudConfigured = Boolean(awsKey && awsSecret && awsRegion);

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: roleRow } = await adminClient
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .in("role", ["admin", "moderator"])
      .maybeSingle();
    const appRole = (user.app_metadata as Record<string, unknown> | undefined)?.role;
    const isAdmin =
      Boolean(roleRow) || appRole === "admin" || appRole === "moderator";

    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === "string" ? body.action : "status";

    if (action === "status") {
      return jsonResponse({
        cloud_face_sdk_configured: cloudConfigured,
        provider: cloudConfigured ? "aws_rekognition" : "local_neural_face_api",
      });
    }

    if (action === "admin_signed_urls") {
      if (!isAdmin) return jsonResponse({ error: "Central super admin access required" }, 403);
      const verificationId = body?.verification_id as string | undefined;
      const studentUserId = body?.student_user_id as string | undefined;

      let query = adminClient.from("student_verifications").select("*");
      if (verificationId) query = query.eq("id", verificationId);
      else if (studentUserId) query = query.eq("user_id", studentUserId);
      else return jsonResponse({ error: "verification_id or student_user_id required" }, 400);

      const { data: row, error } = await query.maybeSingle();
      if (error || !row) return jsonResponse({ error: "Verification record not found" }, 404);
      if (row.evidence_deleted_at) {
        return jsonResponse({
          id_front_url: null,
          id_back_url: null,
          selfie_url: null,
          deleted: true,
          expires_in_seconds: 0,
        });
      }

      const sign = async (path: string | null) => {
        if (!path) return null;
        const { data } = await adminClient.storage
          .from("verification-selfies")
          .createSignedUrl(path, 120);
        return data?.signedUrl ?? null;
      };

      return jsonResponse({
        id_front_url: await sign(row.id_front_path),
        id_back_url: await sign(row.id_back_path),
        selfie_url: await sign(row.selfie_path),
        deleted: false,
        expires_in_seconds: 120,
      });
    }

    if (action === "purge_evidence") {
      const targetUserId = (body?.student_user_id as string | undefined) ?? user.id;
      if (targetUserId !== user.id && !isAdmin) {
        return jsonResponse({ error: "Forbidden" }, 403);
      }

      const { data: row } = await adminClient
        .from("student_verifications")
        .select("*")
        .eq("user_id", targetUserId)
        .maybeSingle();

      if (!row) return jsonResponse({ purged: true, removed_files: 0 });

      const paths = [row.id_front_path, row.id_back_path, row.selfie_path].filter(
        (p): p is string => typeof p === "string" && p.length > 0,
      );

      if (paths.length > 0) {
        await adminClient.storage.from("verification-selfies").remove(paths);
      }

      await adminClient
        .from("student_verifications")
        .update({
          id_front_path: null,
          id_back_path: null,
          selfie_path: null,
          evidence_deleted_at: new Date().toISOString(),
        })
        .eq("id", row.id);

      await adminClient.from("verification_audit_logs").insert({
        actor_id: user.id,
        student_user_id: targetUserId,
        verification_id: row.id,
        event_type: "evidence_purged",
        previous_state: row.state,
        next_state: row.state,
        details: { removed_files: paths.length, triggered_by_admin: isAdmin },
      });

      return jsonResponse({ purged: true, removed_files: paths.length });
    }

    if (action === "purge_expired") {
      if (!isAdmin) return jsonResponse({ error: "Central super admin access required" }, 403);
      const nowIso = new Date().toISOString();
      const { data: rows } = await adminClient
        .from("student_verifications")
        .select("*")
        .is("evidence_deleted_at", null)
        .or(`evidence_expires_at.lt.${nowIso},state.in.(approved,rejected)`);

      let purgedCases = 0;
      for (const row of rows ?? []) {
        const paths = [row.id_front_path, row.id_back_path, row.selfie_path].filter(
          (p): p is string => typeof p === "string" && p.length > 0,
        );
        if (paths.length > 0) {
          await adminClient.storage.from("verification-selfies").remove(paths);
        }
        const isExpiredAbandoned = row.state === "manual_review" && row.evidence_expires_at && row.evidence_expires_at < nowIso;
        await adminClient
          .from("student_verifications")
          .update({
            id_front_path: null,
            id_back_path: null,
            selfie_path: null,
            evidence_deleted_at: nowIso,
            ...(isExpiredAbandoned
              ? {
                  state: "retry_required",
                  failure_reason:
                    "Review evidence expired after 14 days and was purged for privacy. Please upload your MGU ID and capture a new live selfie.",
                }
              : {}),
          })
          .eq("id", row.id);

        if (isExpiredAbandoned) {
          await adminClient.rpc("mark_verification_evidence_deleted", {
            p_student_user_id: row.user_id,
          }).catch(() => null);
        }
        purgedCases += 1;
      }

      return jsonResponse({ purged_cases: purgedCases });
    }

    if (action === "cloud_compare_faces") {
      if (!cloudConfigured) {
        return jsonResponse({
          configured: false,
          provider: "aws_rekognition",
          reason: "AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, or AWS_REGION secret is not configured on Supabase Edge Functions.",
        });
      }

      const idPath = body?.id_front_path as string | undefined;
      const selfiePath = body?.selfie_path as string | undefined;
      if (!idPath || !selfiePath) {
        return jsonResponse({ error: "id_front_path and selfie_path are required" }, 400);
      }
      if (!isAdmin && (!idPath.startsWith(`${user.id}/`) || !selfiePath.startsWith(`${user.id}/`))) {
        return jsonResponse({ error: "Cannot compare evidence belonging to another user" }, 403);
      }

      const { data: idBlob, error: idErr } = await adminClient.storage
        .from("verification-selfies")
        .download(idPath);
      const { data: selfieBlob, error: selfieErr } = await adminClient.storage
        .from("verification-selfies")
        .download(selfiePath);

      if (idErr || selfieErr || !idBlob || !selfieBlob) {
        return jsonResponse({ error: "Could not download identity images for comparison" }, 404);
      }

      const result = await invokeRekognitionCompareFaces(
        await idBlob.arrayBuffer(),
        await selfieBlob.arrayBuffer(),
        awsKey,
        awsSecret,
        awsRegion,
      );
      return jsonResponse(result);
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected verification edge error";
    return jsonResponse({ error: message }, 500);
  }
});
