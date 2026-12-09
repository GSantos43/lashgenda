import { getBrazilNowParts, timeToMinutes } from "./appointment-edit";
import {
  isActiveAppointmentStatus,
  normalizeAppointmentTime,
} from "./appointment-slot";
import { getMonthBounds } from "./finance-summary";
import {
  normalizeSlots,
  slotsForWeekday,
  weekdayForDate,
  type WeeklySlots,
} from "./schedule";

export type AvailabilityScope = "mes" | "semana" | "dia";
export type AvailabilityPeriodOfDay = "todos" | "manha" | "tarde" | "noite";
export type AvailabilitySortOption =
  | "date_asc"
  | "date_desc"
  | "slots_desc"
  | "slots_asc";

export interface AvailabilityAppointmentLike {
  date: string;
  time: string;
  status: string;
}

export interface AvailabilityBlockLike {
  date: string;
  type: string;
  startTime: string;
  endTime: string;
  reason?: string;
}

export interface SlotStatusItem {
  time: string;
  available: boolean;
  reason: string;
  period: "manha" | "tarde" | "noite";
}

export interface DayAvailability {
  date: string;
  weekday: number;
  isToday: boolean;
  isPastDate: boolean;
  isFullDayBlocked: boolean;
  isClosedWeekday: boolean;
  blockReason: string;
  allSlots: SlotStatusItem[];
  availableSlots: string[];
  unfilteredAvailableCount: number;
  totalConfiguredSlots: number;
  occupiedCount: number;
  availableCount: number;
}

const WEEKDAYS_ABBR_PT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatUTCDate(dt: Date): string {
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(
    dt.getUTCDate()
  )}`;
}

export function getSlotPeriod(time: string): "manha" | "tarde" | "noite" {
  const minutes = timeToMinutes(time);
  if (minutes < 12 * 60) return "manha";
  if (minutes < 18 * 60) return "tarde";
  return "noite";
}

export function shiftDateStr(dateStr: string, deltaDays: number): string {
  if (weekdayForDate(dateStr) === null) return dateStr;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return formatUTCDate(dt);
}

export function getDatesForAvailabilityScope(params: {
  scope: AvailabilityScope;
  monthYear: string;
  weekStartDate: string;
  selectedDate: string;
  todayStr: string;
  hidePastDays?: boolean;
}): string[] {
  const {
    scope,
    monthYear,
    weekStartDate,
    selectedDate,
    todayStr,
    hidePastDays = scope !== "dia",
  } = params;

  if (scope === "dia") {
    const target = weekdayForDate(selectedDate) !== null ? selectedDate : todayStr;
    return weekdayForDate(target) !== null ? [target] : [];
  }

  if (scope === "semana") {
    const start = weekdayForDate(weekStartDate) !== null ? weekStartDate : todayStr;
    if (weekdayForDate(start) === null) return [];
    const dates: string[] = [];
    for (let offset = 0; offset < 7; offset += 1) {
      const date = shiftDateStr(start, offset);
      if (hidePastDays && todayStr && date < todayStr) continue;
      dates.push(date);
    }
    return dates;
  }

  // scope === "mes"
  const bounds = getMonthBounds(monthYear || todayStr.slice(0, 7));
  const lastDay = Number(bounds.end.slice(8, 10));
  const dates: string[] = [];
  for (let day = 1; day <= lastDay; day += 1) {
    const date = `${bounds.monthYear}-${pad2(day)}`;
    if (hidePastDays && todayStr && date < todayStr) continue;
    dates.push(date);
  }
  return dates;
}

export function computeDayAvailability(params: {
  date: string;
  defaultSlots: string[];
  weeklySlots: WeeklySlots;
  minAdvanceHours: number;
  dayAppointments: AvailabilityAppointmentLike[];
  dayBlocks: AvailabilityBlockLike[];
  todayStr: string;
  currentTimeStr: string;
  periodOfDay?: AvailabilityPeriodOfDay;
}): DayAvailability {
  const {
    date,
    defaultSlots,
    weeklySlots,
    minAdvanceHours,
    dayAppointments,
    dayBlocks,
    todayStr,
    currentTimeStr,
    periodOfDay = "todos",
  } = params;

  const weekday = weekdayForDate(date) ?? 0;
  const isToday = date === todayStr;
  const isPastDate = Boolean(todayStr && date < todayStr);
  const configuredSlots = normalizeSlots(
    slotsForWeekday(weeklySlots, weekday, normalizeSlots(defaultSlots))
  );

  const fullDayBlock = dayBlocks.find((b) => b.type === "dia");
  const isFullDayBlocked = Boolean(fullDayBlock);
  const isClosedWeekday = !isFullDayBlocked && configuredSlots.length === 0;

  let blockReason = "";
  if (fullDayBlock) {
    blockReason = fullDayBlock.reason || "Agenda fechada neste dia";
  } else if (isClosedWeekday) {
    blockReason = "Não há atendimento neste dia da semana.";
  } else if (isPastDate) {
    blockReason = "Esta data já passou.";
  }

  if (isFullDayBlocked || isClosedWeekday || isPastDate) {
    return {
      date,
      weekday,
      isToday,
      isPastDate,
      isFullDayBlocked,
      isClosedWeekday,
      blockReason,
      allSlots: [],
      availableSlots: [],
      unfilteredAvailableCount: 0,
      totalConfiguredSlots: configuredSlots.length,
      occupiedCount: 0,
      availableCount: 0,
    };
  }

  const bookedTimes = new Set<string>();
  for (const appt of dayAppointments) {
    if (!isActiveAppointmentStatus(appt.status)) continue;
    const normalizedTime = normalizeAppointmentTime(appt.time) ?? appt.time;
    bookedTimes.add(normalizedTime);
  }

  const periodBlocks = dayBlocks.filter((b) => b.type === "horario");
  const currentMinutes = timeToMinutes(currentTimeStr);
  const advanceMinutes = Math.max(0, Number(minAdvanceHours) || 0) * 60;

  let occupiedCount = 0;

  const allSlots: SlotStatusItem[] = configuredSlots.map((time) => {
    const slotMin = timeToMinutes(time);
    const isBooked = bookedTimes.has(time);
    if (isBooked) occupiedCount += 1;

    const isBlockedByPeriod = periodBlocks.some((b) => {
      const start = timeToMinutes(b.startTime);
      const end = timeToMinutes(b.endTime);
      return slotMin >= start && slotMin < end;
    });

    const isPastAdvance = isToday && slotMin < currentMinutes + advanceMinutes;

    const available = !isBooked && !isBlockedByPeriod && !isPastAdvance;
    let reason = "";
    if (isBooked) reason = "Ocupado";
    else if (isBlockedByPeriod) reason = "Bloqueado";
    else if (isPastAdvance) reason = "Horário encerrado";

    return {
      time,
      available,
      reason,
      period: getSlotPeriod(time),
    };
  });

  const allAvailableSlots = allSlots.filter((s) => s.available);
  const filteredAvailableSlots =
    periodOfDay === "todos"
      ? allAvailableSlots.map((s) => s.time)
      : allAvailableSlots
          .filter((s) => s.period === periodOfDay)
          .map((s) => s.time);

  return {
    date,
    weekday,
    isToday,
    isPastDate: false,
    isFullDayBlocked: false,
    isClosedWeekday: false,
    blockReason: "",
    allSlots,
    availableSlots: filteredAvailableSlots,
    unfilteredAvailableCount: allAvailableSlots.length,
    totalConfiguredSlots: configuredSlots.length,
    occupiedCount,
    availableCount: filteredAvailableSlots.length,
  };
}

export function buildAvailableDaysList(params: {
  dates: string[];
  defaultSlots: string[];
  weeklySlots: WeeklySlots;
  minAdvanceHours: number;
  appointments: AvailabilityAppointmentLike[];
  blocks: AvailabilityBlockLike[];
  todayStr?: string;
  currentTimeStr?: string;
  periodOfDay?: AvailabilityPeriodOfDay;
  selectedWeekdays?: number[];
  onlyAvailableDays?: boolean;
  sortBy?: AvailabilitySortOption;
}): DayAvailability[] {
  const nowParts = getBrazilNowParts();
  const todayStr = params.todayStr ?? nowParts.date;
  const currentTimeStr = params.currentTimeStr ?? nowParts.time;
  const periodOfDay = params.periodOfDay ?? "todos";
  const selectedWeekdays = params.selectedWeekdays ?? [];
  const onlyAvailableDays = params.onlyAvailableDays ?? true;
  const sortBy = params.sortBy ?? "date_asc";

  const appointmentsByDate = new Map<string, AvailabilityAppointmentLike[]>();
  for (const appt of params.appointments) {
    const list = appointmentsByDate.get(appt.date);
    if (list) list.push(appt);
    else appointmentsByDate.set(appt.date, [appt]);
  }

  const blocksByDate = new Map<string, AvailabilityBlockLike[]>();
  for (const blk of params.blocks) {
    const list = blocksByDate.get(blk.date);
    if (list) list.push(blk);
    else blocksByDate.set(blk.date, [blk]);
  }

  const weekdayFilterSet =
    selectedWeekdays.length > 0 ? new Set(selectedWeekdays) : null;

  const days: DayAvailability[] = [];
  for (const date of params.dates) {
    const weekday = weekdayForDate(date);
    if (weekday === null) continue;
    if (weekdayFilterSet && !weekdayFilterSet.has(weekday)) continue;

    const item = computeDayAvailability({
      date,
      defaultSlots: params.defaultSlots,
      weeklySlots: params.weeklySlots,
      minAdvanceHours: params.minAdvanceHours,
      dayAppointments: appointmentsByDate.get(date) || [],
      dayBlocks: blocksByDate.get(date) || [],
      todayStr,
      currentTimeStr,
      periodOfDay,
    });

    if (onlyAvailableDays && item.availableCount === 0) continue;
    days.push(item);
  }

  return days.sort((a, b) => {
    switch (sortBy) {
      case "date_desc":
        return b.date.localeCompare(a.date);
      case "slots_desc":
        return (
          b.availableCount - a.availableCount || a.date.localeCompare(b.date)
        );
      case "slots_asc":
        return (
          a.availableCount - b.availableCount || a.date.localeCompare(b.date)
        );
      case "date_asc":
      default:
        return a.date.localeCompare(b.date);
    }
  });
}

export function formatAvailableSlotsShareText(days: DayAvailability[]): string {
  const daysWithSlots = days.filter((d) => d.availableSlots.length > 0);
  if (daysWithSlots.length === 0) return "";

  const lines = daysWithSlots.map((day) => {
    const [, month, dayNum] = day.date.split("-");
    const weekdayAbbr = WEEKDAYS_ABBR_PT[day.weekday] || "";
    const todaySuffix = day.isToday ? " (Hoje)" : "";
    return `• ${weekdayAbbr}, ${dayNum}/${month}${todaySuffix}: ${day.availableSlots.join(", ")}`;
  });

  return `Horários disponíveis:\n\n${lines.join("\n")}`;
}
