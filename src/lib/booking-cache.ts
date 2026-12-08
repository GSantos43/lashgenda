import type { StorageLike } from "./home-cache";

export interface BookingCacheConfig {
  studioName: string;
  professionalName: string;
  whatsapp: string;
  logoUrl: string;
  minAdvanceHours: number;
  availableSlots: string[];
  weeklySlots: Record<string, string[]>;
}

export interface BookingCacheService {
  id: number;
  name: string;
  category: string;
  description: string;
  price: number;
  duration: string;
  imageUrl: string;
  featured: boolean;
}

export interface BookingCachePayload {
  config: BookingCacheConfig;
  services: BookingCacheService[];
  fullDayBlockedDates: string[];
}

export interface BookingCacheData extends BookingCachePayload {
  version: number;
  updatedAt: number;
}

export const BOOKING_CACHE_STORAGE_KEY = "lashgenda:booking-cache:v1";
export const BOOKING_CACHE_VERSION = 1;
const MAX_CACHED_IMAGE_URL_LENGTH = 120_000;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function getDefaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeImageUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  if (raw.startsWith("data:") && raw.length > MAX_CACHED_IMAGE_URL_LENGTH) {
    return "";
  }
  return raw;
}

function sanitizeWeeklySlots(raw: unknown): Record<string, string[]> {
  if (!isRecord(raw)) return {};
  const result: Record<string, string[]> = {};
  for (let day = 0; day < 7; day += 1) {
    const key = String(day);
    if (Object.prototype.hasOwnProperty.call(raw, key) && Array.isArray(raw[key])) {
      result[key] = raw[key].filter(
        (slot): slot is string => typeof slot === "string"
      );
    }
  }
  return result;
}

function sanitizeBlockedDates(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .filter((d): d is string => typeof d === "string")
        .map((d) => d.trim())
        .filter((d) => ISO_DATE_PATTERN.test(d))
    )
  ).sort();
}

export function getClosedWeekdays(
  weeklySlots?: Record<string, string[]> | null
): number[] {
  if (!weeklySlots || typeof weeklySlots !== "object") return [];
  const closed: number[] = [];
  for (let day = 0; day < 7; day += 1) {
    const key = String(day);
    if (
      Object.prototype.hasOwnProperty.call(weeklySlots, key) &&
      Array.isArray(weeklySlots[key]) &&
      weeklySlots[key].length === 0
    ) {
      closed.push(day);
    }
  }
  return closed;
}

function sanitizeConfig(raw: unknown): BookingCacheConfig | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.studioName !== "string") return null;

  return {
    studioName: raw.studioName,
    professionalName:
      typeof raw.professionalName === "string" ? raw.professionalName : "",
    whatsapp: typeof raw.whatsapp === "string" ? raw.whatsapp : "",
    logoUrl: sanitizeImageUrl(raw.logoUrl),
    minAdvanceHours:
      typeof raw.minAdvanceHours === "number" &&
      Number.isFinite(raw.minAdvanceHours)
        ? raw.minAdvanceHours
        : 1,
    availableSlots: Array.isArray(raw.availableSlots)
      ? raw.availableSlots.filter(
          (slot): slot is string => typeof slot === "string"
        )
      : [],
    weeklySlots: sanitizeWeeklySlots(raw.weeklySlots),
  };
}

function sanitizeService(raw: unknown): BookingCacheService | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== "number" ||
    !Number.isFinite(raw.id) ||
    typeof raw.name !== "string" ||
    typeof raw.price !== "number" ||
    !Number.isFinite(raw.price)
  ) {
    return null;
  }

  return {
    id: raw.id,
    name: raw.name,
    category: typeof raw.category === "string" ? raw.category : "",
    description: typeof raw.description === "string" ? raw.description : "",
    price: raw.price,
    duration: typeof raw.duration === "string" ? raw.duration : "",
    imageUrl: sanitizeImageUrl(raw.imageUrl),
    featured: Boolean(raw.featured),
  };
}

export function normalizeBookingPayload(input: {
  config: unknown;
  services: unknown;
  fullDayBlockedDates?: unknown;
}): BookingCachePayload | null {
  const config = sanitizeConfig(input.config);
  if (!config || !Array.isArray(input.services)) return null;

  const services: BookingCacheService[] = [];
  for (const item of input.services) {
    const clean = sanitizeService(item);
    if (!clean) return null;
    services.push(clean);
  }

  return {
    config,
    services,
    fullDayBlockedDates: sanitizeBlockedDates(input.fullDayBlockedDates),
  };
}

export function isSameBookingData(
  a: BookingCachePayload,
  b: BookingCachePayload
): boolean {
  return (
    JSON.stringify(a.config) === JSON.stringify(b.config) &&
    JSON.stringify(a.services) === JSON.stringify(b.services) &&
    JSON.stringify(a.fullDayBlockedDates) ===
      JSON.stringify(b.fullDayBlockedDates)
  );
}

export function readBookingCache(
  storage: StorageLike | null = getDefaultStorage()
): BookingCacheData | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(BOOKING_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== BOOKING_CACHE_VERSION) {
      return null;
    }

    const normalized = normalizeBookingPayload({
      config: parsed.config,
      services: parsed.services,
      fullDayBlockedDates: parsed.fullDayBlockedDates,
    });
    if (!normalized) return null;

    return {
      version: BOOKING_CACHE_VERSION,
      updatedAt:
        typeof parsed.updatedAt === "number" &&
        Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : 0,
      config: normalized.config,
      services: normalized.services,
      fullDayBlockedDates: normalized.fullDayBlockedDates,
    };
  } catch {
    return null;
  }
}

export function writeBookingCache(
  input: {
    config: unknown;
    services: unknown;
    fullDayBlockedDates?: unknown;
  },
  storage: StorageLike | null = getDefaultStorage(),
  now: number = Date.now()
): BookingCacheData | null {
  const normalized = normalizeBookingPayload(input);
  if (!normalized) return null;

  const payload: BookingCacheData = {
    version: BOOKING_CACHE_VERSION,
    updatedAt: now,
    config: normalized.config,
    services: normalized.services,
    fullDayBlockedDates: normalized.fullDayBlockedDates,
  };

  if (!storage) return payload;
  try {
    storage.setItem(BOOKING_CACHE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  return payload;
}
