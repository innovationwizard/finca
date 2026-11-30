export type FrameSample = {
  faceCount: number;
  boxScore: number | null;
  yaw: number | null;
  pitch: number | null;
  faceHeightRatio: number | null;
  luminance: number | null;
  eyesOpen: boolean | null;
};

export type FrameHint = "ok" | "none" | "far" | "close" | "turn" | "light" | "eyes";

const FAR_RATIO = 0.18;
const CLOSE_RATIO = 0.62;
const TURN = 0.35;
const MIN_BOX = 0.6;

/** A frame that is allowed to be scored or kept in a burst. */
export function frameHint(sample: FrameSample): FrameHint {
  if (sample.faceCount !== 1) return "none";
  if (sample.boxScore != null && sample.boxScore < MIN_BOX) return "far";
  if (sample.faceHeightRatio == null) return "none";
  if (sample.faceHeightRatio < FAR_RATIO) return "far";
  if (sample.faceHeightRatio > CLOSE_RATIO) return "close";
  const yaw = sample.yaw ?? 0;
  const pitch = sample.pitch ?? 0;
  if (Math.abs(yaw) > TURN || Math.abs(pitch) > TURN) return "turn";
  if (sample.luminance != null && (sample.luminance < 40 || sample.luminance > 220)) return "light";
  if (sample.eyesOpen === false) return "eyes";
  return "ok";
}

export function hintCopy(hint: FrameHint): string | null {
  if (hint === "far") return "Acércate";
  if (hint === "close") return "Aléjate";
  if (hint === "turn") return "Mire de frente";
  if (hint === "light") return "Mejora la luz";
  if (hint === "eyes") return "Abra los ojos";
  return null;
}
