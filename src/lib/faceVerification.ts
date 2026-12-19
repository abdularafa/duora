import * as faceapi from "@vladmandic/face-api";
import { FACE_MATCH_THRESHOLD } from "./constants";
import { supabase } from "./supabase";

let modelsPromise: Promise<void> | null = null;

export interface LiveFrameAnalysis {
  detected: boolean;
  multipleFaces: boolean;
  ear: number;
  yawRatio: number;
  boxSizeRatio: number;
}

export interface FaceVerificationResult {
  faceResult: "passed" | "failed" | "uncertain";
  confidence: number;
  distance: number;
  livenessPassed: boolean;
  selfieBlob: Blob;
  verificationMethod: string;
  failureReason?: string;
}

/** Lazily load local TensorFlow.js / @vladmandic/face-api neural weights once. */
export async function ensureFaceModelsLoaded(): Promise<void> {
  if (!modelsPromise) {
    modelsPromise = (async () => {
      const modelUrl = "/models/face-api";
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl),
        faceapi.nets.ssdMobilenetv1.loadFromUri(modelUrl),
        faceapi.nets.faceLandmark68Net.loadFromUri(modelUrl),
        faceapi.nets.faceRecognitionNet.loadFromUri(modelUrl),
      ]);
    })();
  }
  return modelsPromise;
}

function loadImageElement(source: Blob | File | string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    let objectUrl: string | null = null;
    img.onload = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not load face image"));
    };
    if (typeof source === "string") img.src = source;
    else {
      objectUrl = URL.createObjectURL(source);
      img.src = objectUrl;
    }
  });
}

function pointDist(a: faceapi.Point, b: faceapi.Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function computeEyeAspectRatio(eye: faceapi.Point[]): number {
  if (eye.length < 6) return 0.3;
  const v1 = pointDist(eye[1], eye[5]);
  const v2 = pointDist(eye[2], eye[4]);
  const h = Math.max(1, pointDist(eye[0], eye[3]));
  return (v1 + v2) / (2 * h);
}

/** Analyze a single live webcam video frame for active liveness metrics (blink + head yaw). */
export async function analyzeLiveVideoFrame(video: HTMLVideoElement): Promise<LiveFrameAnalysis> {
  await ensureFaceModelsLoaded();
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return { detected: false, multipleFaces: false, ear: 0, yawRatio: 0, boxSizeRatio: 0 };
  }

  const detections = await faceapi
    .detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.42 }))
    .withFaceLandmarks();

  if (!detections || detections.length === 0) {
    return { detected: false, multipleFaces: false, ear: 0, yawRatio: 0, boxSizeRatio: 0 };
  }

  if (detections.length > 1) {
    return { detected: false, multipleFaces: true, ear: 0, yawRatio: 0, boxSizeRatio: 0 };
  }

  const det = detections[0];
  const leftEar = computeEyeAspectRatio(det.landmarks.getLeftEye());
  const rightEar = computeEyeAspectRatio(det.landmarks.getRightEye());
  const ear = (leftEar + rightEar) / 2;

  const jaw = det.landmarks.getJawOutline();
  const nose = det.landmarks.getNose();
  const noseTip = nose[3] ?? nose[0];
  const leftJaw = jaw[0];
  const rightJaw = jaw[jaw.length - 1];
  const dLeft = pointDist(noseTip, leftJaw);
  const dRight = pointDist(noseTip, rightJaw);
  const yawRatio = (dLeft - dRight) / Math.max(1, dLeft + dRight);
  const boxSizeRatio = det.detection.box.width / Math.max(1, video.videoWidth);

  return {
    detected: true,
    multipleFaces: false,
    ear,
    yawRatio,
    boxSizeRatio,
  };
}

/** Extract cropped portrait preview & 128-D neural face descriptor from an MGU ID card. */
export async function extractIdCardFaceDescriptor(
  idSource: Blob | File | string,
  photoBox?: { x: number; y: number; w: number; h: number },
): Promise<{
  detected: boolean;
  descriptor: Float32Array | null;
  croppedPreviewUrl: string | null;
  errorReason?: string;
}> {
  await ensureFaceModelsLoaded();
  const img = await loadImageElement(idSource);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;

  const runDetection = async (input: HTMLImageElement | HTMLCanvasElement) =>
    faceapi
      .detectSingleFace(input, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.35 }))
      .withFaceLandmarks()
      .withFaceDescriptor();

  let detection = await runDetection(img);

  if (!detection && photoBox) {
    const padX = photoBox.w * 0.2;
    const padY = photoBox.h * 0.2;
    const sx = Math.max(0, Math.floor((photoBox.x - padX) * w));
    const sy = Math.max(0, Math.floor((photoBox.y - padY) * h));
    const sw = Math.min(w - sx, Math.ceil((photoBox.w + padX * 2) * w));
    const sh = Math.min(h - sy, Math.ceil((photoBox.h + padY * 2) * h));

    if (sw > 40 && sh > 40) {
      const cropCanvas = document.createElement("canvas");
      cropCanvas.width = sw * 2;
      cropCanvas.height = sh * 2;
      const ctx = cropCanvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cropCanvas.width, cropCanvas.height);
        detection = await runDetection(cropCanvas);
      }
    }
  }

  if (!detection) {
    return {
      detected: false,
      descriptor: null,
      croppedPreviewUrl: null,
      errorReason: "Face not detected on the uploaded ID photograph. Ensure the portrait is clear and glare-free.",
    };
  }

  const box = detection.detection.box;
  const previewCanvas = document.createElement("canvas");
  previewCanvas.width = 160;
  previewCanvas.height = 160;
  const pCtx = previewCanvas.getContext("2d");
  if (pCtx) {
    const pad = Math.round(Math.max(box.width, box.height) * 0.18);
    const sx = Math.max(0, Math.floor(box.x - pad));
    const sy = Math.max(0, Math.floor(box.y - pad));
    const sw = Math.min(w - sx, Math.ceil(box.width + pad * 2));
    const sh = Math.min(h - sy, Math.ceil(box.height + pad * 2));
    pCtx.drawImage(img, sx, sy, sw, sh, 0, 0, 160, 160);
  }

  return {
    detected: true,
    descriptor: detection.descriptor,
    croppedPreviewUrl: previewCanvas.toDataURL("image/jpeg", 0.85),
  };
}

/** Convert Euclidean descriptor distance into a normalized 0..1 similarity confidence. */
export function distanceToConfidence(distance: number): number {
  const normalized = Math.max(0, Math.min(1, 1 - Math.max(0, distance - 0.18) / 0.72));
  return Number(normalized.toFixed(4));
}

/** Capture high-resolution live frame from webcam and match against ID portrait descriptor. */
export async function captureLiveSelfieAndCompare(params: {
  videoEl: HTMLVideoElement;
  idFile: Blob | File;
  photoBox?: { x: number; y: number; w: number; h: number };
  livenessPassed: boolean;
  threshold?: number;
}): Promise<FaceVerificationResult> {
  const { videoEl, idFile, photoBox, livenessPassed, threshold = FACE_MATCH_THRESHOLD } = params;
  await ensureFaceModelsLoaded();

  const canvas = document.createElement("canvas");
  canvas.width = videoEl.videoWidth || 720;
  canvas.height = videoEl.videoHeight || 540;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Camera canvas unavailable");
  ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

  const selfieBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not encode live selfie frame"))),
      "image/jpeg",
      0.9,
    );
  });

  if (!livenessPassed) {
    return {
      faceResult: "failed",
      confidence: 0,
      distance: 1,
      livenessPassed: false,
      selfieBlob,
      verificationMethod: "local_neural_face_api_liveness",
      failureReason: "Liveness detection failure: complete the active blink and head-turn checks before capture.",
    };
  }

  const idFace = await extractIdCardFaceDescriptor(idFile, photoBox);
  if (!idFace.detected || !idFace.descriptor) {
    return {
      faceResult: "failed",
      confidence: 0,
      distance: 1,
      livenessPassed,
      selfieBlob,
      verificationMethod: "local_neural_face_api_liveness",
      failureReason: idFace.errorReason ?? "Blurry ID photograph: no clear face found on ID.",
    };
  }

  const selfieDetection = await faceapi
    .detectSingleFace(canvas, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.45 }))
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!selfieDetection) {
    return {
      faceResult: "failed",
      confidence: 0,
      distance: 1,
      livenessPassed,
      selfieBlob,
      verificationMethod: "local_neural_face_api_liveness",
      failureReason: "Face not detected in the captured live selfie frame. Improve lighting and look directly at the camera.",
    };
  }

  const distance = faceapi.euclideanDistance(idFace.descriptor, selfieDetection.descriptor);
  const confidence = distanceToConfidence(distance);

  if (confidence >= threshold + 0.04) {
    return {
      faceResult: "passed",
      confidence,
      distance: Number(distance.toFixed(4)),
      livenessPassed,
      selfieBlob,
      verificationMethod: "local_neural_face_api_liveness",
    };
  }

  if (confidence >= threshold - 0.1) {
    return {
      faceResult: "uncertain",
      confidence,
      distance: Number(distance.toFixed(4)),
      livenessPassed,
      selfieBlob,
      verificationMethod: "local_neural_face_api_liveness",
      failureReason: "Low face matching confidence — please try again in bright front lighting or submit for central admin review.",
    };
  }

  return {
    faceResult: "failed",
    confidence,
    distance: Number(distance.toFixed(4)),
    livenessPassed,
    selfieBlob,
    verificationMethod: "local_neural_face_api_liveness",
    failureReason: "Low face matching confidence between live selfie and MGU ID photograph.",
  };
}

/** Check whether optional cloud face SDK (AWS Rekognition) secrets are configured on Supabase Edge. */
export async function getCloudFaceSdkStatus(): Promise<{
  cloud_face_sdk_configured: boolean;
  provider: string;
}> {
  const { data, error } = await supabase.functions.invoke("verify-identity", {
    body: { action: "status" },
  });
  if (error || !data) {
    return { cloud_face_sdk_configured: false, provider: "local_neural_face_api" };
  }
  return {
    cloud_face_sdk_configured: Boolean(data.cloud_face_sdk_configured),
    provider: String(data.provider ?? "local_neural_face_api"),
  };
}

/** Delete temporary verification files sequentially (Storage first, then DB timestamp) after final decision. */
export async function triggerEvidenceCleanup(studentUserId?: string): Promise<void> {
  try {
    await supabase.functions.invoke("verify-identity", {
      body: { action: "purge_evidence", student_user_id: studentUserId },
    });
  } catch {
    // Best-effort purge; falls through to DB evidence timestamp marker
  }
  try {
    await supabase.rpc("mark_verification_evidence_deleted", {
      p_student_user_id: studentUserId ?? null,
    });
  } catch {
    // Logged server-side if still pending manual purge
  }
}
