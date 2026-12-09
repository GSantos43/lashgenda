import { weekdayForDate } from "./schedule";
import {
  DEFAULT_REMOVAL_PRICE,
  calculateTotalWithRemoval,
  formatServiceNameWithRemoval,
  hasRemovalAddon,
  isRemovalServiceName,
  roundCurrency,
  stripRemovalSuffix,
} from "./removal-addon";

export const ACTIVE_APPOINTMENT_STATUSES = ["agendado", "concluido"] as const;
export const ALLOWED_APPOINTMENT_STATUSES = [
  "agendado",
  "concluido",
  "cancelado",
] as const;

export type ActiveAppointmentStatus =
  (typeof ACTIVE_APPOINTMENT_STATUSES)[number];
export type AppointmentStatus = (typeof ALLOWED_APPOINTMENT_STATUSES)[number];

export const ACTIVE_SLOT_UNIQUE_INDEX_NAME = "Appointment_active_date_time_key";

export const SLOT_ALREADY_BOOKED_MESSAGE =
  "Já existe um agendamento ativo para este dia e horário. Escolha outro horário.";

export const REACTIVATE_SLOT_CONFLICT_MESSAGE =
  "Não é possível reativar este agendamento porque já existe outro atendimento ativo neste mesmo dia e horário.";

export function isActiveAppointmentStatus(status: string): boolean {
  return (
    status === "agendado" || status === "concluido"
  );
}

export function normalizeAppointmentDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (weekdayForDate(trimmed) === null) return null;
  return trimmed;
}

export function normalizeAppointmentTime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(trimmed);
  if (!match) return null;
  const hour = Number(match[1]);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

export function isUniqueSlotConstraintError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as {
    code?: unknown;
    message?: unknown;
    meta?: { target?: unknown; constraint?: unknown; message?: unknown };
  };

  if (err.code === "23505") {
    return true;
  }

  if (err.code === "P2002") {
    const target = err.meta?.target;
    if (Array.isArray(target)) {
      const normalized = target.map((item) => String(item).toLowerCase());
      if (normalized.includes("date") && normalized.includes("time")) {
        return true;
      }
    }
    const targetStr = String(
      target ?? err.meta?.constraint ?? err.meta?.message ?? err.message ?? ""
    );
    if (
      targetStr.includes(ACTIVE_SLOT_UNIQUE_INDEX_NAME) ||
      (targetStr.includes("date") && targetStr.includes("time"))
    ) {
      return true;
    }
  }

  const msg = typeof err.message === "string" ? err.message : "";
  return (
    msg.includes(ACTIVE_SLOT_UNIQUE_INDEX_NAME) ||
    (msg.includes("23505") && msg.includes("Appointment"))
  );
}

export async function acquireAppointmentSlotLock(
  tx: {
    $executeRawUnsafe: (query: string, ...values: unknown[]) => Promise<unknown>;
  },
  date: string,
  time: string
): Promise<void> {
  const lockKey = `appointment_slot:${date}:${time}`;
  await tx.$executeRawUnsafe(
    `SELECT pg_advisory_xact_lock(hashtext($1))`,
    lockKey
  );
}

export interface ManualAppointmentService {
  id: number;
  name: string;
  price: number;
  duration: string;
}

export interface ManualAppointmentTx {
  acquireSlotLock?: (date: string, time: string) => Promise<void>;
  findServiceById: (id: number) => Promise<ManualAppointmentService | null>;
  findRemovalAddonPrice?: () => Promise<number>;
  findConflictingAppointment: (params: {
    date: string;
    time: string;
  }) => Promise<{ id: number } | null>;
  createAppointment: (data: {
    serviceId: number;
    serviceName: string;
    price: number;
    duration: string;
    date: string;
    time: string;
    clientName: string;
    clientPhone: string;
    clientAddress: string;
    clientNotes: string;
    status: "agendado";
  }) => Promise<unknown>;
}

export interface ManualAppointmentInput {
  serviceId: unknown;
  date: unknown;
  time: unknown;
  clientName: unknown;
  clientPhone: unknown;
  clientAddress?: unknown;
  clientNotes?: unknown;
  includeRemoval?: unknown;
  price?: unknown;
}

function normalizePhoneDigits(phone: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) {
    return digits.slice(2);
  }
  return digits;
}

function parsePositiveInt(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

export async function executeManualAppointmentCreate(
  tx: ManualAppointmentTx,
  input: ManualAppointmentInput
): Promise<{ ok: true } | { error: string; status: number }> {
  const serviceId = parsePositiveInt(input.serviceId);
  const date = normalizeAppointmentDate(input.date);
  const time = normalizeAppointmentTime(input.time);
  const clientName =
    typeof input.clientName === "string" ? input.clientName.trim() : "";
  const clientPhone =
    typeof input.clientPhone === "string"
      ? normalizePhoneDigits(input.clientPhone)
      : "";
  const clientAddress =
    typeof input.clientAddress === "string" ? input.clientAddress.trim() : "";
  const clientNotes =
    typeof input.clientNotes === "string" ? input.clientNotes.trim() : "";

  if (!serviceId) {
    return { error: "Serviço inválido.", status: 400 };
  }
  if (!date || !time) {
    return { error: "Informe uma data e horário válidos.", status: 400 };
  }
  if (!clientName) {
    return { error: "Informe o nome da cliente.", status: 400 };
  }

  const hasExplicitPrice =
    input.price !== undefined && input.price !== null && input.price !== "";
  let explicitPrice: number | undefined;
  if (hasExplicitPrice) {
    const parsedPrice = parseNonNegativeNumber(input.price);
    if (parsedPrice === null) {
      return {
        error: "Informe um valor válido para o atendimento.",
        status: 400,
      };
    }
    explicitPrice = roundCurrency(parsedPrice);
  }

  const service = await tx.findServiceById(serviceId);
  if (!service) {
    return { error: "Serviço inválido.", status: 400 };
  }

  if (tx.acquireSlotLock) {
    await tx.acquireSlotLock(date, time);
  }

  const existing = await tx.findConflictingAppointment({ date, time });
  if (existing) {
    return { error: SLOT_ALREADY_BOOKED_MESSAGE, status: 409 };
  }

  const includeRemoval =
    Boolean(input.includeRemoval) && !isRemovalServiceName(service.name);
  const removalPrice =
    includeRemoval && explicitPrice === undefined
      ? (await tx.findRemovalAddonPrice?.()) ?? DEFAULT_REMOVAL_PRICE
      : 0;
  const finalServiceName = formatServiceNameWithRemoval(
    service.name,
    includeRemoval
  );
  const finalPrice =
    explicitPrice !== undefined
      ? explicitPrice
      : calculateTotalWithRemoval(
          service.price,
          includeRemoval,
          removalPrice,
          service.name
        );

  await tx.createAppointment({
    serviceId: service.id,
    serviceName: finalServiceName,
    price: finalPrice,
    duration: service.duration,
    date,
    time,
    clientName,
    clientPhone,
    clientAddress,
    clientNotes,
    status: "agendado",
  });

  return { ok: true };
}

export interface StatusUpdateTx {
  acquireSlotLock?: (date: string, time: string) => Promise<void>;
  findAppointmentById: (id: number) => Promise<{
    id: number;
    date: string;
    time: string;
    status: string;
  } | null>;
  findConflictingAppointment: (params: {
    excludeId: number;
    date: string;
    time: string;
  }) => Promise<{ id: number } | null>;
  updateAppointmentStatus: (
    id: number,
    data: {
      status: AppointmentStatus;
      cancelReason: string;
      canceledBy: string;
    }
  ) => Promise<unknown>;
}

export async function executeAppointmentStatusUpdate(
  tx: StatusUpdateTx,
  input: {
    id: unknown;
    status: unknown;
    cancelReason?: unknown;
  }
): Promise<{ ok: true } | { error: string; status: number }> {
  const id = parsePositiveInt(input.id);
  const status = typeof input.status === "string" ? input.status.trim() : "";

  if (!id) {
    return { error: "Agendamento inválido.", status: 400 };
  }
  if (
    !ALLOWED_APPOINTMENT_STATUSES.includes(status as AppointmentStatus)
  ) {
    return { error: "Status de agendamento inválido.", status: 400 };
  }

  const appointment = await tx.findAppointmentById(id);
  if (!appointment) {
    return { error: "Agendamento não encontrado.", status: 404 };
  }

  const nextStatus = status as AppointmentStatus;
  if (isActiveAppointmentStatus(nextStatus)) {
    if (tx.acquireSlotLock) {
      await tx.acquireSlotLock(appointment.date, appointment.time);
    }

    const conflict = await tx.findConflictingAppointment({
      excludeId: appointment.id,
      date: appointment.date,
      time: appointment.time,
    });
    if (conflict) {
      return {
        error: REACTIVATE_SLOT_CONFLICT_MESSAGE,
        status: 409,
      };
    }
  }

  await tx.updateAppointmentStatus(appointment.id, {
    status: nextStatus,
    cancelReason:
      typeof input.cancelReason === "string" ? input.cancelReason : "",
    canceledBy: nextStatus === "cancelado" ? "profissional" : "",
  });

  return { ok: true };
}

export interface AdminEditableAppointment {
  id: number;
  serviceId: number | null;
  serviceName: string;
  price: number;
  duration: string;
  date: string;
  time: string;
  clientName: string;
  clientPhone: string;
  clientAddress: string;
  clientNotes: string;
  status: string;
  cancelReason: string;
  canceledBy: string;
}

export interface AdminAppointmentUpdateTx {
  acquireSlotLock?: (date: string, time: string) => Promise<void>;
  findAppointmentById: (
    id: number
  ) => Promise<AdminEditableAppointment | null>;
  findServiceById: (id: number) => Promise<ManualAppointmentService | null>;
  findRemovalAddonPrice?: () => Promise<number>;
  findConflictingAppointment: (params: {
    excludeId: number;
    date: string;
    time: string;
  }) => Promise<{ id: number } | null>;
  updateAppointment: (
    id: number,
    data: {
      serviceId: number | null;
      serviceName: string;
      price: number;
      duration: string;
      date: string;
      time: string;
      clientName: string;
      clientPhone: string;
      clientAddress: string;
      clientNotes: string;
    }
  ) => Promise<AdminEditableAppointment>;
}

export interface AdminAppointmentUpdateInput {
  id: unknown;
  serviceId?: unknown;
  price?: unknown;
  date: unknown;
  time: unknown;
  clientName: unknown;
  clientPhone?: unknown;
  clientAddress?: unknown;
  clientNotes?: unknown;
  includeRemoval?: unknown;
}

function parseNonNegativeNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim().replace(",", ".");
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

export async function executeAdminAppointmentUpdate(
  tx: AdminAppointmentUpdateTx,
  input: AdminAppointmentUpdateInput
): Promise<
  | { ok: true; appointment: AdminEditableAppointment }
  | { error: string; status: number }
> {
  const id = parsePositiveInt(input.id);
  if (!id) {
    return { error: "Agendamento inválido.", status: 400 };
  }

  const date = normalizeAppointmentDate(input.date);
  const time = normalizeAppointmentTime(input.time);
  if (!date || !time) {
    return { error: "Informe uma data e horário válidos.", status: 400 };
  }

  const clientName =
    typeof input.clientName === "string" ? input.clientName.trim() : "";
  if (!clientName) {
    return { error: "Informe o nome da cliente.", status: 400 };
  }

  let parsedServiceId: number | undefined;
  if (
    input.serviceId !== undefined &&
    input.serviceId !== null &&
    input.serviceId !== ""
  ) {
    const validId = parsePositiveInt(input.serviceId);
    if (!validId) {
      return { error: "Procedimento inválido.", status: 400 };
    }
    parsedServiceId = validId;
  }

  const hasExplicitPrice =
    input.price !== undefined && input.price !== null && input.price !== "";
  let explicitPrice: number | undefined;
  if (hasExplicitPrice) {
    const parsedPrice = parseNonNegativeNumber(input.price);
    if (parsedPrice === null) {
      return { error: "Informe um valor válido para o atendimento.", status: 400 };
    }
    explicitPrice = Math.round(parsedPrice * 100) / 100;
  }

  const appointment = await tx.findAppointmentById(id);
  if (!appointment) {
    return { error: "Agendamento não encontrado.", status: 404 };
  }

  let nextClientPhone = appointment.clientPhone;
  if (input.clientPhone !== undefined) {
    if (typeof input.clientPhone !== "string") {
      return {
        error: "Informe um WhatsApp válido com DDD (10 ou 11 dígitos).",
        status: 400,
      };
    }
    const normalizedPhone = normalizePhoneDigits(input.clientPhone);
    if (
      normalizedPhone.length > 0 &&
      (normalizedPhone.length < 10 || normalizedPhone.length > 11)
    ) {
      return {
        error: "Informe um WhatsApp válido com DDD (10 ou 11 dígitos).",
        status: 400,
      };
    }
    nextClientPhone = normalizedPhone;
  }

  const nextClientAddress =
    typeof input.clientAddress === "string"
      ? input.clientAddress.trim()
      : appointment.clientAddress;
  const nextClientNotes =
    typeof input.clientNotes === "string"
      ? input.clientNotes.trim()
      : appointment.clientNotes;

  let nextServiceId = appointment.serviceId;
  let baseServiceName = stripRemovalSuffix(appointment.serviceName);
  let nextDuration = appointment.duration;
  const currentHasRemoval = hasRemovalAddon(appointment.serviceName);
  let defaultBasePrice = appointment.price;
  let serviceWasReplaced = false;

  if (
    parsedServiceId !== undefined &&
    parsedServiceId !== appointment.serviceId
  ) {
    const service = await tx.findServiceById(parsedServiceId);
    if (!service) {
      return { error: "Procedimento inválido.", status: 400 };
    }
    nextServiceId = service.id;
    baseServiceName = stripRemovalSuffix(service.name);
    nextDuration = service.duration;
    defaultBasePrice = service.price;
    serviceWasReplaced = true;
  }

  const effectiveIncludeRemoval =
    typeof input.includeRemoval === "boolean"
      ? input.includeRemoval && !isRemovalServiceName(baseServiceName)
      : currentHasRemoval && !isRemovalServiceName(baseServiceName);

  const nextServiceName = formatServiceNameWithRemoval(
    baseServiceName,
    effectiveIncludeRemoval
  );

  let nextPrice: number;
  if (explicitPrice !== undefined) {
    nextPrice = explicitPrice;
  } else if (serviceWasReplaced) {
    const removalPrice = effectiveIncludeRemoval
      ? (await tx.findRemovalAddonPrice?.()) ?? DEFAULT_REMOVAL_PRICE
      : 0;
    nextPrice = calculateTotalWithRemoval(
      defaultBasePrice,
      effectiveIncludeRemoval,
      removalPrice,
      baseServiceName
    );
  } else if (effectiveIncludeRemoval !== currentHasRemoval) {
    const removalPrice =
      (await tx.findRemovalAddonPrice?.()) ?? DEFAULT_REMOVAL_PRICE;
    nextPrice = effectiveIncludeRemoval
      ? roundCurrency(appointment.price + removalPrice)
      : Math.max(0, roundCurrency(appointment.price - removalPrice));
  } else {
    nextPrice = appointment.price;
  }

  const currentTime = normalizeAppointmentTime(appointment.time) ?? appointment.time;
  const dateTimeChanged = date !== appointment.date || time !== currentTime;

  if (isActiveAppointmentStatus(appointment.status) && dateTimeChanged) {
    if (tx.acquireSlotLock) {
      await tx.acquireSlotLock(date, time);
    }

    const conflict = await tx.findConflictingAppointment({
      excludeId: appointment.id,
      date,
      time,
    });
    if (conflict) {
      return { error: SLOT_ALREADY_BOOKED_MESSAGE, status: 409 };
    }
  }

  const updated = await tx.updateAppointment(appointment.id, {
    serviceId: nextServiceId,
    serviceName: nextServiceName,
    price: nextPrice,
    duration: nextDuration,
    date,
    time,
    clientName,
    clientPhone: nextClientPhone,
    clientAddress: nextClientAddress,
    clientNotes: nextClientNotes,
  });

  return { ok: true, appointment: updated };
}
