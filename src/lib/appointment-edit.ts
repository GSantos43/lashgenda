import {
  parseSlots,
  parseWeeklySlots,
  slotsForWeekday,
  weekdayForDate,
} from "./schedule";
import {
  DEFAULT_REMOVAL_PRICE,
  calculateTotalWithRemoval,
  formatServiceNameWithRemoval,
  hasRemovalAddon,
  isRemovalServiceName,
  roundCurrency,
  stripRemovalSuffix,
} from "./removal-addon";

export interface AppointmentRecord {
  id: number;
  serviceId: number | null;
  serviceName: string;
  price: number;
  duration: string;
  date: string;
  time: string;
  clientName: string;
  clientPhone: string;
  clientAddress?: string;
  clientNotes?: string;
  status: string;
  loyaltyFreeMaintenanceUsed?: boolean;
}

export interface ServiceRecord {
  id: number;
  name: string;
  price: number;
  duration: string;
  active: boolean;
}

export interface StudioScheduleConfig {
  minAdvanceHours?: number | null;
  availableSlotsJson?: string | null;
  weeklySlotsJson?: string | null;
}

export interface ScheduleBlockRecord {
  type: string;
  startTime: string;
  endTime: string;
}

export interface AppointmentEditTx {
  acquireSlotLock?: (date: string, time: string) => Promise<void>;
  findAppointmentById(id: number): Promise<AppointmentRecord | null>;
  findServiceById(id: number): Promise<ServiceRecord | null>;
  findRemovalAddonPrice?: () => Promise<number>;
  findStudioConfig(): Promise<StudioScheduleConfig | null>;
  findScheduleBlocksByDate(date: string): Promise<ScheduleBlockRecord[]>;
  findConflictingAppointment(params: {
    excludeId: number;
    date: string;
    time: string;
  }): Promise<{ id: number } | null>;
  updateAppointment(
    id: number,
    data: {
      date: string;
      time: string;
      serviceId?: number;
      serviceName?: string;
      price?: number;
      duration?: string;
    }
  ): Promise<AppointmentRecord>;
  createWhatsappEvent(data: {
    type: string;
    appointmentId: number;
    clientName: string;
    clientPhone: string;
    serviceName: string;
    date: string;
    time: string;
    message: string;
  }): Promise<unknown>;
}

export interface ParsedAppointmentEditInput {
  id: number;
  clientPhone: string;
  date: string;
  time: string;
  serviceId?: number;
  includeRemoval?: boolean;
}

export interface AppointmentEditSuccess {
  appointment: AppointmentRecord;
  changes: {
    dateTimeChanged: boolean;
    serviceChanged: boolean;
    removalChanged?: boolean;
  };
  pushPayload: {
    title: string;
    body: string;
    url: string;
    tag: string;
  };
}

export interface AppointmentEditError {
  error: string;
  status: number;
}

export type AppointmentEditResult = AppointmentEditSuccess | AppointmentEditError;

export interface EditableSlotInput {
  time: string;
  available: boolean;
}

export interface EditableTimeOption {
  time: string;
  isCurrent: boolean;
}

function normalizePhoneDigits(phone: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) {
    return digits.slice(2);
  }
  return digits;
}

function formatCurrencyBR(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value || 0);
}

function formatDateBR(date: string): string {
  return date.split("-").reverse().join("/");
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

export function timeToMinutes(value: string): number {
  const [h, m] = (value || "00:00").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function getBrazilNowParts(now: Date = new Date()): {
  date: string;
  time: string;
} {
  const formatted = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
  const [date, rawTime] = formatted.split(" ");
  const time = rawTime?.startsWith("24:") ? `00:${rawTime.slice(3)}` : rawTime;
  return { date, time };
}

export function parseAppointmentEditInput(
  body: unknown
): { input: ParsedAppointmentEditInput } | AppointmentEditError {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Informe uma data e horário válidos.", status: 400 };
  }

  const record = body as Record<string, unknown>;
  const id = parsePositiveInt(record.id);
  const phone =
    typeof record.clientPhone === "string"
      ? normalizePhoneDigits(record.clientPhone)
      : "";
  const date = typeof record.date === "string" ? record.date.trim() : "";
  const time = typeof record.time === "string" ? record.time.trim() : "";

  if (
    !id ||
    phone.length < 10 ||
    phone.length > 11 ||
    weekdayForDate(date) === null ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  ) {
    return { error: "Informe uma data e horário válidos.", status: 400 };
  }

  let serviceId: number | undefined;
  if (
    record.serviceId !== undefined &&
    record.serviceId !== null &&
    record.serviceId !== ""
  ) {
    const parsedServiceId = parsePositiveInt(record.serviceId);
    if (!parsedServiceId) {
      return { error: "Selecione um procedimento válido.", status: 400 };
    }
    serviceId = parsedServiceId;
  }

  let includeRemoval: boolean | undefined;
  if (record.includeRemoval !== undefined && record.includeRemoval !== null) {
    if (typeof record.includeRemoval !== "boolean") {
      return { error: "Opção de remoção inválida.", status: 400 };
    }
    includeRemoval = record.includeRemoval;
  }

  return {
    input: {
      id,
      clientPhone: phone,
      date,
      time,
      serviceId,
      ...(includeRemoval !== undefined ? { includeRemoval } : {}),
    },
  };
}

export async function executeAppointmentEdit(
  tx: AppointmentEditTx,
  input: ParsedAppointmentEditInput,
  now: Date = new Date()
): Promise<AppointmentEditResult> {
  const appointment = await tx.findAppointmentById(input.id);
  if (!appointment || appointment.clientPhone !== input.clientPhone) {
    return {
      error: "Agendamento não encontrado para este número de WhatsApp.",
      status: 404,
    };
  }

  if (appointment.status !== "agendado") {
    return {
      error: "Este agendamento já foi cancelado ou concluído.",
      status: 409,
    };
  }

  const dateTimeChanged =
    input.date !== appointment.date || input.time !== appointment.time;

  let nextService: ServiceRecord | null = null;
  const serviceChanged =
    input.serviceId !== undefined && input.serviceId !== appointment.serviceId;

  if (serviceChanged && input.serviceId !== undefined) {
    const foundService = await tx.findServiceById(input.serviceId);
    if (!foundService || !foundService.active) {
      return {
        error: "Procedimento selecionado não encontrado ou indisponível.",
        status: 404,
      };
    }
    nextService = foundService;
  }

  const currentHasRemoval = hasRemovalAddon(appointment.serviceName);
  const targetBaseName = nextService
    ? nextService.name
    : stripRemovalSuffix(appointment.serviceName);
  const targetIncludeRemoval =
    input.includeRemoval !== undefined
      ? input.includeRemoval && !isRemovalServiceName(targetBaseName)
      : currentHasRemoval && !isRemovalServiceName(targetBaseName);
  const removalChanged = targetIncludeRemoval !== currentHasRemoval;

  if (!dateTimeChanged && !serviceChanged && !removalChanged) {
    return {
      error: "Altere o procedimento, a data ou o horário para salvar.",
      status: 400,
    };
  }

  const { date: nowDate, time: nowTime } = getBrazilNowParts(now);

  if (
    appointment.date < nowDate ||
    (appointment.date === nowDate &&
      timeToMinutes(appointment.time) <= timeToMinutes(nowTime))
  ) {
    return {
      error: "Não é possível alterar um agendamento que já passou.",
      status: 409,
    };
  }

  if (dateTimeChanged) {
    if (tx.acquireSlotLock) {
      await tx.acquireSlotLock(input.date, input.time);
    }

    const config = await tx.findStudioConfig();
    const weekday = weekdayForDate(input.date);
    if (weekday === null) {
      return { error: "Informe uma data e horário válidos.", status: 400 };
    }

    const slots = slotsForWeekday(
      parseWeeklySlots(config?.weeklySlotsJson),
      weekday,
      parseSlots(config?.availableSlotsJson)
    );
    const minAdvanceHours = config?.minAdvanceHours ?? 1;

    if (
      !slots.includes(input.time) ||
      input.date < nowDate ||
      (input.date === nowDate &&
        timeToMinutes(input.time) <
          timeToMinutes(nowTime) + minAdvanceHours * 60)
    ) {
      return { error: "Este horário não está disponível.", status: 409 };
    }

    const blocks = await tx.findScheduleBlocksByDate(input.date);
    const isBlocked = blocks.some(
      (block) =>
        block.type === "dia" ||
        (block.type === "horario" &&
          Boolean(block.startTime) &&
          Boolean(block.endTime) &&
          timeToMinutes(input.time) >= timeToMinutes(block.startTime) &&
          timeToMinutes(input.time) < timeToMinutes(block.endTime))
    );
    if (isBlocked) {
      return { error: "Este horário está bloqueado.", status: 409 };
    }

    const occupied = await tx.findConflictingAppointment({
      excludeId: appointment.id,
      date: input.date,
      time: input.time,
    });
    if (occupied) {
      return {
        error: "Este horário acabou de ser reservado. Escolha outro.",
        status: 409,
      };
    }
  }

  const updateData: {
    date: string;
    time: string;
    serviceId?: number;
    serviceName?: string;
    price?: number;
    duration?: string;
  } = {
    date: input.date,
    time: input.time,
  };

  if (serviceChanged && nextService) {
    const removalPrice = targetIncludeRemoval
      ? (await tx.findRemovalAddonPrice?.()) ?? DEFAULT_REMOVAL_PRICE
      : 0;
    updateData.serviceId = nextService.id;
    updateData.serviceName = formatServiceNameWithRemoval(
      nextService.name,
      targetIncludeRemoval
    );
    const baseServicePrice = appointment.loyaltyFreeMaintenanceUsed
      ? 0
      : nextService.price;
    updateData.price = calculateTotalWithRemoval(
      baseServicePrice,
      targetIncludeRemoval,
      removalPrice,
      nextService.name
    );
    updateData.duration = nextService.duration;
  } else if (removalChanged) {
    const removalPrice =
      (await tx.findRemovalAddonPrice?.()) ?? DEFAULT_REMOVAL_PRICE;
    const basePrice = currentHasRemoval
      ? Math.max(0, roundCurrency(appointment.price - removalPrice))
      : appointment.price;

    updateData.serviceName = formatServiceNameWithRemoval(
      targetBaseName,
      targetIncludeRemoval
    );
    updateData.price = calculateTotalWithRemoval(
      basePrice,
      targetIncludeRemoval,
      removalPrice,
      targetBaseName
    );
  }

  const updated = await tx.updateAppointment(appointment.id, updateData);

  const oldDateBR = formatDateBR(appointment.date);
  const newDateBR = formatDateBR(updated.date);

  let eventMessage: string;
  let pushTitle: string;
  let pushBody: string;

  const procedureUpdated = serviceChanged || removalChanged;

  if (procedureUpdated && dateTimeChanged) {
    eventMessage = `📅 *Agendamento alterado pela cliente*\nCliente: ${appointment.clientName}\nProcedimento: ${appointment.serviceName} → ${updated.serviceName} (${formatCurrencyBR(updated.price)})\nDe: ${oldDateBR} às ${appointment.time}\nPara: ${newDateBR} às ${updated.time}`;
    pushTitle = "Agendamento alterado";
    pushBody = `${updated.clientName} alterou para ${updated.serviceName} em ${newDateBR} às ${updated.time}.`;
  } else if (procedureUpdated) {
    eventMessage = `✨ *Procedimento alterado pela cliente*\nCliente: ${appointment.clientName}\nDe: ${appointment.serviceName} (${formatCurrencyBR(appointment.price)})\nPara: ${updated.serviceName} (${formatCurrencyBR(updated.price)})\nData: ${newDateBR} às ${updated.time}`;
    pushTitle = "Procedimento alterado";
    pushBody = `${updated.clientName} trocou o procedimento de ${appointment.serviceName} para ${updated.serviceName} (${newDateBR} às ${updated.time}).`;
  } else {
    eventMessage = `📅 *Horário alterado pela cliente*\nCliente: ${appointment.clientName}\nProcedimento: ${updated.serviceName}\nDe: ${oldDateBR} às ${appointment.time}\nPara: ${newDateBR} às ${updated.time}`;
    pushTitle = "Horário alterado";
    pushBody = `${updated.clientName} remarcou ${updated.serviceName} para ${newDateBR} às ${updated.time}.`;
  }

  await tx.createWhatsappEvent({
    type: "remarcacao_cliente",
    appointmentId: appointment.id,
    clientName: appointment.clientName,
    clientPhone: input.clientPhone,
    serviceName: updated.serviceName,
    date: updated.date,
    time: updated.time,
    message: eventMessage,
  });

  return {
    appointment: updated,
    changes: {
      dateTimeChanged,
      serviceChanged,
      ...(removalChanged ? { removalChanged: true } : {}),
    },
    pushPayload: {
      title: pushTitle,
      body: pushBody,
      url: `/atendimento/${updated.id}`,
      tag: `appointment-${updated.id}`,
    },
  };
}

export function buildEditableTimeOptions(params: {
  editDate: string;
  appointmentDate: string;
  appointmentTime: string;
  slots: EditableSlotInput[];
}): EditableTimeOption[] {
  const { editDate, appointmentDate, appointmentTime, slots } = params;
  const isSameDate = Boolean(editDate && editDate === appointmentDate);
  const byTime = new Map<string, EditableTimeOption>();

  for (const slot of slots) {
    if (!slot.available) continue;
    byTime.set(slot.time, {
      time: slot.time,
      isCurrent: isSameDate && slot.time === appointmentTime,
    });
  }

  if (isSameDate && appointmentTime && !byTime.has(appointmentTime)) {
    byTime.set(appointmentTime, {
      time: appointmentTime,
      isCurrent: true,
    });
  }

  return Array.from(byTime.values()).sort((a, b) =>
    a.time.localeCompare(b.time)
  );
}

export function hasAppointmentEditChanges(params: {
  appointment: {
    date: string;
    time: string;
    serviceId?: number | null;
    serviceName?: string;
  };
  editDate: string;
  editTime: string;
  editServiceId: string;
  editIncludeRemoval?: boolean;
}): boolean {
  const { appointment, editDate, editTime, editServiceId, editIncludeRemoval } =
    params;
  if (!editDate || !editTime) return false;

  const dateTimeChanged =
    editDate !== appointment.date || editTime !== appointment.time;
  const parsedServiceId = parsePositiveInt(editServiceId);
  const serviceChanged = Boolean(
    parsedServiceId !== null && parsedServiceId !== (appointment.serviceId ?? null)
  );
  const removalChanged =
    typeof editIncludeRemoval === "boolean" &&
    editIncludeRemoval !== hasRemovalAddon(appointment.serviceName);

  return dateTimeChanged || serviceChanged || removalChanged;
}
