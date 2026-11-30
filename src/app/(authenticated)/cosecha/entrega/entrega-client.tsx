"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { HarvestNav, canTypeCui } from "@/components/harvest/harvest-nav";
import { LiveCamera } from "@/components/harvest/live-camera";
import { OutboxNotice } from "@/components/harvest/outbox-notice";
import { burstCue, burstReady, frontalIndex, shouldKeepBurstFrame, type BurstSample } from "@/lib/harvest/burst";
import {
  FACE_MATCH_AUTO_LOCK_SIMILARITY,
  FACE_MATCH_MIN_SIMILARITY_DEFAULT,
  FACE_MATCH_NEAR_MISS_SIMILARITY,
  MADUREZ_VALUES,
  UNKNOWN_FACE_MS,
} from "@/lib/harvest/constants";
import { bestSimilarity, decideMatch, type MatchFrame } from "@/lib/harvest/face-match";
import { frameHint, hintCopy } from "@/lib/harvest/face-quality";
import { logMatch } from "@/lib/harvest/match-log";
import { readFaceSample, stillFromVideo } from "@/lib/face/engine";
import { cuiMatchKey } from "@/lib/harvest/cui";
import {
  attachBurstToEnrollment,
  dropOutboxClient,
  queueFaceEnrollment,
  queuePersonPhone,
  queueWeighing,
} from "@/lib/harvest/queue";
import { receiptPng } from "@/lib/harvest/receipt-image";
import { guatemalaWhatsAppNumber, harvestPrice, previewPay, receiptText } from "@/lib/harvest/ticket";
import { guatemalaTodayISO } from "@/lib/harvest/dates";
import { round2 } from "@/lib/harvest/weight";
import { categoryLabel } from "@/lib/workers/category-label";
import { offlineDb, type LocalTicket } from "@/lib/offline/db";
import { flushOutbox, refreshReferenceData } from "@/lib/offline/sync-engine";

type Stage = "camera" | "unknown" | "confirm" | "locked" | "burst" | "receipt";

type PersonView = {
  id: string;
  name: string;
  cui: string;
  cuadrilla: string;
  photoUrl: string | null;
  phone: string;
};

type KeptFrame = BurstSample & { still: Blob };

export function EntregaClient({
  role,
  startBurst = false,
  personaId = null,
  enrollClientId = null,
}: {
  role: string;
  startBurst?: boolean;
  personaId?: string | null;
  enrollClientId?: string | null;
}) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [stage, setStage] = useState<Stage>("camera");
  const [hint, setHint] = useState<string | null>(null);
  const [unknownUrl, setUnknownUrl] = useState<string | null>(null);
  const [near, setNear] = useState<PersonView | null>(null);
  const [person, setPerson] = useState<PersonView | null>(null);
  const [scores, setScores] = useState<number[]>([]);
  const [probe, setProbe] = useState<number[] | null>(null);
  const [loteId, setLoteId] = useState("");
  const [loteQuery, _setLoteQuery] = useState("");
  const [libras, setLibras] = useState("");
  const [madurez, setMadurez] = useState<(typeof MADUREZ_VALUES)[number] | "">("");
  const [sacos, setSacos] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ticket, setTicket] = useState<LocalTicket | null>(null);
  const [phoneDraft, setPhoneDraft] = useState("");
  const [askNext, setAskNext] = useState(false);
  const [menu, setMenu] = useState(false);
  const [burstText, setBurstText] = useState("Mire al teléfono");
  const [burstCount, setBurstCount] = useState(0);
  const [enrollId, setEnrollId] = useState<string | null>(enrollClientId);
  const [burstPersona, setBurstPersona] = useState<string | null>(personaId);
  const started = useRef(false);
  const pendingProbe = useRef<{ clientId: string; workerId: string; descriptor: number[] } | null>(null);
  const unknownSince = useRef<number | null>(null);

  const lotes = useLiveQuery(() => offlineDb.lotes.filter((lote) => lote.isActive).toArray(), []);
  const crews = useLiveQuery(() => offlineDb.cuadrillas.toArray(), []);
  const activities = useLiveQuery(() => offlineDb.activities.toArray(), []);
  const period = useLiveQuery(() => offlineDb.payPeriods.toCollection().first(), []);
  const recent = useLiveQuery(() => offlineDb.harvestMeta.get("recent-lotes"), []);
  const today = guatemalaTodayISO();
  const ticketRows = useLiveQuery(() => offlineDb.tickets.where("day").equals(guatemalaTodayISO()).toArray(), []);
  const tickets = [...(ticketRows ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const holds = useLiveQuery(() => offlineDb.outbox.filter((row) => row.table === "weighings" && Boolean(row.lastError)).toArray(), []);

  useEffect(() => {
    if (started.current) return;
    if (!startBurst && !personaId) return;
    started.current = true;
    router.replace("/cosecha/entrega");
    if (startBurst) {
      setEnrollId(enrollClientId);
      setBurstPersona(personaId);
      setStage("burst");
      return;
    }
    if (personaId) void lockKnown(personaId);
    // The handoff runs once from the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (stage !== "camera") return;
    let stopped = false;
    const streak: MatchFrame[] = [];
    unknownSince.current = null;
    const tick = async () => {
      if (stopped) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2) {
        if (!stopped) window.setTimeout(tick, 250);
        return;
      }
      try {
        const sample = await readFaceSample(video);
        const quality = frameHint(sample);
        if (quality !== "ok" || !sample.descriptor) {
          unknownSince.current = null;
          streak.length = 0;
          setHint(hintCopy(quality));
          if (!stopped) window.setTimeout(tick, 250);
          return;
        }
        setHint(null);
        const refs = await offlineDb.faceDescriptors.toArray();
        const meta = await offlineDb.harvestMeta.get("config");
        const floor = meta?.faceMatchMinSimilarity ?? FACE_MATCH_MIN_SIMILARITY_DEFAULT;
        const best = bestSimilarity(sample.descriptor, refs);
        streak.push({
          workerId: best && best.similarity >= floor ? best.workerId : null,
          similarity: best?.similarity ?? null,
        });
        if (streak.length > 3) streak.shift();
        const decision = decideMatch(streak, floor, FACE_MATCH_AUTO_LOCK_SIMILARITY);
        if (decision.kind === "lock" || decision.kind === "confirm") {
          unknownSince.current = null;
          setScores(decision.scores);
          setProbe(sample.descriptor);
          if (decision.kind === "lock") {
            await logMatch({ workerId: decision.workerId, scores: decision.scores, decision: "auto_locked" });
            await present(decision.workerId);
            setStage("locked");
          } else {
            await present(decision.workerId);
            setStage("confirm");
          }
          return;
        }
        const close = best && best.similarity >= FACE_MATCH_NEAR_MISS_SIMILARITY && best.similarity < floor;
        if (!close) setNear(null);
        else setNear(await viewOf(best.workerId));
        const now = performance.now();
        if (unknownSince.current == null) unknownSince.current = now;
        if (now - unknownSince.current >= UNKNOWN_FACE_MS) {
          const still = await stillFromVideo(video);
          setUnknownUrl(URL.createObjectURL(still));
          setStage("unknown");
          return;
        }
      } catch {
        // The next frame tries again.
      }
      if (!stopped) window.setTimeout(tick, 250);
    };
    void tick();
    return () => {
      stopped = true;
    };
  }, [stage]);

  useEffect(() => {
    if (stage !== "burst") return;
    let stopped = false;
    const kept: KeptFrame[] = [];
    const startedAt = performance.now();
    const tick = async () => {
      if (stopped) return;
      const elapsed = performance.now() - startedAt;
      setBurstText(burstCue(elapsed));
      setBurstCount(kept.length);
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        const sample = await readFaceSample(video);
        const quality = frameHint(sample);
        setHint(quality === "ok" ? null : hintCopy(quality));
        if (quality === "ok" && sample.descriptor) {
          const next = { descriptor: sample.descriptor, yaw: sample.yaw };
          if (shouldKeepBurstFrame(kept, next)) {
            const still = await stillFromVideo(video);
            kept.push({ ...next, still });
            setBurstCount(kept.length);
          }
        }
      }
      if (burstReady(kept.length, elapsed)) {
        const index = frontalIndex(kept.map((frame) => frame.yaw));
        const best = kept[index];
        if (best) {
          try {
            await finishBurst(kept.map((frame) => frame.descriptor), best.still);
          } catch (err) {
            setNotice(err instanceof Error ? err.message : "No se pudo guardar el rostro");
            setStage("camera");
          }
        }
        return;
      }
      if (!stopped) window.setTimeout(tick, 280);
    };
    void tick();
    return () => {
      stopped = true;
    };
    // finishBurst closes over the ids captured when the burst opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  async function viewOf(workerId: string): Promise<PersonView> {
    const worker = await offlineDb.workers.get(workerId);
    const photo = await offlineDb.workerPhotos.get(workerId);
    const crew = (crews ?? []).find((row) => row.id === worker?.cuadrillaId)?.name || "Sin cuadrilla";
    return {
      id: workerId,
      name: worker?.fullName || "Persona",
      cui: worker?.cui || "",
      cuadrilla: worker ? `${crew} · ${categoryLabel(worker.category)}` : crew,
      photoUrl: photo?.blob ? URL.createObjectURL(photo.blob) : null,
      phone: worker?.phone || "",
    };
  }

  async function present(workerId: string) {
    setHint(null);
    setPerson(await viewOf(workerId));
    setNotice(null);
  }

  async function lockKnown(workerId: string) {
    await present(workerId);
    setStage("locked");
  }

  async function finishBurst(descriptors: number[][], face: Blob) {
    let workerId = burstPersona;
    if (enrollId) {
      await attachBurstToEnrollment(enrollId, descriptors, face);
      const flushed = navigator.onLine ? await flushOutbox() : null;
      if (navigator.onLine) await refreshReferenceData();
      const link = flushed?.links.find((row) => row.clientId === enrollId);
      workerId = link?.workerId ?? `local:${enrollId}`;
    } else if (burstPersona) {
      await queueFaceEnrollment({ workerId: burstPersona, descriptors, photo: face });
      if (navigator.onLine) {
        await flushOutbox();
        await refreshReferenceData();
      }
      workerId = burstPersona;
    }
    if (!workerId) throw new Error("Falta la persona");
    const view = await viewOf(workerId);
    if (!view.photoUrl) view.photoUrl = URL.createObjectURL(face);
    setPerson(view);
    setProbe(descriptors[0] ?? null);
    setStage("locked");
  }

  async function identifyByCui() {
    const input = (document.getElementById("entrega-cui") as HTMLInputElement | null)?.value ?? "";
    const key = cuiMatchKey(input);
    if (!key) return;
    const people = await offlineDb.workers.toArray();
    const found = people.find((row) => row.cui === key);
    if (!found) {
      setNotice("No hay una persona con ese CUI en el teléfono");
      return;
    }
    await logMatch({ workerId: found.id, scores: [], decision: "confirmed" });
    await lockKnown(found.id);
  }

  async function acceptConfirm() {
    if (!person) return;
    await logMatch({ workerId: person.id, scores, decision: "confirmed" });
    setStage("locked");
  }

  async function rejectPerson() {
    if (person) await logMatch({ workerId: person.id, scores, decision: "rejected" });
    setPerson(null);
    setProbe(null);
    setScores([]);
    setStage("camera");
  }

  async function save() {
    if (!person) return;
    const librasN = round2(Number(libras.replace(",", ".")));
    if (!loteId || !madurez || !Number.isFinite(librasN) || librasN <= 0) {
      setNotice("Complete pante, libras y madurez");
      return;
    }
    setSaving(true);
    const date = guatemalaTodayISO();
    try {
      const clientId = await queueWeighing({
        workerId: person.id,
        loteId,
        libras: librasN,
        madurez,
        sacos,
        date,
      });
      if (probe && !person.id.startsWith("local:")) {
        pendingProbe.current = { clientId, workerId: person.id, descriptor: probe };
      }
      const price = harvestPrice(activities ?? []);
      const pay = price ? previewPay(librasN, price.schedule, price.defaultPrice, date) : null;
      const dayTickets = await offlineDb.tickets.where("day").equals(date).count();
      const photo = await offlineDb.workerPhotos.get(person.id);
      const loteName = (lotes ?? []).find((lote) => lote.id === loteId)?.name || "Pante";
      const row: LocalTicket = {
        clientId,
        number: dayTickets + 1,
        createdAt: new Date().toISOString(),
        day: date,
        workerId: person.id,
        workerName: person.name,
        cui: person.cui,
        photoBlob: photo?.blob ?? null,
        cuadrillaName: person.cuadrilla,
        loteId,
        loteName,
        madurez,
        sacos,
        libras: librasN,
        unitPrice: pay?.unitPrice ?? null,
        totalEarned: pay?.totalEarned ?? null,
        phone: person.phone || null,
        intakeCode: null,
        faceEnrollClientId: null,
        synced: false,
      };
      await offlineDb.tickets.put(row);
      const previous = recent?.recentLoteIds ?? [];
      await offlineDb.harvestMeta.put({
        key: "recent-lotes",
        recentLoteIds: [loteId, ...previous.filter((id) => id !== loteId)].slice(0, 5),
      });
      setTicket(row);
      setPhoneDraft(person.phone || "");
      setStage("receipt");
      setNotice(null);
      if (navigator.onLine) void flushOutbox();
    } catch {
      setNotice("No se pudo guardar en el teléfono");
    } finally {
      setSaving(false);
    }
  }

  async function rejectTicket() {
    if (!ticket) return;
    const still = await offlineDb.outbox
      .filter((row) => row.table === "weighings" && row.clientId === ticket.clientId)
      .first();
    if (!still) {
      setNotice("Ya está en el servidor. La oficina corrige el ingreso.");
      return;
    }
    await dropOutboxClient("weighings", ticket.clientId);
    pendingProbe.current = null;
    await logMatch({ workerId: ticket.workerId, scores, decision: "rejected" });
    setTicket(null);
    setPerson(null);
    setProbe(null);
    setStage("camera");
  }

  async function shareTicket(row: LocalTicket) {
    const number = guatemalaWhatsAppNumber(phoneDraft || row.phone || "");
    const text = receiptText({
      name: row.workerName,
      pante: row.loteName,
      madurez: row.madurez,
      sacos: row.sacos,
      libras: row.libras,
      pay: row.totalEarned,
      number: row.number,
    });
    const photoUrl = row.photoBlob ? URL.createObjectURL(row.photoBlob) : null;
    try {
      const png = await receiptPng({
        photoUrl,
        name: row.workerName,
        cui: row.cui,
        pante: row.loteName,
        madurez: row.madurez,
        sacos: row.sacos,
        libras: row.libras,
        pay: row.totalEarned,
        number: row.number,
        when: new Date(row.createdAt).toLocaleString("es-GT"),
        link: `${window.location.origin}/cosecha/recibo/${row.clientId}`,
      });
      const file = new File([png], `recibo-${row.number}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text });
        return;
      }
    } catch {
      // Fall through to the text message.
    } finally {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    }
    if (!number) {
      setNotice("Escriba el teléfono");
      return;
    }
    window.open(`https://wa.me/${number}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  async function savePhone(row: LocalTicket) {
    const number = guatemalaWhatsAppNumber(phoneDraft);
    if (!number) {
      setNotice("Escriba el teléfono");
      return;
    }
    await queuePersonPhone(row.workerId, number);
    await offlineDb.tickets.update(row.clientId, { phone: number });
    setTicket({ ...row, phone: number });
    setNotice(null);
    if (navigator.onLine) void flushOutbox();
  }

  async function clearForm() {
    const pending = pendingProbe.current;
    if (pending && ticket && pending.clientId === ticket.clientId) {
      await queueFaceEnrollment({
        workerId: pending.workerId,
        descriptors: [pending.descriptor],
        photo: null,
      });
      if (navigator.onLine) void flushOutbox();
    }
    pendingProbe.current = null;
    setLoteId("");
    setLibras("");
    setMadurez("");
    setSacos(0);
    setPerson(null);
    setProbe(null);
    setScores([]);
    setTicket(null);
    setAskNext(false);
    setStage("camera");
  }

  const outside = period && (today < period.startDate || today > period.endDate);
  const orderedLotes = [...(lotes ?? [])].sort((a, b) => {
    const rank = (id: string) => {
      const index = (recent?.recentLoteIds ?? []).indexOf(id);
      return index === -1 ? 99 : index;
    };
    return rank(a.id) - rank(b.id) || a.name.localeCompare(b.name, "es");
  });
  const visibleLotes = loteQuery.trim()
    ? orderedLotes.filter((lote) => lote.name.toLowerCase().includes(loteQuery.trim().toLowerCase()))
    : orderedLotes;
  const holdForTicket = ticket
    ? (holds ?? []).find((row) => row.clientId === ticket.clientId)?.lastError
    : null;

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-4 pb-28">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-finca-900">Entrega</h1>
        <button type="button" className="min-h-[60px] rounded-lg px-4 text-base font-medium text-finca-700" onClick={() => setMenu((open) => !open)}>
          Menú
        </button>
      </div>
      {menu && <HarvestNav role={role} />}
      {tickets.length > 0 && stage === "camera" && (
        <div className="flex gap-2 overflow-x-auto">
          <span className="shrink-0 self-center text-sm font-medium text-finca-500">Hoy</span>
          {tickets.slice(0, 8).map((row) => (
            <button
              key={row.clientId}
              type="button"
              className="min-h-[60px] shrink-0 rounded-full bg-finca-100 px-4 text-sm font-medium text-finca-800"
              onClick={() => {
                setTicket(row);
                setPhoneDraft(row.phone || "");
                setStage("receipt");
              }}
            >
              {row.workerName.split(" ")[0]} · {row.libras.toFixed(0)} lb
            </button>
          ))}
        </div>
      )}
      <OutboxNotice tables={["weighings", "enrollments"]} />
      {outside && stage !== "receipt" && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Hoy está fuera del período abierto en este teléfono. La entrega se guarda aquí y se envía cuando el período la cubra.
        </p>
      )}

      {(stage === "camera" || stage === "burst") && (
        <div className="relative">
          <LiveCamera facingMode="environment" videoRef={videoRef} />
          {stage === "burst" && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-56 w-40 rounded-full border-4 border-white" />
            </div>
          )}
        </div>
      )}
      {hint && stage !== "receipt" && <p className="text-center text-2xl font-semibold text-finca-900">{hint}</p>}
      {stage === "burst" && (
        <p className="text-center text-xl font-medium text-finca-800">
          {burstText}
          <span className="mt-1 block text-base text-finca-500">{burstCount} fotos</span>
        </p>
      )}

      {stage === "camera" && canTypeCui(role) && (
        <div className="flex gap-2">
          <input id="entrega-cui" placeholder="CUI exacto" className="min-h-[60px] min-w-0 flex-1 rounded-lg border border-finca-200 px-3 text-base" />
          <button type="button" onClick={() => void identifyByCui()} className="min-h-[60px] rounded-lg bg-finca-100 px-4 text-base font-medium text-finca-800">
            Buscar
          </button>
        </div>
      )}

      {stage === "unknown" && (
        <div className="flex flex-col gap-4">
          {unknownUrl && <img src={unknownUrl} alt="" className="h-64 w-full rounded-2xl object-cover" />}
          <p className="text-center text-2xl font-semibold text-finca-900">Esta persona no está en la base de datos.</p>
          {near && (
            <button type="button" className="min-h-[60px] rounded-xl border border-finca-200 bg-white text-lg font-medium" onClick={() => void lockKnown(near.id)}>
              ¿Es {near.name}?
            </button>
          )}
          <button type="button" className="min-h-[60px] rounded-xl bg-finca-900 text-lg font-semibold text-white" onClick={() => router.push("/cosecha/registrar?desde=entrega" as never)}>
            Registrar ahora
          </button>
          <button
            type="button"
            className="min-h-[60px] rounded-xl bg-finca-100 text-lg font-medium text-finca-800"
            onClick={() => {
              if (unknownUrl) URL.revokeObjectURL(unknownUrl);
              setUnknownUrl(null);
              setNear(null);
              setStage("camera");
            }}
          >
            Reintentar
          </button>
        </div>
      )}

      {person && (stage === "confirm" || stage === "locked") && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4">
          <p className="text-lg font-semibold text-emerald-800">Persona detectada.</p>
          <div className="mt-3 flex items-center gap-3">
            {person.photoUrl ? <img src={person.photoUrl} alt="" className="h-24 w-24 rounded-xl object-cover" /> : <div className="h-24 w-24 rounded-xl bg-finca-100" />}
            <div>
              <p className="text-xl font-semibold text-finca-900">{person.name}</p>
              <p className="text-base text-finca-600">{person.cuadrilla}</p>
            </div>
          </div>
          {stage === "confirm" ? (
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button type="button" className="min-h-[60px] rounded-xl bg-finca-900 text-lg font-semibold text-white" onClick={() => void acceptConfirm()}>Sí</button>
              <button type="button" className="min-h-[60px] rounded-xl bg-white text-lg font-medium text-finca-800" onClick={() => void rejectPerson()}>No</button>
            </div>
          ) : (
            <button type="button" className="mt-4 min-h-[60px] w-full rounded-xl bg-white text-base font-medium text-finca-800" onClick={() => void rejectPerson()}>
              Esta no es la persona
            </button>
          )}
        </div>
      )}

      {stage === "locked" && (
        <div className="flex flex-col gap-4">
          <label className="block text-base font-medium text-finca-800">
            Pante
            {/* Buscar stays out of the pante control. The native dropdown is the list. */}
            {/* {(lotes ?? []).length > 8 && (
              <input value={loteQuery} onChange={(event) => setLoteQuery(event.target.value)} placeholder="Buscar" className="mt-1 min-h-[60px] w-full rounded-lg border border-finca-200 px-3 text-base" />
            )} */}
            <select value={loteId} onChange={(event) => setLoteId(event.target.value)} className="mt-1 min-h-[60px] w-full rounded-lg border border-finca-200 bg-white px-3 text-base">
              <option value="">Elegir</option>
              {visibleLotes.map((lote) => (
                <option key={lote.id} value={lote.id}>{lote.name}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            {MADUREZ_VALUES.map((value) => (
              <button key={value} type="button" onClick={() => setMadurez(value)} className={`min-h-[60px] rounded-xl text-lg font-semibold ${madurez === value ? "bg-finca-900 text-white" : "bg-finca-100 text-finca-800"}`}>
                {value}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between rounded-xl border border-finca-200 bg-white px-3">
            <span className="text-base font-medium text-finca-800">Sacos</span>
            <div className="flex items-center gap-3">
              <button type="button" className="min-h-[60px] min-w-[60px] text-2xl" onClick={() => setSacos((count) => Math.max(0, count - 1))}>−</button>
              <span className="w-8 text-center text-2xl font-semibold">{sacos}</span>
              <button type="button" className="min-h-[60px] min-w-[60px] text-2xl" onClick={() => setSacos((count) => count + 1)}>+</button>
            </div>
          </div>
          <label className="block text-base font-medium text-finca-800">
            Libras
            <input inputMode="decimal" value={libras} onChange={(event) => setLibras(event.target.value)} className="mt-1 min-h-[60px] w-full rounded-lg border border-finca-200 px-3 text-2xl" />
          </label>
          <button type="button" disabled={!person || saving} onClick={() => void save()} className="min-h-[60px] w-full rounded-xl bg-finca-900 text-lg font-semibold text-white disabled:opacity-40">
            {saving ? "Guardando…" : "Guardar"}
          </button>
          <div className="h-[50vh] shrink-0" aria-hidden="true" />
        </div>
      )}

      {stage === "receipt" && ticket && (
        <ReceiptCard
          ticket={ticket}
          phone={phoneDraft}
          hold={holdForTicket ?? null}
          onPhone={setPhoneDraft}
          onSavePhone={() => void savePhone(ticket)}
          onWhatsApp={() => void shareTicket(ticket)}
          onReject={() => void rejectTicket()}
          onNext={() => setAskNext(true)}
        />
      )}
      {askNext && (
        <div className="rounded-xl border border-finca-200 bg-white p-4">
          <p className="text-lg font-medium text-finca-900">¿Pasar a la siguiente persona?</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <button type="button" className="min-h-[60px] rounded-xl bg-finca-900 font-semibold text-white" onClick={() => void clearForm()}>Sí</button>
            <button type="button" className="min-h-[60px] rounded-xl bg-finca-100 font-medium" onClick={() => setAskNext(false)}>No</button>
          </div>
        </div>
      )}
      {notice && <p className="text-base text-finca-800">{notice}</p>}
    </div>
  );
}

function ReceiptCard({
  ticket,
  phone,
  hold,
  onPhone,
  onSavePhone,
  onWhatsApp,
  onReject,
  onNext,
}: {
  ticket: LocalTicket;
  phone: string;
  hold: string | null;
  onPhone: (value: string) => void;
  onSavePhone: () => void;
  onWhatsApp: () => void;
  onReject: () => void;
  onNext: () => void;
}) {
  const photo = useMemo(() => (ticket.photoBlob ? URL.createObjectURL(ticket.photoBlob) : null), [ticket.photoBlob]);
  useEffect(() => {
    return () => {
      if (photo) URL.revokeObjectURL(photo);
    };
  }, [photo]);
  return (
    <div className="rounded-2xl border border-finca-200 bg-white p-4">
      <p className="text-lg font-semibold text-emerald-800">Guardado en el teléfono</p>
      <div className="mt-3 flex gap-3">
        {photo ? <img src={photo} alt="" className="h-24 w-24 rounded-xl object-cover" /> : <div className="h-24 w-24 rounded-xl bg-finca-100" />}
        <div>
          <p className="text-xl font-semibold text-finca-900">{ticket.workerName}</p>
          <p className="text-base text-finca-600">{ticket.cui}</p>
        </div>
      </div>
      <dl className="mt-4 space-y-1 text-lg text-finca-800">
        <div>{ticket.loteName}</div>
        <div>{ticket.madurez}</div>
        <div>{ticket.sacos} sacos · {ticket.libras.toFixed(2)} lb</div>
        <div>{ticket.totalEarned == null ? "" : `Q${ticket.totalEarned.toFixed(2)}`}</div>
        <div>Recibo {ticket.number}{ticket.intakeCode ? ` · ${ticket.intakeCode}` : ""}</div>
        <div>{new Date(ticket.createdAt).toLocaleTimeString("es-GT", { hour: "2-digit", minute: "2-digit" })}</div>
      </dl>
      {hold && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{hold}</p>}
      <label className="mt-4 block text-base font-medium text-finca-800">
        WhatsApp
        <input inputMode="numeric" value={phone} onChange={(event) => onPhone(event.target.value)} onBlur={onSavePhone} className="mt-1 min-h-[60px] w-full rounded-lg border border-finca-200 px-3 text-lg" />
      </label>
      <div className="mt-4 grid gap-3">
        <button type="button" className="min-h-[60px] rounded-xl bg-emerald-700 text-lg font-semibold text-white" onClick={onWhatsApp}>WhatsApp</button>
        <button type="button" className="min-h-[60px] rounded-xl bg-finca-900 text-lg font-semibold text-white" onClick={onNext}>Siguiente</button>
        <button type="button" className="min-h-[60px] rounded-xl bg-finca-100 text-base font-medium text-finca-800" onClick={onReject}>Esta no es la persona</button>
      </div>
    </div>
  );
}
