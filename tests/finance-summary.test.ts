import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calculateFinanceSummary,
  getMonthBounds,
  getWeekBounds,
  shiftMonthYear,
} from "@/lib/finance-summary";

describe("finance-summary helpers", () => {
  it("calcula corretamente o intervalo do mês (incluindo fevereiro bissexto e não bissexto)", () => {
    assert.deepEqual(getMonthBounds("2026-12"), {
      monthYear: "2026-12",
      year: 2026,
      monthIndex: 11,
      start: "2026-12-01",
      end: "2026-12-31",
    });
    assert.deepEqual(getMonthBounds("2026-02"), {
      monthYear: "2026-02",
      year: 2026,
      monthIndex: 1,
      start: "2026-02-01",
      end: "2026-02-28",
    });
    assert.deepEqual(getMonthBounds("2024-02"), {
      monthYear: "2024-02",
      year: 2024,
      monthIndex: 1,
      start: "2024-02-01",
      end: "2024-02-29",
    });
  });

  it("navega corretamente entre meses incluindo virada de ano", () => {
    assert.equal(shiftMonthYear("2026-12", 1), "2027-01");
    assert.equal(shiftMonthYear("2026-01", -1), "2025-12");
    assert.equal(shiftMonthYear("2026-06", 2), "2026-08");
  });

  it("calcula corretamente segunda a domingo da semana", () => {
    // 2026-12-08 é terça-feira
    assert.deepEqual(getWeekBounds("2026-12-08"), {
      start: "2026-12-07",
      end: "2026-12-13",
    });
    // 2026-12-13 é domingo
    assert.deepEqual(getWeekBounds("2026-12-13"), {
      start: "2026-12-07",
      end: "2026-12-13",
    });
  });

  it("calcula arrecadado, restante e total para o filtro de mês ignorando cancelados", () => {
    const appointments = [
      { id: 1, date: "2026-12-02", time: "10:00", status: "concluido", price: 160 },
      { id: 2, date: "2026-12-15", time: "14:00", status: "concluido", price: 195 },
      { id: 3, date: "2026-12-20", time: "16:30", status: "agendado", price: 150 },
      { id: 4, date: "2026-12-22", time: "09:00", status: "cancelado", price: 200 },
      { id: 5, date: "2026-11-30", time: "18:00", status: "concluido", price: 180 },
    ];

    const summary = calculateFinanceSummary({
      appointments,
      filter: "mes",
      monthYear: "2026-12",
      weekRefDate: "2026-12-08",
    });

    assert.equal(summary.start, "2026-12-01");
    assert.equal(summary.end, "2026-12-31");
    assert.equal(summary.received, 355);
    assert.equal(summary.remaining, 150);
    assert.equal(summary.total, 505);
    assert.equal(summary.completedAppointments.length, 2);
    assert.equal(summary.scheduledAppointments.length, 1);
    assert.deepEqual(
      summary.billableAppointments.map((a) => a.id),
      [3, 2, 1]
    );
  });

  it("calcula arrecadado, restante e total para o filtro de semana", () => {
    const appointments = [
      { id: 1, date: "2026-12-07", time: "09:00", status: "concluido", price: 160 },
      { id: 2, date: "2026-12-10", time: "15:00", status: "agendado", price: 190 },
      { id: 3, date: "2026-12-13", time: "11:00", status: "cancelado", price: 120 },
      { id: 4, date: "2026-12-14", time: "10:00", status: "concluido", price: 210 },
    ];

    const summary = calculateFinanceSummary({
      appointments,
      filter: "semana",
      monthYear: "2026-12",
      weekRefDate: "2026-12-08",
    });

    assert.equal(summary.start, "2026-12-07");
    assert.equal(summary.end, "2026-12-13");
    assert.equal(summary.received, 160);
    assert.equal(summary.remaining, 190);
    assert.equal(summary.total, 350);
    assert.deepEqual(
      summary.billableAppointments.map((a) => a.id),
      [2, 1]
    );
  });

  it("soma sempre o valor real registrado nos agendamentos (com centavos), independente do catálogo", () => {
    const appointments = [
      { id: 1, date: "2026-12-20", time: "17:00", status: "concluido", price: 65.1 },
      { id: 2, date: "2026-12-20", time: "19:45", status: "concluido", price: 90.2 },
      { id: 3, date: "2026-12-20", time: "20:30", status: "agendado", price: 55.4 },
    ];

    const summary = calculateFinanceSummary({
      appointments,
      filter: "mes",
      monthYear: "2026-12",
      weekRefDate: "2026-12-20",
    });

    assert.equal(summary.received, 155.3);
    assert.equal(summary.remaining, 55.4);
    assert.equal(summary.total, 210.7);
  });

  it("exclui procedimentos promocionais do Cartão Fidelidade do caixa (não entra em recebidos, restantes nem lançamentos)", () => {
    const appointments = [
      { id: 1, date: "2026-12-20", time: "10:00", status: "concluido", price: 160 },
      {
        id: 2,
        date: "2026-12-20",
        time: "14:00",
        status: "concluido",
        price: 0,
        loyaltyFreeMaintenanceUsed: true,
      },
      {
        id: 3,
        date: "2026-12-21",
        time: "15:00",
        status: "agendado",
        price: 30,
        loyaltyFreeMaintenanceUsed: true,
      },
      { id: 4, date: "2026-12-22", time: "16:00", status: "agendado", price: 190 },
    ];

    const summary = calculateFinanceSummary({
      appointments,
      filter: "mes",
      monthYear: "2026-12",
      weekRefDate: "2026-12-20",
    });

    assert.equal(summary.received, 160);
    assert.equal(summary.remaining, 190);
    assert.equal(summary.total, 350);
    assert.equal(summary.completedAppointments.length, 1);
    assert.equal(summary.scheduledAppointments.length, 1);
    assert.deepEqual(
      summary.billableAppointments.map((a) => a.id),
      [4, 1]
    );
  });
});
