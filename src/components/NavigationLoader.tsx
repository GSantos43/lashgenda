"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";

interface NavigationLoaderContextValue {
  startNavigation: () => void;
}

const NavigationLoaderContext = createContext<NavigationLoaderContextValue>({
  startNavigation: () => undefined,
});

export function useNavigationLoader() {
  return useContext(NavigationLoaderContext);
}

export function NavigationLoader({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isLoading, setIsLoading] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safetyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousLocation = useRef<string | null>(null);
  const location = `${pathname}?${searchParams.toString()}`;

  const finishNavigation = useCallback(() => {
    if (safetyTimer.current) clearTimeout(safetyTimer.current);
    setIsLeaving(true);
    closeTimer.current = setTimeout(() => {
      setIsLoading(false);
      setIsLeaving(false);
    }, 180);
  }, []);

  const startNavigation = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    if (safetyTimer.current) clearTimeout(safetyTimer.current);
    setIsLeaving(false);
    setIsLoading(true);
    safetyTimer.current = setTimeout(finishNavigation, 12_000);
  }, [finishNavigation]);

  useEffect(() => {
    if (previousLocation.current !== null && previousLocation.current !== location) {
      finishNavigation();
    }
    previousLocation.current = location;
  }, [finishNavigation, location]);

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) {
        return;
      }

      const destination = new URL(anchor.href, window.location.href);
      const current = new URL(window.location.href);
      const isSameDocument =
        destination.origin === current.origin &&
        destination.pathname === current.pathname &&
        destination.search === current.search;

      if (destination.origin === current.origin && !isSameDocument) {
        startNavigation();
      }
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, [startNavigation]);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
      if (safetyTimer.current) clearTimeout(safetyTimer.current);
    },
    []
  );

  return (
    <NavigationLoaderContext.Provider value={{ startNavigation }}>
      {children}
      <div
        aria-live="polite"
        aria-label="Carregando página"
        className={`pointer-events-none fixed inset-x-0 top-0 z-[100] flex justify-center transition-opacity duration-200 ${
          isLoading ? "opacity-100" : "opacity-0"
        }`}
      >
        <div
          className={`mt-3 flex items-center gap-2 rounded-full bg-[#141519] px-3.5 py-2 text-[11px] font-extrabold tracking-wide text-white shadow-[0_12px_28px_rgba(20,21,25,0.28)] transition-all duration-300 ease-out ${
            isLoading && !isLeaving
              ? "translate-y-0 opacity-100"
              : "-translate-y-16 opacity-0"
          }`}
        >
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-emerald-300 border-t-emerald-500" />
          Carregando
        </div>
      </div>
    </NavigationLoaderContext.Provider>
  );
}
