import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildMorningSummaryPush,
  executeMorningSummary,
  resolveMorningGreetingName,
  verifyCronAuthorization,
} from "@/lib/morning-summary";

describe("morning-summary", () => {
  it("resolve o primeiro nome da profissional ou usa Isabele como padrão", () => {
    assert.equal(resolveMorningGreetingName("Isabele Santos"), "Isabele");
    assert.equal(resolveMorningGreetingName("  Ana Paula "), "Ana");
    assert.equal(resolveMorningGreetingName(""), "Isabele");
    assert.equal(resolveMorningGreetingName("   "), "Isabele");
    assert.equal(resolveMorningGreetingName(null), "Isabele");
  });

  it("monta a notificação para vários atendimentos, 1 atendimento e nenhum atendimento", () => {
    const multiple = buildMorningSummaryPush({
      date: "2026-12-20",
      appointmentsCount: 5,
      professionalName: "Isabele Silva",
    });
    assert.deepEqual(multiple, {
      title: "Bom dia, Isabele! Hoje você tem 5 atendimentos.",
      body: "Toque para ver mais",
      url: "/admin?date=2026-12-20",
      tag: "morning-summary-2026-12-20",
    });

    const single = buildMorningSummaryPush({
      date: "2026-12-20",
      appointmentsCount: 1,
      professionalName: "",
    });
    assert.equal(
      single.title,
      "Bom dia, Isabele! Hoje você tem 1 atendimento."
    );
    assert.equal(single.body, "Toque para ver mais");

    const empty = buildMorningSummaryPush({
      date: "2026-12-20",
      appointmentsCount: 0,
    });
    assert.equal(
      empty.title,
      "Bom dia, Isabele! Hoje você não tem atendimentos."
    );
    assert.equal(empty.body, "Toque para ver mais");
  });

  it("valida o header Authorization do cron com CRON_SECRET", () => {
    assert.deepEqual(verifyCronAuthorization("Bearer segredo", undefined), {
      ok: false,
      status: 503,
      error: "CRON_SECRET não configurado no servidor.",
    });

    assert.deepEqual(verifyCronAuthorization(null, "meu-segredo"), {
      ok: false,
      status: 401,
      error: "Não autorizado.",
    });

    assert.deepEqual(verifyCronAuthorization("Bearer errado", "meu-segredo"), {
      ok: false,
      status: 401,
      error: "Não autorizado.",
    });

    assert.deepEqual(
      verifyCronAuthorization("Bearer meu-segredo", "meu-segredo"),
      { ok: true }
    );
  });

  it("usa a data no fuso horário de Brasília e dispara o Web Push", async () => {
    const captured: {
      queriedDate?: string;
      payload?: ReturnType<typeof buildMorningSummaryPush>;
    } = {};

    const result = await executeMorningSummary(
      {
        getProfessionalName: async () => "",
        countActiveAppointmentsForDate: async (date) => {
          captured.queriedDate = date;
          return 3;
        },
        sendPush: async (payload) => {
          captured.payload = payload;
          return { configured: true, total: 1, sent: 1, failed: 0, removed: 0 };
        },
      },
      // 11:00 UTC = 08:00 BRT em 2026-12-20
      new Date("2026-12-20T11:00:00.000Z")
    );

    assert.equal(captured.queriedDate, "2026-12-20");
    assert.equal(result.date, "2026-12-20");
    assert.equal(result.appointmentsCount, 3);
    assert.deepEqual(captured.payload, {
      title: "Bom dia, Isabele! Hoje você tem 3 atendimentos.",
      body: "Toque para ver mais",
      url: "/admin?date=2026-12-20",
      tag: "morning-summary-2026-12-20",
    });
    assert.deepEqual(result.push, {
      configured: true,
      total: 1,
      sent: 1,
      failed: 0,
      removed: 0,
    });
  });

  it("respeita a virada de dia em America/Sao_Paulo", async () => {
    let queriedDate = "";

    await executeMorningSummary(
      {
        getProfessionalName: async () => "Isabele",
        countActiveAppointmentsForDate: async (date) => {
          queriedDate = date;
          return 2;
        },
        sendPush: async () => ({ sent: 1 }),
      },
      // 01:30 UTC do dia 21 ainda é 22:30 do dia 20 em Brasília
      new Date("2026-12-21T01:30:00.000Z")
    );

    assert.equal(queriedDate, "2026-12-20");
  });
});
