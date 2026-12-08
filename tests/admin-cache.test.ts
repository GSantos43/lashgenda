import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  ADMIN_CACHE_STORAGE_KEY,
  ADMIN_CACHE_VERSION,
  clearAdminCache,
  isSameAdminCacheData,
  readAdminCache,
  writeAdminCache,
  type AdminCachePayload,
} from "@/lib/admin-cache";
import type { StorageLike } from "@/lib/home-cache";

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

const samplePayload: AdminCachePayload = {
  role: "admin",
  config: {
    id: 1,
    studioName: "Isabele Lash",
    professionalName: "Isabele",
    tagline: "Extensão de Cílios",
    bio: "Estúdio especializado",
    address: "Rua Exemplo, 100",
    whatsapp: "5577988350460",
    instagram: "@isabele.lash",
    logoUrl: "/isa.png",
    minAdvanceHours: 2,
    availableSlots: ["09:00", "11:00", "14:00"],
    weeklySlots: { "1": ["09:00", "11:00"], "2": ["14:00"] },
  },
  appointments: [
    {
      id: 10,
      serviceId: 1,
      serviceName: "Volume Brasileiro",
      price: 190,
      duration: "1h 30min",
      date: "2026-12-08",
      time: "09:00",
      clientName: "Maria Silva",
      clientPhone: "77999999999",
      clientAddress: "Centro",
      clientNotes: "",
      status: "agendado",
      cancelReason: "",
      canceledBy: "",
    },
  ],
  blocks: [
    {
      id: 3,
      date: "2026-12-24",
      type: "dia",
      startTime: "",
      endTime: "",
      reason: "Feriado",
    },
  ],
  whatsappEvents: [
    {
      id: 21,
      type: "novo_agendamento",
      appointmentId: 10,
      clientName: "Maria Silva",
      clientPhone: "77999999999",
      serviceName: "Volume Brasileiro",
      date: "2026-12-08",
      time: "09:00",
      message: "Novo agendamento",
      read: false,
      createdAt: "2026-12-08T12:00:00.000Z",
    },
  ],
  services: [
    {
      id: 1,
      name: "Volume Brasileiro",
      category: "Extensão de Cílios",
      description: "Fios naturais",
      price: 190,
      duration: "1h 30min",
      imageUrl: "https://example.com/lash.jpg",
      featured: true,
      active: true,
      order: 1,
    },
  ],
};

describe("admin-cache (localStorage da tela inicial do painel)", () => {
  it("grava e recupera o cache descartando credenciais sensíveis e imagens base64 grandes", () => {
    const storage = createMemoryStorage();
    const hugeBase64 = `data:image/png;base64,${"A".repeat(150_000)}`;

    const written = writeAdminCache(
      {
        role: "admin",
        config: {
          ...samplePayload.config,
          adminPassword: "super-secret-password",
          superAdminPassword: "root-secret-password",
          smtpPass: "smtp-secret-token",
          smtpUser: "secret@studio.com",
          adminPasskeys: [{ id: "cred-1", name: "iPhone" }],
          portfolio: [hugeBase64],
          coverUrl: hugeBase64,
        },
        appointments: samplePayload.appointments.map((a) => ({
          ...a,
          extraField: "ignorar",
        })),
        blocks: samplePayload.blocks,
        whatsappEvents: samplePayload.whatsappEvents,
        services: [
          {
            ...samplePayload.services[0],
            imageUrl: hugeBase64,
          },
        ],
      },
      storage,
      1700000000000
    );

    assert.ok(written);
    assert.equal(written.version, ADMIN_CACHE_VERSION);
    assert.equal(written.updatedAt, 1700000000000);

    const rawStored = storage.getItem(ADMIN_CACHE_STORAGE_KEY);
    assert.ok(rawStored);
    assert.doesNotMatch(rawStored, /super-secret-password/);
    assert.doesNotMatch(rawStored, /root-secret-password/);
    assert.doesNotMatch(rawStored, /smtp-secret-token/);
    assert.doesNotMatch(rawStored, /secret@studio\.com/);
    assert.doesNotMatch(rawStored, /cred-1/);
    assert.doesNotMatch(rawStored, /extraField/);
    assert.doesNotMatch(rawStored, /AAAA{100}/);

    const loaded = readAdminCache(storage);
    assert.deepEqual(loaded, {
      version: ADMIN_CACHE_VERSION,
      updatedAt: 1700000000000,
      ...samplePayload,
      services: [{ ...samplePayload.services[0], imageUrl: "" }],
    });
  });

  it("retorna null para cache corrompido, versão incompatível ou schema inválido", () => {
    const storage = createMemoryStorage();

    storage.setItem(ADMIN_CACHE_STORAGE_KEY, "{json-invalido");
    assert.equal(readAdminCache(storage), null);

    storage.setItem(
      ADMIN_CACHE_STORAGE_KEY,
      JSON.stringify({ version: 999, ...samplePayload })
    );
    assert.equal(readAdminCache(storage), null);

    storage.setItem(
      ADMIN_CACHE_STORAGE_KEY,
      JSON.stringify({
        version: ADMIN_CACHE_VERSION,
        ...samplePayload,
        appointments: [{ id: "invalido" }],
      })
    );
    assert.equal(readAdminCache(storage), null);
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

    assert.equal(readAdminCache(brokenStorage), null);
    assert.doesNotThrow(() => writeAdminCache(samplePayload, brokenStorage));
    assert.doesNotThrow(() => clearAdminCache(brokenStorage));
  });

  it("compara payloads com isSameAdminCacheData e remove com clearAdminCache", () => {
    const storage = createMemoryStorage();
    writeAdminCache(samplePayload, storage);

    assert.equal(
      isSameAdminCacheData(samplePayload, {
        ...samplePayload,
        config: { ...samplePayload.config },
      }),
      true
    );
    assert.equal(
      isSameAdminCacheData(samplePayload, {
        ...samplePayload,
        blocks: [],
      }),
      false
    );

    clearAdminCache(storage);
    assert.equal(readAdminCache(storage), null);
  });

  it("integra leitura, gravação e limpeza do cache no painel admin", () => {
    const adminPagePath = path.join(process.cwd(), "src/app/admin/page.tsx");
    const source = fs.readFileSync(adminPagePath, "utf8");
    assert.match(source, /readAdminCache\(\)/);
    assert.match(source, /writeAdminCache\(/);
    assert.match(source, /clearAdminCache\(\)/);
  });
});
