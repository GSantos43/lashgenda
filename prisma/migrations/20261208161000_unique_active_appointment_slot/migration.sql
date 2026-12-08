-- Enforce core business rule: never allow two active appointments
-- ("agendado" or "concluido") on the same date and time.
-- Canceled appointments ("cancelado") do not occupy the slot.
CREATE UNIQUE INDEX IF NOT EXISTS "Appointment_active_date_time_key"
ON "Appointment" ("date", "time")
WHERE "status" IN ('agendado', 'concluido');
