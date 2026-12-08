export interface HomeStudioConfig {
  studioName: string;
  professionalName: string;
  tagline: string;
  bio: string;
  address: string;
  whatsapp: string;
  instagram: string;
  logoUrl: string;
  whatsappMessageTemplate: string;
}

export interface HomeLinkItem {
  id: number;
  title: string;
  subtitle: string;
  url: string;
  icon: string;
  highlight: boolean;
  active: boolean;
}

export interface HomeCacheData {
  version: number;
  updatedAt: number;
  config: HomeStudioConfig;
  links: HomeLinkItem[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const HOME_CACHE_STORAGE_KEY = "lashgenda:home-cache:v1";
export const HOME_CACHE_VERSION = 1;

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

function sanitizeConfig(raw: unknown): HomeStudioConfig | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.studioName !== "string") return null;

  return {
    studioName: raw.studioName,
    professionalName:
      typeof raw.professionalName === "string" ? raw.professionalName : "",
    tagline: typeof raw.tagline === "string" ? raw.tagline : "",
    bio: typeof raw.bio === "string" ? raw.bio : "",
    address: typeof raw.address === "string" ? raw.address : "",
    whatsapp: typeof raw.whatsapp === "string" ? raw.whatsapp : "",
    instagram: typeof raw.instagram === "string" ? raw.instagram : "",
    logoUrl: typeof raw.logoUrl === "string" ? raw.logoUrl : "",
    whatsappMessageTemplate:
      typeof raw.whatsappMessageTemplate === "string"
        ? raw.whatsappMessageTemplate
        : "",
  };
}

function sanitizeLinkItem(raw: unknown): HomeLinkItem | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== "number" ||
    !Number.isFinite(raw.id) ||
    typeof raw.title !== "string" ||
    typeof raw.url !== "string"
  ) {
    return null;
  }

  return {
    id: raw.id,
    title: raw.title,
    subtitle: typeof raw.subtitle === "string" ? raw.subtitle : "",
    url: raw.url,
    icon: typeof raw.icon === "string" ? raw.icon : "sparkles",
    highlight: Boolean(raw.highlight),
    active: raw.active !== undefined ? Boolean(raw.active) : true,
  };
}

export function normalizeHomePayload(input: {
  config: unknown;
  links: unknown;
}): { config: HomeStudioConfig; links: HomeLinkItem[] } | null {
  const config = sanitizeConfig(input.config);
  if (!config || !Array.isArray(input.links)) return null;

  const links: HomeLinkItem[] = [];
  for (const item of input.links) {
    const clean = sanitizeLinkItem(item);
    if (!clean) return null;
    links.push(clean);
  }

  return { config, links };
}

export function isSameHomeData(
  a: { config: HomeStudioConfig; links: HomeLinkItem[] },
  b: { config: HomeStudioConfig; links: HomeLinkItem[] }
): boolean {
  return (
    JSON.stringify(a.config) === JSON.stringify(b.config) &&
    JSON.stringify(a.links) === JSON.stringify(b.links)
  );
}

export function readHomeCache(
  storage: StorageLike | null = getDefaultStorage()
): HomeCacheData | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(HOME_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== HOME_CACHE_VERSION) {
      return null;
    }

    const normalized = normalizeHomePayload({
      config: parsed.config,
      links: parsed.links,
    });
    if (!normalized) return null;

    return {
      version: HOME_CACHE_VERSION,
      updatedAt:
        typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : 0,
      config: normalized.config,
      links: normalized.links,
    };
  } catch {
    return null;
  }
}

export function writeHomeCache(
  input: { config: unknown; links: unknown },
  storage: StorageLike | null = getDefaultStorage(),
  now: number = Date.now()
): HomeCacheData | null {
  const normalized = normalizeHomePayload(input);
  if (!normalized) return null;

  const payload: HomeCacheData = {
    version: HOME_CACHE_VERSION,
    updatedAt: now,
    config: normalized.config,
    links: normalized.links,
  };

  if (!storage) return payload;
  try {
    storage.setItem(HOME_CACHE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  return payload;
}

export function clearHomeCache(
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(HOME_CACHE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
