-- Preserve the existing daily slots as the fallback for installations created
-- before weekly availability was introduced.
ALTER TABLE "StudioConfig"
ADD COLUMN "weeklySlotsJson" TEXT NOT NULL DEFAULT '{}';
