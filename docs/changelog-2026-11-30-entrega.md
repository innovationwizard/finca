# Changelog — Entrega de café en el teléfono

**Fecha:** 2026-11-30
**Tipo:** Funcionalidad nueva (flujo de campo). La transacción de pesaje no se reescribió.
**Plan asociado:** [entrega-build-plan.md](entrega-build-plan.md)
**Recomendación de pantalla:** [entrega-ui-ux-recommendations.md](../entrega-ui-ux-recommendations.md)
**Quién lo usa:** Caporales (rol Field) y Manuel Flores (rol Manager), en un teléfono Android con Chrome.

> **Resumen.** La pantalla **Entrega** (`/cosecha/entrega`) deja de ser un
> formulario que se vacía al guardar. Ahora la cámara es lo primero. Un rostro
> claro se confirma con la foto de la persona antes de escribir libras. Un
> rostro dudoso espera un **Sí** o un **No**. Un desconocido abre el Registrar
> que ya existía para el DPI o la partida, y al volver se toma el rostro **en
> la báscula**, no de la foto del documento. Guardar deja un recibo en el
> teléfono, con el pago previsto, WhatsApp y la lista de **Hoy**. El servidor
> sigue escribiendo, en una sola transacción, la línea de **Entrega de Café**
> y el ingreso de cereza en estado Recibido.

---

## La base de datos de producción no se tocó

La migración está escrita y **no está aplicada**. Hasta que alguien corra
`prisma migrate deploy` contra la base real, el teléfono puede guardar la
entrega igual que antes. Lo que todavía no puede llegar al servidor es el
registro de decisiones de rostro (`face_match_events`). Esas filas se quedan
en el teléfono y se reintentan.

### Migración `20261130120000_face_match_events`

Tabla nueva `face_match_events`, solo de alta. No guarda imagen.

| Columna | Qué guarda |
|---|---|
| `client_id` | Identificador del teléfono. Único, para que un reintento no duplique la fila. |
| `device_id` | Un id aleatorio que el teléfono crea la primera vez y guarda en IndexedDB. |
| `capture_time` | Cuándo se tomó la decisión. |
| `worker_id` | La persona candidata. Puede ir vacío. No es llave foránea: borrar un trabajador no borra el historial. |
| `scores` | Los tres puntajes de similitud de esa racha. |
| `decision` | `auto_locked`, `confirmed`, `rejected` o `unknown`. Un `CHECK` de SQL lo exige. Prisma no puede expresar ese `CHECK`. |

Índice por `capture_time` para leer después las semanas reales de luz en la
finca y mover el umbral 0.68 con datos, no con una tabla de otro proveedor.

No hay cambio de precio, de actividad, ni de `coffee_intakes`. **Entrega de
Café** sigue siendo la actividad `EC`, unidad libra, vigencia Q0.85 desde el
1 de octubre de 2025.

---

## Cómo decide la cámara

El puntaje es la similitud de Human (FaceRes), la misma fórmula que ya estaba
en `src/lib/harvest/face-match.ts`. **0.5 no es la escala de confianza de
Microsoft** y este cambio no reclama una tasa de falso positivo. El 0.5 sigue
siendo el piso candidato (`face_match_min_similarity`, sembrado en
`system_settings`). El candado automático es una constante nueva, **0.68**.

Un marco solo se puntúa si pasa la compuerta de calidad. Si no, el reloj de
“desconocido” no corre:

| Lo que ve la cámara | Texto | Qué no hace |
|---|---|---|
| Nadie, o más de una cara, o el detector bajo 0.6 | (nada) | No dice que la persona no existe. |
| La cara ocupa menos de ~18 % del alto | Acércate | No puntúa. |
| La cara ocupa más de ~62 % (el teléfono está encima) | Aléjate | No puntúa. |
| Giro o inclinación mayor a ~20° (0.35 rad, que es lo que devuelve Human) | Mire de frente | No puntúa. |
| Luz media del recuadro bajo 40 o sobre 220 | Mejora la luz | No puntúa. |
| Ojos cerrados (relación alto/ancho del párpado bajo 0.18) | Abra los ojos | Si el modelo no trae los párpados, el marco no se rechaza por esto. |

Con un marco usable, tres cuadros seguidos de la misma persona:

- Los tres en **0.68 o más**: se traba. Tarjeta grande con foto, nombre y
  cuadrilla. Barra verde: “Persona detectada.” El formulario aparece debajo.
  Se anota `auto_locked`.
- Los tres en **0.5 o más**, y alguno bajo 0.68: la misma tarjeta, con **Sí**
  y **No**. El formulario no se abre. **Sí** anota `confirmed` y abre el
  formulario. **No** anota `rejected` y vuelve a la cámara.
- Una racha de 0.52, 0.61 y 0.55 es una pregunta, no un candado. El código
  viejo habría trabado con tres cuadros cualquiera sobre 0.5.
- Bajo 0.5 durante unos **4.5 segundos** de cara usable: “Esta persona no está
  en la base de datos.” Botones **Registrar ahora** y **Reintentar**. Si el
  más parecido está entre 0.35 y 0.5, también aparece **¿Es {nombre}?** Eso
  traba a esa persona. No crea otra.

Field y Manager conservan la caja de **CUI exacto**. Busca solo en la copia
del teléfono. Master y Admin no tienen esa caja en la cámara. Un CUI que
coincide se anota como `confirmed` y abre la misma tarjeta.

**Esta no es la persona** está en la tarjeta trabada y otra vez en el recibo.

- Antes de que la entrega salga del teléfono, borra el pesaje de la cola. No
  se paga a la persona equivocada. El descriptor de esa entrega no se agrega
  a la galería.
- Si el pesaje ya llegó al servidor, el botón no borra la línea de pago ni el
  ingreso. El texto dice que la oficina corrige el ingreso.

La navegación de píldoras (Entrega, Registrar, Cuadrillas, KPIs) sale de la
cámara. Queda un control **Menú**. Los botones de esta pantalla miden al
menos 60 px. El ámbar queda para los avisos de sincronización que ya existían
(período, precio, persona que el servidor aún no tiene).

---

## De dónde sale el rostro

La foto del DPI y la de la partida **no son un rostro**. El embedder no corre
sobre `dpiFront`, `dpiBack` ni `partida`. Esas fotos siguen yendo al balde
privado `identity-documents`, con la cámara trasera, el documento acostado.

Registrar (`/cosecha/registrar`) ya no tiene el botón de “Rostro”. Pide
categoría, cuadrilla (obligatoria si es temporal), DPI frente y reverso o una
partida, nombres, apellidos, fecha de nacimiento y CUI.

- Si faltan esos datos, el paquete se guarda en el teléfono con el aviso de
  siempre (“Faltan datos: quedará pendiente.”) y **no** se pasa a la báscula.
- Si el CUI ya está en el teléfono, no se crea una segunda persona. Si esa
  persona ya tiene descriptores, Entrega la muestra. Si no, Entrega toma el
  ráfaga.
- Si el alta está completa, Entrega abre sola la ráfaga
  (`/cosecha/entrega?enroll=…&burst=1`). El guardado del alta **no** se envía
  al servidor hasta que la ráfaga le pega los descriptores. Así no se crea un
  trabajador sin rostro de báscula y luego un pesaje que no puede resolverlo.

La ráfaga es la cámara frontal de Entrega, en el lugar del pesaje, a distancia
de un brazo. No hay obturador. Durante unos segundos la pantalla dice “Mire al
teléfono”, luego “Mire a mi hombro izquierdo”, luego “Mire a mi hombro
derecho”. Son giros pequeños de conversación, no poses de perfil. Se guardan
de 5 a 8 marcos que de verdad difieren (giro de al menos ~0.1 rad, o distancia
Human de al menos 1.5). Cada marco es un descriptor. La foto de la tarjeta y
del recibo es el marco más de frente. Esa foto es `face.jpg` en el balde
`person-photos`.

La persona se enrola como va a entregar. Gorra o lentes que se quedan para el
pesaje se quedan en la ráfaga.

“Rostro existente” en Registrar ya no toma una foto ahí. El botón dice
**Tomar rostro en la báscula** y manda a la misma ráfaga.

Cuando el alta sincroniza, el teléfono copia la foto local al id del servidor
antes de borrar el trabajador `local:…`, y la pantalla pasa a ese id. Si no
hay señal, la persona sigue como `local:` y el pesaje espera, igual que antes,
a que el servidor cree al trabajador.

---

## El formulario y el recibo

Con la persona trabada, una sola pantalla:

- **Pante.** Lotes activos de la caché. Los últimos cinco usados en ese
  teléfono van primero (`harvestMeta` clave `recent-lotes`). Si hay más de
  ocho, aparece un buscador.
- **Madurez.** Dos botones, Maduro e Inmaduro. Sigue sin cambiar el precio.
- **Sacos.** Un stepper. El cero es válido. Arranca en 0.
- **Libras.** Teclado numérico. La coma se acepta como punto. Se redondea a
  dos decimales con `round2`.
- **Guardar**, fijo al pie.

La fecha sigue siendo hoy en Guatemala. Si hoy cae fuera del período abierto
que el teléfono tiene en caché, el aviso ámbar sigue ahí y el guardado igual
entra a la cola.

Guardar **no** limpia la pantalla. Escribe el pesaje con `queueWeighing` (el
mismo contrato de siempre) y un ticket local en IndexedDB (Dexie versión 4,
tabla `tickets`). El ticket guarda el `clientId` del pesaje, un número del
día, la hora, la persona, el CUI, la foto, la cuadrilla, el pante, la madurez,
los sacos, las libras, el precio unitario, el pago, el teléfono y si ya salió
del teléfono.

El pago del recibo usa `resolveActivityPrice` sobre la vigencia de Entrega de
Café que ya está en la caché, y luego `weighingAmounts`. Con la vigencia
sembrada, 10 libras se ven como Q8.50. Si esa actividad no está en el
teléfono, las libras se muestran y los quetzales quedan en blanco. El guardado
no se detiene. El servidor sigue siendo quien escribe la línea de pago.

La tarjeta dice “Guardado en el teléfono” y muestra foto, nombre, CUI, pante,
madurez, sacos, libras, quetzales, número de recibo y hora. Cuando el pesaje
sincroniza, el teléfono anota el código `IC-…` que el servidor asignó dentro
de la transacción. La respuesta de `/api/sync` ahora puede traer `codes` y
`links`. La transacción de `syncWeighing` no cambió de forma: sigue creando el
`ActivityRecord` y el `CoffeeIntake` juntos, y devuelve el código que ya
generaba.

**WhatsApp.** Si el número falta o está mal, el recibo tiene un campo
numérico. Ocho dígitos se guardan como Guatemala (`502` + los ocho). Once
dígitos que ya empiezan con 502 se dejan. Ese número se escribe en el ticket
y se encola: si la persona todavía es `local:`, va en el paquete de alta
(`Worker.phone` al crear); si ya tiene id de servidor, va en una cola nueva
`worker_phones` que hace `UPDATE` del teléfono. El botón arma un PNG
(foto, texto, y un QR) y llama a `navigator.share` con el archivo y el texto,
para que el caporal elija WhatsApp. El QR apunta a
`{origen}/cosecha/recibo/{clientId}`. `https://wa.me/?text=` no puede llevar
imagen. Si este Chrome no puede compartir un archivo, se abre `wa.me` solo
con el texto, y si no hay teléfono válido el aviso pide escribirlo.

**Siguiente** pregunta “¿Pasar a la siguiente persona?”. **Sí** es la
aceptación del recibo: si la persona ya tiene id de servidor, se encola **un**
descriptor más (el marco con el que se trabó), sin cambiar la foto de la
tarjeta. **No** deja el recibo. Un rechazo no encola ese descriptor. Así un
cruce de identidad no enseña al teléfono la cara equivocada aunque el pesaje
ya se haya empezado a enviar.

**Hoy**, en la cámara, lista los últimos recibos de la fecha. Tocar uno vuelve
a abrir el recibo para reenviar por WhatsApp. Si ese pesaje sigue detenido, el
aviso ámbar de la cola se muestra en la tarjeta.

**Imprimir no está.** El plan lo deja para una impresora térmica BLE de 58 u
80 mm. La Epson L3250 de la finca es inyección de tinta por USB y Wi-Fi, sin
Bluetooth, y habla ESC/P-R, no ESC/POS. Esta versión no la maneja. El PNG y el
QR quedan listos para un botón posterior. Se agregó la dependencia `qrcode`
para dibujar el QR dentro del PNG, sin salir a internet.

---

## Galería

`GET /api/cosecha/descriptors` antes devolvía **todos** los descriptores y
solo filtraba las fotos a trabajadores activos. Ahora descriptores y fotos
salen de trabajadores con `isActive` y sin fecha de fin, o con fecha de fin
hoy o después. Al refrescar, quien ya no está sale del teléfono. Quien cambia
de cuadrilla y sigue activo se puede reconocer.

Al sincronizar un alta o un rostro extra, `syncFaceEnrollment` y el alta
recortan la galería de esa persona a **12** descriptores y botan los más
viejos (`FACE_GALLERY_CAP`). La foto de la tarjeta no se reemplaza en las
entregas siguientes: el servidor solo escribe `personPhotoPath` si estaba
vacío.

La caché de trabajadores ahora guarda `phone`. `GET /api/workers` ya lo
devolvía. `toCachedWorker` lo tiraba.

---

## Lo que ve la oficina

En `/ingreso-cafe`, la lista tiene una columna **Persona**: nombre, madurez y
sacos cuando el ingreso vino de una entrega. El buscador también mira el
nombre. En el detalle del ingreso se muestran persona, madurez y sacos junto
al peso. Master y Admin siguen avanzando el estado desde Recibido. Field sigue
sin poder abrir Ingreso de Café.

`/cosecha/recibo/[clientId]` exige sesión. Si el `clientId` ya tiene ingreso,
muestra código, persona, pante, madurez, sacos, peso y estado. Si no, dice
“Este recibo todavía está en el teléfono.”

---

## Qué no cambió

- `syncWeighing`: una transacción, `clientId` del teléfono, actividad Entrega
  de Café, cantidad en libras, precio de la vigencia, ingreso cereza / cosecha
  propia / Recibido, misma persona, pante, sacos, madurez, libras y quintales
  (libras ÷ 100). Un reintento del mismo `clientId` sigue siendo un no-op.
- La madurez no mueve el precio. El séptimo no se tocó. El pipeline del
  beneficio (Recibido → Despachado) no se tocó.
- Las altas siguen saliendo de la cola **antes** que los pesajes.
- Los avisos ámbar de siempre siguen: la fecha está fuera del período
  abierto, Entrega de Café no tiene vigencia para esa fecha, la persona aún
  no está en el servidor, o el CUI ya existe y el alta se detuvo.
- **Quitar de la cola** sigue borrando el pendiente del teléfono. No lo guarda
  en el servidor.

El orden de la cola quedó: altas, rostros, pesajes, teléfonos, decisiones de
rostro, y después los registros viejos de actividad e ingreso.

---

## Archivos

**Nuevos**

- `src/lib/harvest/face-quality.ts` — compuerta del marco y los textos.
- `src/lib/harvest/burst.ts` — qué marco se queda, cuándo la ráfaga está lista, el letrero.
- `src/lib/harvest/ticket.ts` — pago previsto, número de WhatsApp, texto del recibo.
- `src/lib/harvest/match-log.ts` — id del teléfono y cola `match_events`.
- `src/lib/harvest/receipt-image.ts` — PNG con QR.
- `src/lib/harvest/sync-events.ts` — teléfono de un trabajador ya creado, y el alta del evento de rostro.
- `src/lib/harvest/face-quality.test.ts`, `ticket.test.ts`, casos nuevos en `face-match.test.ts`.
- `src/app/(authenticated)/cosecha/recibo/[clientId]/page.tsx`.
- `prisma/migrations/20261130120000_face_match_events/migration.sql`.
- `docs/entrega-build-plan.md` (el plan; este archivo es el registro de lo construido).

**Modificados**

- `src/app/(authenticated)/cosecha/entrega/entrega-client.tsx` y `page.tsx` — cámara, ráfaga, formulario, recibo, Hoy.
- `src/app/(authenticated)/cosecha/registrar/registrar-client.tsx` y `page.tsx` — sin obturador de rostro; regreso a Entrega.
- `src/lib/face/engine.ts` — un marco: descriptor, caja, giro, luz, ojos.
- `src/lib/harvest/constants.ts` — 0.68, 0.35, 4.5 s, tope de 12.
- `src/lib/harvest/face-match.ts` — `decideMatch` y `bestSimilarity`.
- `src/lib/harvest/queue.ts` — ráfaga pegada al alta, teléfono, borrar un pendiente.
- `src/lib/harvest/sync-enrollment.ts` — teléfono al crear, tope de descriptores, devuelve el id del trabajador.
- `src/lib/harvest/sync-weighing.ts` — la transacción devuelve el código `IC-…` que ya asignaba.
- `src/lib/offline/db.ts` — Dexie v4: `tickets`, `matchEvents`; el trabajador en caché lleva teléfono.
- `src/lib/offline/sync-engine.ts` — colas nuevas, copia de la foto al id del servidor, código en el ticket.
- `src/app/api/sync/route.ts` — `worker_phones`, `match_events`, y en la respuesta `links` y `codes`.
- `src/app/api/cosecha/descriptors/route.ts` — solo trabajadores vigentes.
- `prisma/schema.prisma` — modelo `FaceMatchEvent`.
- Ingreso de café: lista, página y detalle, para persona, madurez y sacos.
- `package.json` — dependencia `qrcode`.

---

## Verificación

- `tsc --noEmit` en verde.
- `vitest run`: 10 archivos, 61 pruebas, en verde. Cubren el candado contra la
  pregunta (0.70–0.90 traba; 0.52/0.61/0.55 pregunta; bajo 0.5 no traba), la
  compuerta del marco, y el pago previsto (10 lb × Q0.85 = Q8.50; sin precio,
  el pago queda vacío). También el número de Guatemala de ocho dígitos.
- **No** se probó la cámara, la ráfaga ni WhatsApp en el teléfono del caporal.
  Un navegador de escritorio no muestra esa hoja de compartir.
- **No** se aplicó la migración a la base de producción.

---

## Notas de despliegue

1. Aplicar `20261130120000_face_match_events` **antes** de esperar que las
   decisiones de rostro salgan del teléfono. Sin esa tabla, `/api/sync` de
   `match_events` falla, la fila se queda en la cola, y la entrega de café no
   depende de ella.
2. El resto del flujo (alta, ráfaga, pesaje, ingreso) usa tablas que ya están
   en producción. El código nuevo y la base vieja pueden convivir en ese
   punto. El registro de decisiones no.
3. No hay botón de impresora en esta versión. La Epson L3250 de la finca no
   es una impresora de recibos por Bluetooth.
4. Los umbrales 0.5 y 0.68 son de piloto. El uso real está en
   `face_match_events`, cuando la migración exista y los teléfonos hayan
   sincronizado.
