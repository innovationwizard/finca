import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { cropToCard } from "./crop-card";

describe("cropToCard", () => {
  it("trims a speckled border so the pale card fills the frame", async () => {
    const card = await sharp({
      create: { width: 340, height: 210, channels: 3, background: { r: 186, g: 214, b: 232 } },
    })
      .png()
      .toBuffer();
    const noise = Buffer.alloc(520 * 380 * 3, 36);
    for (let i = 0; i < noise.length; i += 17) noise[i] = 210;
    const photo = await sharp(noise, { raw: { width: 520, height: 380, channels: 3 } })
      .composite([{ input: card, left: 90, top: 85 }])
      .jpeg()
      .toBuffer();

    const cropped = await cropToCard(photo);
    const meta = await sharp(cropped).metadata();
    expect(meta.width ?? 0).toBeGreaterThan(280);
    expect(meta.width ?? 0).toBeLessThan(420);
    expect(meta.height ?? 0).toBeGreaterThan(160);
    expect(meta.height ?? 0).toBeLessThan(290);
  });
});
