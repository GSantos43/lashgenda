import crypto from "crypto";

const DATA_IMAGE_REGEX =
  /^data:(image\/(?:avif|gif|jpe?g|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i;

export interface ParsedDataImage {
  mimeType: string;
  buffer: Buffer;
}

export function parseServiceImageId(rawId: unknown): number | null {
  const parsed = Number(rawId);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

export function parseDataImageUrl(rawUrl: string): ParsedDataImage | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  const match = DATA_IMAGE_REGEX.exec(trimmed);
  if (!match) return null;

  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const cleanBase64 = match[2].replace(/\s+/g, "");
  if (!cleanBase64) return null;

  const buffer = Buffer.from(cleanBase64, "base64");
  if (buffer.byteLength === 0) return null;

  return { mimeType, buffer };
}

export function buildPublicServiceImageUrl(
  id: number,
  rawImageUrl: string
): string {
  if (typeof rawImageUrl !== "string") return "";
  const trimmed = rawImageUrl.trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("data:")) {
    const hash = crypto
      .createHash("md5")
      .update(trimmed)
      .digest("hex")
      .slice(0, 10);
    return `/api/services/${id}/image?v=${hash}`;
  }

  return trimmed;
}

export function buildServiceImageCacheControl(hasVersionParam: boolean): string {
  return hasVersionParam
    ? "public, max-age=31536000, immutable"
    : "public, max-age=3600, stale-while-revalidate=86400";
}
