import { uuidv7 } from "@/lib/utils/uuidv7";
import { offlineDb } from "@/lib/offline/db";
import { addToOutbox } from "@/lib/offline/sync-engine";
import type { PhotoSlot } from "./constants";
import { splitCui } from "./cui";
import { isFaceDescriptor } from "./face-match";
import { deriveFullName } from "@/lib/validators/worker";

export type NewEnrollmentInput = {
  chosenCategory: "VOLUNTARIO" | "FIJO" | "TEMPORAL";
  cuadrillaId: string | null;
  documentType: "DPI" | "BIRTH_CERTIFICATE";
  nombres: string;
  apellidos: string;
  fechaNacimiento: string;
  cui: string;
  descriptors: number[][];
  detectorScore: number | null;
  descriptionScore: number | null;
  photos: Partial<Record<PhotoSlot, Blob>>;
  phone?: string | null;
};

export async function queueEnrollment(input: NewEnrollmentInput): Promise<string> {
  if (input.chosenCategory === "TEMPORAL" && !input.cuadrillaId) {
    throw new Error("La cuadrilla es obligatoria para un temporal");
  }
  const clientId = uuidv7();
  const descriptors = input.descriptors.filter(isFaceDescriptor);
  const stored = input.cui.trim() ? splitCui(input.cui) : null;
  const captureTime = new Date().toISOString();
  const localId = `local:${clientId}`;

  await offlineDb.transaction(
    "rw",
    [offlineDb.pendingBlobs, offlineDb.workers, offlineDb.faceDescriptors, offlineDb.workerPhotos, offlineDb.outbox],
    async () => {
      for (const [slot, blob] of Object.entries(input.photos) as [PhotoSlot, Blob][]) {
        if (!blob) continue;
        await offlineDb.pendingBlobs.add({ clientId, slot, blob });
      }
      if (stored && input.nombres.trim() && input.apellidos.trim()) {
        await offlineDb.workers.put({
          id: localId,
          fullName: deriveFullName(input.nombres, input.apellidos),
          isActive: true,
          cui: stored.cui,
          category: input.chosenCategory,
          cuadrillaId: input.cuadrillaId,
        });
      }
      if (input.photos.face) {
        await offlineDb.workerPhotos.put({ workerId: localId, blob: input.photos.face });
      }
      for (const [index, descriptor] of descriptors.entries()) {
        await offlineDb.faceDescriptors.put({
          id: `${clientId}:${index}`,
          workerId: localId,
          descriptor,
          captureTime,
          source: "local",
        });
      }
      await addToOutbox("enrollments", clientId, {
        chosenCategory: input.chosenCategory,
        cuadrillaId: input.cuadrillaId,
        documentType: input.documentType,
        nombres: input.nombres.trim() || null,
        apellidos: input.apellidos.trim() || null,
        fechaNacimiento: input.fechaNacimiento || null,
        cui: input.cui.trim() || null,
        descriptors,
        detectorScore: input.detectorScore,
        descriptionScore: input.descriptionScore,
        captureTime,
        phone: input.phone ?? null,
      });
    },
  );
  return clientId;
}

export async function queueFaceEnrollment(input: {
  workerId: string;
  descriptors: number[][];
  photo: Blob | null;
}): Promise<string> {
  const clientId = uuidv7();
  const descriptors = input.descriptors.filter(isFaceDescriptor);
  const captureTime = new Date().toISOString();
  await offlineDb.transaction(
    "rw",
    [offlineDb.pendingBlobs, offlineDb.faceDescriptors, offlineDb.workerPhotos, offlineDb.outbox],
    async () => {
      if (input.photo) {
        await offlineDb.pendingBlobs.add({ clientId, slot: "face", blob: input.photo });
        await offlineDb.workerPhotos.put({ workerId: input.workerId, blob: input.photo });
      }
      for (const [index, descriptor] of descriptors.entries()) {
        await offlineDb.faceDescriptors.put({
          id: `${clientId}:${index}`,
          workerId: input.workerId,
          descriptor,
          captureTime,
          source: "local",
        });
      }
      await addToOutbox("face_enrollments", clientId, {
        workerId: input.workerId,
        descriptors,
        captureTime,
      });
    },
  );
  return clientId;
}

export async function attachBurstToEnrollment(
  clientId: string,
  descriptors: number[][],
  face: Blob,
): Promise<void> {
  const localId = `local:${clientId}`;
  const captureTime = new Date().toISOString();
  const kept = descriptors.filter(isFaceDescriptor);
  if (kept.length === 0) throw new Error("No se pudo leer el rostro");
  await offlineDb.transaction(
    "rw",
    [offlineDb.pendingBlobs, offlineDb.faceDescriptors, offlineDb.workerPhotos, offlineDb.outbox],
    async () => {
      const existingBlobs = await offlineDb.pendingBlobs.where("clientId").equals(clientId).toArray();
      for (const blob of existingBlobs) {
        if (blob.slot === "face" && blob.id) await offlineDb.pendingBlobs.delete(blob.id);
      }
      await offlineDb.pendingBlobs.add({ clientId, slot: "face", blob: face });
      await offlineDb.workerPhotos.put({ workerId: localId, blob: face });
      const old = await offlineDb.faceDescriptors.where("workerId").equals(localId).toArray();
      for (const row of old) await offlineDb.faceDescriptors.delete(row.id);
      for (const [index, descriptor] of kept.entries()) {
        await offlineDb.faceDescriptors.put({
          id: `${clientId}:${index}`,
          workerId: localId,
          descriptor,
          captureTime,
          source: "local",
        });
      }
      const row = await offlineDb.outbox
        .filter((entry) => entry.table === "enrollments" && entry.clientId === clientId)
        .first();
      if (!row?.id) throw new Error("La persona no está en el teléfono");
      const data = JSON.parse(row.payload) as Record<string, unknown>;
      data.descriptors = kept;
      await offlineDb.outbox.update(row.id, { payload: JSON.stringify(data) });
    },
  );
}

export async function queuePersonPhone(workerId: string, phone: string): Promise<void> {
  if (workerId.startsWith("local:")) {
    const clientId = workerId.slice("local:".length);
    const row = await offlineDb.outbox
      .filter((entry) => entry.table === "enrollments" && entry.clientId === clientId)
      .first();
    if (!row?.id) return;
    const data = JSON.parse(row.payload) as Record<string, unknown>;
    data.phone = phone;
    await offlineDb.outbox.update(row.id, { payload: JSON.stringify(data) });
    return;
  }
  await addToOutbox("worker_phones", uuidv7(), { workerId, phone });
}

export async function dropOutboxClient(table: "weighings" | "face_enrollments", clientId: string): Promise<void> {
  const rows = await offlineDb.outbox.filter((entry) => entry.table === table && entry.clientId === clientId).toArray();
  for (const row of rows) {
    if (row.id) await offlineDb.outbox.delete(row.id);
  }
  const blobs = await offlineDb.pendingBlobs.where("clientId").equals(clientId).toArray();
  for (const blob of blobs) {
    if (blob.id) await offlineDb.pendingBlobs.delete(blob.id);
  }
  if (table === "face_enrollments") {
    const faces = await offlineDb.faceDescriptors.toArray();
    for (const face of faces) {
      if (face.id.startsWith(`${clientId}:`)) await offlineDb.faceDescriptors.delete(face.id);
    }
  }
  if (table === "weighings") await offlineDb.tickets.delete(clientId);
}

export async function queueWeighing(input: {
  workerId: string;
  loteId: string;
  libras: number;
  madurez: "Maduro" | "Inmaduro";
  sacos: number;
  date: string;
}): Promise<string> {
  const clientId = uuidv7();
  const workerClientId = input.workerId.startsWith("local:")
    ? input.workerId.slice("local:".length)
    : null;
  await addToOutbox("weighings", clientId, {
    date: input.date,
    workerId: workerClientId ? null : input.workerId,
    workerClientId,
    loteId: input.loteId,
    libras: input.libras,
    madurez: input.madurez,
    sacos: input.sacos,
  });
  return clientId;
}
