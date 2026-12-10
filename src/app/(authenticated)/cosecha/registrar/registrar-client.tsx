"use client";

import { useEffect, useRef, useState } from "react";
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
import { DOCUMENT_READ_ROLE_NAMES } from "@/lib/auth/roles";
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
  const [docPath, setDocPath] = useState<"unset" | "dpi" | "partida" | "manual">("unset");
  const [identityAccepted, setIdentityAccepted] = useState(false);
  const [readingDoc, setReadingDoc] = useState(false);
  const [lowConfidence, setLowConfidence] = useState<string[]>([]);
  const docFileRef = useRef<HTMLInputElement>(null);
  const DOCUMENT_READ_ENABLED = true;
  const canReadDocument =
    DOCUMENT_READ_ENABLED && (DOCUMENT_READ_ROLE_NAMES as readonly string[]).includes(role);
  const [existingId, setExistingId] = useState<string | null>(null);
  const [nameQuery, setNameQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [faceCameraOpen, setFaceCameraOpen] = useState(false);

  const workers = useLiveQuery(() => offlineDb.workers.orderBy("fullName").toArray(), []);
  const crews = useLiveQuery(() => offlineDb.cuadrillas.orderBy("name").toArray(), []);
  const today = guatemalaTodayISO();
  const openCrews = (crews ?? []).filter((crew) => !crew.endDate || crew.endDate >= today);
  const chosenCrewId =
    (cuadrillaId && openCrews.some((crew) => crew.id === cuadrillaId) ? cuadrillaId : "") ||
    (category === "TEMPORAL" && openCrews.length === 1 ? openCrews[0].id : "");

  useEffect(() => {
    if (category === "TEMPORAL" && chosenCrewId && chosenCrewId !== cuadrillaId) {
      setCuadrillaId(chosenCrewId);
    }
  }, [category, chosenCrewId, cuadrillaId]);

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

  async function shrinkJpeg(blob: Blob): Promise<Blob> {
    const url = URL.createObjectURL(blob);
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("No se pudo leer la foto"));
        img.src = url;
      });
      const scale = Math.min(1, 2000 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return blob;
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const shrunk = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
      return shrunk ?? blob;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function readDocument(file: Blob, kind: "dpi" | "partida") {
    setReadingDoc(true);
    setNotice(null);
    setIdentityAccepted(false);
    try {
      const jpeg = await shrinkJpeg(file);
      await keepPhoto(kind === "dpi" ? "dpiFront" : "partida", jpeg);
      if (!navigator.onLine) {
        setNotice("Sin señal. Escriba los datos.");
        return;
      }
      const imageBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? "").split(",")[1] ?? "");
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(jpeg);
      });
      const res = await fetch("/api/cosecha/leer-documento", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64, kind: kind === "dpi" ? "DPI" : "PARTIDA" }),
      });
      const data = (await res.json().catch(() => null)) as {
        nombres?: string | null;
        apellidos?: string | null;
        cui?: string | null;
        birthDate?: string | null;
        lowConfidence?: string[];
        read?: boolean;
      } | null;
      if (!res.ok || !data?.read) {
        setLowConfidence([]);
        setNotice("No se pudo leer. Escríbalos.");
        return;
      }
      if (data.nombres) setNombres(data.nombres);
      if (data.apellidos) setApellidos(data.apellidos);
      if (data.cui) setCui(data.cui);
      if (data.birthDate) setFechaNacimiento(data.birthDate);
      setLowConfidence(data.lowConfidence ?? []);
      const missed = [!data.nombres && "los nombres", !data.apellidos && "los apellidos", !data.cui && "el CUI"].filter(Boolean);
      setNotice(
        missed.length
          ? `No se leyó ${missed.join(", ")}. Corrija antes de confirmar.`
          : data.lowConfidence?.length
            ? "Revise los datos marcados."
            : null,
      );
    } catch {
      setNotice("No se pudo leer. Escríbalos.");
    } finally {
      setReadingDoc(false);
    }
  }

  function acceptIdentity() {
    const missing: string[] = [];
    if (!nombres.trim()) missing.push("los nombres");
    if (!apellidos.trim()) missing.push("los apellidos");
    if (!cui.trim()) missing.push("el CUI");
    if (missing.length) {
      setNotice(`Falta ${missing.join(", ")}.`);
      return;
    }
    setIdentityAccepted(true);
    setNotice(null);
  }

  function missingFields(): string[] {
    const missing: string[] = [];
    if (category === "TEMPORAL" && canReadDocument && !identityAccepted) missing.push("la confirmación de los datos");
    if (category === "TEMPORAL" && !chosenCrewId) missing.push("la cuadrilla");
    if (category !== "TEMPORAL") {
      const required: PhotoSlot[] = documentType === "DPI" ? ["dpiFront", "dpiBack"] : ["partida"];
      if (required.some((slot) => !photos[slot])) missing.push("las fotos del documento");
    }
    if (!nombres.trim()) missing.push("los nombres");
    if (!apellidos.trim()) missing.push("los apellidos");
    if (category !== "TEMPORAL" && !fechaNacimiento) missing.push("la fecha de nacimiento");
    if (!cui.trim()) missing.push("el CUI");
    return missing;
  }

  function goToEntrega(url: string) {
    window.location.assign(url);
  }

  async function saveNew() {
    const missing = missingFields();
    if (missing.length > 0) {
      setNotice(`Falta ${missing.join(", ")}.`);
      return;
    }
    const key = cuiMatchKey(cui);
    const existing = (workers ?? []).find((person) => person.cui === key);
    if (existing) {
      const known = await offlineDb.faceDescriptors.where("workerId").equals(existing.id).count();
      goToEntrega(known > 0 ? `/cosecha/entrega?persona=${existing.id}` : `/cosecha/entrega?persona=${existing.id}&burst=1`);
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const clientId = await queueEnrollment({
        chosenCategory: category,
        cuadrillaId: chosenCrewId || null,
        documentType: category !== "TEMPORAL" ? documentType : docPath === "partida" ? "BIRTH_CERTIFICATE" : "DPI",
        nombres,
        apellidos,
        fechaNacimiento,
        cui,
        descriptors,
        detectorScore: null,
        descriptionScore: null,
        photos,
      });
      if (category === "TEMPORAL") {
        goToEntrega(`/cosecha/entrega?persona=${encodeURIComponent(`local:${clientId}`)}`);
      } else {
        goToEntrega(`/cosecha/entrega?enroll=${clientId}&burst=1`);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "No se pudo guardar en el teléfono");
      setSaving(false);
    }
  }

  function saveExisting() {
    if (!existingId) {
      setNotice("Elija la persona");
      return;
    }
    goToEntrega(`/cosecha/entrega?persona=${existingId}&burst=1`);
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
    <div className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-4 pb-28">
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
      {mode === "nuevo" && category === "TEMPORAL" && (!canReadDocument || identityAccepted) && (
        <>
          <p className="text-base font-medium text-finca-800">Foto de la persona (opcional)</p>
          <p className="text-sm text-finca-600">Puede guardar y seguir sin tomarla.</p>
          {faceCameraOpen ? (
            <>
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
            </>
          ) : (
            <button type="button" onClick={() => setFaceCameraOpen(true)} className="min-h-[60px] rounded-lg border border-finca-200 bg-white px-4 py-3 text-base font-medium text-finca-800">
              {previews.face ? "Tomar otra foto" : "Tomar foto de la persona"}
            </button>
          )}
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
                      chosenCrewId === crew.id ? "bg-finca-900 text-white" : "border border-finca-200 bg-white text-finca-900"
                    }`}
                  >
                    {crew.name}
                    <span className={`mt-0.5 block text-sm font-normal ${chosenCrewId === crew.id ? "text-finca-100" : "text-finca-500"}`}>
                      {cuadrillaLabel(crew)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {category === "TEMPORAL" && canReadDocument && docPath === "unset" && (
            <div className="flex flex-col gap-2">
              <p className="text-base font-medium text-finca-800">¿Tiene el documento a la mano?</p>
              <button type="button" onClick={() => { setDocPath("dpi"); setDocumentType("DPI"); }} className="min-h-[60px] rounded-xl bg-finca-900 text-base font-semibold text-white">Tiene DPI</button>
              <button type="button" onClick={() => { setDocPath("partida"); setDocumentType("BIRTH_CERTIFICATE"); }} className="min-h-[60px] rounded-xl bg-finca-900 text-base font-semibold text-white">Tiene partida</button>
              <button type="button" onClick={() => setDocPath("manual")} className="min-h-[60px] rounded-xl border border-finca-200 bg-white text-base font-semibold text-finca-900">Escribir a mano</button>
            </div>
          )}
          {category === "TEMPORAL" && canReadDocument && (docPath === "dpi" || docPath === "partida") && !(docPath === "dpi" ? photos.dpiFront : photos.partida) && (
            <>
              <p className="text-base text-finca-800">
                {docPath === "dpi"
                  ? "La cara del DPI donde se leen los nombres y el número. Las cuatro esquinas, sin brillo."
                  : "La hoja donde se leen los nombres y el número."}
              </p>
              <button type="button" disabled={readingDoc} onClick={() => setDocPath("manual")} className="min-h-[60px] rounded-xl border border-finca-200 bg-white text-base font-semibold text-finca-900 disabled:opacity-40">
                Escribir a mano
              </button>
              <label className={`flex min-h-[60px] items-center justify-center rounded-lg bg-finca-900 px-4 text-base font-semibold text-white ${readingDoc ? "opacity-40" : ""}`}>
                {readingDoc ? "Leyendo…" : "Tomar foto del documento"}
                <input
                  ref={docFileRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={readingDoc}
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file && (docPath === "dpi" || docPath === "partida")) void readDocument(file, docPath);
                  }}
                />
              </label>
            </>
          )}
          {readingDoc && <p className="text-base font-medium text-finca-800">Leyendo el documento…</p>}
          {category === "TEMPORAL" && canReadDocument && (docPath === "manual" || ((photos.dpiFront || photos.partida) && !readingDoc)) && (
            <div className="flex flex-col gap-3">
              {(docPath === "dpi" ? previews.dpiFront : previews.partida) && (
                <img src={docPath === "dpi" ? previews.dpiFront : previews.partida} alt="Documento" className="h-40 w-full rounded-xl object-contain bg-finca-50" />
              )}
              <p className="text-base text-finca-800">Corrija si algo está mal. Luego confirme.</p>
              <label className="text-sm font-medium text-finca-700">
                Nombres
                <input value={nombres} onChange={(event) => setNombres(event.target.value)} className="mt-1 w-full rounded-lg border border-finca-200 bg-white px-3 py-3 text-base" />
                {lowConfidence.includes("nombres") && <span className="mt-1 block text-sm text-amber-800">Revise este dato.</span>}
              </label>
              <label className="text-sm font-medium text-finca-700">
                Apellidos
                <input value={apellidos} onChange={(event) => setApellidos(event.target.value)} className="mt-1 w-full rounded-lg border border-finca-200 bg-white px-3 py-3 text-base" />
                {lowConfidence.includes("apellidos") && <span className="mt-1 block text-sm text-amber-800">Revise este dato.</span>}
              </label>
              <label className="text-sm font-medium text-finca-700">
                CUI
                <input value={cui} onChange={(event) => setCui(event.target.value)} className="mt-1 w-full rounded-lg border border-finca-200 bg-white px-3 py-3 text-base" />
                {lowConfidence.includes("cui") && <span className="mt-1 block text-sm text-amber-800">Revise este dato.</span>}
              </label>
              <button type="button" onClick={acceptIdentity} className="min-h-[60px] rounded-xl bg-emerald-700 px-4 text-base font-semibold text-white">
                ¿Estos datos están correctos?
              </button>
            </div>
          )}
          {category !== "TEMPORAL" && (
            <label className="text-sm font-medium text-finca-700">
              Documento
              <select value={documentType} onChange={(event) => setDocumentType(event.target.value as typeof documentType)} className="mt-1 w-full rounded-lg border border-finca-200 bg-white px-3 py-3 text-base">
                <option value="DPI">DPI frente y reverso</option>
                <option value="BIRTH_CERTIFICATE">Partida de nacimiento</option>
              </select>
            </label>
          )}
          {!(category === "TEMPORAL" && canReadDocument) && (
            <>
              <label className="text-sm font-medium text-finca-700">Nombres<input value={nombres} onChange={(event) => setNombres(event.target.value)} className="mt-1 w-full rounded-lg border border-finca-200 px-3 py-3 text-base" /></label>
              <label className="text-sm font-medium text-finca-700">Apellidos<input value={apellidos} onChange={(event) => setApellidos(event.target.value)} className="mt-1 w-full rounded-lg border border-finca-200 px-3 py-3 text-base" /></label>
              <label className="text-sm font-medium text-finca-700">CUI<input value={cui} onChange={(event) => setCui(event.target.value)} className="mt-1 w-full rounded-lg border border-finca-200 px-3 py-3 text-base" /></label>
            </>
          )}
          {(category !== "TEMPORAL" || !canReadDocument || identityAccepted) && (
            <label className="text-sm font-medium text-finca-700">
              Fecha de nacimiento{category === "TEMPORAL" ? " (opcional)" : ""}
              {category === "TEMPORAL" && (
                <span className="mt-1 block text-sm font-normal text-finca-600">Puede guardar y seguir sin escribirla.</span>
              )}
              <input type="date" value={fechaNacimiento} onChange={(event) => setFechaNacimiento(event.target.value)} className="mt-1 min-h-[60px] w-full rounded-lg border border-finca-200 bg-white px-3 py-3 text-base text-finca-900" />
              {lowConfidence.includes("birthDate") && <span className="mt-1 block text-sm text-amber-800">Revise este dato.</span>}
            </label>
          )}
          {notice && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-3 text-base text-red-800">{notice}</p>}
          {(category !== "TEMPORAL" || !canReadDocument || identityAccepted) && (
            <button type="button" disabled={saving} onClick={() => void saveNew()} className="min-h-[60px] rounded-xl bg-finca-900 px-4 py-4 text-base font-semibold text-white disabled:opacity-40">
              {saving ? "Guardando…" : "Guardar y siguiente"}
            </button>
          )}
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
