export interface GeoapifyVerifiedAddressBase {
  street: string;
  suburb: string;
  city: string;
  state: string;
  postcode: string;
  formatted: string;
}

export interface GeoapifyAddressSuggestion extends GeoapifyVerifiedAddressBase {
  placeId: string;
  line1: string;
  line2: string;
  housenumber?: string;
}

export interface ParsedGeoapifyAddress {
  streetQuery: string;
  number: string;
  complement: string;
  verifiedBase: GeoapifyVerifiedAddressBase | null;
}

export const GEOAPIFY_FALLBACK_KEY = "3b4d69632b19443ba05956f3a749ebdb";

const CEP_EXACT_PATTERN = /^\d{5}-?\d{3}$/;
const CEP_PARTIAL_CHARS_PATTERN = /^[\d.\-\s]+$/;

export function formatBrazilianCep(digits: string): string {
  const clean = (digits || "").replace(/\D/g, "");
  if (clean.length !== 8) return clean;
  return `${clean.slice(0, 5)}-${clean.slice(5)}`;
}

/**
 * Extracts a complete 8-digit Brazilian CEP when the user enters a CEP query
 * (e.g. "45078-212", "45078212", "CEP 45078-212"). Returns null otherwise.
 */
export function extractBrazilianCep(query: string): string | null {
  const trimmed = (query || "")
    .trim()
    .replace(/^cep\s*:?\s*/i, "")
    .trim();
  if (!trimmed) return null;
  if (CEP_EXACT_PATTERN.test(trimmed)) {
    return trimmed.replace(/\D/g, "");
  }
  const digitsOnly = trimmed.replace(/\D/g, "");
  if (digitsOnly.length === 8 && CEP_PARTIAL_CHARS_PATTERN.test(trimmed)) {
    return digitsOnly;
  }
  return null;
}

/**
 * True when the user is mid-typing a numeric CEP (fewer than 8 digits, no letters).
 * Prevents Geoapify from fuzzy-matching incomplete CEP digits to wrong neighborhoods.
 */
export function isIncompleteCepQuery(query: string): boolean {
  const trimmed = (query || "")
    .trim()
    .replace(/^cep\s*:?\s*/i, "")
    .trim();
  if (!trimmed) return false;
  if (!CEP_PARTIAL_CHARS_PATTERN.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 1 && digits.length < 8;
}

export function mapViaCepToSuggestion(
  raw: unknown,
  fallbackCepDigits?: string
): GeoapifyAddressSuggestion | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  if (data.erro === true || data.erro === "true") return null;

  const cepDigits = String(data.cep || fallbackCepDigits || "").replace(
    /\D/g,
    ""
  );
  const postcode = formatBrazilianCep(cepDigits);
  const street = String(data.logradouro || "").trim();
  const suburb = String(data.bairro || "").trim();
  const city = String(data.localidade || "").trim();
  const state = String(data.uf || "").trim().toUpperCase();

  if (!city && !street && !suburb) return null;

  const line1 = street || suburb || (city && state ? `${city} - ${state}` : city);
  const line2 = [
    street ? suburb : "",
    city && state ? `${city} - ${state}` : city || state,
    postcode,
  ]
    .filter(Boolean)
    .join(", ");

  const formatted = [line1, line2].filter(Boolean).join(" - ");

  return {
    placeId: `cep-${cepDigits || postcode}`,
    street: line1,
    suburb,
    city,
    state,
    postcode,
    line1,
    line2,
    formatted,
  };
}

export function mapBrasilApiCepToSuggestion(
  raw: unknown,
  fallbackCepDigits?: string
): GeoapifyAddressSuggestion | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  if (!data.city && !data.street && !data.neighborhood) return null;

  const cepDigits = String(data.cep || fallbackCepDigits || "").replace(
    /\D/g,
    ""
  );
  const postcode = formatBrazilianCep(cepDigits);
  const street = String(data.street || "").trim();
  const suburb = String(data.neighborhood || "").trim();
  const city = String(data.city || "").trim();
  const state = String(data.state || "").trim().toUpperCase();

  const line1 = street || suburb || (city && state ? `${city} - ${state}` : city);
  const line2 = [
    street ? suburb : "",
    city && state ? `${city} - ${state}` : city || state,
    postcode,
  ]
    .filter(Boolean)
    .join(", ");

  const formatted = [line1, line2].filter(Boolean).join(" - ");

  return {
    placeId: `cep-${cepDigits || postcode}`,
    street: line1,
    suburb,
    city,
    state,
    postcode,
    line1,
    line2,
    formatted,
  };
}

export interface SearchAddressOptions {
  apiKey?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/**
 * Resolves an 8-digit Brazilian CEP using official Correios-backed APIs
 * (ViaCEP primary + BrasilAPI v2 fallback).
 */
export async function lookupBrazilianCep(
  cepDigits: string,
  options: Pick<SearchAddressOptions, "signal" | "fetchImpl"> = {}
): Promise<{ suggestion: GeoapifyAddressSuggestion | null; authoritativeNotFound: boolean }> {
  const fetchFn = options.fetchImpl ?? fetch;
  const cleanDigits = cepDigits.replace(/\D/g, "");
  if (cleanDigits.length !== 8) {
    return { suggestion: null, authoritativeNotFound: true };
  }

  let viaCepNotFound = false;

  try {
    const viaRes = await fetchFn(
      `https://viacep.com.br/ws/${cleanDigits}/json/`,
      { signal: options.signal }
    );
    if (viaRes.ok) {
      const viaData = await viaRes.json();
      if (viaData && (viaData.erro === true || viaData.erro === "true")) {
        viaCepNotFound = true;
      } else {
        const mapped = mapViaCepToSuggestion(viaData, cleanDigits);
        if (mapped) {
          return { suggestion: mapped, authoritativeNotFound: false };
        }
      }
    }
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError") {
      throw err;
    }
  }

  // Secondary fallback: BrasilAPI v2 (Correios / OpenCEP / ViaCEP)
  try {
    const brRes = await fetchFn(
      `https://brasilapi.com.br/api/cep/v2/${cleanDigits}`,
      { signal: options.signal }
    );
    if (brRes.ok) {
      const brData = await brRes.json();
      const mapped = mapBrasilApiCepToSuggestion(brData, cleanDigits);
      if (mapped) {
        return { suggestion: mapped, authoritativeNotFound: false };
      }
    } else if (brRes.status === 404) {
      return { suggestion: null, authoritativeNotFound: true };
    }
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError") {
      throw err;
    }
  }

  return { suggestion: null, authoritativeNotFound: viaCepNotFound };
}

/**
 * Unified address autocomplete:
 * - For complete Brazilian CEPs (8 digits): uses ViaCEP + BrasilAPI (official Correios data)
 *   so street name and neighborhood are always accurate.
 * - For incomplete CEP digits: returns empty list without firing bogus fuzzy Geoapify calls.
 * - For street / neighborhood text queries: uses Geoapify autocomplete scoped to Vitória da Conquista - BA.
 */
export async function searchAddressSuggestions(
  query: string,
  options: SearchAddressOptions = {}
): Promise<GeoapifyAddressSuggestion[]> {
  const trimmed = (query || "").trim();
  if (trimmed.length < 3) return [];

  if (isIncompleteCepQuery(trimmed)) {
    return [];
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const cepDigits = extractBrazilianCep(trimmed);
  if (cepDigits) {
    const { suggestion, authoritativeNotFound } = await lookupBrazilianCep(
      cepDigits,
      { signal: options.signal, fetchImpl: fetchFn }
    );
    if (suggestion) {
      return [suggestion];
    }
    if (authoritativeNotFound) {
      return [];
    }
  }

  const url = buildGeoapifyAutocompleteUrl(trimmed, options.apiKey);
  const res = await fetchFn(url, { signal: options.signal });
  if (!res.ok) return [];
  const data = await res.json();
  return mapGeoapifyAutocompleteResults(data?.results);
}

// Scoped strictly to Vitória da Conquista - BA (25km radius around city center -14.8619, -40.8442)
export function buildGeoapifyAutocompleteUrl(
  query: string,
  apiKey?: string
): string {
  const key = apiKey || GEOAPIFY_FALLBACK_KEY;
  return `https://api.geoapify.com/v1/geocode/autocomplete?text=${encodeURIComponent(
    query.trim()
  )}&lang=pt&filter=circle:-40.8442,-14.8619,25000&bias=proximity:-40.8442,-14.8619&limit=6&format=json&apiKey=${key}`;
}

export function mapGeoapifyAutocompleteResults(
  rawList: unknown
): GeoapifyAddressSuggestion[] {
  if (!Array.isArray(rawList)) return [];

  return rawList
    .map((entry, idx) => {
      const item =
        entry && typeof entry === "object"
          ? (entry as Record<string, unknown>)
          : {};
      const street = String(
        item.street || item.name || item.address_line1 || ""
      ).trim();
      const suburb = String(
        item.suburb || item.district || item.quarter || ""
      ).trim();
      const city = String(
        item.city || item.town || item.municipality || ""
      ).trim();
      const state = String(item.state_code || item.state || "").trim();
      const postcode = String(item.postcode || "").trim();
      const formatted = String(item.formatted || "").trim();
      const line1 = String(
        item.address_line1 || street || formatted
      ).trim();
      const line2 = String(
        item.address_line2 ||
          [suburb, city && state ? `${city} - ${state}` : city, postcode]
            .filter(Boolean)
            .join(", ")
      ).trim();
      const housenumber = item.housenumber
        ? String(item.housenumber).trim()
        : undefined;

      return {
        placeId: String(item.place_id || `${line1}-${idx}`),
        street: street || line1,
        suburb,
        city,
        state,
        postcode,
        line1,
        line2,
        formatted: formatted || `${line1}, ${line2}`,
        housenumber,
      };
    })
    .filter((item) => Boolean(item.line1));
}

export function formatGeoapifyAreaSummary(
  base: Pick<
    GeoapifyVerifiedAddressBase,
    "suburb" | "city" | "state" | "postcode"
  >
): string {
  return [
    base.suburb,
    base.city && base.state
      ? `${base.city} - ${base.state}`
      : base.city || base.state,
    base.postcode,
  ]
    .filter(Boolean)
    .join(", ");
}

export function formatGeoapifyAddress(params: {
  verifiedBase: GeoapifyVerifiedAddressBase | null;
  streetQuery: string;
  number: string;
  complement: string;
}): string {
  const { verifiedBase, streetQuery, number, complement } = params;
  const trimmedStreetQuery = streetQuery.trim();
  const trimmedNumber = number.trim();
  const trimmedComplement = complement.trim();

  if (!verifiedBase && !trimmedStreetQuery) {
    return "";
  }

  const numPart = trimmedNumber || "S/N";
  const streetName = verifiedBase
    ? verifiedBase.street || verifiedBase.formatted
    : trimmedStreetQuery;

  const areaSummary = verifiedBase
    ? formatGeoapifyAreaSummary(verifiedBase)
    : "";

  let full = trimmedNumber
    ? `${streetName}, ${numPart}`
    : verifiedBase
    ? `${streetName}, ${numPart}`
    : streetName;

  if (areaSummary) {
    full += ` - ${areaSummary}`;
  }

  if (trimmedComplement) {
    full += ` (${trimmedComplement})`;
  }

  return full;
}

const HOUSE_NUMBER_PATTERN = /^(?:s\/n|\d+[a-z0-9/-]*)$/i;
const POSTCODE_PATTERN = /^\d{5}-?\d{3}$/;

function splitStreetAndNumber(input: string): {
  street: string;
  number: string;
} {
  const lastCommaIdx = input.lastIndexOf(", ");
  if (lastCommaIdx === -1) {
    return { street: input.trim(), number: "" };
  }

  const left = input.slice(0, lastCommaIdx).trim();
  const right = input.slice(lastCommaIdx + 2).trim();
  if (!left || !HOUSE_NUMBER_PATTERN.test(right)) {
    return { street: input.trim(), number: "" };
  }

  return {
    street: left,
    number: /^s\/n$/i.test(right) ? "" : right,
  };
}

function parseAreaSummary(
  areaSummary: string,
  street: string,
  rawFormatted: string
): GeoapifyVerifiedAddressBase {
  const tokens = areaSummary
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  let postcode = "";
  if (tokens.length > 0 && POSTCODE_PATTERN.test(tokens[tokens.length - 1])) {
    postcode = tokens.pop() || "";
  }

  let city = "";
  let state = "";
  const remaining: string[] = [];

  for (const token of tokens) {
    const cityStateMatch = /^(.+?)\s+-\s+([A-Z]{2})$/.exec(token);
    if (!city && cityStateMatch) {
      city = cityStateMatch[1].trim();
      state = cityStateMatch[2].trim();
    } else {
      remaining.push(token);
    }
  }

  let suburb = "";
  if (remaining.length > 0) {
    if (!city && remaining.length === 1) {
      city = remaining[0];
    } else {
      suburb = remaining.join(", ");
    }
  }

  return {
    street,
    suburb,
    city,
    state,
    postcode,
    formatted: rawFormatted,
  };
}

export function parseFormattedGeoapifyAddress(
  rawAddress: string
): ParsedGeoapifyAddress {
  const trimmed = (rawAddress || "").trim();
  if (!trimmed) {
    return {
      streetQuery: "",
      number: "",
      complement: "",
      verifiedBase: null,
    };
  }

  let working = trimmed;
  let complement = "";
  const compMatch = /\s+\(([^()]+)\)$/.exec(working);
  if (compMatch) {
    complement = compMatch[1].trim();
    working = working.slice(0, compMatch.index).trim();
  }

  const areaSeparatorIdx = working.indexOf(" - ");
  if (areaSeparatorIdx !== -1) {
    const streetPart = working.slice(0, areaSeparatorIdx).trim();
    const areaPart = working.slice(areaSeparatorIdx + 3).trim();

    if (streetPart && areaPart) {
      const { street, number } = splitStreetAndNumber(streetPart);
      const verifiedBase = parseAreaSummary(areaPart, street, trimmed);

      // Verify exact round-trip so opening the edit modal never falsely marks the form dirty.
      const candidate: ParsedGeoapifyAddress = {
        streetQuery: street,
        number,
        complement,
        verifiedBase,
      };
      if (formatGeoapifyAddress(candidate) === trimmed) {
        return candidate;
      }
    }
  }

  const { street, number } = splitStreetAndNumber(working);
  const fallbackCandidate: ParsedGeoapifyAddress = {
    streetQuery: street,
    number,
    complement,
    verifiedBase: null,
  };

  if (formatGeoapifyAddress(fallbackCandidate) === trimmed) {
    return fallbackCandidate;
  }

  return {
    streetQuery: trimmed,
    number: "",
    complement: "",
    verifiedBase: null,
  };
}
