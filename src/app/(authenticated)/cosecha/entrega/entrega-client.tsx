"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { HarvestNav } from "@/components/harvest/harvest-nav";
import { OutboxNotice } from "@/components/harvest/outbox-notice";
import { MADUREZ_VALUES } from "@/lib/harvest/constants";
import { cuiMatchKey } from "@/lib/harvest/cui";
import { dropOutboxClient, queueWeighing } from "@/lib/harvest/queue";
import { harvestPrice, previewPay } from "@/lib/harvest/ticket";
import { guatemalaTodayISO } from "@/lib/harvest/dates";
import { round2 } from "@/lib/harvest/weight";
import { categoryLabel } from "@/lib/workers/category-label";
import { offlineDb, type LocalTicket } from "@/lib/offline/db";
import { flushAndReport } from "@/hooks/use-sync-status";

type Stage = "lookup" | "locked" | "receipt";

type PersonView = {
  id: string;
  name: string;
  cui: string;
  cuadrilla: string;
  photoUrl: string | null;
  phone: string;
};

export function EntregaClient({
  role,
  personaId = null,
  enrollClientId = null,
}: {
  role: string;
  personaId?: string | null;
  enrollClientId?: string | null;
}) {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("lookup");
  const [dpi, setDpi] = useState("");
  const [dpiMissing, setDpiMissing] = useState(false);
  const [nameQuery, setNameQuery] = useState("");
  const [person, setPerson] = useState<PersonView | null>(null);
  const [loteId, setLoteId] = useState("");
  const [loteQuery, _setLoteQuery] = useState("");
  const [libras, setLibras] = useState("");
  const [madurez, setMadurez] = useState<(typeof MADUREZ_VALUES)[number] | "">("");
  const [sacos, setSacos] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ticket, setTicket] = useState<LocalTicket | null>(null);
  const [askNext, setAskNext] = useState(false);
  const [menu, setMenu] = useState(false);
  const started = useRef(false);

  const workers = useLiveQuery(() => offlineDb.workers.orderBy("fullName").toArray(), []);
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
    const id = personaId || (enrollClientId ? `local:${enrollClientId}` : null);
    if (!id) return;
    started.current = true;
    router.replace("/cosecha/entrega");
    void lockKnown(id);
    // The handoff runs once from the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  async function lockKnown(workerId: string) {
    setPerson(await viewOf(workerId));
    setDpiMissing(false);
    setNotice(null);
    setStage("locked");
  }

  async function identifyByDpi() {
    const key = cuiMatchKey(dpi);
    if (!key) {
      setDpiMissing(false);
      setNotice("Escriba el número de DPI.");
      return;
    }
    const people = await offlineDb.workers.toArray();
    const found = people.find((row) => row.cui === key);
    if (!found) {
      setDpiMissing(true);
      setNotice("Ese número de DPI no está en el teléfono.");
      return;
    }
    await lockKnown(found.id);
  }

  function backToLookup() {
    setPerson(null);
    setDpi("");
    setDpiMissing(false);
    setNameQuery("");
    setNotice(null);
    setStage("lookup");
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
      setStage("receipt");
      setNotice(null);
      if (navigator.onLine) void flushAndReport();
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
    setTicket(null);
    backToLookup();
  }

  // WhatsApp on the receipt is parked until the caporal knows the save itself.
  // Restore shareTicket, savePhone, and the receipt controls together.

  function clearForm() {
    setLoteId("");
    setLibras("");
    setMadurez("");
    setSacos(0);
    setTicket(null);
    setAskNext(false);
    backToLookup();
  }

  const nameQueryText = foldName(nameQuery.trim());
  const nameMatches = nameQueryText
    ? (workers ?? []).filter((worker) => worker.isActive !== false && foldName(worker.fullName).includes(nameQueryText)).slice(0, 8)
    : [];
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
      {tickets.length > 0 && stage === "lookup" && (
        <div className="flex gap-2 overflow-x-auto">
          <span className="shrink-0 self-center text-sm font-medium text-finca-500">Hoy</span>
          {tickets.slice(0, 8).map((row) => (
            <button
              key={row.clientId}
              type="button"
              className="min-h-[60px] shrink-0 rounded-full bg-finca-100 px-4 text-sm font-medium text-finca-800"
              onClick={() => {
                setTicket(row);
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

      {stage === "lookup" && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void identifyByDpi();
          }}
        >
          <label className="text-base font-medium text-finca-800">
            Número de DPI
            <input
              value={dpi}
              onChange={(event) => {
                setDpi(event.target.value);
                setDpiMissing(false);
              }}
              autoCapitalize="characters"
              autoCorrect="off"
              className="mt-1 min-h-[60px] w-full rounded-lg border border-finca-200 bg-white px-3 text-2xl"
            />
          </label>
          <button type="submit" className="min-h-[60px] rounded-xl bg-finca-900 text-lg font-semibold text-white">
            Buscar
          </button>
          {dpiMissing && (
            <button
              type="button"
              className="min-h-[60px] rounded-xl bg-finca-100 text-lg font-medium text-finca-800"
              onClick={() => router.push(`/cosecha/registrar?cui=${encodeURIComponent(dpi.trim())}` as never)}
            >
              Registrar ahora
            </button>
          )}
        </form>
      )}
      {stage === "lookup" && (
        <div className="flex flex-col gap-3">
          <label className="text-base font-medium text-finca-800">
            Si no tiene el DPI, busque por nombre
            <input
              value={nameQuery}
              onChange={(event) => setNameQuery(event.target.value)}
              autoCapitalize="words"
              autoCorrect="off"
              className="mt-1 min-h-[60px] w-full rounded-lg border border-finca-200 bg-white px-3 text-2xl"
            />
          </label>
          {nameMatches.length > 0 && (
            <ul className="divide-y divide-finca-100 overflow-hidden rounded-xl border border-finca-200 bg-white">
              {nameMatches.map((worker) => (
                <li key={worker.id}>
                  <button
                    type="button"
                    onClick={() => void lockKnown(worker.id)}
                    className="min-h-[60px] w-full px-4 py-3 text-left"
                  >
                    <span className="block text-lg font-semibold text-finca-900">{worker.fullName}</span>
                    <span className="block text-base text-finca-500">
                      {(crews ?? []).find((crew) => crew.id === worker.cuadrillaId)?.name || "Sin cuadrilla"}
                      {worker.cui ? ` · ${worker.cui}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {nameQueryText && workers && nameMatches.length === 0 && (
            <p className="text-base text-finca-700">No hay una persona con ese nombre.</p>
          )}
        </div>
      )}

      {person && stage === "locked" && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4">
          <p className="text-lg font-semibold text-emerald-800">Persona</p>
          <div className="mt-3 flex items-center gap-3">
            {person.photoUrl ? <img src={person.photoUrl} alt="" className="h-24 w-24 rounded-xl object-cover" /> : <div className="h-24 w-24 rounded-xl bg-finca-100" />}
            <div>
              <p className="text-xl font-semibold text-finca-900">{person.name}</p>
              <p className="text-base text-finca-600">{person.cuadrilla}</p>
              {person.cui && <p className="text-base text-finca-600">{person.cui}</p>}
            </div>
          </div>
          <button type="button" className="mt-4 min-h-[60px] w-full rounded-xl bg-white text-base font-medium text-finca-800" onClick={backToLookup}>
            Esta no es la persona
          </button>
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
          hold={holdForTicket ?? null}
          onReject={() => void rejectTicket()}
          onNext={() => setAskNext(true)}
        />
      )}
      {askNext && (
        <div className="rounded-xl border border-finca-200 bg-white p-4">
          <p className="text-lg font-medium text-finca-900">¿Pasar a la siguiente persona?</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <button type="button" className="min-h-[60px] rounded-xl bg-finca-900 font-semibold text-white" onClick={clearForm}>Sí</button>
            <button type="button" className="min-h-[60px] rounded-xl bg-finca-100 font-medium" onClick={() => setAskNext(false)}>No</button>
          </div>
        </div>
      )}
      {notice && <p className="text-base text-finca-800">{notice}</p>}
    </div>
  );
}

function foldName(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function ReceiptCard({
  ticket,
  hold,
  onReject,
  onNext,
}: {
  ticket: LocalTicket;
  hold: string | null;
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
      {/* WhatsApp stays off the receipt until the save itself is familiar.
      <label className="mt-4 block text-base font-medium text-finca-800">
        WhatsApp
        <input inputMode="numeric" value={phone} onChange={(event) => onPhone(event.target.value)} onBlur={onSavePhone} className="mt-1 min-h-[60px] w-full rounded-lg border border-finca-200 px-3 text-lg" />
      </label>
      */}
      <div className="mt-4 grid gap-3">
        {/* <button type="button" className="min-h-[60px] rounded-xl bg-emerald-700 text-lg font-semibold text-white" onClick={onWhatsApp}>WhatsApp</button> */}
        <button type="button" className="min-h-[60px] rounded-xl bg-finca-900 text-lg font-semibold text-white" onClick={onNext}>Siguiente</button>
        <button type="button" className="min-h-[60px] rounded-xl bg-finca-100 text-base font-medium text-finca-800" onClick={onReject}>Esta no es la persona</button>
      </div>
    </div>
  );
}
