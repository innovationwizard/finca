import { describe, expect, it } from "vitest";
import { acceptStreak, decideMatch, humanSimilarity, nearestWorker } from "./face-match";
import { FACE_DESCRIPTOR_LENGTH } from "./constants";

function vector(fill: number, at = 0, value = fill): number[] {
  const v = Array.from({ length: FACE_DESCRIPTOR_LENGTH }, () => fill);
  v[at] = value;
  return v;
}

describe("face match", () => {
  it("scores an identical descriptor as similarity 1", () => {
    const a = vector(0.01);
    expect(humanSimilarity(a, a.slice())).toBe(1);
  });

  it("picks the worker at or above the cutoff", () => {
    const probe = vector(0.02);
    const close = probe.slice();
    close[0] = probe[0] + 0.0001;
    const far = vector(2);
    const match = nearestWorker(
      probe,
      [
        { workerId: "far", descriptor: far },
        { workerId: "close", descriptor: close },
      ],
      0.5,
    );
    expect(match?.workerId).toBe("close");
  });

  it("accepts a streak of the same worker and rejects a break", () => {
    expect(acceptStreak(["a", "a", "a"], 3)).toBe("a");
    expect(acceptStreak(["a", "b", "a"], 3)).toBeNull();
    expect(acceptStreak(["a", null, "a"], 3)).toBeNull();
    expect(acceptStreak(["a", "a"], 3)).toBeNull();
  });

  it("locks only when every frame is at the auto-lock bar", () => {
    const high = [
      { workerId: "a", similarity: 0.7 },
      { workerId: "a", similarity: 0.8 },
      { workerId: "a", similarity: 0.9 },
    ];
    expect(decideMatch(high, 0.5, 0.68).kind).toBe("lock");
  });

  it("asks when the streak is above 0.5 and below the auto-lock bar", () => {
    const soft = [
      { workerId: "a", similarity: 0.52 },
      { workerId: "a", similarity: 0.61 },
      { workerId: "a", similarity: 0.55 },
    ];
    const decision = decideMatch(soft, 0.5, 0.68);
    expect(decision.kind).toBe("confirm");
  });

  it("does not lock a streak that falls under the candidate floor", () => {
    const low = [
      { workerId: "a", similarity: 0.4 },
      { workerId: "a", similarity: 0.42 },
      { workerId: "a", similarity: 0.41 },
    ];
    expect(decideMatch(low, 0.5, 0.68).kind).toBe("none");
    expect(decideMatch([{ workerId: null, similarity: null }], 0.5, 0.68).kind).toBe("none");
  });
});
