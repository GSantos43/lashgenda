export interface MonthlyAgendaAppointment {
  date: string;
  status: string;
}

export interface MonthlyAgendaBlock {
  date: string;
  type: string;
  startTime: string;
  endTime: string;
  reason: string;
}

export interface MonthlyAgendaDay {
  dayNumber: number;
  dayStr: string;
  fullDate: string;
  weekdayIndex: number;
  count: number;
  isToday: boolean;
  isSelected: boolean;
  blockType: "dia" | "horario" | "";
  blockReason: string;
}

export interface MonthlyAgendaResult {
  year: number;
  monthIndex: number;
  totalRemainingPending: number;
  remainingDays: MonthlyAgendaDay[];
  visibleDays: MonthlyAgendaDay[];
}

export function isRemainingPendingAppointment(
  appt: MonthlyAgendaAppointment,
  currentYM: string,
  todayStr: string
): boolean {
  if (appt.status !== "agendado") return false;
  if (!appt.date.startsWith(currentYM)) return false;
  if (todayStr && appt.date < todayStr) return false;
  return true;
}

export function buildMonthlyAgendaView(params: {
  currentYM: string;
  todayStr: string;
  selectedDate: string;
  onlyScheduledDays: boolean;
  appointments: MonthlyAgendaAppointment[];
  blocks: MonthlyAgendaBlock[];
}): MonthlyAgendaResult {
  const {
    currentYM,
    todayStr,
    selectedDate,
    onlyScheduledDays,
    appointments,
    blocks,
  } = params;

  const [yNum, mNum] = currentYM.split("-").map(Number);
  const year = yNum || 2026;
  const monthIndex = (mNum || 1) - 1;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  const countByDate: Record<string, number> = {};
  let totalRemainingPending = 0;

  for (const appt of appointments) {
    if (isRemainingPendingAppointment(appt, currentYM, todayStr)) {
      countByDate[appt.date] = (countByDate[appt.date] || 0) + 1;
      totalRemainingPending += 1;
    }
  }

  const blockedDateMap: Record<
    string,
    { type: "dia" | "horario"; reason: string }
  > = {};
  for (const blk of blocks) {
    if (!blk.date.startsWith(currentYM)) continue;
    const existing = blockedDateMap[blk.date];
    if (blk.type === "dia") {
      blockedDateMap[blk.date] = {
        type: "dia",
        reason: blk.reason || "Folga",
      };
    } else if (!existing) {
      blockedDateMap[blk.date] = {
        type: "horario",
        reason: `${blk.startTime} às ${blk.endTime}${
          blk.reason ? ` • ${blk.reason}` : ""
        }`,
      };
    }
  }

  const mStr = String(monthIndex + 1).padStart(2, "0");
  const remainingDays: MonthlyAgendaDay[] = [];

  for (let dayNumber = 1; dayNumber <= daysInMonth; dayNumber += 1) {
    const dayStr = String(dayNumber).padStart(2, "0");
    const fullDate = `${year}-${mStr}-${dayStr}`;

    if (todayStr && fullDate < todayStr) {
      continue;
    }

    const weekdayIndex = new Date(year, monthIndex, dayNumber).getDay();
    const blockInfo = blockedDateMap[fullDate];

    remainingDays.push({
      dayNumber,
      dayStr,
      fullDate,
      weekdayIndex,
      count: countByDate[fullDate] || 0,
      isToday: Boolean(todayStr) && fullDate === todayStr,
      isSelected: fullDate === selectedDate,
      blockType: blockInfo?.type || "",
      blockReason: blockInfo?.reason || "",
    });
  }

  const visibleDays = onlyScheduledDays
    ? remainingDays.filter((d) => d.count > 0)
    : remainingDays;

  return {
    year,
    monthIndex,
    totalRemainingPending,
    remainingDays,
    visibleDays,
  };
}
