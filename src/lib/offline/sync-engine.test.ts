import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { offlineDb } from "./db";
import { flushOutbox } from "./sync-engine";

describe("flushOutbox", () => {
  it("reads an unsent enrollment instead of throwing because attempts is not indexed", async () => {
    await offlineDb.outbox.add({
      table: "enrollments",
      clientId: "client-1",
      payload: JSON.stringify({
        chosenCategory: "TEMPORAL",
        documentType: "DPI",
        nombres: "Ana",
        apellidos: "Pérez",
        cui: "1234567890101",
      }),
      attempts: 0,
      lastAttemptAt: null,
      lastError: null,
      createdAt: new Date().toISOString(),
    });

    const result = await flushOutbox();

    expect(result.synced + result.failed).toBe(1);
    const [row] = await offlineDb.outbox.toArray();
    expect(row.attempts).toBeGreaterThan(0);
    await offlineDb.delete();
  });
});
