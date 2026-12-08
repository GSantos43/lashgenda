import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SLOT_ALREADY_BOOKED_MESSAGE,
  executeAdminAppointmentUpdate,
  type AdminAppointmentUpdateTx,
  type AdminEditableAppointment,
  type ManualAppointmentService,
} from "@/lib/appointment-slot";

function createAdminEditHarness(
  initialAppointments: AdminEditableAppointment[],
  services: ManualAppointmentService[] = [
    {
      id: 1,
      name: "Volume Brasileiro (Fio Y)",
      price: 160,
      duration: "1h 45min",
    },
    {
      id: 2,
      name: "Fox Eyes / Efeito Delineado",
      price: 195,
      duration: "2h 00min",
    },
  ]
) {
  const appointments = initialAppointments.map((item) => ({ ...item }));
  const locks: string[] = [];

  const tx: AdminAppointmentUpdateTx = {
    async acquireSlotLock(date, time) {
      locks.push(`${date}:${time}`);
    },
    async findAppointmentById(id) {
      return appointments.find((a) => a.id === id) ?? null;
    },
    async findServiceById(id) {
      return services.find((s) => s.id === id) ?? null;
    },
    async findConflictingAppointment({ excludeId, date, time }) {
      const found = appointments.find(
        (a) =>
          a.id !== excludeId &&
          a.date === date &&
          a.time === time &&
          (a.status === "agendado" || a.status === "concluido")
      );
      return found ? { id: found.id } : null;
    },
    async updateAppointment(id, data) {
      const idx = appointments.findIndex((a) => a.id === id);
      if (idx === -1) throw new Error("Appointment not found");
      const updated: AdminEditableAppointment = {
        ...appointments[idx],
        ...data,
      };
      appointments[idx] = updated;
      return updated;
    },
  };

  return { tx, appointments, locks };
}

const BASE_APPT: AdminEditableAppointment = {
  id: 10,
  serviceId: 1,
  serviceName: "Volume Brasileiro (Fio Y)",
  price: 160,
  duration: "1h 45min",
  date: "2026-12-10",
  time: "15:00",
  clientName: "Maria Clara",
  clientPhone: "77988350460",
  clientAddress: "Rua A, 120 - Centro",
  clientNotes: "Prefere curvatura D",
  status: "agendado",
  cancelReason: "",
  canceledBy: "",
};

describe("executeAdminAppointmentUpdate", () => {
  it("atualiza procedimento, valor customizado, data, horário e dados da cliente", async () => {
    const { tx, appointments, locks } = createAdminEditHarness([BASE_APPT]);

    const res = await executeAdminAppointmentUpdate(tx, {
      id: 10,
      serviceId: 2,
      price: "185,50",
      date: "2026-12-12",
      time: "9:30",
      clientName: "  Maria Clara Souza  ",
      clientPhone: "+55 (77) 99911-2233",
      clientAddress: "  Av. Olívia Flores, 500  ",
      clientNotes: "  Alergia leve, usar cola sensível  ",
    });

    assert.ok("ok" in res);
    assert.equal(res.appointment.serviceId, 2);
    assert.equal(res.appointment.serviceName, "Fox Eyes / Efeito Delineado");
    assert.equal(res.appointment.duration, "2h 00min");
    assert.equal(res.appointment.price, 185.5);
    assert.equal(res.appointment.date, "2026-12-12");
    assert.equal(res.appointment.time, "09:30");
    assert.equal(res.appointment.clientName, "Maria Clara Souza");
    assert.equal(res.appointment.clientPhone, "77999112233");
    assert.equal(res.appointment.clientAddress, "Av. Olívia Flores, 500");
    assert.equal(
      res.appointment.clientNotes,
      "Alergia leve, usar cola sensível"
    );
    assert.deepEqual(locks, ["2026-12-12:09:30"]);
    assert.equal(appointments[0].serviceName, "Fox Eyes / Efeito Delineado");
  });

  it("usa o preço do novo procedimento quando price não é informado", async () => {
    const { tx, locks } = createAdminEditHarness([BASE_APPT]);

    const res = await executeAdminAppointmentUpdate(tx, {
      id: 10,
      serviceId: 2,
      date: "2026-12-10",
      time: "15:00",
      clientName: "Maria Clara",
    });

    assert.ok("ok" in res);
    assert.equal(res.appointment.serviceId, 2);
    assert.equal(res.appointment.price, 195);
    assert.deepEqual(locks, []);
  });

  it("permite editar agendamento legado com serviceId null sem trocar procedimento", async () => {
    const { tx } = createAdminEditHarness([
      {
        ...BASE_APPT,
        serviceId: null,
        serviceName: "Procedimento Antigo",
        price: 130,
      },
    ]);

    const res = await executeAdminAppointmentUpdate(tx, {
      id: 10,
      serviceId: null,
      date: "2026-12-10",
      time: "15:00",
      clientName: "Maria Clara",
      clientNotes: "Atualizado pelo admin",
    });

    assert.ok("ok" in res);
    assert.equal(res.appointment.serviceId, null);
    assert.equal(res.appointment.serviceName, "Procedimento Antigo");
    assert.equal(res.appointment.price, 130);
    assert.equal(res.appointment.clientNotes, "Atualizado pelo admin");
  });

  it("impede conflito de horário ao mover agendamento ativo para slot já ocupado", async () => {
    const { tx, appointments, locks } = createAdminEditHarness([
      BASE_APPT,
      {
        ...BASE_APPT,
        id: 20,
        date: "2026-12-11",
        time: "14:00",
        clientName: "Outra Cliente",
        clientPhone: "77911112222",
        status: "concluido",
      },
    ]);

    const res = await executeAdminAppointmentUpdate(tx, {
      id: 10,
      serviceId: 1,
      date: "2026-12-11",
      time: "14:00",
      clientName: "Maria Clara",
    });

    assert.ok("error" in res);
    assert.equal(res.status, 409);
    assert.equal(res.error, SLOT_ALREADY_BOOKED_MESSAGE);
    assert.deepEqual(locks, ["2026-12-11:14:00"]);
    assert.equal(appointments[0].date, "2026-12-10");
    assert.equal(appointments[0].time, "15:00");
  });

  it("permite mover agendamento ativo para slot onde existe apenas um agendamento cancelado", async () => {
    const { tx } = createAdminEditHarness([
      BASE_APPT,
      {
        ...BASE_APPT,
        id: 20,
        date: "2026-12-11",
        time: "14:00",
        clientName: "Cliente Cancelada",
        status: "cancelado",
      },
    ]);

    const res = await executeAdminAppointmentUpdate(tx, {
      id: 10,
      serviceId: 1,
      date: "2026-12-11",
      time: "14:00",
      clientName: "Maria Clara",
    });

    assert.ok("ok" in res);
    assert.equal(res.appointment.date, "2026-12-11");
    assert.equal(res.appointment.time, "14:00");
  });

  it("permite editar agendamento cancelado sem bloquear por slot ocupado", async () => {
    const { tx, locks } = createAdminEditHarness([
      {
        ...BASE_APPT,
        status: "cancelado",
      },
      {
        ...BASE_APPT,
        id: 20,
        date: "2026-12-11",
        time: "14:00",
        status: "agendado",
      },
    ]);

    const res = await executeAdminAppointmentUpdate(tx, {
      id: 10,
      serviceId: 2,
      date: "2026-12-11",
      time: "14:00",
      clientName: "Maria Clara",
    });

    assert.ok("ok" in res);
    assert.deepEqual(locks, []);
    assert.equal(res.appointment.date, "2026-12-11");
    assert.equal(res.appointment.time, "14:00");
  });

  it("valida campos obrigatórios, telefone, preço, procedimento e id inexistente", async () => {
    const { tx } = createAdminEditHarness([BASE_APPT]);

    const badDate = await executeAdminAppointmentUpdate(tx, {
      id: 10,
      date: "2026-02-30",
      time: "15:00",
      clientName: "Maria",
    });
    assert.ok("error" in badDate);
    assert.equal(badDate.status, 400);

    const emptyName = await executeAdminAppointmentUpdate(tx, {
      id: 10,
      date: "2026-12-10",
      time: "15:00",
      clientName: "   ",
    });
    assert.ok("error" in emptyName);
    assert.equal(emptyName.status, 400);

    const badPhone = await executeAdminAppointmentUpdate(tx, {
      id: 10,
      date: "2026-12-10",
      time: "15:00",
      clientName: "Maria",
      clientPhone: "12345",
    });
    assert.ok("error" in badPhone);
    assert.equal(badPhone.status, 400);

    const badPrice = await executeAdminAppointmentUpdate(tx, {
      id: 10,
      date: "2026-12-10",
      time: "15:00",
      clientName: "Maria",
      price: -10,
    });
    assert.ok("error" in badPrice);
    assert.equal(badPrice.status, 400);

    const badService = await executeAdminAppointmentUpdate(tx, {
      id: 10,
      serviceId: 999,
      date: "2026-12-10",
      time: "15:00",
      clientName: "Maria",
    });
    assert.ok("error" in badService);
    assert.equal(badService.status, 400);

    const missingAppt = await executeAdminAppointmentUpdate(tx, {
      id: 999,
      date: "2026-12-10",
      time: "15:00",
      clientName: "Maria",
    });
    assert.ok("error" in missingAppt);
    assert.equal(missingAppt.status, 404);
  });

  it("permite limpar telefone, endereço e observações quando enviados vazios", async () => {
    const { tx } = createAdminEditHarness([BASE_APPT]);

    const res = await executeAdminAppointmentUpdate(tx, {
      id: 10,
      serviceId: 1,
      date: "2026-12-10",
      time: "15:00",
      clientName: "Maria Clara",
      clientPhone: "",
      clientAddress: "",
      clientNotes: "",
    });

    assert.ok("ok" in res);
    assert.equal(res.appointment.clientPhone, "");
    assert.equal(res.appointment.clientAddress, "");
    assert.equal(res.appointment.clientNotes, "");
  });
});
