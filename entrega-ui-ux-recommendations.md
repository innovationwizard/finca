**Refined recommendations** 

The operator is comfortable with WhatsApp/Facebook/TikTok, reads straightforward 6th-grade Spanish, and never hands the phone to the worker. The worker only receives a receipt. The highest-risk moment is: face does not match anything on the phone, the screen is silent, and there is no obvious next step.

### 1. Unknown-face recovery path (highest priority)

When the camera has been running and no 3-frame match occurs within a short window (e.g. 4–5 seconds of continuous non-match), stop the silent failure.

Show a clear full-screen state:

- Large photo of the person still in the camera frame (or a still capture).
- Plain text: “Esta persona no está en la base de datos.”
- Two big buttons only:
  - **Registrar ahora** (primary, bottom of screen)
  - **Reintentar** (secondary)

**Registrar ahora** opens a short enrollment flow that stays on the same phone and in the same session:

1. Confirm face (already looking at the camera).
2. Type or confirm full name (pre-fill if any partial match exists).
3. Type CUI (required for Field/Manager; the only mandatory new field).
4. Optional: confirm or update the phone number that is already on file (single field, numeric keypad, WhatsApp icon).
5. **Guardar persona** — writes the enrollment to the outbox first, then returns immediately to the delivery form with that person locked.

Enrollments already go first in the queue, so the delivery that follows can resolve the new worker. The operator never leaves the Entrega screen, never opens another menu, and never has to remember a separate “register person” path.

This turns the current dead-end into a guided 30-second recovery. It matches the field principle of “one clear next action when something fails” and keeps the language at the level of a field user.

### 2. Successful identification confirmation

Once a face locks (or a CUI matches, or a just-enrolled person is selected):

- Freeze the camera.
- Show the cached photo, name, and cuadrilla in a large card at the top.
- Green bar: “Persona detectada.”
- The delivery fields appear below only after this confirmation.

No silent lock. The operator sees exactly who was recognized before typing libras.

### 3. Delivery form (keep it short)

One screen after the person is locked:

- Pante: list of active lotes (recently used on top, search if many).
- Madurez: two large buttons (Maduro / Inmaduro).
- Sacos: stepper or large number pad (0 allowed).
- Libras: numeric pad that accepts comma.
- Big **Guardar** button fixed at the bottom.

Nothing else. Date is automatic. No extra attributes.

### 4. Receipt after save (SigColheita pattern)

Do not clear the form immediately. Show the confirmation card:

- Photo + name + CUI
- Pante, madurez, sacos, libras
- Calculated pay (libras × current vigencia)
- Ticket number + time
- Status: “Guardado en el teléfono”

Three large buttons:

- **Imprimir** — On click, send to the paired Bluetooth thermal printer (58 mm or 80 mm ESC/POS). Template uses large bold numbers for libras and pay, farm name, date, and a QR that will resolve to the intake once synced. Reprint remains available from the local ticket even if the server is still holding the delivery.
- **WhatsApp** — On click, open WhatsApp with the stored number (if present) and a pre-filled message + image/PDF of the same ticket. If the number is missing or old, the operator can edit it once on that screen.
- **Siguiente** — On click, ask for confirmation before leaving the previous screen. If exit is confirmed, clear and return to camera.

Physical print is the trust document the worker takes away. WhatsApp is the backup that uses a channel the operator already knows how to use.

### 5. Operator visibility

A thin “Hoy” strip or bottom sheet on the Entrega screen lists the last few tickets (local + synced). Tap any one to reprint or re-send. This gives the operator a way to correct a mistake without hunting through menus.

### 6. Language and visual style

- Short sentences, active voice, no technical terms (“persona detectada, “guardar en el teléfono”, “imprimir recibo”).
- High-contrast, large type, big touch targets (60 dp+).
- Green for success, amber only for the existing sync holds (period, missing price, pending worker).
- Camera is always the first thing the operator sees; everything else is secondary until a person is locked.

These changes keep the existing outbox, keyed sync, and payroll logic untouched. They add the missing explanation and the on-the-spot path when a face is unknown, and they give the worker a tangible receipt the moment the delivery is saved on the phone.


