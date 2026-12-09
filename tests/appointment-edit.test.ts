import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";
import {
  buildEditableTimeOptions,
  executeAppointmentEdit,
  getBrazilNowParts,
  hasAppointmentEditChanges,
  parseAppointmentEditInput,
  type AppointmentEditTx,
  type AppointmentRecord,
  type ScheduleBlockRecord,
  type ServiceRecord,
  type StudioScheduleConfig,
} from "@/lib/appointment-edit";
import { PUT } from "@/app/api/appointments/route";

interface MockState {
  appointments: AppointmentRecord[];
  services: ServiceRecord[];
  config: StudioScheduleConfig | null;
  blocks: Array<ScheduleBlockRecord & { date: string }>;
  events: Array<{
    type: string;
    appointmentId: number;
    clientName: string;
    clientPhone: string;
    serviceName: string;
    date: string;
    time: string;
    message: string;
  }>;
}

function createMockTx(overrides: Partial<MockState> = {}): {
  tx: AppointmentEditTx;
  state: MockState;
} {
  const state: MockState = {
    appointments: overrides.appointments ?? [
      {
        id: 10,
        serviceId: 1,
        serviceName: "Volume Brasileiro (Fio Y)",
        price: 160,
        duration: "1h 45min",
        date: "2026-12-10",
        time: "15:00",
        clientName: "Maria Clara",
        clientPhone: "77988350460",
        status: "agendado",
      },
    ],
    services: overrides.services ?? [
      {
        id: 1,
        name: "Volume Brasileiro (Fio Y)",
        price: 160,
        duration: "1h 45min",
        active: true,
      },
      {
        id: 2,
        name: "Fox Eyes / Efeito Delineado",
        price: 195,
        duration: "2h 00min",
        active: true,
      },
      {
        id: 3,
        name: "Serviço Desativado",
        price: 120,
        duration: "1h 00min",
        active: false,
      },
    ],
    config:
      overrides.config !== undefined
        ? overrides.config
        : {
            minAdvanceHours: 2,
            availableSlotsJson: JSON.stringify([
              "09:00",
              "11:00",
              "13:30",
              "15:00",
              "16:30",
              "18:00",
            ]),
            weeklySlotsJson: JSON.stringify({
              "4": ["09:00", "11:00", "15:00", "17:00"], // Quinta (2026-12-10)
              "5": ["10:00", "14:00", "16:30"], // Sexta (2026-12-11)
            }),
          },
    blocks: overrides.blocks ?? [],
    events: overrides.events ?? [],
  };

  const tx: AppointmentEditTx = {
    async findAppointmentById(id) {
      return state.appointments.find((a) => a.id === id) ?? null;
    },
    async findServiceById(id) {
      return state.services.find((s) => s.id === id) ?? null;
    },
    async findStudioConfig() {
      return state.config;
    },
    async findScheduleBlocksByDate(date) {
      return state.blocks.filter((b) => b.date === date);
    },
    async findConflictingAppointment({ excludeId, date, time }) {
      const found = state.appointments.find(
        (a) =>
          a.id !== excludeId &&
          a.date === date &&
          a.time === time &&
          (a.status === "agendado" || a.status === "concluido")
      );
      return found ? { id: found.id } : null;
    },
    async updateAppointment(id, data) {
      const idx = state.appointments.findIndex((a) => a.id === id);
      if (idx === -1) throw new Error("Appointment not found");
      const current = state.appointments[idx];
      const updated: AppointmentRecord = {
        ...current,
        date: data.date,
        time: data.time,
        ...(data.serviceId !== undefined ? { serviceId: data.serviceId } : {}),
        ...(data.serviceName !== undefined ? { serviceName: data.serviceName } : {}),
        ...(data.price !== undefined ? { price: data.price } : {}),
        ...(data.duration !== undefined ? { duration: data.duration } : {}),
      };
      state.appointments[idx] = updated;
      return updated;
    },
    async createWhatsappEvent(data) {
      state.events.push(data);
      return data;
    },
  };

  return { tx, state };
}

// 2026-12-10 10:00 America/Sao_Paulo (-03:00) === 13:00Z
const FIXED_NOW = new Date("2026-12-10T13:00:00.000Z");

describe("parseAppointmentEditInput", () => {
  it("aceita payload completo com telefone mascarado e serviceId numérico ou string", () => {
    const res1 = parseAppointmentEditInput({
      id: 10,
      clientPhone: "(77) 98835-0460",
      date: "2026-12-11",
      time: "14:00",
      serviceId: "2",
    });
    assert.ok("input" in res1);
    assert.deepEqual(res1.input, {
      id: 10,
      clientPhone: "77988350460",
      date: "2026-12-11",
      time: "14:00",
      serviceId: 2,
    });

    const res2 = parseAppointmentEditInput({
      id: "10",
      clientPhone: "+55 77 98835-0460",
      date: "2026-12-11",
      time: "14:00",
      serviceId: 2,
    });
    assert.ok("input" in res2);
    assert.equal(res2.input.clientPhone, "77988350460");
    assert.equal(res2.input.serviceId, 2);
  });

  it("permite omitir serviceId (ou enviar vazio/null) para compatibilidade", () => {
    for (const serviceId of [undefined, null, ""]) {
      const res = parseAppointmentEditInput({
        id: 10,
        clientPhone: "77988350460",
        date: "2026-12-11",
        time: "14:00",
        serviceId,
      });
      assert.ok("input" in res);
      assert.equal(res.input.serviceId, undefined);
    }
  });

  it("rejeita payloads inválidos (id, telefone, data inexistente, hora inválida)", () => {
    const invalidBodies: unknown[] = [
      null,
      [],
      { id: 0, clientPhone: "77988350460", date: "2026-12-11", time: "14:00" },
      { id: true, clientPhone: "77988350460", date: "2026-12-11", time: "14:00" },
      { id: 1.5, clientPhone: "77988350460", date: "2026-12-11", time: "14:00" },
      { id: 10, clientPhone: "12345", date: "2026-12-11", time: "14:00" },
      { id: 10, clientPhone: "77988350460", date: "2026-02-30", time: "14:00" },
      { id: 10, clientPhone: "77988350460", date: "2026-12-11", time: "25:00" },
      { id: 10, clientPhone: "77988350460", date: "2026-12-11", time: "9:00" },
    ];

    for (const body of invalidBodies) {
      const res = parseAppointmentEditInput(body);
      assert.ok("error" in res);
      assert.equal(res.status, 400);
    }
  });

  it("rejeita serviceId inválido com mensagem específica", () => {
    for (const badServiceId of [0, -3, 2.5, "abc", true]) {
      const res = parseAppointmentEditInput({
        id: 10,
        clientPhone: "77988350460",
        date: "2026-12-11",
        time: "14:00",
        serviceId: badServiceId,
      });
      assert.ok("error" in res);
      assert.equal(res.status, 400);
      assert.equal(res.error, "Selecione um procedimento válido.");
    }
  });
});

describe("executeAppointmentEdit", () => {
  it("permite trocar apenas o procedimento mantendo a mesma data e horário", async () => {
    const { tx, state } = createMockTx();
    const res = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "77988350460",
        date: "2026-12-10",
        time: "15:00",
        serviceId: 2,
      },
      FIXED_NOW
    );

    assert.ok("appointment" in res);
    assert.equal(res.appointment.serviceId, 2);
    assert.equal(res.appointment.serviceName, "Fox Eyes / Efeito Delineado");
    assert.equal(res.appointment.price, 195);
    assert.equal(res.appointment.duration, "2h 00min");
    assert.equal(res.appointment.date, "2026-12-10");
    assert.equal(res.appointment.time, "15:00");
    assert.deepEqual(res.changes, {
      dateTimeChanged: false,
      serviceChanged: true,
    });
    assert.equal(res.pushPayload.title, "Procedimento alterado");
    assert.match(res.pushPayload.body, /Volume Brasileiro.*Fox Eyes/);
    assert.equal(state.events.length, 1);
    assert.equal(state.events[0].type, "remarcacao_cliente");
    assert.equal(state.events[0].serviceName, "Fox Eyes / Efeito Delineado");
    assert.match(state.events[0].message, /Procedimento alterado pela cliente/);
  });

  it("permite trocar apenas o procedimento mesmo se a data tiver bloqueio posterior ou horário manual", async () => {
    const { tx } = createMockTx({
      appointments: [
        {
          id: 10,
          serviceId: 1,
          serviceName: "Volume Brasileiro (Fio Y)",
          price: 160,
          duration: "1h 45min",
          date: "2026-12-10",
          time: "14:15", // horário manual fora dos slots padrão
          clientName: "Maria Clara",
          clientPhone: "77988350460",
          status: "agendado",
        },
      ],
      blocks: [{ date: "2026-12-10", type: "dia", startTime: "", endTime: "" }],
    });

    const res = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "77988350460",
        date: "2026-12-10",
        time: "14:15",
        serviceId: 2,
      },
      FIXED_NOW
    );

    assert.ok("appointment" in res);
    assert.equal(res.appointment.serviceId, 2);
    assert.equal(res.appointment.time, "14:15");
  });

  it("permite alterar apenas data e horário sem alterar o procedimento", async () => {
    const { tx, state } = createMockTx();
    const res = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "77988350460",
        date: "2026-12-11",
        time: "14:00",
        serviceId: 1, // mesmo procedimento
      },
      FIXED_NOW
    );

    assert.ok("appointment" in res);
    assert.equal(res.appointment.serviceId, 1);
    assert.equal(res.appointment.serviceName, "Volume Brasileiro (Fio Y)");
    assert.equal(res.appointment.price, 160);
    assert.equal(res.appointment.date, "2026-12-11");
    assert.equal(res.appointment.time, "14:00");
    assert.deepEqual(res.changes, {
      dateTimeChanged: true,
      serviceChanged: false,
    });
    assert.equal(res.pushPayload.title, "Horário alterado");
    assert.equal(state.events.length, 1);
    assert.match(state.events[0].message, /Horário alterado pela cliente/);
  });

  it("permite remarcar horário mesmo se o serviço atual foi desativado posteriormente", async () => {
    const { tx } = createMockTx({
      appointments: [
        {
          id: 10,
          serviceId: 3, // serviço desativado
          serviceName: "Serviço Desativado",
          price: 120,
          duration: "1h 00min",
          date: "2026-12-10",
          time: "15:00",
          clientName: "Maria Clara",
          clientPhone: "77988350460",
          status: "agendado",
        },
      ],
    });

    const res = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "77988350460",
        date: "2026-12-11",
        time: "16:30",
        serviceId: 3,
      },
      FIXED_NOW
    );

    assert.ok("appointment" in res);
    assert.equal(res.appointment.date, "2026-12-11");
    assert.equal(res.appointment.time, "16:30");
    assert.equal(res.appointment.serviceId, 3);
  });

  it("permite trocar procedimento, data e horário na mesma alteração", async () => {
    const { tx, state } = createMockTx();
    const res = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "77988350460",
        date: "2026-12-11",
        time: "10:00",
        serviceId: 2,
      },
      FIXED_NOW
    );

    assert.ok("appointment" in res);
    assert.equal(res.appointment.serviceId, 2);
    assert.equal(res.appointment.serviceName, "Fox Eyes / Efeito Delineado");
    assert.equal(res.appointment.price, 195);
    assert.equal(res.appointment.duration, "2h 00min");
    assert.equal(res.appointment.date, "2026-12-11");
    assert.equal(res.appointment.time, "10:00");
    assert.deepEqual(res.changes, {
      dateTimeChanged: true,
      serviceChanged: true,
    });
    assert.equal(res.pushPayload.title, "Agendamento alterado");
    assert.match(state.events[0].message, /Agendamento alterado pela cliente/);
    assert.match(state.events[0].message, /Volume Brasileiro.*Fox Eyes/);
  });

  it("permite vincular um novo procedimento quando o agendamento legado tem serviceId null", async () => {
    const { tx } = createMockTx({
      appointments: [
        {
          id: 10,
          serviceId: null,
          serviceName: "Procedimento Antigo",
          price: 100,
          duration: "1h 00min",
          date: "2026-12-10",
          time: "15:00",
          clientName: "Maria Clara",
          clientPhone: "77988350460",
          status: "agendado",
        },
      ],
    });

    const res = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "77988350460",
        date: "2026-12-10",
        time: "15:00",
        serviceId: 2,
      },
      FIXED_NOW
    );

    assert.ok("appointment" in res);
    assert.equal(res.appointment.serviceId, 2);
    assert.equal(res.appointment.serviceName, "Fox Eyes / Efeito Delineado");
    assert.equal(res.appointment.price, 195);
  });

  it("rejeita quando não há nenhuma alteração (mesmo procedimento, data e horário)", async () => {
    const { tx } = createMockTx();
    const res = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "77988350460",
        date: "2026-12-10",
        time: "15:00",
        serviceId: 1,
      },
      FIXED_NOW
    );

    assert.ok("error" in res);
    assert.equal(res.status, 400);
    assert.equal(
      res.error,
      "Altere o procedimento, a data ou o horário para salvar."
    );
  });

  it("rejeita troca para procedimento inexistente ou inativo", async () => {
    const { tx } = createMockTx();

    const notFound = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "77988350460",
        date: "2026-12-10",
        time: "15:00",
        serviceId: 999,
      },
      FIXED_NOW
    );
    assert.ok("error" in notFound);
    assert.equal(notFound.status, 404);

    const inactive = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "77988350460",
        date: "2026-12-10",
        time: "15:00",
        serviceId: 3,
      },
      FIXED_NOW
    );
    assert.ok("error" in inactive);
    assert.equal(inactive.status, 404);
  });

  it("rejeita agendamento de outro número de WhatsApp ou inexistente", async () => {
    const { tx } = createMockTx();

    const wrongPhone = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "11999999999",
        date: "2026-12-11",
        time: "14:00",
      },
      FIXED_NOW
    );
    assert.ok("error" in wrongPhone);
    assert.equal(wrongPhone.status, 404);

    const missing = await executeAppointmentEdit(
      tx,
      {
        id: 999,
        clientPhone: "77988350460",
        date: "2026-12-11",
        time: "14:00",
      },
      FIXED_NOW
    );
    assert.ok("error" in missing);
    assert.equal(missing.status, 404);
  });

  it("rejeita agendamento cancelado ou concluído", async () => {
    for (const status of ["cancelado", "concluido"]) {
      const { tx } = createMockTx({
        appointments: [
          {
            id: 10,
            serviceId: 1,
            serviceName: "Volume Brasileiro (Fio Y)",
            price: 160,
            duration: "1h 45min",
            date: "2026-12-10",
            time: "15:00",
            clientName: "Maria Clara",
            clientPhone: "77988350460",
            status,
          },
        ],
      });

      const res = await executeAppointmentEdit(
        tx,
        {
          id: 10,
          clientPhone: "77988350460",
          date: "2026-12-10",
          time: "15:00",
          serviceId: 2,
        },
        FIXED_NOW
      );
      assert.ok("error" in res);
      assert.equal(res.status, 409);
    }
  });

  it("rejeita edição de agendamento que já passou", async () => {
    const { tx } = createMockTx({
      appointments: [
        {
          id: 10,
          serviceId: 1,
          serviceName: "Volume Brasileiro (Fio Y)",
          price: 160,
          duration: "1h 45min",
          date: "2026-12-10",
          time: "09:00", // já passou (agora é 10:00)
          clientName: "Maria Clara",
          clientPhone: "77988350460",
          status: "agendado",
        },
      ],
    });

    const res = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "77988350460",
        date: "2026-12-10",
        time: "09:00",
        serviceId: 2,
      },
      FIXED_NOW
    );
    assert.ok("error" in res);
    assert.equal(res.status, 409);
  });

  it("valida grade semanal, antecedência mínima, bloqueios e conflito de horário ao mudar data/hora", async () => {
    const { tx } = createMockTx({
      appointments: [
        {
          id: 10,
          serviceId: 1,
          serviceName: "Volume Brasileiro (Fio Y)",
          price: 160,
          duration: "1h 45min",
          date: "2026-12-10",
          time: "15:00",
          clientName: "Maria Clara",
          clientPhone: "77988350460",
          status: "agendado",
        },
        {
          id: 11,
          serviceId: 2,
          serviceName: "Fox Eyes / Efeito Delineado",
          price: 195,
          duration: "2h 00min",
          date: "2026-12-11",
          time: "16:30",
          clientName: "Outra Cliente",
          clientPhone: "77911112222",
          status: "agendado",
        },
      ],
      blocks: [
        { date: "2026-12-12", type: "dia", startTime: "", endTime: "" },
        {
          date: "2026-12-11",
          type: "horario",
          startTime: "10:00",
          endTime: "12:00",
        },
      ],
    });

    // Fora da grade semanal de quinta (13:30 não está na quinta)
    const outsideSchedule = await executeAppointmentEdit(
      tx,
      { id: 10, clientPhone: "77988350460", date: "2026-12-10", time: "13:30" },
      FIXED_NOW
    );
    assert.ok("error" in outsideSchedule);
    assert.equal(outsideSchedule.status, 409);

    // Dentro da janela de antecedência mínima (agora 10:00 + 2h = 12:00; 11:00 < 12:00)
    const tooSoon = await executeAppointmentEdit(
      tx,
      { id: 10, clientPhone: "77988350460", date: "2026-12-10", time: "11:00" },
      FIXED_NOW
    );
    assert.ok("error" in tooSoon);
    assert.equal(tooSoon.status, 409);

    // Bloqueio de dia inteiro
    const dayBlocked = await executeAppointmentEdit(
      tx,
      { id: 10, clientPhone: "77988350460", date: "2026-12-12", time: "15:00" },
      FIXED_NOW
    );
    assert.ok("error" in dayBlocked);
    assert.equal(dayBlocked.status, 409);

    // Bloqueio por faixa de horário (10:00 está entre 10:00 e 12:00)
    const periodBlocked = await executeAppointmentEdit(
      tx,
      { id: 10, clientPhone: "77988350460", date: "2026-12-11", time: "10:00" },
      FIXED_NOW
    );
    assert.ok("error" in periodBlocked);
    assert.equal(periodBlocked.status, 409);

    // Horário já ocupado por outra cliente
    const conflict = await executeAppointmentEdit(
      tx,
      { id: 10, clientPhone: "77988350460", date: "2026-12-11", time: "16:30" },
      FIXED_NOW
    );
    assert.ok("error" in conflict);
    assert.equal(conflict.status, 409);
  });

  it("preserva o valor real do agendamento ao adicionar ou remover remoção mesmo se o preço do catálogo mudou", async () => {
    const { tx } = createMockTx({
      appointments: [
        {
          id: 10,
          serviceId: 1,
          serviceName: "Clássico Fio a Fio",
          price: 65, // valor real diferente do catálogo (R$ 160)
          duration: "1h 30min",
          date: "2026-12-10",
          time: "15:00",
          clientName: "Ketellen",
          clientPhone: "77988350460",
          status: "agendado",
        },
      ],
    });

    const added = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "77988350460",
        serviceId: 1,
        date: "2026-12-10",
        time: "15:00",
        includeRemoval: true,
      },
      FIXED_NOW
    );
    assert.ok("appointment" in added);
    assert.equal(added.appointment.price, 78); // 65 + 13 (não 160 + 13)

    const removed = await executeAppointmentEdit(
      tx,
      {
        id: 10,
        clientPhone: "77988350460",
        serviceId: 1,
        date: "2026-12-10",
        time: "15:00",
        includeRemoval: false,
      },
      FIXED_NOW
    );
    assert.ok("appointment" in removed);
    assert.equal(removed.appointment.price, 65);
  });
});

describe("getBrazilNowParts", () => {
  it("formata meia-noite como 00:xx (nunca 24:xx)", () => {
    // 2026-12-10 00:15 America/Sao_Paulo (-03:00) === 03:15Z
    const midnightBR = new Date("2026-12-10T03:15:00.000Z");
    assert.deepEqual(getBrazilNowParts(midnightBR), {
      date: "2026-12-10",
      time: "00:15",
    });
  });
});

describe("UI helpers de edição de agendamento", () => {
  it("buildEditableTimeOptions mantém o horário atual selecionável na mesma data mesmo quando marcado como ocupado", () => {
    const options = buildEditableTimeOptions({
      editDate: "2026-12-10",
      appointmentDate: "2026-12-10",
      appointmentTime: "15:00",
      slots: [
        { time: "09:00", available: false },
        { time: "11:00", available: true },
        { time: "15:00", available: false },
        { time: "17:00", available: true },
      ],
    });

    assert.deepEqual(options, [
      { time: "11:00", isCurrent: false },
      { time: "15:00", isCurrent: true },
      { time: "17:00", isCurrent: false },
    ]);
  });

  it("buildEditableTimeOptions retorna apenas horários disponíveis em outra data", () => {
    const options = buildEditableTimeOptions({
      editDate: "2026-12-11",
      appointmentDate: "2026-12-10",
      appointmentTime: "15:00",
      slots: [
        { time: "10:00", available: true },
        { time: "15:00", available: false },
        { time: "16:30", available: true },
      ],
    });

    assert.deepEqual(options, [
      { time: "10:00", isCurrent: false },
      { time: "16:30", isCurrent: false },
    ]);
  });

  it("hasAppointmentEditChanges detecta corretamente alterações de procedimento, data e horário", () => {
    const appt = { date: "2026-12-10", time: "15:00", serviceId: 1 };

    assert.equal(
      hasAppointmentEditChanges({
        appointment: appt,
        editDate: "2026-12-10",
        editTime: "15:00",
        editServiceId: "1",
      }),
      false
    );

    assert.equal(
      hasAppointmentEditChanges({
        appointment: appt,
        editDate: "2026-12-10",
        editTime: "",
        editServiceId: "2",
      }),
      false
    );

    // Somente procedimento alterado
    assert.equal(
      hasAppointmentEditChanges({
        appointment: appt,
        editDate: "2026-12-10",
        editTime: "15:00",
        editServiceId: "2",
      }),
      true
    );

    // Somente horário alterado
    assert.equal(
      hasAppointmentEditChanges({
        appointment: appt,
        editDate: "2026-12-10",
        editTime: "17:00",
        editServiceId: "1",
      }),
      true
    );

    // Agendamento legado (serviceId null) escolhendo um procedimento
    assert.equal(
      hasAppointmentEditChanges({
        appointment: { date: "2026-12-10", time: "15:00", serviceId: null },
        editDate: "2026-12-10",
        editTime: "15:00",
        editServiceId: "2",
      }),
      true
    );
  });
});

describe("PUT /api/appointments route validation", () => {
  it("retorna 400 para JSON malformado", async () => {
    const req = new NextRequest("http://localhost:3000/api/appointments", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "{invalid-json",
    });

    const res = await PUT(req);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, "Informe uma data e horário válidos.");
  });

  it("retorna 400 para serviceId inválido na rota HTTP", async () => {
    const req = new NextRequest("http://localhost:3000/api/appointments", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: 10,
        clientPhone: "(77) 98835-0460",
        date: "2026-12-11",
        time: "14:00",
        serviceId: "invalido",
      }),
    });

    const res = await PUT(req);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, "Selecione um procedimento válido.");
  });
});
