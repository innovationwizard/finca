import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { MatchDecisionName } from "@/lib/offline/db";
import type { SyncItemResult } from "./sync-weighing";

const DECISIONS = new Set<MatchDecisionName>(["auto_locked", "confirmed", "rejected", "unknown"]);

export async function syncWorkerPhone(
  _clientId: string,
  data: { workerId?: string; phone?: string },
): Promise<SyncItemResult> {
  const workerId = data.workerId?.trim() ?? "";
  const phone = data.phone?.trim() ?? "";
  if (!workerId || !phone) return { ok: false, error: "Falta el teléfono", retry: false };
  try {
    const worker = await prisma.worker.findUnique({ where: { id: workerId }, select: { id: true } });
    if (!worker) return { ok: false, error: "Trabajador no encontrado", retry: false };
    await prisma.worker.update({ where: { id: workerId }, data: { phone } });
    return { ok: true };
  } catch (err) {
    console.error("Failed to sync worker phone:", err);
    return { ok: false, error: "No se pudo guardar el teléfono", retry: true };
  }
}

export async function syncMatchEvent(
  clientId: string,
  data: {
    deviceId?: string;
    captureTime?: string;
    workerId?: string | null;
    scores?: number[];
    decision?: string;
  },
): Promise<SyncItemResult> {
  const decision = data.decision ?? "";
  if (!DECISIONS.has(decision as MatchDecisionName)) {
    return { ok: false, error: "Decisión inválida", retry: false };
  }
  if (!data.deviceId) return { ok: false, error: "Falta el teléfono", retry: false };
  const scores = (data.scores ?? []).filter((n) => Number.isFinite(n));
  try {
    await prisma.faceMatchEvent.create({
      data: {
        clientId,
        deviceId: data.deviceId,
        captureTime: data.captureTime ? new Date(data.captureTime) : new Date(),
        workerId: data.workerId || null,
        scores,
        decision,
      },
    });
    return { ok: true };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: true };
    }
    console.error(`Failed to sync match event ${clientId}:`, err);
    return { ok: false, error: "No se pudo guardar la decisión", retry: true };
  }
}
