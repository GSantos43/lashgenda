export const THEME_STORAGE_KEY = "lash_theme_mode";

export type ThemeMode = "light" | "dark";

export const DEFAULT_THEME_MODE: ThemeMode = "light";

export const THEME_META_COLOR: Record<ThemeMode, string> = {
  light: "#030304",
  dark: "#121110",
};

const ADMIN_THEME_PATH_REGEX = /^\/(admin|atendimento)(\/|$)/;

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

export function parseThemeMode(raw: unknown): ThemeMode {
  return raw === "dark" ? "dark" : "light";
}

export function toggleThemeMode(current: ThemeMode): ThemeMode {
  return current === "dark" ? "light" : "dark";
}

export function isAdminThemePathname(
  pathname: string | null | undefined
): boolean {
  if (!pathname) return false;
  return ADMIN_THEME_PATH_REGEX.test(pathname);
}

export function resolveEffectiveTheme(
  storedTheme: ThemeMode,
  pathname: string | null | undefined
): ThemeMode {
  return isAdminThemePathname(pathname)
    ? parseThemeMode(storedTheme)
    : DEFAULT_THEME_MODE;
}

function resolveBrowserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readStoredTheme(
  storage?: ReadableStorage | null
): ThemeMode {
  const target = storage === undefined ? resolveBrowserStorage() : storage;
  if (!target) return DEFAULT_THEME_MODE;
  try {
    return parseThemeMode(target.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME_MODE;
  }
}

export function writeStoredTheme(
  theme: ThemeMode,
  storage?: WritableStorage | null
): boolean {
  const target = storage === undefined ? resolveBrowserStorage() : storage;
  if (!target) return false;
  try {
    target.setItem(THEME_STORAGE_KEY, parseThemeMode(theme));
    return true;
  } catch {
    return false;
  }
}

export interface ThemeDocumentLike {
  documentElement: {
    classList: {
      toggle: (token: string, force?: boolean) => boolean;
    };
    dataset: Record<string, string | undefined>;
    style: {
      colorScheme: string;
    };
  };
  querySelector?: (selector: string) => {
    setAttribute: (name: string, value: string) => void;
  } | null;
}

export function applyThemeToDocument(
  theme: ThemeMode,
  doc?: ThemeDocumentLike | null
): void {
  const target =
    doc === undefined
      ? typeof document !== "undefined"
        ? document
        : null
      : doc;
  if (!target) return;

  const resolved = parseThemeMode(theme);
  const isDark = resolved === "dark";
  const root = target.documentElement;
  root.classList.toggle("dark", isDark);
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;

  const metaThemeColor = target.querySelector?.('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.setAttribute("content", THEME_META_COLOR[resolved]);
  }
}

export const THEME_INIT_SCRIPT = `(function(){try{var p=window.location&&window.location.pathname||"";var isAdmin=/^\\/(admin|atendimento)(\\/|$)/.test(p);var t=isAdmin?localStorage.getItem("${THEME_STORAGE_KEY}"):"light";var r=document.documentElement;if(t==="dark"){r.classList.add("dark");r.dataset.theme="dark";r.style.colorScheme="dark";}else{r.classList.remove("dark");r.dataset.theme="light";r.style.colorScheme="light";}}catch(e){}})();`;
