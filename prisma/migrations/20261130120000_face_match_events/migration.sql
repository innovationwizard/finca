-- Append-only log of face decisions from the field phones.
-- No image is stored. The decision check is what keeps the column to the four
-- values the phone sends. Prisma cannot express that CHECK.

CREATE TABLE "face_match_events" (
    "id" UUID NOT NULL,
    "client_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "capture_time" TIMESTAMP(3) NOT NULL,
    "worker_id" TEXT,
    "scores" DOUBLE PRECISION[],
    "decision" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "face_match_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "face_match_events_client_id_key" ON "face_match_events"("client_id");
CREATE INDEX "face_match_events_capture_time_idx" ON "face_match_events"("capture_time");

ALTER TABLE "face_match_events"
ADD CONSTRAINT "face_match_events_decision_check"
CHECK ("decision" IN ('auto_locked', 'confirmed', 'rejected', 'unknown'));
