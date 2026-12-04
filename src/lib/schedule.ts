export type WeeklySlots = Record<string, string[]>;

const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function normalizeSlots(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return Array.from(
    new Set(
      value
        .filter((slot): slot is string => typeof slot === "string")
        .map((slot) => slot.trim())
        .filter((slot) => TIME_PATTERN.test(slot))
    )
  ).sort();
}

export function parseSlots(raw: string | null | undefined): string[] {
  try {
    return normalizeSlots(JSON.parse(raw || "[]"));
  } catch {
    return [];
  }
}

export function normalizeWeeklySlots(value: unknown): WeeklySlots | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const weeklySlots: WeeklySlots = {};
  for (let day = 0; day < 7; day += 1) {
    const key = String(day);
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      weeklySlots[key] = normalizeSlots((value as Record<string, unknown>)[key]);
    }
  }
  return weeklySlots;
}

export function parseWeeklySlots(raw: string | null | undefined): WeeklySlots {
  try {
    return normalizeWeeklySlots(JSON.parse(raw || "{}")) || {};
  } catch {
    return {};
  }
}

export function weekdayForDate(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [year, month, day] = date.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return parsed.getUTCDay();
}

export function slotsForWeekday(
  weeklySlots: WeeklySlots,
  weekday: number,
  fallbackSlots: string[]
): string[] {
  const key = String(weekday);
  return Object.prototype.hasOwnProperty.call(weeklySlots, key)
    ? weeklySlots[key]
    : fallbackSlots;
}
