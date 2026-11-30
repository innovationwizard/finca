import { describe, expect, it } from "vitest";
import { guatemalaWhatsAppNumber, previewPay } from "./ticket";

describe("ticket pay", () => {
  it("previews libras times the vigencia", () => {
    expect(previewPay(10, [{ effectiveFrom: "2025-10-01", price: 0.85 }], 0.85, "2026-11-30")).toEqual({
      unitPrice: 0.85,
      totalEarned: 8.5,
    });
  });

  it("leaves the pay blank when no price is on the phone", () => {
    expect(previewPay(10, undefined, null, "2026-11-30")).toBeNull();
  });

  it("turns eight digits into a Guatemala number", () => {
    expect(guatemalaWhatsAppNumber("5555 4444")).toBe("50255554444");
    expect(guatemalaWhatsAppNumber("123")).toBeNull();
  });
});
