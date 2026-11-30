"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { HarvestNav, canTypeCui } from "@/components/harvest/harvest-nav";
import { LiveCamera } from "@/components/harvest/live-camera";
import { OutboxNotice } from "@/components/harvest/outbox-notice";
import { descriptorFromBlob, stillFromVideo } from "@/lib/face/engine";
import type { PhotoSlot } from "@/lib/harvest/constants";
import { cuadrillaLabel } from "@/lib/harvest/cuadrilla-label";
import { cuiMatchKey } from "@/lib/harvest/cui";
import { guatemalaTodayISO } from "@/lib/harvest/dates";
import { queueEnrollment } from "@/lib/harvest/queue";
import { offlineDb, type CachedCuadrilla } from "@/lib/offline/db";
import { WORKER_CATEGORIES, categoryLabel, type WorkerCategoryValue } from "@/lib/workers/category-label";

type Mode = "nuevo" | "existente";
type Shot = "dpiFront" | "dpiBack" | "partida";

const SHOTS: { id: Shot; label: string; slot: PhotoSlot }[] = [
  { id: "dpiFront", label: "DPI frente", slot: "dpiFront" },
  { id: "dpiBack", label: "DPI reverso", slot: "dpiBack" },
  { id: "partida", label: "Partida", slot: "partida" },
];

export function RegistrarClient({
  role,
  canLinkPending,
  fromEntrega = false,
}: {
  role: string;
  canLinkPending: boolean;
  fromEntrega?: boolean;
}) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [mode, setMode] = useState<Mode>("nuevo");
  const [shot, setShot] = useState<Shot>("dpiFront");
  const [photos, setPhotos] = useState<Partial<Record<PhotoSlot, Blob>>>({});
  const [previews, setPreviews] = useState<Partial<Record<PhotoSlot, string>>>({});
  const [descriptors, setDescriptors] = useState<number[][]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<WorkerCategoryValue>("TEMPORAL");
  const [cuadrillaId, setCuadrillaId] = useState("");
  const [documentType, setDocumentType] = useState<"DPI" | "BIRTH_CERTIFICATE">("DPI");
  const [nombres, setNombres] = useState("");
  const [apellidos, setApellidos] = useState("");
  const [fechaNacimiento, setFechaNacimiento] = useState("");
  const [cui, setCui] = useState("");
  const [existingId, setExistingId] = useState<string | null>(null);
  const [nameQuery, setNameQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);

  const workers = useLiveQuery(() => offlineDb.workers.orderBy("fullName").toArray(), []);
  const crews = useLiveQuery(() => offlineDb.cuadrillas.orderBy("name").toArray(), []);
  const today = guatemalaTodayISO();
  const openCrews = (crews ?? []).filter((crew) => !crew.endDate || crew.endDate >= today);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/cuadrillas");
        if (!res.ok || cancelled) return;
        const rows = (await res.json()) as CachedCuadrilla[];
        if (!rows.length || cancelled) return;
        await offlineDb.cuadrillas.clear();
        await offlineDb.cuadrillas.bulkPut(rows);
      } catch {
        // The list already on the phone stays.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const previewsRef = useRef(previews);
  previewsRef.current = previews;
  useEffect(() => {
    return () => {
      for (const url of Object.values(previewsRef.current)) if (url) URL.revokeObjectURL(url);
    };
  }, []);

  async function keepPhoto(slot: PhotoSlot, blob: Blob) {
    setPhotos((current) => ({ ...current, [slot]: blob }));
    setPreviews((current) => {
      if (current[slot]) URL.revokeObjectURL(current[slot]);
      return { ...current, [slot]: URL.createObjectURL(blob) };
    });
    if (slot === "face") {
      const descriptor = await descriptorFromBlob(blob);
      setDescriptors(descriptor ? [descriptor] : []);
      setNotice(descriptor ? "Foto de la persona guardada." : "Foto guardada.");
    }
  }

  async function takePhoto() {
    const video = videoRef.current;
    if (!video) {
      setNotice("La cámara no está abierta.");
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const blob = await stillFromVideo(video);
      const slot: PhotoSlot = category === "TEMPORAL" ? "face" : (SHOTS.find((item) => item.id === shot)?.slot ?? "dpiFront");
      await keepPhoto(slot, blob);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "No se pudo tomar la foto");
    } finally {
      setBusy(false);
    }
  }

  async function takePhotoFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      await keepPhoto("face", file);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "No se pudo guardar la foto");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function resetNew() {
    for (const url of Object.values(previews)) if (url) URL.revokeObjectURL(url);
    setPhotos({});
    setPreviews({});
    setDescriptors([]);
    setCuadrillaId("");
    setNombres("");
    setApellidos("");
    setFechaNacimiento("");
    setCui("");
    setShot("dpiFront");
    setCategory("TEMPORAL");
    setDocumentType("DPI");
  }

  async function saveNew() {
    const temporal = category === "TEMPORAL";
    const required: PhotoSlot[] = temporal
      ? ["face"]
      : documentType === "DPI"
        ? ["dpiFront", "dpiBack"]
        : ["partida"];
    if (category === "TEMPORAL" && !cuadrillaId) {
      setNotice("La cuadrilla es obligatoria para un temporal");
      return;
    }
    if (required.some((slot) => !photos[slot])) {
      setNotice(temporal ? "Tome la foto de la persona." : "Faltan fotos");
      return;
    }
    const complete = Boolean(nombres.trim() && apellidos.trim() && fechaNacimiento && cui.trim());
    if (!complete) {
      setSaving(true);
      try {
        await queueEnrollment({
          chosenCategory: category,
          cuadrillaId: cuadrillaId || null,
          documentType,
          nombres,
          apellidos,
          fechaNacimiento,
          cui,
          descriptors,
          detectorScore: null,
          descriptionScore: null,
          photos,
        });
        resetNew();
        setNotice("Guardado en el teléfono. Faltan datos: quedará pendiente.");
      } catch (err) {
        setNotice(err instanceof Error ? err.message : "No se pudo guardar en el teléfono");
      } finally {
        setSaving(false);
      }
      return;
    }
    const key = cuiMatchKey(cui);
    const existing = (workers ?? []).find((person) => person.cui === key);
    if (existing) {
      const known = await offlineDb.faceDescriptors.where("workerId").equals(existing.id).count();
      router.push((known > 0 ? `/cosecha/entrega?persona=${existing.id}` : `/cosecha/entrega?persona=${existing.id}&burst=1`) as never);
      setSaving(false);
      return;
    }
    setSaving(true);
    try {
      const clientId = await queueEnrollment({
        chosenCategory: category,
        cuadrillaId: cuadrillaId || null,
        documentType,
        nombres,
        apellidos,
        fechaNacimiento,
        cui,
        descriptors,
        detectorScore: null,
        descriptionScore: null,
        photos,
      });
      router.push(`/cosecha/entrega?enroll=${clientId}&burst=1` as never);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "No se pudo guardar en el teléfono");
    } finally {
      setSaving(false);
    }
  }

  function saveExisting() {
    if (!existingId) {
      setNotice("Elija la persona");
      return;
    }
    router.push(`/cosecha/entrega?persona=${existingId}&burst=1` as never);
  }

  async function pickByCui() {
    const key = cuiMatchKey(cui);
    const found = (workers ?? []).find((person) => person.cui === key);
    if (!found) {
      setNotice("Ese CUI no está en el teléfono");
      return;
    }
    setExistingId(found.id);
    setNotice(null);
  }

  const filtered = (workers ?? []).filter((person) => {
    const q = nameQuery.trim().toLowerCase();
    if (!q) return false;
    return person.fullName.toLowerCase().includes(q) || person.cui.toLowerCase().includes(q);
  }).slice(0, 8);

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-4">
      <HarvestNav role={role} />
      <h1 className="text-2xl font-semibold text-finca-900">Registrar persona</h1>
      {fromEntrega && category !== "TEMPORAL" && (
        <p className="text-sm text-finca-500">El rostro se toma en la báscula, al volver a Entrega.</p>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={() => setMode("nuevo")} className={`rounded-full px-3 py-1.5 text-sm ${mode === "nuevo" ? "bg-earth-600 text-white" : "bg-finca-100"}`}>Nueva persona</button>
        <button type="button" onClick={() => setMode("existente")} className={`rounded-full px-3 py-1.5 text-sm ${mode === "existente" ? "bg-earth-600 text-white" : "bg-finca-100"}`}>Rostro existente</button>
      </div>
      <OutboxNotice tables={["enrollments", "face_enrollments"]} />
      {mode === "nuevo" && category === "TEMPORAL" && (
        <>
          <p className="text-base font-medium text-finca-800">Foto de la persona</p>
          <LiveCamera facingMode="environment" videoRef={videoRef} />
          <label className={`flex min-h-[60px] items-center justify-center rounded-lg bg-finca-900 px-4 py-3 text-base font-semibold text-white ${busy ? "opacity-40" : ""}`}>
            {busy ? "Guardando…" : "Tomar foto de la persona"}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              disabled={busy}
              className="sr-only"
              onChange={(event) => void takePhotoFile(event.target.files?.[0])}
            />
          </label>
          <button type="button" disabled={busy} onClick={() => void takePhoto()} className="min-h-[60px] rounded-lg bg-finca-100 px-4 py-3 text-base font-medium text-finca-800 disabled:opacity-40">
            Usar la imagen de la cámara
          </button>
          {previews.face && (
            <img src={previews.face} alt="Foto guardada de la persona" className="h-48 w-full rounded-xl object-cover" />
          )}
        </>
      )}
      {mode === "nuevo" && category !== "TEMPORAL" && (
        <>
          <LiveCamera facingMode="environment" videoRef={videoRef} />
          <div className="flex flex-wrap gap-2">
            {SHOTS.filter((item) => (documentType === "DPI" ? item.id !== "partida" : item.id === "partida")).map((item) => (
              <button key={item.id} type="button" onClick={() => setShot(item.id)} className={`rounded-full px-3 py-1.5 text-sm ${shot === item.id ? "bg-finca-900 text-white" : "bg-finca-100"}`}>
                {item.label}{previews[item.slot] ? " ✓" : ""}
              </button>
            ))}
          </div>
          <button type="button" disabled={busy} onClick={() => void takePhoto()} className="min-h-[60px] rounded-lg bg-finca-800 px-4 py-3 text-base font-medium text-white disabled:opacity-40">
            {busy ? "Tomando…" : "Usar esta foto"}
          </button>
          {shot && previews[SHOTS.find((item) => item.id === shot)?.slot ?? "dpiFront"] && (
            <img src={previews[SHOTS.find((item) => item.id === shot)?.slot ?? "dpiFront"]} alt="" className="h-48 w-full rounded-xl object-cover" />
          )}
        </>
      )}
      {mode === "nuevo" ? (
        <>
          <label className="text-sm font-medium text-finca-700">
            Categoría
            <select value={category} onChange={(event) => setCategory(event.target.value as WorkerCategoryValue)} className="mt-1 w-full rounded-lg border border-finca-200 bg-white px-3 py-3 text-base">
              {WORKER_CATEGORIES.map((value) => (
                <option key={value} value={value}>{categoryLabel(value)}</option>
              ))}
            </select>
          </label>
          <div>
            <p className="text-sm font-medium text-finca-700">
              Cuadrilla{category === "TEMPORAL" ? " (obligatoria)" : ""}
            </p>
            {openCrews.length === 0 ? (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-3 text-sm text-amber-900">
                No hay cuadrillas en este teléfono. Abra Cuadrillas, créela, y vuelva aquí.
              </p>
            ) : (
              <div className="mt-2 flex flex-col gap-2">
                {openCrews.map((crew) => (
                  <button
                    key={crew.id}
                    type="button"
                    onClick={() => setCuadrillaId(crew.id)}
                    className={`min-h-[60px] rounded-xl px-4 text-left text-base font-semibold ${
                      cuadrillaId === crew.id ? "bg-finca-900 text-white" : "border border-finca-200 bg-white text-finca-900"
                    }`}
                  >
                    {crew.name}
                    <span className={`mt-0.5 block text-sm font-normal ${cuadrillaId === crew.id ? "text-finca-100" : "text-finca-500"}`}>
                      {cuadrillaLabel(crew)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {category !== "TEMPORAL" && (
            <label className="text-sm font-medium text-finca-700">
              Documento
              <select value={documentType} onChange={(event) => setDocumentType(event.target.value as typeof documentType)} className="mt-1 w-full rounded-lg border border-finca-200 bg-white px-3 py-3 text-base">
                <option value="DPI">DPI frente y reverso</option>
                <option value="BIRTH_CERTIFICATE">Partida de nacimiento</option>
              </select>
            </label>
          )}
          <label className="text-sm font-medium text-finca-700">Nombres<input value={nombres} onChange={(event) => setNombres(event.target.value)} className="mt-1 w-full rounded-lg border border-finca-200 px-3 py-3 text-base" /></label>
          <label className="text-sm font-medium text-finca-700">Apellidos<input value={apellidos} onChange={(event) => setApellidos(event.target.value)} className="mt-1 w-full rounded-lg border border-finca-200 px-3 py-3 text-base" /></label>
          <label className="text-sm font-medium text-finca-700">Fecha de nacimiento<input type="date" value={fechaNacimiento} onChange={(event) => setFechaNacimiento(event.target.value)} className="mt-1 w-full rounded-lg border border-finca-200 px-3 py-3 text-base" /></label>
          <label className="text-sm font-medium text-finca-700">CUI<input value={cui} onChange={(event) => setCui(event.target.value)} className="mt-1 w-full rounded-lg border border-finca-200 px-3 py-3 text-base" /></label>
          {notice && <p className="text-sm text-finca-700">{notice}</p>}
          <button type="button" disabled={saving} onClick={() => void saveNew()} className="rounded-xl bg-finca-900 px-4 py-4 text-base font-semibold text-white disabled:opacity-40">
            Guardar y siguiente
          </button>
        </>
      ) : (
        <>
          <label className="text-sm font-medium text-finca-700">
            Buscar por nombre
            <input value={nameQuery} onChange={(event) => setNameQuery(event.target.value)} className="mt-1 w-full rounded-lg border border-finca-200 px-3 py-3 text-base" />
          </label>
          <ul className="divide-y divide-finca-100 rounded-lg border border-finca-200 bg-white">
            {filtered.map((person) => (
              <li key={person.id}>
                <button type="button" onClick={() => setExistingId(person.id)} className={`w-full px-3 py-2 text-left text-sm ${existingId === person.id ? "bg-earth-50" : ""}`}>
                  {person.fullName}
                  <span className="block text-finca-500">{(crews ?? []).find((crew) => crew.id === person.cuadrillaId)?.name || "Sin cuadrilla"}</span>
                </button>
              </li>
            ))}
          </ul>
          {canTypeCui(role) && (
            <div className="flex gap-2">
              <input value={cui} onChange={(event) => setCui(event.target.value)} placeholder="CUI exacto" className="min-w-0 flex-1 rounded-lg border border-finca-200 px-3 py-3 text-base" />
              <button type="button" onClick={() => void pickByCui()} className="rounded-lg bg-finca-100 px-3 text-sm font-medium">Buscar</button>
            </div>
          )}
          {notice && <p className="text-sm text-finca-700">{notice}</p>}
          <button type="button" onClick={saveExisting} className="min-h-[60px] rounded-xl bg-finca-900 px-4 py-4 text-base font-semibold text-white">
            Tomar rostro en la báscula
          </button>
        </>
      )}
      {canLinkPending && <PendingLinks />}
    </div>
  );
}

function PendingLinks() {
  const [rows, setRows] = useState<{ clientId: string; nombres: string | null; apellidos: string | null; cui: string | null; cuiAsPrinted: string | null }[]>([]);
  const [cui, setCui] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/cosecha/pendientes")
      .then((res) => (res.ok ? res.json() : []))
      .then(setRows)
      .catch(() => setRows([]));
  }, []);

  if (rows.length === 0) return null;

  async function link(clientId: string) {
    const res = await fetch("/api/cosecha/pendientes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId, cui }),
    });
    const body = await res.json().catch(() => ({}));
    setMessage(res.ok ? "Vinculado" : (body.error ?? "No se pudo vincular"));
    if (res.ok) setRows((current) => current.filter((row) => row.clientId !== clientId));
  }

  return (
    <section className="rounded-xl border border-finca-200 bg-white p-3">
      <h2 className="text-sm font-semibold text-finca-900">Pendientes de completar</h2>
      <p className="mt-1 text-xs text-finca-500">
        Cree la persona en el formulario que sigue en{" "}
        <Link href={"/trabajadores/nuevo" as never} className="underline">/trabajadores/nuevo</Link>
        {" "}y vincule el CUI. El rostro se copia al guardar el vínculo.
      </p>
      <input value={cui} onChange={(event) => setCui(event.target.value)} placeholder="CUI del trabajador ya creado" className="mt-2 w-full rounded-lg border border-finca-200 px-3 py-2 text-sm" />
      <ul className="mt-2 space-y-2">
        {rows.map((row) => (
          <li key={row.clientId} className="flex items-center justify-between gap-2 text-sm">
            <span>{[row.nombres, row.apellidos].filter(Boolean).join(" ") || "Sin nombre"} · {row.cuiAsPrinted || row.cui || "sin CUI"}</span>
            <button type="button" onClick={() => void link(row.clientId)} className="shrink-0 text-earth-700 underline">Vincular</button>
          </li>
        ))}
      </ul>
      {message && <p className="mt-2 text-sm text-finca-700">{message}</p>}
    </section>
  );
}
