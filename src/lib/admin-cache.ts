import type { StorageLike } from "./home-cache";

export type AdminCacheRole = "admin" | "superadmin";

export interface AdminCacheConfig {
  id: number;
  studioName: string;
  professionalName: string;
  tagline: string;
  bio: string;
  address: string;
  whatsapp: string;
  instagram: string;
  logoUrl: string;
  minAdvanceHours: number;
  availableSlots: string[];
  weeklySlots: Record<string, string[]>;
}

export interface AdminCacheAppointment {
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

export interface AdminCacheBlock {
  id: number;
  date: string;
  type: string;
  startTime: string;
  endTime: string;
  reason: string;
}

export interface AdminCacheNotification {
  id: number;
  type: string;
  appointmentId: number | null;
  clientName: string;
  clientPhone: string;
  serviceName: string;
  date: string;
  time: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface AdminCacheService {
  id: number;
  name: string;
  category: string;
  description: string;
  price: number;
  duration: string;
  imageUrl: string;
  featured: boolean;
  active: boolean;
  order: number;
}

export interface AdminCachePayload {
  role: AdminCacheRole;
  config: AdminCacheConfig;
  appointments: AdminCacheAppointment[];
  blocks: AdminCacheBlock[];
  whatsappEvents: AdminCacheNotification[];
  services: AdminCacheService[];
}

export interface AdminCacheData extends AdminCachePayload {
  version: number;
  updatedAt: number;
}

export const ADMIN_CACHE_STORAGE_KEY = "lashgenda:admin-home-cache:v1";
export const ADMIN_CACHE_VERSION = 1;
const MAX_CACHED_IMAGE_URL_LENGTH = 120_000;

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

function sanitizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string");
}

function sanitizeWeeklySlots(raw: unknown): Record<string, string[]> {
  if (!isRecord(raw)) return {};
  const result: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (Array.isArray(value)) {
      result[key] = sanitizeStringArray(value);
    }
  }
  return result;
}

function sanitizeConfig(raw: unknown): AdminCacheConfig | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.studioName !== "string") return null;

  return {
    id:
      typeof raw.id === "number" && Number.isFinite(raw.id) ? raw.id : 1,
    studioName: raw.studioName,
    professionalName:
      typeof raw.professionalName === "string" ? raw.professionalName : "",
    tagline: typeof raw.tagline === "string" ? raw.tagline : "",
    bio: typeof raw.bio === "string" ? raw.bio : "",
    address: typeof raw.address === "string" ? raw.address : "",
    whatsapp: typeof raw.whatsapp === "string" ? raw.whatsapp : "",
    instagram: typeof raw.instagram === "string" ? raw.instagram : "",
    logoUrl: sanitizeImageUrl(raw.logoUrl),
    minAdvanceHours:
      typeof raw.minAdvanceHours === "number" &&
      Number.isFinite(raw.minAdvanceHours)
        ? raw.minAdvanceHours
        : 1,
    availableSlots: sanitizeStringArray(raw.availableSlots),
    weeklySlots: sanitizeWeeklySlots(raw.weeklySlots),
  };
}

function sanitizeAppointment(raw: unknown): AdminCacheAppointment | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== "number" ||
    !Number.isFinite(raw.id) ||
    typeof raw.date !== "string" ||
    typeof raw.time !== "string" ||
    typeof raw.clientName !== "string"
  ) {
    return null;
  }

  return {
    id: raw.id,
    serviceId:
      typeof raw.serviceId === "number" && Number.isFinite(raw.serviceId)
        ? raw.serviceId
        : null,
    serviceName: typeof raw.serviceName === "string" ? raw.serviceName : "",
    price:
      typeof raw.price === "number" && Number.isFinite(raw.price)
        ? raw.price
        : 0,
    duration: typeof raw.duration === "string" ? raw.duration : "",
    date: raw.date,
    time: raw.time,
    clientName: raw.clientName,
    clientPhone: typeof raw.clientPhone === "string" ? raw.clientPhone : "",
    clientAddress:
      typeof raw.clientAddress === "string" ? raw.clientAddress : "",
    clientNotes: typeof raw.clientNotes === "string" ? raw.clientNotes : "",
    status: typeof raw.status === "string" ? raw.status : "agendado",
    cancelReason: typeof raw.cancelReason === "string" ? raw.cancelReason : "",
    canceledBy: typeof raw.canceledBy === "string" ? raw.canceledBy : "",
  };
}

function sanitizeBlock(raw: unknown): AdminCacheBlock | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== "number" ||
    !Number.isFinite(raw.id) ||
    typeof raw.date !== "string"
  ) {
    return null;
  }

  return {
    id: raw.id,
    date: raw.date,
    type: raw.type === "horario" ? "horario" : "dia",
    startTime: typeof raw.startTime === "string" ? raw.startTime : "",
    endTime: typeof raw.endTime === "string" ? raw.endTime : "",
    reason: typeof raw.reason === "string" ? raw.reason : "",
  };
}

function sanitizeNotification(raw: unknown): AdminCacheNotification | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== "number" ||
    !Number.isFinite(raw.id) ||
    typeof raw.type !== "string"
  ) {
    return null;
  }

  return {
    id: raw.id,
    type: raw.type,
    appointmentId:
      typeof raw.appointmentId === "number" &&
      Number.isFinite(raw.appointmentId)
        ? raw.appointmentId
        : null,
    clientName: typeof raw.clientName === "string" ? raw.clientName : "",
    clientPhone: typeof raw.clientPhone === "string" ? raw.clientPhone : "",
    serviceName: typeof raw.serviceName === "string" ? raw.serviceName : "",
    date: typeof raw.date === "string" ? raw.date : "",
    time: typeof raw.time === "string" ? raw.time : "",
    message: typeof raw.message === "string" ? raw.message : "",
    read: Boolean(raw.read),
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
  };
}

function sanitizeService(raw: unknown): AdminCacheService | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== "number" ||
    !Number.isFinite(raw.id) ||
    typeof raw.name !== "string"
  ) {
    return null;
  }

  return {
    id: raw.id,
    name: raw.name,
    category: typeof raw.category === "string" ? raw.category : "",
    description: typeof raw.description === "string" ? raw.description : "",
    price:
      typeof raw.price === "number" && Number.isFinite(raw.price)
        ? raw.price
        : 0,
    duration: typeof raw.duration === "string" ? raw.duration : "",
    imageUrl: sanitizeImageUrl(raw.imageUrl),
    featured: Boolean(raw.featured),
    active: raw.active !== undefined ? Boolean(raw.active) : true,
    order:
      typeof raw.order === "number" && Number.isFinite(raw.order)
        ? raw.order
        : 0,
  };
}

export function normalizeAdminCachePayload(input: {
  role?: unknown;
  config: unknown;
  appointments?: unknown;
  blocks?: unknown;
  whatsappEvents?: unknown;
  services?: unknown;
}): AdminCachePayload | null {
  const config = sanitizeConfig(input.config);
  if (!config) return null;

  if (
    !Array.isArray(input.appointments) ||
    !Array.isArray(input.blocks) ||
    !Array.isArray(input.whatsappEvents)
  ) {
    return null;
  }

  const appointments: AdminCacheAppointment[] = [];
  for (const item of input.appointments) {
    const clean = sanitizeAppointment(item);
    if (!clean) return null;
    appointments.push(clean);
  }

  const blocks: AdminCacheBlock[] = [];
  for (const item of input.blocks) {
    const clean = sanitizeBlock(item);
    if (!clean) return null;
    blocks.push(clean);
  }

  const whatsappEvents: AdminCacheNotification[] = [];
  for (const item of input.whatsappEvents) {
    const clean = sanitizeNotification(item);
    if (!clean) return null;
    whatsappEvents.push(clean);
  }

  const services: AdminCacheService[] = [];
  if (Array.isArray(input.services)) {
    for (const item of input.services) {
      const clean = sanitizeService(item);
      if (!clean) return null;
      services.push(clean);
    }
  }

  const role: AdminCacheRole =
    input.role === "superadmin" ? "superadmin" : "admin";

  return {
    role,
    config,
    appointments,
    blocks,
    whatsappEvents,
    services,
  };
}

export function isSameAdminCacheData(
  a: AdminCachePayload,
  b: AdminCachePayload
): boolean {
  return (
    a.role === b.role &&
    JSON.stringify(a.config) === JSON.stringify(b.config) &&
    JSON.stringify(a.appointments) === JSON.stringify(b.appointments) &&
    JSON.stringify(a.blocks) === JSON.stringify(b.blocks) &&
    JSON.stringify(a.whatsappEvents) === JSON.stringify(b.whatsappEvents) &&
    JSON.stringify(a.services) === JSON.stringify(b.services)
  );
}

export function readAdminCache(
  storage: StorageLike | null = getDefaultStorage()
): AdminCacheData | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(ADMIN_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== ADMIN_CACHE_VERSION) {
      return null;
    }

    const normalized = normalizeAdminCachePayload({
      role: parsed.role,
      config: parsed.config,
      appointments: parsed.appointments,
      blocks: parsed.blocks,
      whatsappEvents: parsed.whatsappEvents,
      services: parsed.services,
    });
    if (!normalized) return null;

    return {
      version: ADMIN_CACHE_VERSION,
      updatedAt:
        typeof parsed.updatedAt === "number" &&
        Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : 0,
      ...normalized,
    };
  } catch {
    return null;
  }
}

export function writeAdminCache(
  input: {
    role?: unknown;
    config: unknown;
    appointments?: unknown;
    blocks?: unknown;
    whatsappEvents?: unknown;
    services?: unknown;
  },
  storage: StorageLike | null = getDefaultStorage(),
  now: number = Date.now()
): AdminCacheData | null {
  const normalized = normalizeAdminCachePayload(input);
  if (!normalized) return null;

  const payload: AdminCacheData = {
    version: ADMIN_CACHE_VERSION,
    updatedAt: now,
    ...normalized,
  };

  if (!storage) return payload;
  try {
    storage.setItem(ADMIN_CACHE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  return payload;
}

export function clearAdminCache(
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(ADMIN_CACHE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
