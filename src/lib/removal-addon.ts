export const DEFAULT_REMOVAL_PRICE = 13;
export const DEFAULT_REMOVAL_LABEL = "Remoção";
export const REMOVAL_SUFFIX = " + Remoção";

export interface RemovalAddonInfo {
  serviceId: number | null;
  name: string;
  price: number;
}

export interface RemovalServiceCandidate {
  id?: number;
  name: string;
  price: number;
  active?: boolean;
}

const REMOVAL_SUFFIX_REGEX = /\s*\+\s*remo[cç][aã]o$/i;

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function normalizeServiceText(value?: string | null): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function isRemovalServiceName(name?: string | null): boolean {
  const normalized = normalizeServiceText(name);
  if (!normalized) return false;
  return (
    normalized === "remocao" ||
    normalized.startsWith("remocao ") ||
    normalized.startsWith("remocao+") ||
    normalized.startsWith("remocao-") ||
    normalized.startsWith("remocao/")
  );
}

export function hasRemovalAddon(serviceName?: string | null): boolean {
  if (!serviceName) return false;
  return REMOVAL_SUFFIX_REGEX.test(serviceName.trim());
}

export function stripRemovalSuffix(serviceName?: string | null): string {
  return String(serviceName || "")
    .trim()
    .replace(REMOVAL_SUFFIX_REGEX, "")
    .trim();
}

export function formatServiceNameWithRemoval(
  baseName: string,
  includeRemoval: boolean
): string {
  const clean = stripRemovalSuffix(baseName);
  if (!clean) return "";
  if (!includeRemoval || isRemovalServiceName(clean)) {
    return clean;
  }
  return `${clean}${REMOVAL_SUFFIX}`;
}

export function findRemovalService<T extends RemovalServiceCandidate>(
  services: readonly T[]
): T | null {
  if (!Array.isArray(services) || services.length === 0) return null;

  const exactActive = services.find(
    (s) => s.active !== false && normalizeServiceText(s.name) === "remocao"
  );
  if (exactActive) return exactActive;

  const exactAny = services.find(
    (s) => normalizeServiceText(s.name) === "remocao"
  );
  if (exactAny) return exactAny;

  const startsActive = services.find(
    (s) => s.active !== false && isRemovalServiceName(s.name)
  );
  if (startsActive) return startsActive;

  const startsAny = services.find((s) => isRemovalServiceName(s.name));
  if (startsAny) return startsAny;

  const includesActive = services.find(
    (s) =>
      s.active !== false && normalizeServiceText(s.name).includes("remocao")
  );
  if (includesActive) return includesActive;

  const includesAny = services.find((s) =>
    normalizeServiceText(s.name).includes("remocao")
  );
  return includesAny ?? null;
}

export function resolveRemovalAddon(
  services?: readonly RemovalServiceCandidate[] | null
): RemovalAddonInfo {
  const matched = services ? findRemovalService(services) : null;
  if (
    matched &&
    typeof matched.price === "number" &&
    Number.isFinite(matched.price) &&
    matched.price >= 0
  ) {
    return {
      serviceId: typeof matched.id === "number" ? matched.id : null,
      name: DEFAULT_REMOVAL_LABEL,
      price: roundCurrency(matched.price),
    };
  }

  return {
    serviceId: null,
    name: DEFAULT_REMOVAL_LABEL,
    price: DEFAULT_REMOVAL_PRICE,
  };
}

export function calculateTotalWithRemoval(
  basePrice: number,
  includeRemoval: boolean,
  removalPrice: number = DEFAULT_REMOVAL_PRICE,
  baseServiceName?: string | null
): number {
  const safeBase = Number.isFinite(basePrice) && basePrice >= 0 ? basePrice : 0;
  if (!includeRemoval || isRemovalServiceName(baseServiceName)) {
    return roundCurrency(safeBase);
  }
  const safeRemoval =
    Number.isFinite(removalPrice) && removalPrice >= 0
      ? removalPrice
      : DEFAULT_REMOVAL_PRICE;
  return roundCurrency(safeBase + safeRemoval);
}
