import { describe, expect, it } from "vitest";
import { pickMostRecentClosed } from "./recent-closed-period";

const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("pickMostRecentClosed", () => {
  it("picks a period closed today over an older closed period", () => {
    const older = { id: 13, isClosed: true, startDate: utc("2026-10-16"), endDate: utc("2026-11-11") };
    const closedToday = { id: 14, isClosed: true, startDate: utc("2026-11-12"), endDate: utc("2026-12-17") };
    expect(pickMostRecentClosed([older, closedToday])?.id).toBe(14);
    expect(pickMostRecentClosed([closedToday, older])?.id).toBe(14);
  });

  it("ignores an open period whose window starts later", () => {
    const closedToday = { id: 14, isClosed: true, startDate: utc("2026-11-12") };
    const open = { id: 15, isClosed: false, startDate: utc("2026-12-18") };
    expect(pickMostRecentClosed([open, closedToday])?.id).toBe(14);
  });

  it("returns null when nothing is closed", () => {
    expect(pickMostRecentClosed([])).toBeNull();
    expect(pickMostRecentClosed([{ id: 15, isClosed: false, startDate: utc("2026-12-18") }])).toBeNull();
  });
});
