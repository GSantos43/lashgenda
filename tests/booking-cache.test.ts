import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  BOOKING_CACHE_STORAGE_KEY,
  getClosedWeekdays,
  isSameBookingData,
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

test("booking-cache grava, recupera e descarta imagens base64 muito grandes", () => {
  const storage = createMemoryStorage();
  const hugeDataUrl = `data:image/jpeg;base64,${"A".repeat(130_000)}`;

  const written = writeBookingCache(
    {
      config: {
        studioName: "Isabele Lash",
        professionalName: "Isabele",
        whatsapp: "5577988350460",
        logoUrl: "/isa.png",
        minAdvanceHours: 2,
        availableSlots: ["09:00", "11:00"],
        weeklySlots: { "0": [], "1": ["09:00", "11:00"] },
        extraField: "ignored",
      },
      services: [
        {
          id: 1,
          name: "Volume Brasileiro",
          category: "Extensão",
          description: "Leveza",
          price: 160,
          duration: "1h 45min",
          imageUrl: hugeDataUrl,
          featured: true,
        },
      ],
      fullDayBlockedDates: ["2027-01-01", "2026-12-25", "2027-01-01", "invalid"],
    },
    storage,
    1700000000000
  );

  assert.ok(written);
  assert.equal(written.services[0].imageUrl, "");
  assert.deepEqual(written.fullDayBlockedDates, ["2026-12-25", "2027-01-01"]);
  assert.deepEqual(getClosedWeekdays(written.config.weeklySlots), [0]);

  const restored = readBookingCache(storage);
  assert.ok(restored);
  assert.equal(restored.updatedAt, 1700000000000);
  assert.equal(restored.config.studioName, "Isabele Lash");
  assert.equal(restored.services.length, 1);
  assert.deepEqual(restored.fullDayBlockedDates, ["2026-12-25", "2027-01-01"]);
  assert.equal(
    isSameBookingData(
      {
        config: written.config,
        services: written.services,
        fullDayBlockedDates: written.fullDayBlockedDates,
        removalAddon: written.removalAddon,
      },
      {
        config: restored.config,
        services: restored.services,
        fullDayBlockedDates: restored.fullDayBlockedDates,
        removalAddon: restored.removalAddon,
      }
    ),
    true
  );
});

test("booking-cache retorna null para cache corrompido ou versão antiga e não lança erro se storage falhar", () => {
  const storage = createMemoryStorage();
  storage.setItem(BOOKING_CACHE_STORAGE_KEY, "{invalid-json");
  assert.equal(readBookingCache(storage), null);

  storage.setItem(
    BOOKING_CACHE_STORAGE_KEY,
    JSON.stringify({ version: 999, config: {}, services: [] })
  );
  assert.equal(readBookingCache(storage), null);

  const failingStorage: StorageLike = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("quota");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };

  assert.equal(readBookingCache(failingStorage), null);
  assert.doesNotThrow(() =>
    writeBookingCache(
      {
        config: {
          studioName: "Isabele Lash",
          professionalName: "Isabele",
          whatsapp: "5577988350460",
          logoUrl: "/isa.png",
          minAdvanceHours: 1,
          availableSlots: [],
        },
        services: [],
      },
      failingStorage
    )
  );
});

test("/agendar renderiza progressivamente sem skeleton bloqueante e usa /api/public?scope=booking em paralelo", () => {
  const agendarSource = readFileSync(
    path.join(process.cwd(), "src/app/agendar/page.tsx"),
    "utf8"
  );
  assert.doesNotMatch(agendarSource, /if\s*\(\s*initialLoading\s*\)/);
  assert.match(agendarSource, /\/api\/public\?scope=booking/);
  assert.match(agendarSource, /readBookingCache/);
  assert.match(agendarSource, /writeBookingCache/);

  const publicRouteSource = readFileSync(
    path.join(process.cwd(), "src/app/api/public/route.ts"),
    "utf8"
  );
  assert.match(publicRouteSource, /scope === "booking"/);
  assert.match(publicRouteSource, /Promise\.all/);

  const slotsRouteSource = readFileSync(
    path.join(process.cwd(), "src/app/api/slots/route.ts"),
    "utf8"
  );
  assert.match(slotsRouteSource, /Promise\.all/);

  assert.match(publicRouteSource, /fullDayBlockedDates/);
  assert.match(publicRouteSource, /where:\s*\{\s*type:\s*"dia"\s*\}/);
  assert.match(agendarSource, /disabledDates=\{fullDayBlockedDates\}/);

  const datePickerSource = readFileSync(
    path.join(process.cwd(), "src/components/DatePicker.tsx"),
    "utf8"
  );
  assert.match(datePickerSource, /disabledDates\?:\s*string\[\]/);
  assert.match(datePickerSource, /disabledWeekdays\?:\s*number\[\]/);
  assert.match(datePickerSource, /cursor-not-allowed/);
});
