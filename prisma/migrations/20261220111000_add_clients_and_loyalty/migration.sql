-- CreateTable: Client
CREATE TABLE IF NOT EXISTS "Client" (
    "id" SERIAL NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "loyaltyStampsTotal" INTEGER NOT NULL DEFAULT 0,
    "loyaltyCurrentStamps" INTEGER NOT NULL DEFAULT 0,
    "freeMaintenancesAvailable" INTEGER NOT NULL DEFAULT 0,
    "freeMaintenancesRedeemed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable: LoyaltyToken
CREATE TABLE IF NOT EXISTS "LoyaltyToken" (
    "id" SERIAL NOT NULL,
    "token" TEXT NOT NULL,
    "clientId" INTEGER NOT NULL,
    "clientPhone" TEXT NOT NULL,
    "appointmentId" INTEGER,
    "serviceName" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'pendente',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "redeemedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable: LoyaltyEvent
CREATE TABLE IF NOT EXISTS "LoyaltyEvent" (
    "id" SERIAL NOT NULL,
    "clientId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "deltaStamps" INTEGER NOT NULL DEFAULT 0,
    "deltaRewards" INTEGER NOT NULL DEFAULT 0,
    "appointmentId" INTEGER,
    "tokenId" INTEGER,
    "serviceName" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyEvent_pkey" PRIMARY KEY ("id")
);

-- AlterTable: Appointment
ALTER TABLE "Appointment"
  ADD COLUMN IF NOT EXISTS "clientId" INTEGER,
  ADD COLUMN IF NOT EXISTS "loyaltyFreeMaintenanceUsed" BOOLEAN NOT NULL DEFAULT false;

-- Indexes
CREATE UNIQUE INDEX IF NOT EXISTS "Client_phone_key" ON "Client"("phone");
CREATE INDEX IF NOT EXISTS "Client_name_idx" ON "Client"("name");
CREATE INDEX IF NOT EXISTS "Appointment_clientId_idx" ON "Appointment"("clientId");

CREATE UNIQUE INDEX IF NOT EXISTS "LoyaltyToken_token_key" ON "LoyaltyToken"("token");
CREATE INDEX IF NOT EXISTS "LoyaltyToken_clientId_status_idx" ON "LoyaltyToken"("clientId", "status");
CREATE INDEX IF NOT EXISTS "LoyaltyToken_appointmentId_status_idx" ON "LoyaltyToken"("appointmentId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "LoyaltyToken_active_appointment_key"
  ON "LoyaltyToken"("appointmentId")
  WHERE "appointmentId" IS NOT NULL AND "status" IN ('pendente', 'resgatado');

CREATE INDEX IF NOT EXISTS "LoyaltyEvent_clientId_createdAt_idx" ON "LoyaltyEvent"("clientId", "createdAt");

-- Foreign Keys (idempotent guards)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Appointment_clientId_fkey'
  ) THEN
    ALTER TABLE "Appointment"
      ADD CONSTRAINT "Appointment_clientId_fkey"
      FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'LoyaltyToken_clientId_fkey'
  ) THEN
    ALTER TABLE "LoyaltyToken"
      ADD CONSTRAINT "LoyaltyToken_clientId_fkey"
      FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'LoyaltyToken_appointmentId_fkey'
  ) THEN
    ALTER TABLE "LoyaltyToken"
      ADD CONSTRAINT "LoyaltyToken_appointmentId_fkey"
      FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'LoyaltyEvent_clientId_fkey'
  ) THEN
    ALTER TABLE "LoyaltyEvent"
      ADD CONSTRAINT "LoyaltyEvent_clientId_fkey"
      FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Backfill existing Appointment records into Client table (cards start at 0/6)
WITH normalized_appts AS (
  SELECT
    "id",
    CASE
      WHEN regexp_replace("clientPhone", '\D', '', 'g') LIKE '55%'
        AND length(regexp_replace("clientPhone", '\D', '', 'g')) >= 12
        THEN substring(regexp_replace("clientPhone", '\D', '', 'g') from 3)
      ELSE regexp_replace("clientPhone", '\D', '', 'g')
    END AS norm_phone,
    TRIM("clientName") AS clean_name,
    TRIM("clientAddress") AS clean_address,
    TRIM("clientNotes") AS clean_notes,
    "createdAt"
  FROM "Appointment"
),
latest_per_phone AS (
  SELECT DISTINCT ON (norm_phone)
    norm_phone,
    clean_name,
    clean_address,
    clean_notes,
    "createdAt"
  FROM normalized_appts
  WHERE length(norm_phone) BETWEEN 10 AND 11
    AND clean_name <> ''
  ORDER BY norm_phone, "createdAt" DESC, "id" DESC
)
INSERT INTO "Client" ("phone", "name", "address", "notes", "createdAt", "updatedAt")
SELECT
  norm_phone,
  clean_name,
  clean_address,
  clean_notes,
  "createdAt",
  CURRENT_TIMESTAMP
FROM latest_per_phone
ON CONFLICT ("phone") DO NOTHING;

-- Link existing appointments to their Client record
UPDATE "Appointment" a
SET "clientId" = c."id"
FROM "Client" c
WHERE a."clientId" IS NULL
  AND c."phone" = (
    CASE
      WHEN regexp_replace(a."clientPhone", '\D', '', 'g') LIKE '55%'
        AND length(regexp_replace(a."clientPhone", '\D', '', 'g')) >= 12
        THEN substring(regexp_replace(a."clientPhone", '\D', '', 'g') from 3)
      ELSE regexp_replace(a."clientPhone", '\D', '', 'g')
    END
  );

-- Add Linktree button for Cartão Fidelidade if links already exist and none points to /fidelidade
INSERT INTO "LinkItem" ("title", "subtitle", "url", "icon", "highlight", "active", "order")
SELECT
  '🎁 Meu Cartão Fidelidade',
  'Acompanhe seus carimbos e seu procedimento gratuito',
  '/fidelidade',
  'sparkles',
  false,
  true,
  COALESCE((SELECT MAX("order") FROM "LinkItem"), 0) + 1
WHERE EXISTS (SELECT 1 FROM "LinkItem")
  AND NOT EXISTS (SELECT 1 FROM "LinkItem" WHERE "url" = '/fidelidade');
