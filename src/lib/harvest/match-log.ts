import { uuidv7 } from "@/lib/utils/uuidv7";
import { offlineDb, type MatchDecisionName } from "@/lib/offline/db";
import { addToOutbox } from "@/lib/offline/sync-engine";

export async function deviceId(): Promise<string> {
  const row = await offlineDb.harvestMeta.get("device");
  if (row?.deviceId) return row.deviceId;
  const id = crypto.randomUUID();
  await offlineDb.harvestMeta.put({ key: "device", deviceId: id });
  return id;
}

export async function logMatch(input: {
  workerId: string | null;
  scores: number[];
  decision: MatchDecisionName;
}): Promise<void> {
  const clientId = uuidv7();
  const device = await deviceId();
  const captureTime = new Date().toISOString();
  await offlineDb.matchEvents.add({
    clientId,
    deviceId: device,
    captureTime,
    workerId: input.workerId,
    scores: input.scores,
    decision: input.decision,
    syncedAt: null,
  });
  await addToOutbox("match_events", clientId, {
    deviceId: device,
    captureTime,
    workerId: input.workerId,
    scores: input.scores,
    decision: input.decision,
  });
}
