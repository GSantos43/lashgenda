import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  HOME_CACHE_STORAGE_KEY,
  HOME_CACHE_VERSION,
  clearHomeCache,
  isSameHomeData,
  readHomeCache,
  writeHomeCache,
  type StorageLike,
} from "@/lib/home-cache";

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

const sampleConfig = {
  studioName: "Isabele Lash",
  professionalName: "Isabele",
  tagline: "Especialista em Extensão de Cílios",
  bio: "Bio do estúdio",
  address: "Rua Exemplo, 100",
  whatsapp: "5577988350460",
  instagram: "@isabele.lash",
  logoUrl: "/isa.png",
  whatsappMessageTemplate: "Olá!",
};

const sampleLinks = [
  {
    id: 1,
    title: "Agendar Meu Horário Online",
    subtitle: "Escolha o procedimento",
    url: "/agendar",
    icon: "calendar",
    highlight: true,
    active: true,
  },
  {
    id: 2,
    title: "Ver Catálogo",
    subtitle: "Fotos e valores",
    url: "/catalogo",
    icon: "book-open",
    highlight: false,
    active: true,
  },
];

describe("home-cache (localStorage da tela inicial)", () => {
  it("grava e recupera config e links da tela inicial descartando campos extras", () => {
    const storage = createMemoryStorage();
    const written = writeHomeCache(
      {
        config: {
          ...sampleConfig,
          portfolio: ["data:image/png;base64,huge-image"],
          availableSlots: ["09:00", "11:00"],
        },
        links: sampleLinks.map((item) => ({ ...item, extraField: "ignorar" })),
      },
      storage,
      1700000000000
    );

    assert.ok(written);
    assert.equal(written.version, HOME_CACHE_VERSION);
    assert.equal(written.updatedAt, 1700000000000);

    const rawStored = storage.getItem(HOME_CACHE_STORAGE_KEY);
    assert.ok(rawStored);
    assert.doesNotMatch(rawStored, /huge-image/);
    assert.doesNotMatch(rawStored, /extraField/);

    const loaded = readHomeCache(storage);
    assert.deepEqual(loaded, {
      version: HOME_CACHE_VERSION,
      updatedAt: 1700000000000,
      config: sampleConfig,
      links: sampleLinks,
    });
  });

  it("retorna null para cache corrompido, versão incompatível ou schema inválido", () => {
    const storage = createMemoryStorage();

    storage.setItem(HOME_CACHE_STORAGE_KEY, "{json invalido");
    assert.equal(readHomeCache(storage), null);

    storage.setItem(
      HOME_CACHE_STORAGE_KEY,
      JSON.stringify({ version: 999, config: sampleConfig, links: sampleLinks })
    );
    assert.equal(readHomeCache(storage), null);

    storage.setItem(
      HOME_CACHE_STORAGE_KEY,
      JSON.stringify({
        version: HOME_CACHE_VERSION,
        config: sampleConfig,
        links: [{ id: "invalido", title: "Sem URL" }],
      })
    );
    assert.equal(readHomeCache(storage), null);
  });

  it("não lança erro quando o storage falha (modo privado ou quota excedida)", () => {
    const brokenStorage: StorageLike = {
      getItem() {
        throw new Error("SecurityError");
      },
      setItem() {
        throw new Error("QuotaExceededError");
      },
      removeItem() {
        throw new Error("SecurityError");
      },
    };

    assert.equal(readHomeCache(brokenStorage), null);
    assert.doesNotThrow(() =>
      writeHomeCache({ config: sampleConfig, links: sampleLinks }, brokenStorage)
    );
    assert.doesNotThrow(() => clearHomeCache(brokenStorage));
  });

  it("compara payloads com isSameHomeData e remove com clearHomeCache", () => {
    const storage = createMemoryStorage();
    writeHomeCache({ config: sampleConfig, links: sampleLinks }, storage);

    assert.equal(
      isSameHomeData(
        { config: sampleConfig, links: sampleLinks },
        { config: { ...sampleConfig }, links: [...sampleLinks] }
      ),
      true
    );
    assert.equal(
      isSameHomeData(
        { config: sampleConfig, links: sampleLinks },
        {
          config: sampleConfig,
          links: [sampleLinks[0], { ...sampleLinks[1], title: "Novo título" }],
        }
      ),
      false
    );

    clearHomeCache(storage);
    assert.equal(readHomeCache(storage), null);
  });
});
