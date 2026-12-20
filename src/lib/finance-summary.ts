export type FinancePeriodFilter = "mes" | "semana";

export interface FinanceAppointmentLike {
  date: string;
  time?: string;
  status: string;
  price: number;
  loyaltyFreeMaintenanceUsed?: boolean;
}

export interface MonthBounds {
  monthYear: string;
  year: number;
  monthIndex: number; // 0-11
  start: string;
  end: string;
}

export interface WeekBounds {
  start: string;
  end: string;
}

export interface FinanceSummary<T extends FinanceAppointmentLike> {
  filter: FinancePeriodFilter;
  start: string;
  end: string;
  periodAppointments: T[];
  completedAppointments: T[];
  scheduledAppointments: T[];
  billableAppointments: T[];
  received: number;
  remaining: number;
  total: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatUTCDate(dt: Date): string {
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(
    dt.getUTCDate()
  )}`;
}

export function getMonthBounds(monthYear: string): MonthBounds {
  const match = /^(\d{4})-(\d{2})$/.exec((monthYear || "").trim());
  const rawYear = match ? Number(match[1]) : 2026;
  const rawMonth = match ? Number(match[2]) : 1;
  const year = Number.isInteger(rawYear) && rawYear >= 1970 ? rawYear : 2026;
  const month =
    Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12
      ? rawMonth
      : 1;
  const monthIndex = month - 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const normalizedMonthYear = `${year}-${pad2(month)}`;

  return {
    monthYear: normalizedMonthYear,
    year,
    monthIndex,
    start: `${normalizedMonthYear}-01`,
    end: `${normalizedMonthYear}-${pad2(lastDay)}`,
  };
}

export function shiftMonthYear(monthYear: string, delta: number): string {
  const { year, monthIndex } = getMonthBounds(monthYear);
  const next = new Date(Date.UTC(year, monthIndex + delta, 1));
  return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}`;
}

export function getWeekBounds(refDateStr: string): WeekBounds {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((refDateStr || "").trim());
  if (!match) {
    return { start: "2026-01-01", end: "2026-01-07" };
  }
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const day = dt.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(dt);
  monday.setUTCDate(dt.getUTCDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);

  return {
    start: formatUTCDate(monday),
    end: formatUTCDate(sunday),
  };
}

export function calculateFinanceSummary<T extends FinanceAppointmentLike>(params: {
  appointments: T[];
  filter: FinancePeriodFilter;
  monthYear: string;
  weekRefDate: string;
}): FinanceSummary<T> {
  const { appointments, filter, monthYear, weekRefDate } = params;
  const bounds =
    filter === "mes" ? getMonthBounds(monthYear) : getWeekBounds(weekRefDate);

  const periodAppointments = appointments.filter(
    (a) => a.date >= bounds.start && a.date <= bounds.end
  );
  const nonPromotionalAppointments = periodAppointments.filter(
    (a) => !a.loyaltyFreeMaintenanceUsed
  );
  const completedAppointments = nonPromotionalAppointments.filter(
    (a) => a.status === "concluido"
  );
  const scheduledAppointments = nonPromotionalAppointments.filter(
    (a) => a.status === "agendado"
  );
  const billableAppointments = nonPromotionalAppointments
    .filter((a) => a.status === "concluido" || a.status === "agendado")
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.time || "").localeCompare(a.time || "");
    });

  const roundCurrency = (value: number) => Math.round(value * 100) / 100;

  const received = roundCurrency(
    completedAppointments.reduce(
      (acc, cur) => acc + (Number(cur.price) || 0),
      0
    )
  );
  const remaining = roundCurrency(
    scheduledAppointments.reduce(
      (acc, cur) => acc + (Number(cur.price) || 0),
      0
    )
  );
  const total = roundCurrency(received + remaining);

  return {
    filter,
    start: bounds.start,
    end: bounds.end,
    periodAppointments,
    completedAppointments,
    scheduledAppointments,
    billableAppointments,
    received,
    remaining,
    total,
  };
}
