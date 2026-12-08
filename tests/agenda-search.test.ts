import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  filterAppointmentsByClientName,
  normalizeSearchText,
} from "@/lib/agenda-search";

const sampleAppointments = [
  {
    id: 1,
    date: "2026-12-01",
    time: "14:00",
    clientName: "Júlia Souza",
    status: "concluido",
  },
  {
    id: 2,
    date: "2026-12-15",
    time: "11:00",
    clientName: "Júlia Souza",
    status: "agendado",
  },
  {
    id: 3,
    date: "2026-12-10",
    time: "09:30",
    clientName: "Maria Clara Andrade",
    status: "agendado",
  },
  {
    id: 4,
    date: "2026-12-12",
    time: "16:00",
    clientName: "Júlia Pereira",
    status: "cancelado",
  },
  {
    id: 5,
    date: "2026-12-09",
    time: "15:00",
    clientName: "Beatriz Lima",
    status: "agendado",
  },
];

describe("agenda-search — filtro de atendimentos por nome de cliente", () => {
  it("normaliza acentos, maiúsculas e espaços extras", () => {
    assert.equal(normalizeSearchText("  Júlia   Andrade  "), "julia   andrade");
    assert.equal(normalizeSearchText("CÉLIA"), "celia");
  });

  it("filtra ignorando acentos, caixa e suporta múltiplos termos", () => {
    const res1 = filterAppointmentsByClientName(
      sampleAppointments,
      "julia",
      "2026-12-08"
    );
    assert.deepEqual(
      res1.map((a) => a.id),
      [2, 4, 1]
    );

    const res2 = filterAppointmentsByClientName(
      sampleAppointments,
      "maria andrade",
      "2026-12-08"
    );
    assert.deepEqual(
      res2.map((a) => a.id),
      [3]
    );
  });

  it("prioriza atendimentos futuros ativos em ordem crescente antes de passados/cancelados", () => {
    const list = [
      { id: 10, date: "2026-12-20", time: "10:00", clientName: "Ana Paula", status: "agendado" },
      { id: 11, date: "2026-12-10", time: "15:00", clientName: "Ana Paula", status: "agendado" },
      { id: 12, date: "2026-12-05", time: "09:00", clientName: "Ana Paula", status: "concluido" },
      { id: 13, date: "2026-12-12", time: "11:00", clientName: "Ana Paula", status: "cancelado" },
    ];
    const res = filterAppointmentsByClientName(list, "ana", "2026-12-08");
    assert.deepEqual(
      res.map((a) => a.id),
      [11, 10, 13, 12]
    );
  });

  it("retorna lista vazia quando a busca está vazia ou sem correspondência", () => {
    assert.deepEqual(
      filterAppointmentsByClientName(sampleAppointments, "   ", "2026-12-08"),
      []
    );
    assert.deepEqual(
      filterAppointmentsByClientName(sampleAppointments, "inexistente", "2026-12-08"),
      []
    );
  });
});
