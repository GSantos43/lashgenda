import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";
import { getBrazilNowParts, timeToMinutes } from "@/lib/appointment-edit";
import { sendAdminPush } from "@/lib/web-push";
import { PATCH as patchAppointment } from "@/app/api/appointments/route";

describe("sendAdminPush — resiliência contra falha de configuração", () => {
  it("não lança exceção mesmo quando as chaves VAPID são inválidas", async () => {
    const prevPub = process.env.VAPID_PUBLIC_KEY;
    const prevNextPub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const prevPriv = process.env.VAPID_PRIVATE_KEY;
    const prevSubject = process.env.VAPID_SUBJECT;

    process.env.VAPID_PUBLIC_KEY = "invalid-vapid-key";
    process.env.VAPID_PRIVATE_KEY = "invalid-private-key";
    process.env.VAPID_SUBJECT = "not-a-valid-subject";

    try {
      await assert.doesNotReject(() =>
        sendAdminPush({
          title: "Teste",
          body: "Notificação de teste",
        })
      );
    } finally {
      if (prevPub === undefined) delete process.env.VAPID_PUBLIC_KEY;
      else process.env.VAPID_PUBLIC_KEY = prevPub;
      if (prevNextPub === undefined) delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      else process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = prevNextPub;
      if (prevPriv === undefined) delete process.env.VAPID_PRIVATE_KEY;
      else process.env.VAPID_PRIVATE_KEY = prevPriv;
      if (prevSubject === undefined) delete process.env.VAPID_SUBJECT;
      else process.env.VAPID_SUBJECT = prevSubject;
    }
  });
});

describe("PATCH /api/appointments — validação de entrada", () => {
  it("retorna 400 para id inválido sem consultar o banco", async () => {
    const req = new NextRequest("http://localhost/api/appointments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "abc",
        clientPhone: "77988350460",
      }),
    });

    const res = await patchAppointment(req);
    const data = await res.json();

    assert.equal(res.status, 400);
    assert.match(String(data.error || ""), /inválido/i);
  });
});

describe("horário de meia-noite em GET /api/slots e POST /api/appointments", () => {
  it("calcula 00:15 no fuso de São Paulo como 15 minutos (nunca 24:15)", () => {
    // 2026-12-10T03:15:00.000Z === 2026-12-10 00:15 em America/Sao_Paulo (-03:00)
    const parts = getBrazilNowParts(new Date("2026-12-10T03:15:00.000Z"));
    assert.equal(parts.date, "2026-12-10");
    assert.equal(parts.time, "00:15");
    assert.equal(timeToMinutes(parts.time), 15);
  });

  it("GET /api/slots usa getBrazilNowParts em vez de hour12: false", () => {
    const slotsRoute = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/api/slots/route.ts"),
      "utf8"
    );
    assert.match(slotsRoute, /getBrazilNowParts\(/);
    assert.doesNotMatch(slotsRoute, /hour12:\s*false/);
  });

  it("POST /api/appointments valida data passada e antecedência mínima", () => {
    const appointmentsRoute = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/api/appointments/route.ts"),
      "utf8"
    );
    assert.match(appointmentsRoute, /getBrazilNowParts\(/);
    assert.match(appointmentsRoute, /minAdvanceHours/);
    assert.match(appointmentsRoute, /normalizedDate\s*<\s*todayStr/);
  });
});

describe("segurança em /api/admin", () => {
  it("protege test_recovery_email e campos de SuperAdmin/SMTP contra admin comum", () => {
    const adminRoute = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/api/admin/route.ts"),
      "utf8"
    );
    assert.match(
      adminRoute,
      /if\s*\(action\s*===\s*"test_recovery_email"\)\s*\{\s*if\s*\(authRole\s*!==\s*"superadmin"\)/
    );
    assert.match(adminRoute, /if\s*\(role\s*!==\s*"superadmin"\)\s*\{\s*return baseConfig;/);
    assert.match(adminRoute, /safeCompare\(token,\s*expectedAdmin\)/);
  });
});
