import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  buildPublicServiceImageUrl,
  buildServiceImageCacheControl,
  parseDataImageUrl,
  parseServiceImageId,
} from "@/lib/service-image";
import {
  normalizeBookingPayload,
  readBookingCache,
  writeBookingCache,
} from "@/lib/booking-cache";
import type { StorageLike } from "@/lib/home-cache";

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe("service-image helpers & endpoint contract", () => {
  it("valida IDs de procedimento corretamente", () => {
    assert.equal(parseServiceImageId("12"), 12);
    assert.equal(parseServiceImageId(4), 4);
    assert.equal(parseServiceImageId("0"), null);
    assert.equal(parseServiceImageId("-1"), null);
    assert.equal(parseServiceImageId("abc"), null);
  });

  it("decodifica data URLs de imagem válidas e rejeita formatos inseguros", () => {
    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=";
    const parsedPng = parseDataImageUrl(`data:image/png;base64,${pngBase64}`);
    assert.ok(parsedPng);
    assert.equal(parsedPng.mimeType, "image/png");
    assert.ok(parsedPng.buffer.byteLength > 0);

    const parsedJpg = parseDataImageUrl(`data:image/jpg;base64,${pngBase64}`);
    assert.ok(parsedJpg);
    assert.equal(parsedJpg.mimeType, "image/jpeg");

    // Rejeita SVG e não-imagens
    assert.equal(
      parseDataImageUrl("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="),
      null
    );
    assert.equal(parseDataImageUrl("https://example.com/a.jpg"), null);
  });

  it("converte data URL em rota leve com hash de cache e preserva URLs externas", () => {
    const dataUrl =
      "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==";
    const urlA = buildPublicServiceImageUrl(7, dataUrl);
    assert.match(urlA, /^\/api\/services\/7\/image\?v=[a-f0-9]{10}$/);

    const urlB = buildPublicServiceImageUrl(7, `${dataUrl}AA`);
    assert.notEqual(urlA, urlB);

    assert.equal(
      buildPublicServiceImageUrl(7, "https://cdn.example.com/lash.jpg"),
      "https://cdn.example.com/lash.jpg"
    );
    assert.equal(buildPublicServiceImageUrl(7, ""), "");
  });

  it("gera Cache-Control immutable quando possui versão", () => {
    assert.equal(
      buildServiceImageCacheControl(true),
      "public, max-age=31536000, immutable"
    );
    assert.match(buildServiceImageCacheControl(false), /stale-while-revalidate/);
  });

  it("preserva URLs /api/services/:id/image no booking-cache e preserva data URLs grandes no estado ao vivo", () => {
    const storage = createMemoryStorage();
    const serviceImageEndpoint = "/api/services/1/image?v=a1b2c3d4e5";
    const written = writeBookingCache(
      {
        config: {
          studioName: "Isabele Lash",
          professionalName: "Isabele",
          whatsapp: "5577988350460",
          logoUrl: "/isa.png",
          minAdvanceHours: 1,
          availableSlots: ["09:00"],
        },
        services: [
          {
            id: 1,
            name: "Volume Brasileiro",
            category: "Extensão",
            description: "Leveza",
            price: 100,
            duration: "1h 45min",
            imageUrl: serviceImageEndpoint,
            featured: true,
          },
        ],
      },
      storage
    );
    assert.ok(written);
    assert.equal(written.services[0].imageUrl, serviceImageEndpoint);
    assert.equal(
      readBookingCache(storage)?.services[0].imageUrl,
      serviceImageEndpoint
    );

    const hugeDataUrl = `data:image/jpeg;base64,${"A".repeat(150_000)}`;
    const liveNormalized = normalizeBookingPayload(
      {
        config: {
          studioName: "Isabele Lash",
          professionalName: "Isabele",
          whatsapp: "5577988350460",
          logoUrl: "/isa.png",
          minAdvanceHours: 1,
          availableSlots: ["09:00"],
        },
        services: [
          {
            id: 1,
            name: "Volume Brasileiro",
            category: "Extensão",
            description: "Leveza",
            price: 100,
            duration: "1h 45min",
            imageUrl: hugeDataUrl,
            featured: true,
          },
        ],
      },
      { preserveLargeDataImages: true }
    );
    assert.ok(liveNormalized);
    assert.equal(liveNormalized.services[0].imageUrl, hugeDataUrl);
  });

  it("projeta URLs de imagem no SQL de /api/public e faz prefetch dos procedimentos na home", () => {
    const publicRouteSource = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/public/route.ts"),
      "utf8"
    );
    assert.match(publicRouteSource, /\/api\/services\//);
    assert.match(publicRouteSource, /md5\("imageUrl"\)/);
    assert.match(publicRouteSource, /scope === "home"/);

    const homePageSource = fs.readFileSync(
      path.join(process.cwd(), "src/app/page.tsx"),
      "utf8"
    );
    assert.match(homePageSource, /\/api\/public\?scope=home/);
    assert.match(homePageSource, /\/api\/public\?scope=booking/);
    assert.match(homePageSource, /writeBookingCache/);

    const catalogoSource = fs.readFileSync(
      path.join(process.cwd(), "src/app/catalogo/page.tsx"),
      "utf8"
    );
    assert.match(catalogoSource, /readBookingCache/);
    assert.match(catalogoSource, /\/api\/public\?scope=booking/);
  });
});
