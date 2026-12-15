"use client";

import {
  useCallback,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import {
  DEFAULT_THEME_MODE,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  parseThemeMode,
  readStoredTheme,
  resolveEffectiveTheme,
  toggleThemeMode,
  writeStoredTheme,
  type ThemeMode,
} from "@/lib/theme";

type Listener = () => void;

const listeners = new Set<Listener>();
let currentTheme: ThemeMode | null = null;

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function getClientSnapshot(): ThemeMode {
  if (currentTheme === null) {
    currentTheme = readStoredTheme();
  }
  return currentTheme;
}

function getServerSnapshot(): ThemeMode {
  return DEFAULT_THEME_MODE;
}

function getCurrentBrowserPathname(): string {
  if (typeof window === "undefined") return "";
  return window.location.pathname || "";
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
    const next = parseThemeMode(event.newValue);
    if (currentTheme !== next) {
      currentTheme = next;
      applyThemeToDocument(
        resolveEffectiveTheme(next, getCurrentBrowserPathname())
      );
      emitChange();
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }

  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

export function setAppTheme(nextTheme: ThemeMode): void {
  const resolved = parseThemeMode(nextTheme);
  currentTheme = resolved;
  writeStoredTheme(resolved);
  applyThemeToDocument(
    resolveEffectiveTheme(resolved, getCurrentBrowserPathname())
  );
  emitChange();
}

export function useTheme() {
  const theme = useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getServerSnapshot
  );

  const setTheme = useCallback((next: ThemeMode) => {
    setAppTheme(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setAppTheme(toggleThemeMode(getClientSnapshot()));
  }, []);

  return {
    theme,
    isDark: theme === "dark",
    setTheme,
    toggleTheme,
  };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  const pathname = usePathname();
  const effectiveTheme = resolveEffectiveTheme(theme, pathname);

  useEffect(() => {
    applyThemeToDocument(effectiveTheme);
  }, [effectiveTheme]);

  return <>{children}</>;
}
