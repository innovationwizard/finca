import { describe, expect, it } from "vitest";
import { frameHint, type FrameSample } from "./face-quality";

const ok: FrameSample = {
  faceCount: 1,
  boxScore: 0.9,
  yaw: 0,
  pitch: 0,
  faceHeightRatio: 0.35,
  luminance: 120,
  eyesOpen: true,
};

describe("frame quality", () => {
  it("accepts a usable frame", () => {
    expect(frameHint(ok)).toBe("ok");
  });

  it("rejects an empty frame, a far face, a close face, a turn, bad light, and closed eyes", () => {
    expect(frameHint({ ...ok, faceCount: 0 })).toBe("none");
    expect(frameHint({ ...ok, faceHeightRatio: 0.1 })).toBe("far");
    expect(frameHint({ ...ok, faceHeightRatio: 0.8 })).toBe("close");
    expect(frameHint({ ...ok, yaw: 0.5 })).toBe("turn");
    expect(frameHint({ ...ok, luminance: 10 })).toBe("light");
    expect(frameHint({ ...ok, eyesOpen: false })).toBe("eyes");
  });
});
