# Entrega build plan

Field cherry delivery on the production Finca app. This is the plan to finish that flow.

Operators are **Caporales** (Field) and **Manuel Flores** (Manager). Phones are **Android running Chrome**. The first ship is the on-screen receipt and WhatsApp. Thermal printing waits until a Bluetooth Low Energy printer is on the farm. Legal identity stays on the existing Registrar. The face template does not.

The weighing transaction, the keyed sync, and the payroll math stay as they are.

## What done means

A caporal opens Entrega and sees the camera. A known face, or an exact CUI for Field and Manager, is confirmed by a person before any weight is typed. A high score can lock only after the photo is on screen. A softer score waits for Sí or No. An unknown face gets a full-screen next step within a few seconds.

**Registrar ahora** opens the current Registrar for the DPI or partida, the name, the CUI, the birth date, and the cuadrilla. When that save is complete, Entrega runs a live face burst at the scale, then locks the person.

The delivery is pante, madurez, sacos, and libras. The date is today in Guatemala. Save writes the phone outbox first. The receipt stays on screen with the pay preview, a ticket number, and WhatsApp. **Siguiente** asks before clearing. A **Hoy** strip resends a recent ticket. **Esta no es la persona**, pressed before sync, removes the delivery from the phone.

When a BLE printer is on the farm, **Imprimir** prints that same ticket. After sync, the server still writes one Entrega de Café pay line and one cereza intake at Recibido. The office can see who delivered it and advance that intake.

## Decisions already made

- Phones: Android with Chrome. Web Bluetooth printing works there. It does not work on iPhone.
- Printer: ship the receipt and WhatsApp first. Add BLE printing when a 58 mm or 80 mm ESC/POS printer that advertises Bluetooth Low Energy is on the farm. A Classic-only (SPP) printer will not appear in Chrome’s device list.
- Identity: do not shorten enrollment. Unknown face opens the existing Registrar. Documents, birth date, category, and cuadrilla stay required there.
- Face source: a live burst from Entrega’s front camera at the scale. The DPI and the partida are paper records. Their portraits are never a template.

## What stays

`syncWeighing` stays one transaction, keyed by the phone’s `clientId`, so a retry does not double-pay:

- An `ActivityRecord` for **Entrega de Café** (short name `EC`, unit libra). Quantity is the libras. The price is the vigencia that covers that date. The seeded price is Q0.85 from 1 October 2025, so pay is libras × that price.
- A `CoffeeIntake` of cereza, cosecha propia, status **Recibido**, with the same person, pante, sacos, madurez, libras, and quintales (libras ÷ 100).

Madurez is stored and does not change the price. Enrollments still flush before weighings. A duplicate send of the same `clientId` is treated as already saved.

Amber holds stay the ones that already exist:

- The date is outside the open pay period. The delivery does not slide into the next period. It waits until a period covers that calendar day.
- Entrega de Café has no price vigencia on or before that date.
- The person was enrolled on the phone but the server has not created their worker yet.
- That enrollment stopped because the CUI already belongs to someone else.

**Quitar de la cola** still drops a held delivery from the phone. It does not save it.

Payroll recalculation still runs after the transaction commits. If that recalculation fails, the pay line and the intake are already saved. That failure stays a server log.

## Why the face source is a live burst

A DPI portrait is a small, old, studio picture. A phone photo of that card adds glare, the security print, low detail, and the angle of the card. Matching that picture to a person standing at the scale fails often, and it fails worse outdoors and as the portrait ages. A posed “foto de cédula” from close range does the same kind of damage: a phone’s wide lens, inside an arm’s length and off-square, skews the face.

The probe at delivery and the template at registration have to be the same kind of picture. Same front camera, same distance, same place, same light, the person as they actually stand to deliver.

Today the descriptor already comes from the live “Rostro” shot, not from the DPI pixels. That shot is still one posed still, stored as a single `face.jpg`. This plan replaces that still with the burst below. The embedder never runs on `dpiFront`, `dpiBack`, or `partida`.

## The burst

Registration of the face happens at the scale, after legal identity is saved, with the front camera Entrega already uses.

The operator holds the phone. The worker looks at it. An oval is the only guide. The app takes the frames. There is no shutter.

A frame is kept only when all of these are true:

- One face.
- Large enough to see, and small enough that the phone is not against the worker. About an arm’s length. Too close shows “Aléjate.” Too far shows “Acércate.”
- Head nearly square to the phone (start near 20 degrees of yaw and pitch).
- Detector score at least 0.6.
- Light inside the face box neither crushed nor blown out. Failure shows “Mejora la luz.”
- Eyes open.

Over four or five seconds the worker looks at the phone, then a little toward the operator’s left shoulder, then the right. Those are small natural turns, the kind a person makes while talking. They are not 45-degree or profile poses. A hard turn is the skewed picture this flow is dropping. FaceRes is not a reason to ask for a profile.

The burst keeps five to eight passing frames that differ slightly. Each frame becomes one descriptor. The enrollment queue already stores every descriptor, and sync already writes one `FaceDescriptor` row per frame. The confirmation photo is the clearest near-frontal frame of that burst. That picture is `face.jpg`, the green card, and the receipt. It is not a separate portrait session.

The person is enrolled as they will appear at the scale. A cap or glasses that stay on for weighing stay on for the burst.

The rear camera is only for the DPI or the partida, laid flat, for the office. Those files go to the identity-document bucket.

## Match rules

`nearestWorker` today returns the best person at or above 0.5, and three frames of that id lock the form. Replace that with one pure decision in the camera loop. Human’s detect result already exposes the box, the detector score, and yaw and pitch. Read those before scoring.

The seeded 0.5 is a Human similarity score. It is not Microsoft’s confidence scale, and it does not carry a 1-in-100,000 false-accept claim. Under finca light, an occasional cross-match is expected. The bars below are pilot starting points.

| What the last frames show | What the screen does |
|---|---|
| Face too close, too far, turned, or badly lit | Do not score. “Acércate,” “Aléjate,” or “Mejora la luz.” The unknown-person timer does not run. |
| A usable face, best score under 0.5, for about 4.5 seconds | “Esta persona no está en la base de datos.” **Registrar ahora** and **Reintentar**. |
| Same person on 3 usable frames, every score from 0.5 up to the auto-lock bar | Do not open the form. Large photo, name, and cuadrilla, with **Sí** and **No**. |
| Same person on 3 usable frames, every score at or above the auto-lock bar | Lock, show the same card, then show the delivery fields. |

The candidate floor stays the existing setting `face_match_min_similarity` at 0.5. The auto-lock bar is a new constant, **0.68**, held on the phone next to that floor. A streak of 0.52, 0.61, 0.55 is a question, not a lock. `acceptStreak` has to see the scores, not only the worker id.

If the nearest person is close but still under 0.5, the unknown screen can also offer “¿Es {nombre}?”. Tapping it locks that person. It does not create a new one.

**Sí** opens the delivery form and is logged as confirmed. **No** clears the candidate, returns to the camera, and is logged as rejected.

Field and Manager keep the exact-CUI box under the camera. It searches the phone cache only. Master and Admin have no CUI box on the camera. The recovery path’s Registrar still asks for a CUI, because identity requires one.

On the locked card, and again on the receipt, a button reads **Esta no es la persona**.

- Before the delivery has synced, that button removes the weighing from the outbox, drops the local ticket, logs the rejection, and returns to the camera. The wrong person is not paid. The frame is not added to the gallery.
- After sync, the button does not delete the pay line or the intake. Those already exist. The office corrects them.

The receipt keeps the burst photo visible, so the usual catch is before WhatsApp and, later, before **Imprimir**.

## Gallery

The burst is the seed. A later delivery that the operator accepts, and does not reject, may add its best passing frame as another descriptor for that person, through the existing face-enrollment queue. Cap the stored views at about twelve. Drop the oldest in `syncFaceEnrollment`. A rejected match adds nothing. One wrong lock must not teach the phone the wrong face.

The card photo stays the burst frame from registration. It does not change on every delivery.

`GET /api/cosecha/descriptors` currently loads every descriptor, while photos are already limited to active workers. The gallery becomes active workers only. Inactive workers, and anyone with an end date, leave the phone on the next refresh. A person who changes cuadrilla and is still active stays matchable.

## Match log

Add a `matchEvents` store in the same Dexie upgrade as the tickets. The first launch stores a random device id in `harvestMeta`. Each event has that id, the time, the candidate worker id, the three scores, and the decision: `auto_locked`, `confirmed`, `rejected`, or `unknown`. No face image is stored.

A new outbox type sends those rows to an append-only `FaceMatchEvent` table. A failed send stays on the phone and does not block the delivery. After a few weeks of real light, those rows are the basis for moving 0.68. Until then the plan claims no false-accept rate.

## Phase 1 — Camera, identity, and the burst

Hook the tick in `src/app/(authenticated)/cosecha/entrega/entrega-client.tsx`.

**Someone is recognized** at or above 0.68. Freeze the camera. Show a large card: burst photo (or the cached photo, for someone enrolled earlier), name, cuadrilla. A green bar reads “Persona detectada.” The delivery fields render only under that card. CUI match uses the same card.

**A softer match** (0.5 up to 0.68) shows the same card with **Sí** and **No** and does not render the fields.

**A usable face and nothing at or above 0.5.** Start a timer only when the quality gate passes. Reset it when the frame is empty, the frame fails quality, or a match locks. At about 4.5 seconds, stop the loop and show:

- A still from the camera (`stillFromVideo`).
- “Esta persona no está en la base de datos.”
- **Registrar ahora**, primary, at the bottom.
- **Reintentar**, secondary. It discards the still and starts the timer again.
- “¿Es {nombre}?” only for a near miss under 0.5.

**Registrar ahora** does not store a face. It opens `/cosecha/registrar?desde=entrega`. Registrar is the screen in `registrar-client.tsx`: category, cuadrilla when the person is temporal, DPI or partida photos, nombres, apellidos, birth date, CUI. Document photos use the rear camera. On a complete save it returns to Entrega, which runs the burst before the form. An incomplete save stays on Registrar with the message it already uses when data is missing. A CUI that is already on the phone locks that person, and if a burst was just taken it is queued with `queueFaceEnrollment`, then Entrega shows the confirmation card. It does not create a second worker.

The single “Rostro” shutter on Registrar is removed. Face frames come only from the burst.

The pill nav (Entrega, Registrar, Cuadrillas, KPIs) leaves the camera view. A single **Menú** control opens it.

Copy stays short: “Persona detectada.” “Esta persona no está en la base de datos.” “Registrar ahora.” “Reintentar.” “Acércate.” “Aléjate.” “Mejora la luz.” “¿Es {nombre}?” “Sí.” “No.” “Esta no es la persona.” No “sincronizar,” “descriptor,” or “outbox.” Targets are at least 60 px. Green is recognition. Amber stays reserved for the sync holds.

## Phase 2 — Delivery

One screen under the locked person:

- **Pante.** Active lotes from the phone cache. The last pantes used on this phone sit on top, kept in `harvestMeta`. A search field appears when there are more than eight.
- **Madurez.** Two buttons, Maduro and Inmaduro.
- **Sacos.** A stepper. Zero remains valid.
- **Libras.** A numeric field that accepts a comma, rounded to 2 decimals by the existing `round2`.
- **Guardar**, fixed to the bottom.

The date is still `guatemalaTodayISO()`. The outside-period warning stays above the form, and save still queues the delivery.

## Phase 3 — Receipt, WhatsApp, and Hoy

Guardar does not clear the screen. It writes the weighing with the existing `queueWeighing`, then a local ticket, then shows the ticket.

Add Dexie version 4 in `src/lib/offline/db.ts` with `tickets` and `matchEvents`. Each ticket keeps the weighing `clientId`, a daily number, time, person id, name, CUI, the burst photo blob, cuadrilla, pante id and name, madurez, sacos, libras, unit price, pay, phone, and whether it is still only on the phone. The daily number is local and immediate. The server intake code `IC-…` is filled in later, when this `clientId` is no longer in the outbox after a successful flush.

Pay on the ticket uses `resolveActivityPrice` on the cached Entrega de Café schedule, then `weighingAmounts`. The phone already caches `priceSchedule` from `GET /api/activities`. If that activity is missing from the cache, the ticket shows the libras and leaves the quetzales blank. Save still proceeds. The server remains the place that writes the pay line.

The card shows photo, name, CUI, pante, madurez, sacos, libras, the quetzales, the ticket number and time, and “Guardado en el teléfono.” The same layout is rendered to a PNG. A QR on that image points at `https://finca-admin.vercel.app/cosecha/recibo/{clientId}`. That page is signed-in only. After sync it shows the intake. Before sync it says the receipt is still on the phone.

**WhatsApp.** Cache `phone` on the worker. `GET /api/workers` already returns it. `toCachedWorker` drops it. If a number is missing or wrong, the receipt has one numeric field and a WhatsApp mark. Eight digits are stored as Guatemala numbers and dialed with `502`. Saving that number writes it onto the ticket and queues a phone update: on the enrollment payload when the person is still `local:`, and as a worker-phone outbox row when the person already has a server id. `syncEnrollment` copies the optional phone onto `Worker.phone`. A new sync branch updates the phone for an existing worker. The weighing transaction does not change.

The button calls `navigator.share({ files: [png], text })` so the caporal picks WhatsApp and the image goes with the message. `https://wa.me/?text=` cannot attach an image. If this Chrome cannot share a file, the fallback is `https://wa.me/502…?text=` with the same words and no image.

**Siguiente** asks “¿Pasar a la siguiente persona?” On yes, it clears the lock and shows the camera. On no, the receipt stays.

**Hoy** is a thin strip on the camera screen. It lists the last few tickets from today. Tapping one reopens that receipt for another WhatsApp send. Tickets that are still held keep the amber sentence already stored on the outbox row.

**Imprimir** is not on this ship. There is no printer on the farm yet. The PNG and the QR are built now so the later button has something to send.

## Phase 4 — Gallery growth

Described under Gallery above. Implement it with the face-enrollment queue and a cap inside `syncFaceEnrollment`. Do it in the same release as the burst so the seed is not a single aging still.

## Phase 5 — Printer

This waits for a 58 mm or 80 mm ESC/POS printer that advertises Bluetooth Low Energy.

**Imprimir** is added to the receipt and to Hoy. The first tap opens Chrome’s device chooser. The grant is remembered for `https://finca-admin.vercel.app`. Later taps use `navigator.bluetooth.getDevices()` and reconnect inside the tap. Writes go out in small chunks to the printer’s write characteristic.

The bytes are a short encoder in `src/lib/harvest/escpos.ts`: farm name Finca Nueva Esperanza, date, person, CUI, pante, madurez, sacos, libras and pay in large type, ticket number, the same QR, and a cut. Paper width is one setting on the phone, default 58 mm.

If the printer is asleep, off, or not BLE, the button says so and offers the same share sheet the WhatsApp button uses. Reprint uses the stored ticket, including a delivery the server is still holding.

## Phase 6 — The intake the office advances

The phone work does not change how an intake moves through the mill. The office screen has to show what the phone sent.

On `/ingreso-cafe/[id]`, a row that came from Entrega shows the worker’s name, madurez, sacos, and the libras already stored. The list can show the person beside the lote. Master and Admin keep advancing Recibido onward. Field still cannot open Ingreso de Café. The QR page is how the office opens the exact intake from a shared or printed ticket.

## Files

| Change | Where |
|---|---|
| Camera states, quality gate, burst, confirmation, form, receipt, Hoy | `src/app/(authenticated)/cosecha/entrega/entrega-client.tsx`, split into smaller components beside it |
| Registrar keeps documents and identity, drops the face shutter, returns to Entrega for the burst | `src/app/(authenticated)/cosecha/registrar/registrar-client.tsx` |
| Decision function for poor frame, under 0.5, borderline, auto-lock | `src/lib/harvest/face-match.ts` and its test |
| Ticket store, match events, device id, worker phone on the cache | `src/lib/offline/db.ts` version 4, `toCachedWorker` in `src/lib/offline/sync-engine.ts` |
| Optional phone on the enrollment payload | `src/lib/harvest/queue.ts`, `src/lib/harvest/sync-enrollment.ts` |
| Cap descriptors at about twelve when a delivery adds one | `src/lib/harvest/sync-enrollment.ts` (`syncFaceEnrollment`) |
| Phone update for an existing worker, and match-event sync | new outbox table values and branches in `src/app/api/sync/route.ts` |
| Active workers only in the face gallery | `src/app/api/cosecha/descriptors/route.ts` |
| Append-only match log | new `FaceMatchEvent` model and migration |
| Receipt lookup by `clientId` | `src/app/(authenticated)/cosecha/recibo/[clientId]` |
| Person, madurez, sacos on the intake | `src/app/(authenticated)/ingreso-cafe/[id]/page.tsx` and `intake-detail.tsx` |
| ESC/POS encoder and BLE connect | Phase 5 only, under `src/lib/harvest/` |

No change to `src/lib/harvest/sync-weighing.ts`, the price resolver, séptimo, or the status pipeline.

The embedder is not called on document slots. `objectPath` for `face` stays the person-photo bucket. Document slots stay in the identity-document bucket.

## How to know a phase is finished

On an Android phone in Chrome, signed in as Caporales.

Phase 1. A clear, close, frontal face at 0.68 or above locks and shows the photo before the fields. A softer match of the same person asks “¿Es {nombre}?” and waits for Sí or No. A small, close, or backlit face gets “Acércate,” “Aléjate,” or “Mejora la luz,” and never becomes “esta persona no está en la base de datos.” A stranger reaches that full-screen message in about five seconds. Reintentar returns to the camera. Registrar ahora opens Registrar for the documents. A complete save returns to the scale, runs the burst, and only then shows the form. Photographing the DPI creates no descriptor. An exact CUI for Caporales or Manuel locks the same way when that person is already on the phone.

Phase 2. Guardar is unreachable until pante, madurez, sacos, and libras are set. Sacos can be 0. A comma in libras stores two decimals.

Phase 3. After Guardar the ticket remains, with libras times the cached vigencia (Q0.85 until a later vigencia exists). WhatsApp opens with the PNG. Siguiente asks before the camera returns. Airplane mode still saves the ticket, and Hoy can resend it. The amber hold still appears when today is outside the open period, and that delivery is still on the phone. **Esta no es la persona** before sync leaves no weighing in the outbox. The rejection row is on the phone, with the score.

Phase 4. A second accepted delivery for the same person can add a descriptor, up to about twelve. A rejected match adds none. An inactive worker disappears from the gallery after a refresh.

Phase 5, once the printer is in hand. The first Imprimir pairs it. The second prints without the chooser. A held ticket still reprints.

Phase 6. The new intake is visible under Ingreso de Café with the person, madurez, and sacos, and Master or Admin can move it forward from Recibido.

Unit tests cover the decision table: poor frame, under 0.5, borderline streak, and a 0.68 streak. They also cover the pay preview through `weighingAmounts` and the ticket snapshot. The camera, the burst, WhatsApp, and the printer are checked on the caporal’s Android phone. A desktop browser will not show those sheets.

## Out of scope

- A claimed false-accept rate, or a calibration screen, before the match log has real finca rows.
- Rewriting `syncWeighing`, séptimo, or the rule that madurez does not change price.
- Editing a synced weight or a synced pay line from the phone.
- An iOS app, or a Classic Bluetooth printer.
- Using a DPI, a partida, or a re-photo of either as a face template.
- Profile or 45-degree enrollment poses.
- A shorter legal enrollment that skips birth date or documents.
- Parchment grades, blends, or the rest of the mill pipeline beyond showing the delivery on the intake.
