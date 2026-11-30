import { humanDistance } from "./face-match";

export type BurstSample = {
  descriptor: number[];
  yaw: number | null;
};

const YAW_GAP = 0.1;
const DISTANCE_GAP = 1.5;

/** Keep a frame when it differs from the ones already stored. */
export function shouldKeepBurstFrame(kept: BurstSample[], next: BurstSample, max = 8): boolean {
  if (kept.length >= max) return false;
  if (kept.length === 0) return true;
  return kept.every((frame) => {
    const yawGap =
      frame.yaw != null && next.yaw != null && Math.abs(frame.yaw - next.yaw) >= YAW_GAP;
    const distance = humanDistance(frame.descriptor, next.descriptor);
    const far = distance != null && distance >= DISTANCE_GAP;
    return yawGap || far;
  });
}

export function burstReady(count: number, elapsedMs: number): boolean {
  if (count >= 8) return true;
  if (count >= 5 && elapsedMs >= 4000) return true;
  if (count >= 3 && elapsedMs >= 12000) return true;
  return false;
}

export function burstCue(elapsedMs: number): string {
  if (elapsedMs < 1800) return "Mire al teléfono";
  if (elapsedMs < 3600) return "Mire a mi hombro izquierdo";
  return "Mire a mi hombro derecho";
}

/** Clearest near-frontal frame. Missing yaw sorts after a measured one. */
export function frontalIndex(yaws: (number | null)[]): number {
  let best = 0;
  let bestAbs = Number.POSITIVE_INFINITY;
  yaws.forEach((yaw, index) => {
    const abs = yaw == null ? Number.POSITIVE_INFINITY : Math.abs(yaw);
    if (abs < bestAbs) {
      best = index;
      bestAbs = abs;
    }
  });
  return best;
}
