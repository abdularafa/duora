import React, { useCallback, useEffect, useState } from "react";
import {
  Ban,
  Check,
  ImagePlus,
  Megaphone,
  Pin,
  PinOff,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UserCheck,
  VolumeX,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import {
  MUTE_DURATION_PRESETS,
  compressAnnouncementImage,
  formatDurationRemaining,
} from "../lib/globalChatHelpers";
import { EmptyState, PrimaryActionButton, SecondaryButton } from "./DuoraUI";

interface ModerationReport {
  id: string;
  message_id: string;
  reporter_id: string;
  reporter_name: string;
  author_id: string;
  author_name: string;
  message_text: string;
  image_path: string | null;
  message_deleted: boolean;
  reason: string;
  details: string;
  status: string;
  created_at: string;
}

interface ModerationMute {
  id: string;
  user_id: string;
  display_name: string;
  reason: string;
  muted_at: string;
  expires_at: string;
  is_active: boolean;
}

interface ModerationBan {
  id: string;
  user_id: string;
  display_name: string;
  ban_type: "temporary" | "permanent";
  reason: string;
  banned_at: string;
  expires_at: string | null;
  is_active: boolean;
}

interface ModerationPinned {
  pinned_id: string;
  message_id: string;
  message_text: string;
  image_path: string | null;
  pinned_at: string;
  expires_at: string;
}

export const GlobalChatAdminPanel: React.FC<{
  onStatus?: (msg: string) => void;
  onError?: (msg: string) => void;
  onPublished?: () => void;
}> = ({ onStatus, onError, onPublished }) => {
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [mutes, setMutes] = useState<ModerationMute[]>([]);
  const [bans, setBans] = useState<ModerationBan[]>([]);
  const [pinned, setPinned] = useState<ModerationPinned[]>([]);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  // Announcement composer state
  const [annText, setAnnText] = useState("");
  const [annFile, setAnnFile] = useState<File | null>(null);
  const [annPreview, setAnnPreview] = useState<string | null>(null);
  const [pinOnPublish, setPinOnPublish] = useState(true);
  const [publishing, setPublishing] = useState(false);

  // Target user moderation controls
  const [targetUserId, setTargetUserId] = useState("");
  const [targetUserLabel, setTargetUserLabel] = useState("");
  const [muteMinutes, setMuteMinutes] = useState<number>(60);
  const [customMinutes, setCustomMinutes] = useState<string>("90");
  const [useCustomMute, setUseCustomMute] = useState(false);
  const [banType, setBanType] = useState<"temporary" | "permanent">("temporary");
  const [banHours, setBanHours] = useState<string>("48");
  const [modReason, setModReason] = useState("");
  const [busyAction, setBusyAction] = useState(false);

  const loadModeration = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc("admin_get_global_chat_moderation");
    setLoading(false);
    if (error || !data) {
      onError?.(error?.message || "Failed to load Global Chat moderation queue");
      return;
    }

    const res = data as {
      reports: ModerationReport[];
      mutes: ModerationMute[];
      bans: ModerationBan[];
      pinned: ModerationPinned[];
    };
    setReports(res.reports ?? []);
    setMutes(res.mutes ?? []);
    setBans(res.bans ?? []);
    setPinned(res.pinned ?? []);

    const paths = new Set<string>();
    for (const p of res.pinned ?? []) if (p.image_path) paths.add(p.image_path);
    for (const r of res.reports ?? []) if (r.image_path) paths.add(r.image_path);
    if (paths.size > 0) {
      const nextSigned: Record<string, string> = {};
      await Promise.all(
        Array.from(paths).map(async (path) => {
          const { data: s } = await supabase.storage
            .from("global-announcements")
            .createSignedUrl(path, 300);
          if (s?.signedUrl) nextSigned[path] = s.signedUrl;
        }),
      );
      setSignedUrls(nextSigned);
    }
  }, [onError]);

  useEffect(() => {
    void loadModeration();
  }, [loadModeration]);

  const removeUnusedImage = async (imagePath?: string | null) => {
    if (!imagePath) return;
    await supabase.storage.from("global-announcements").remove([imagePath]);
  };

  const handlePublishAnnouncement = async () => {
    if (!annText.trim() && !annFile) {
      onError?.("Enter announcement text or choose an image.");
      return;
    }
    setPublishing(true);
    try {
      let imagePath: string | null = null;
      if (annFile) {
        const compressed = await compressAnnouncementImage(annFile);
        const path = `${crypto.randomUUID()}.${compressed.ext}`;
        const { error: upErr } = await supabase.storage
          .from("global-announcements")
          .upload(path, compressed.blob, {
            contentType: compressed.contentType,
            upsert: false,
          });
        if (upErr) throw upErr;
        imagePath = path;
      }

      const { error } = await supabase.rpc("admin_publish_global_announcement", {
        p_message_text: annText.trim(),
        p_image_path: imagePath,
        p_pin: pinOnPublish,
      });
      if (error) throw error;

      setAnnText("");
      if (annPreview) URL.revokeObjectURL(annPreview);
      setAnnPreview(null);
      setAnnFile(null);
      onStatus?.(pinOnPublish ? "Announcement published and pinned to Global Chat." : "Announcement published.");
      await loadModeration();
      onPublished?.();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Failed to publish announcement.");
    } finally {
      setPublishing(false);
    }
  };

  const handleUnpin = async (pinnedId: string) => {
    const { data, error } = await supabase.rpc("admin_unpin_global_message", {
      p_pinned_id: pinnedId,
    });
    if (error) {
      onError?.(error.message);
      return;
    }
    const res = data as { expired_removed?: boolean; image_path?: string | null } | null;
    if (res?.expired_removed && res.image_path) {
      await removeUnusedImage(res.image_path);
    }
    onStatus?.(
      res?.expired_removed
        ? "Unpinned and removed immediately because 24-hour window had already elapsed."
        : "Unpinned announcement; returned to standard 24-hour expiry.",
    );
    await loadModeration();
    onPublished?.();
  };

  const handleDeletePinnedMessage = async (msgId: string, imagePath?: string | null) => {
    const { error } = await supabase.rpc("delete_own_global_message", { p_message_id: msgId });
    if (error) {
      onError?.(error.message);
      return;
    }
    await removeUnusedImage(imagePath);
    onStatus?.("Announcement deleted.");
    await loadModeration();
    onPublished?.();
  };

  const handleResolveReport = async (
    rep: ModerationReport,
    status: "reviewed_dismissed" | "action_taken",
    deleteMsg: boolean,
  ) => {
    const { data, error } = await supabase.rpc("admin_resolve_global_report", {
      p_report_id: rep.id,
      p_status: status,
      p_delete_message: deleteMsg,
    });
    if (error) {
      onError?.(error.message);
      return;
    }
    const imgPath = (data as { image_path?: string | null } | null)?.image_path;
    if (imgPath) await removeUnusedImage(imgPath);
    onStatus?.(deleteMsg ? "Report resolved and message removed." : "Report dismissed.");
    await loadModeration();
    onPublished?.();
  };

  const handleMuteUser = async () => {
    const uid = targetUserId.trim();
    if (!uid) {
      onError?.("Select a user from a report or paste a user UUID to mute.");
      return;
    }
    const mins = useCustomMute ? Number(customMinutes) : muteMinutes;
    if (!Number.isFinite(mins) || mins < 1) {
      onError?.("Enter a valid mute duration in minutes.");
      return;
    }
    setBusyAction(true);
    const { error } = await supabase.rpc("admin_mute_global_user", {
      p_target_user_id: uid,
      p_duration_minutes: Math.round(mins),
      p_reason: modReason.trim() || "Muted by duora administrator",
    });
    setBusyAction(false);
    if (error) onError?.(error.message);
    else {
      onStatus?.(`Muted ${targetUserLabel || uid} in Global Chat.`);
      setModReason("");
      await loadModeration();
      onPublished?.();
    }
  };

  const handleBanUser = async () => {
    const uid = targetUserId.trim();
    if (!uid) {
      onError?.("Select a user from a report or paste a user UUID to restrict.");
      return;
    }
    setBusyAction(true);
    const { error } = await supabase.rpc("admin_ban_global_user", {
      p_target_user_id: uid,
      p_ban_type: banType,
      p_duration_hours: banType === "temporary" ? Math.max(1, Number(banHours) || 24) : null,
      p_reason: modReason.trim() || "Restricted by duora administrator",
    });
    setBusyAction(false);
    if (error) onError?.(error.message);
    else {
      onStatus?.(`Restricted ${targetUserLabel || uid} from Global Chat (${banType}).`);
      setModReason("");
      await loadModeration();
      onPublished?.();
    }
  };

  const handleRestoreUser = async (uid: string) => {
    const { error } = await supabase.rpc("admin_unban_global_user", { p_target_user_id: uid });
    if (error) onError?.(error.message);
    else {
      onStatus?.("User Global Chat permissions restored.");
      await loadModeration();
      onPublished?.();
    }
  };

  const handleCleanupOrphanedMedia = async () => {
    const { data: activeRows } = await supabase
      .from("global_messages")
      .select("image_path")
      .not("image_path", "is", null)
      .eq("is_deleted", false);
    const activeSet = new Set((activeRows ?? []).map((r) => String(r.image_path)));

    const { data: bucketFiles } = await supabase.storage.from("global-announcements").list("", { limit: 200 });
    const orphanPaths = (bucketFiles ?? [])
      .map((f) => f.name)
      .filter((name) => name && !activeSet.has(name));

    if (orphanPaths.length > 0) {
      await supabase.storage.from("global-announcements").remove(orphanPaths);
    }
    onStatus?.(`Cleaned up ${orphanPaths.length} unused announcement image(s).`);
  };

  return (
    <div className="space-y-5">
      {/* Publish Admin Announcement */}
      <section className="rounded-3xl border border-[#D2DDD1] bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-display font-bold text-sm text-[#0E4F52] inline-flex items-center gap-1.5">
            <Megaphone className="w-4 h-4 text-[#E07B0F]" />
            Publish Global Announcement
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCleanupOrphanedMedia}
              className="rounded-full border border-[#D2DDD1] px-2.5 py-1 text-[11px] font-bold text-[#476264] hover:text-[#0E4F52] cursor-pointer"
            >
              Clean Unused Media
            </button>
            <button
              type="button"
              onClick={() => void loadModeration()}
              className="p-1.5 rounded-full border border-[#D2DDD1] hover:bg-[#EEF3E8] cursor-pointer"
              aria-label="Refresh Global Chat moderation"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#0E4F52]" />
            </button>
          </div>
        </div>

        <textarea
          rows={3}
          maxLength={1000}
          value={annText}
          onChange={(e) => setAnnText(e.target.value)}
          placeholder="Write an official duora community announcement (supports all languages & Unicode)..."
          className="w-full rounded-2xl border border-[#D2DDD1] bg-[#EEF3E8]/50 px-3.5 py-2.5 text-sm text-[#123B3D]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 rounded-full border border-[#0E4F52]/30 px-3 py-1.5 font-bold text-[#0E4F52] cursor-pointer hover:bg-[#EEF3E8]">
            <ImagePlus className="w-3.5 h-3.5 text-[#E07B0F]" />
            <span>{annFile ? "Replace Image" : "Attach Image (JPEG/PNG/WebP ≤ 5MB)"}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (annPreview) URL.revokeObjectURL(annPreview);
                setAnnFile(f);
                setAnnPreview(URL.createObjectURL(f));
              }}
            />
          </label>

          <label className="inline-flex items-center gap-2 font-semibold text-[#123B3D] cursor-pointer">
            <input
              type="checkbox"
              checked={pinOnPublish}
              onChange={(e) => setPinOnPublish(e.target.checked)}
              className="accent-[#0E4F52]"
            />
            Pin to top (never expires until unpinned)
          </label>
        </div>

        {annPreview && (
          <div className="relative w-fit rounded-2xl overflow-hidden border border-[#D2DDD1]">
            <img src={annPreview} alt="Announcement preview" className="max-h-40 object-contain" />
            <button
              type="button"
              onClick={() => {
                if (annPreview) URL.revokeObjectURL(annPreview);
                setAnnPreview(null);
                setAnnFile(null);
              }}
              className="absolute top-1.5 right-1.5 rounded-full bg-black/70 text-white px-2 py-0.5 text-[10px] font-bold cursor-pointer"
            >
              Remove
            </button>
          </div>
        )}

        <PrimaryActionButton onClick={handlePublishAnnouncement} loading={publishing}>
          Publish Announcement
        </PrimaryActionButton>
      </section>

      {/* Active Pinned Items */}
      <section className="rounded-3xl border border-[#D2DDD1] bg-white p-4 space-y-3">
        <h3 className="font-display font-bold text-sm text-[#0E4F52] inline-flex items-center gap-1.5">
          <Pin className="w-4 h-4 text-[#E07B0F]" />
          Active Pinned Announcements ({pinned.length})
        </h3>
        {pinned.length === 0 ? (
          <p className="text-xs text-[#637A78]">No pinned announcements right now.</p>
        ) : (
          <div className="space-y-2.5">
            {pinned.map((item) => (
              <div
                key={item.pinned_id}
                className="rounded-2xl border border-[#D2DDD1] bg-[#EEF3E8]/55 p-3 text-xs space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[#123B3D] whitespace-pre-wrap">{item.message_text || "(Image announcement)"}</p>
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleUnpin(item.pinned_id)}
                      className="rounded-full border border-[#0E4F52] px-2.5 py-1 font-bold text-[#0E4F52] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <PinOff className="w-3 h-3" /> Unpin
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePinnedMessage(item.message_id, item.image_path)}
                      className="rounded-full border border-red-200 px-2.5 py-1 font-bold text-red-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Delete
                    </button>
                  </div>
                </div>
                {item.image_path && signedUrls[item.image_path] && (
                  <img
                    src={signedUrls[item.image_path]}
                    alt="Pinned announcement attachment"
                    className="max-h-36 rounded-xl border border-[#D2DDD1] object-contain"
                  />
                )}
                <p className="text-[11px] text-[#637A78]">
                  Pinned {new Date(item.pinned_at).toLocaleString()}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Mute & Ban Controls */}
      <section className="rounded-3xl border border-[#D2DDD1] bg-white p-4 space-y-3 text-xs">
        <h3 className="font-display font-bold text-sm text-[#0E4F52] inline-flex items-center gap-1.5">
          <VolumeX className="w-4 h-4 text-[#E07B0F]" />
          Mute or Restrict User in Global Chat
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block font-bold mb-1">Target User ID {targetUserLabel ? `(${targetUserLabel})` : ""}</label>
            <input
              type="text"
              value={targetUserId}
              onChange={(e) => setTargetUserId(e.target.value)}
              placeholder="Paste user UUID or click Moderate in reports below"
              className="w-full rounded-xl border border-[#D2DDD1] px-3 py-2 font-mono text-[11px]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">Moderation Reason</label>
            <input
              type="text"
              value={modReason}
              onChange={(e) => setModReason(e.target.value)}
              placeholder="e.g. Repeated spam or harassment"
              className="w-full rounded-xl border border-[#D2DDD1] px-3 py-2"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="rounded-2xl bg-[#EEF3E8]/60 p-3 space-y-2">
            <strong className="block text-[#0E4F52]">Temporary Mute (Read-only)</strong>
            <div className="flex flex-wrap gap-1.5">
              {MUTE_DURATION_PRESETS.map((p) => (
                <button
                  key={p.minutes}
                  type="button"
                  onClick={() => {
                    setUseCustomMute(false);
                    setMuteMinutes(p.minutes);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold border cursor-pointer ${
                    !useCustomMute && muteMinutes === p.minutes
                      ? "bg-[#0E4F52] text-white border-[#0E4F52]"
                      : "bg-white text-[#123B3D] border-[#D2DDD1]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setUseCustomMute(true)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold border cursor-pointer ${
                  useCustomMute
                    ? "bg-[#0E4F52] text-white border-[#0E4F52]"
                    : "bg-white text-[#123B3D] border-[#D2DDD1]"
                }`}
              >
                Custom
              </button>
            </div>
            {useCustomMute && (
              <input
                type="number"
                min={1}
                value={customMinutes}
                onChange={(e) => setCustomMinutes(e.target.value)}
                placeholder="Minutes"
                className="w-full rounded-xl border border-[#D2DDD1] bg-white px-3 py-1.5"
              />
            )}
            <SecondaryButton onClick={handleMuteUser} disabled={busyAction} className="!py-2 !text-xs">
              Apply Mute
            </SecondaryButton>
          </div>

          <div className="rounded-2xl bg-[#EEF3E8]/60 p-3 space-y-2">
            <strong className="block text-red-700">Restrict / Ban from Global Chat</strong>
            <div className="flex gap-2">
              {(["temporary", "permanent"] as const).map((bt) => (
                <button
                  key={bt}
                  type="button"
                  onClick={() => setBanType(bt)}
                  className={`flex-1 rounded-full py-1 text-[11px] font-bold border capitalize cursor-pointer ${
                    banType === bt
                      ? "bg-red-700 text-white border-red-700"
                      : "bg-white text-[#123B3D] border-[#D2DDD1]"
                  }`}
                >
                  {bt}
                </button>
              ))}
            </div>
            {banType === "temporary" && (
              <input
                type="number"
                min={1}
                value={banHours}
                onChange={(e) => setBanHours(e.target.value)}
                placeholder="Duration in hours"
                className="w-full rounded-xl border border-[#D2DDD1] bg-white px-3 py-1.5"
              />
            )}
            <button
              type="button"
              disabled={busyAction}
              onClick={handleBanUser}
              className="w-full rounded-full bg-red-700 text-white py-2 font-bold text-xs cursor-pointer hover:bg-red-800 disabled:opacity-50"
            >
              <Ban className="w-3.5 h-3.5 inline mr-1" /> Apply {banType} Ban
            </button>
          </div>
        </div>
      </section>

      {/* Reported Messages Queue */}
      <section className="space-y-2.5">
        <h3 className="font-display font-bold text-sm text-[#0E4F52] inline-flex items-center gap-1.5">
          <ShieldAlert className="w-4 h-4 text-[#E07B0F]" />
          Global Chat Reports ({reports.filter((r) => r.status === "pending").length} pending)
        </h3>
        {loading ? (
          <p className="text-xs text-[#637A78]">Loading moderation queue...</p>
        ) : reports.length === 0 ? (
          <EmptyState
            icon={<Check className="w-6 h-6 text-[#0E4F52]" />}
            title="No Global Chat reports"
            description="Reported global messages will appear here for super admin review."
          />
        ) : (
          reports.map((rep) => (
            <div key={rep.id} className="rounded-2xl border border-[#D2DDD1] bg-white p-3.5 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="text-[#123B3D]">{rep.reason}</strong> · Reported by {rep.reporter_name}
                </span>
                <span className="rounded-full bg-[#EEF3E8] px-2.5 py-0.5 font-bold text-[#0E4F52]">
                  {rep.status}
                </span>
              </div>
              <div className="rounded-xl bg-[#EEF3E8]/60 p-2.5">
                <p className="font-bold text-[#0E4F52]">
                  Author: {rep.author_name}{" "}
                  <span className="font-mono text-[10px] font-normal">({rep.author_id})</span>
                </p>
                <p className="mt-1 text-[#123B3D] whitespace-pre-wrap">
                  {rep.message_deleted ? "[Message deleted]" : rep.message_text}
                </p>
                {rep.details && <p className="mt-1 text-[11px] text-[#637A78]">Reporter note: {rep.details}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTargetUserId(rep.author_id);
                    setTargetUserLabel(rep.author_name);
                  }}
                  className="rounded-full border border-[#0E4F52] px-3 py-1 font-bold text-[#0E4F52] cursor-pointer"
                >
                  Select Author to Mute/Ban
                </button>
                {rep.status === "pending" && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleResolveReport(rep, "reviewed_dismissed", false)}
                      className="rounded-full border border-[#D2DDD1] px-3 py-1 font-bold text-[#476264] cursor-pointer"
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResolveReport(rep, "action_taken", true)}
                      className="rounded-full bg-[#E07B0F] text-white px-3 py-1 font-bold cursor-pointer"
                    >
                      Delete Message &amp; Resolve
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </section>

      {/* Active Mutes & Bans */}
      {(mutes.some((m) => m.is_active) || bans.some((b) => b.is_active)) && (
        <section className="rounded-3xl border border-[#D2DDD1] bg-white p-4 space-y-2.5 text-xs">
          <h3 className="font-display font-bold text-sm text-[#0E4F52]">Active Mutes &amp; Restrictions</h3>
          {mutes
            .filter((m) => m.is_active)
            .map((m) => (
              <div key={m.id} className="flex items-center justify-between rounded-xl bg-[#EEF3E8]/60 px-3 py-2">
                <div>
                  <strong>Muted: {m.display_name}</strong> · {formatDurationRemaining(m.expires_at)}
                  <p className="text-[11px] text-[#637A78]">{m.reason}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRestoreUser(m.user_id)}
                  className="rounded-full border border-[#0E4F52] px-2.5 py-1 font-bold text-[#0E4F52] inline-flex items-center gap-1 cursor-pointer"
                >
                  <UserCheck className="w-3 h-3" /> Unmute
                </button>
              </div>
            ))}
          {bans
            .filter((b) => b.is_active)
            .map((b) => (
              <div key={b.id} className="flex items-center justify-between rounded-xl bg-red-50 px-3 py-2">
                <div>
                  <strong className="text-red-800">
                    Banned ({b.ban_type}): {b.display_name}
                  </strong>
                  <p className="text-[11px] text-red-700">
                    {b.reason} {b.expires_at ? `· ${formatDurationRemaining(b.expires_at)}` : "· Permanent"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRestoreUser(b.user_id)}
                  className="rounded-full border border-[#0E4F52] bg-white px-2.5 py-1 font-bold text-[#0E4F52] inline-flex items-center gap-1 cursor-pointer"
                >
                  <UserCheck className="w-3 h-3" /> Restore
                </button>
              </div>
            ))}
        </section>
      )}
    </div>
  );
};
