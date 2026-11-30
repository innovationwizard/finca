import { FACE_DESCRIPTOR_LENGTH } from "@/lib/harvest/constants";
import { cacheModelFiles, installModelFetchFallback } from "@/lib/offline/sync-engine";

type Point = number[];

type FaceHit = {
  embedding?: number[];
  score?: number;
  boxScore?: number;
  box?: number[];
  boxRaw?: number[];
  rotation?: { angle?: { yaw?: number; pitch?: number; roll?: number } };
  annotations?: Record<string, Point[]>;
};

type HumanLike = {
  load: () => Promise<void>;
  detect: (input: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement) => Promise<{ face: FaceHit[] }>;
};

let humanPromise: Promise<HumanLike> | null = null;

export function getHuman(): Promise<HumanLike> {
  if (!humanPromise) {
    humanPromise = loadHuman().catch((err) => {
      humanPromise = null;
      throw err;
    });
  }
  return humanPromise;
}

async function loadHuman(): Promise<HumanLike> {
  installModelFetchFallback();
  await cacheModelFiles();
  const mod = (await import("@vladmandic/human")) as {
    default: new (config: object) => HumanLike;
  };
  const human = new mod.default({
    backend: "webgl",
    modelBasePath: "/models",
    cacheModels: true,
    debug: false,
    warmup: "face",
    filter: { enabled: false },
    face: {
      enabled: true,
      detector: {
        rotation: false,
        maxDetected: 1,
        minConfidence: 0.5,
        skipFrames: 0,
        skipTime: 0,
        modelPath: "blazeface.json",
      },
      mesh: { enabled: true, modelPath: "facemesh.json" },
      attention: { enabled: false },
      iris: { enabled: false },
      description: { enabled: true, skipFrames: 0, skipTime: 0, modelPath: "faceres.json" },
      emotion: { enabled: false },
      antispoof: { enabled: false },
      liveness: { enabled: false },
    },
    body: { enabled: false },
    hand: { enabled: false },
    object: { enabled: false },
    gesture: { enabled: false },
    segmentation: { enabled: false },
  });
  await human.load();
  return human;
}

export async function embeddingsFromVideo(
  video: HTMLVideoElement,
  frames = 3,
): Promise<{
  descriptors: number[][];
  detectorScore: number | null;
  descriptionScore: number | null;
}> {
  const human = await getHuman();
  const descriptors: number[][] = [];
  let detectorScore: number | null = null;
  let descriptionScore: number | null = null;
  for (let i = 0; i < frames; i++) {
    const result = await human.detect(video);
    const face = result.face?.[0];
    if (face?.embedding && face.embedding.length === FACE_DESCRIPTOR_LENGTH) {
      descriptors.push(Array.from(face.embedding));
      if (typeof face.boxScore === "number") detectorScore = face.boxScore;
      if (typeof face.score === "number") descriptionScore = face.score;
    }
    if (i < frames - 1) await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return { descriptors, detectorScore, descriptionScore };
}

export type FaceSample = {
  descriptor: number[] | null;
  boxScore: number | null;
  yaw: number | null;
  pitch: number | null;
  faceHeightRatio: number | null;
  luminance: number | null;
  eyesOpen: boolean | null;
  faceCount: number;
};

function eyeOpen(upper?: Point[], lower?: Point[]): boolean | null {
  if (!upper?.length || !lower?.length) return null;
  const mid = (pts: Point[]) => pts[Math.floor(pts.length / 2)];
  const top = mid(upper);
  const bottom = mid(lower);
  const left = upper[0];
  const right = upper[upper.length - 1];
  if (!top || !bottom || !left || !right) return null;
  const vertical = Math.hypot((top[0] ?? 0) - (bottom[0] ?? 0), (top[1] ?? 0) - (bottom[1] ?? 0));
  const horizontal = Math.hypot((left[0] ?? 0) - (right[0] ?? 0), (left[1] ?? 0) - (right[1] ?? 0));
  if (horizontal < 1) return null;
  return vertical / horizontal > 0.18;
}

function luminanceOf(video: HTMLVideoElement, box: number[]): number | null {
  const [x, y, w, h] = box;
  if (!w || !h) return null;
  const canvas = document.createElement("canvas");
  const size = 16;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, x, y, w, h, 0, 0, size, size);
  const pixels = ctx.getImageData(0, 0, size, size).data;
  let sum = 0;
  const count = pixels.length / 4;
  for (let i = 0; i < pixels.length; i += 4) {
    sum += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
  }
  return count ? sum / count : null;
}

export async function readFaceSample(video: HTMLVideoElement): Promise<FaceSample> {
  const empty: FaceSample = {
    descriptor: null,
    boxScore: null,
    yaw: null,
    pitch: null,
    faceHeightRatio: null,
    luminance: null,
    eyesOpen: null,
    faceCount: 0,
  };
  try {
    const human = await getHuman();
    const result = await human.detect(video);
    const faces = result.face ?? [];
    const face = faces[0];
    if (!face) return { ...empty, faceCount: faces.length };
    const box = face.box;
    const raw = face.boxRaw;
    const height = video.videoHeight || 0;
    const ratio = raw && raw.length >= 4 ? raw[3] : box && height > 0 ? box[3] / height : null;
    const left = eyeOpen(face.annotations?.leftEyeUpper0, face.annotations?.leftEyeLower0);
    const right = eyeOpen(face.annotations?.rightEyeUpper0, face.annotations?.rightEyeLower0);
    let eyesOpen: boolean | null = null;
    if (left === false || right === false) eyesOpen = false;
    else if (left === true || right === true) eyesOpen = true;
    const embedding = face.embedding;
    return {
      descriptor: embedding && embedding.length === FACE_DESCRIPTOR_LENGTH ? Array.from(embedding) : null,
      boxScore: typeof face.boxScore === "number" ? face.boxScore : null,
      yaw: face.rotation?.angle?.yaw ?? null,
      pitch: face.rotation?.angle?.pitch ?? null,
      faceHeightRatio: ratio,
      luminance: box && box.length >= 4 ? luminanceOf(video, box) : null,
      eyesOpen,
      faceCount: faces.length,
    };
  } catch {
    return empty;
  }
}

export async function descriptorFromBlob(blob: Blob): Promise<number[] | null> {
  const url = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("No se pudo leer la foto"));
      img.src = url;
    });
    const human = await getHuman();
    const result = await human.detect(image);
    const embedding = result.face?.[0]?.embedding;
    if (!embedding || embedding.length !== FACE_DESCRIPTOR_LENGTH) return null;
    return Array.from(embedding);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function stillFromVideo(video: HTMLVideoElement, maxEdge = 1280): Promise<Blob> {
  if (!video.videoWidth || !video.videoHeight) {
    throw new Error("La cámara aún no está lista. Espere un momento y vuelva a tomar la foto.");
  }
  const width = video.videoWidth;
  const height = video.videoHeight;
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo leer la cámara");
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) throw new Error("No se pudo guardar la foto");
  return blob;
}
