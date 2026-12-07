import { describe, expect, it } from "vitest";
import { periodWeeks } from "./history";

const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("periodWeeks", () => {
  it("includes Sunday, including when the period ends on Saturday", () => {
    const weeks = periodWeeks(utc("2026-11-02"), utc("2026-11-07"));
    expect(weeks).toHaveLength(1);
    expect(weeks[0].days).toEqual([
      "2026-11-02",
      "2026-11-03",
      "2026-11-04",
      "2026-11-05",
      "2026-11-06",
      "2026-11-07",
      "2026-11-08",
    ]);
    expect(weeks[0].saturday).toBe("2026-11-07");
    expect(weeks[0].sunday).toBe("2026-11-08");
  });

  it("keeps a period that ends on Sunday inside that same week", () => {
    const weeks = periodWeeks(utc("2026-11-02"), utc("2026-11-08"));
    expect(weeks).toHaveLength(1);
    expect(weeks[0].days.at(-1)).toBe("2026-11-08");
  });
});
