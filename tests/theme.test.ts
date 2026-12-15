import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, it } from "node:test";
import {
  DEFAULT_THEME_MODE,
  THEME_INIT_SCRIPT,
  THEME_META_COLOR,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  isAdminThemePathname,
  parseThemeMode,
  readStoredTheme,
  resolveEffectiveTheme,
  toggleThemeMode,
  writeStoredTheme,
  type ThemeDocumentLike,
} from "@/lib/theme";

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function createMockDocument() {
  const classes = new Set<string>();
  const metaAttrs = new Map<string, string>();
  const doc: ThemeDocumentLike & {
    classes: Set<string>;
    metaAttrs: Map<string, string>;
  } = {
    classes,
    metaAttrs,
    documentElement: {
      classList: {
        toggle(token: string, force?: boolean) {
          const shouldAdd = force ?? !classes.has(token);
          if (shouldAdd) classes.add(token);
          else classes.delete(token);
          return shouldAdd;
        },
      },
      dataset: {},
      style: { colorScheme: "" },
    },
    querySelector(selector: string) {
      if (selector === 'meta[name="theme-color"]') {
        return {
          setAttribute(name: string, value: string) {
            metaAttrs.set(name, value);
          },
        };
      }
      return null;
    },
  };
  return doc;
}

describe("theme (modo escuro do painel admin persistido em localStorage)", () => {
  it("normaliza e alterna entre light e dark com fallback seguro", () => {
    assert.equal(DEFAULT_THEME_MODE, "light");
    assert.equal(parseThemeMode("dark"), "dark");
    assert.equal(parseThemeMode("light"), "light");
    assert.equal(parseThemeMode("invalid"), "light");
    assert.equal(parseThemeMode(null), "light");
    assert.equal(parseThemeMode(undefined), "light");

    assert.equal(toggleThemeMode("light"), "dark");
    assert.equal(toggleThemeMode("dark"), "light");
  });

  it("restringe o tema escuro exclusivamente às rotas do painel admin", () => {
    assert.equal(isAdminThemePathname("/admin"), true);
    assert.equal(isAdminThemePathname("/admin/notificacoes"), true);
    assert.equal(isAdminThemePathname("/atendimento/42"), true);

    assert.equal(isAdminThemePathname("/"), false);
    assert.equal(isAdminThemePathname("/catalogo"), false);
    assert.equal(isAdminThemePathname("/agendar"), false);
    assert.equal(isAdminThemePathname("/admin-public"), false);
    assert.equal(isAdminThemePathname(null), false);

    assert.equal(resolveEffectiveTheme("dark", "/admin"), "dark");
    assert.equal(resolveEffectiveTheme("dark", "/admin/notificacoes"), "dark");
    assert.equal(resolveEffectiveTheme("dark", "/atendimento/10"), "dark");
    assert.equal(resolveEffectiveTheme("light", "/admin"), "light");

    // Páginas públicas permanecem sempre claras, mesmo com dark salvo
    assert.equal(resolveEffectiveTheme("dark", "/"), "light");
    assert.equal(resolveEffectiveTheme("dark", "/catalogo"), "light");
    assert.equal(resolveEffectiveTheme("dark", "/agendar"), "light");
  });

  it("persiste e recupera o tema no localStorage", () => {
    const storage = createMemoryStorage();

    assert.equal(readStoredTheme(storage), "light");
    assert.equal(writeStoredTheme("dark", storage), true);
    assert.equal(storage.store.get(THEME_STORAGE_KEY), "dark");
    assert.equal(readStoredTheme(storage), "dark");

    assert.equal(writeStoredTheme("light", storage), true);
    assert.equal(storage.store.get(THEME_STORAGE_KEY), "light");
    assert.equal(readStoredTheme(storage), "light");
  });

  it("não lança erro quando o storage está indisponível ou falha", () => {
    const brokenStorage = {
      getItem() {
        throw new Error("SecurityError");
      },
      setItem() {
        throw new Error("QuotaExceededError");
      },
    };

    assert.equal(readStoredTheme(null), "light");
    assert.equal(readStoredTheme(brokenStorage), "light");
    assert.equal(writeStoredTheme("dark", null), false);
    assert.equal(writeStoredTheme("dark", brokenStorage), false);
  });

  it("aplica classe .dark, data-theme, color-scheme e meta theme-color no documento", () => {
    const doc = createMockDocument();

    applyThemeToDocument("dark", doc);
    assert.equal(doc.classes.has("dark"), true);
    assert.equal(doc.documentElement.dataset.theme, "dark");
    assert.equal(doc.documentElement.style.colorScheme, "dark");
    assert.equal(doc.metaAttrs.get("content"), THEME_META_COLOR.dark);

    applyThemeToDocument("light", doc);
    assert.equal(doc.classes.has("dark"), false);
    assert.equal(doc.documentElement.dataset.theme, "light");
    assert.equal(doc.documentElement.style.colorScheme, "light");
    assert.equal(doc.metaAttrs.get("content"), THEME_META_COLOR.light);
  });

  it("executa THEME_INIT_SCRIPT aplicando dark apenas em rotas admin", () => {
    const runInit = (
      pathname: string,
      storedValue: string | null,
      throwOnRead = false
    ) => {
      const classes = new Set<string>();
      const dataset: Record<string, string> = {};
      const style = { colorScheme: "" };
      const context = {
        window: { location: { pathname } },
        localStorage: {
          getItem(key: string) {
            if (throwOnRead) throw new Error("blocked");
            return key === THEME_STORAGE_KEY ? storedValue : null;
          },
        },
        document: {
          documentElement: {
            classList: {
              add(token: string) {
                classes.add(token);
              },
              remove(token: string) {
                classes.delete(token);
              },
            },
            dataset,
            style,
          },
        },
      };
      vm.runInNewContext(THEME_INIT_SCRIPT, context);
      return { classes, dataset, style };
    };

    const adminDark = runInit("/admin", "dark");
    assert.equal(adminDark.classes.has("dark"), true);
    assert.equal(adminDark.dataset.theme, "dark");
    assert.equal(adminDark.style.colorScheme, "dark");

    const notifDark = runInit("/admin/notificacoes", "dark");
    assert.equal(notifDark.classes.has("dark"), true);

    const atendimentoDark = runInit("/atendimento/123", "dark");
    assert.equal(atendimentoDark.classes.has("dark"), true);

    const adminLight = runInit("/admin", "light");
    assert.equal(adminLight.classes.has("dark"), false);
    assert.equal(adminLight.dataset.theme, "light");

    // Rotas públicas nunca aplicam .dark mesmo com localStorage = "dark"
    for (const publicPath of ["/", "/catalogo", "/agendar"]) {
      const res = runInit(publicPath, "dark");
      assert.equal(res.classes.has("dark"), false, publicPath);
      assert.equal(res.dataset.theme, "light", publicPath);
      assert.equal(res.style.colorScheme, "light", publicPath);
    }

    assert.doesNotThrow(() => runInit("/admin", "dark", true));
  });

  it("integra ThemeProvider, script anti-FOUC, CSS dark e toggle no painel de configurações", () => {
    const root = process.cwd();
    const layoutSource = fs.readFileSync(
      path.join(root, "src/app/layout.tsx"),
      "utf8"
    );
    const adminSource = fs.readFileSync(
      path.join(root, "src/app/admin/page.tsx"),
      "utf8"
    );
    const globalsSource = fs.readFileSync(
      path.join(root, "src/app/globals.css"),
      "utf8"
    );
    const toggleSource = fs.readFileSync(
      path.join(root, "src/components/ThemeToggleCard.tsx"),
      "utf8"
    );

    assert.match(layoutSource, /suppressHydrationWarning/);
    assert.match(layoutSource, /THEME_INIT_SCRIPT/);
    assert.match(layoutSource, /<ThemeProvider>/);
    assert.match(adminSource, /<ThemeToggleCard/);
    assert.match(globalsSource, /@custom-variant dark/);
    assert.match(globalsSource, /\.dark\s*\{/);
    assert.match(toggleSource, /role="switch"/);
    assert.match(toggleSource, /Tema Escuro/);
  });
});
