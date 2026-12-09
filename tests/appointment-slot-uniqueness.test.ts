import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  ACTIVE_SLOT_UNIQUE_INDEX_NAME,
  REACTIVATE_SLOT_CONFLICT_MESSAGE,
  SLOT_ALREADY_BOOKED_MESSAGE,
  acquireAppointmentSlotLock,
  executeAppointmentStatusUpdate,
  executeManualAppointmentCreate,
  isUniqueSlotConstraintError,
  normalizeAppointmentDate,
  normalizeAppointmentTime,
  type AppointmentStatus,
  type ManualAppointmentTx,
  type StatusUpdateTx,
} from "@/lib/appointment-slot";
import { executeAppointmentEdit, type AppointmentEditTx } from "@/lib/appointment-edit";

interface StoredAppointment {
  id: number;
  serviceId: number | null;
  serviceName: string;
  price: number;
  duration: string;
  date: string;
  time: string;
  clientName: string;
  clientPhone: string;
  status: string;
}

describe("normalização de data e horário", () => {
  it("normaliza horários de 1 dígito e espaços para formato canônico HH:mm", () => {
    assert.equal(normalizeAppointmentTime("9:00"), "09:00");
    assert.equal(normalizeAppointmentTime(" 09:30 "), "09:30");
    assert.equal(normalizeAppointmentTime("0:05"), "00:05");
    assert.equal(normalizeAppointmentTime("23:59"), "23:59");
    assert.equal(normalizeAppointmentTime("24:00"), null);
    assert.equal(normalizeAppointmentTime("12:60"), null);
    assert.equal(normalizeAppointmentTime(""), null);
  });

  it("valida datas reais no formato YYYY-MM-DD", () => {
    assert.equal(normalizeAppointmentDate(" 2026-12-10 "), "2026-12-10");
    assert.equal(normalizeAppointmentDate("2026-02-30"), null);
    assert.equal(normalizeAppointmentDate("10/12/2026"), null);
  });
});

describe("isUniqueSlotConstraintError", () => {
  it("detecta erro P2002 do Prisma para índice único de data/horário", () => {
    assert.equal(
      isUniqueSlotConstraintError({
        code: "P2002",
        meta: { target: ["date", "time"] },
      }),
      true
    );
    assert.equal(
      isUniqueSlotConstraintError({
        code: "P2002",
        meta: { constraint: ACTIVE_SLOT_UNIQUE_INDEX_NAME },
      }),
      true
    );
  });

  it("detecta SQLSTATE 23505 do PostgreSQL e ignora erros não relacionados", () => {
    assert.equal(isUniqueSlotConstraintError({ code: "23505" }), true);
    assert.equal(
      isUniqueSlotConstraintError(
        new Error(
          `duplicate key value violates unique constraint "${ACTIVE_SLOT_UNIQUE_INDEX_NAME}"`
        )
      ),
      true
    );
    assert.equal(
      isUniqueSlotConstraintError({
        code: "P2002",
        meta: { target: ["phone"] },
      }),
      false
    );
    assert.equal(isUniqueSlotConstraintError(new Error("timeout")), false);
  });
});

describe("executeManualAppointmentCreate — bloqueio de horário duplicado", () => {
  function setupManualTx(initial: StoredAppointment[]) {
    const appointments = [...initial];
    const locks: string[] = [];
    const tx: ManualAppointmentTx = {
      async acquireSlotLock(date, time) {
        locks.push(`${date}:${time}`);
      },
      async findServiceById(id) {
        return id === 1
          ? { id: 1, name: "Volume Brasileiro", price: 160, duration: "1h 45min" }
          : null;
      },
      async findConflictingAppointment({ date, time }) {
        const found = appointments.find(
          (a) =>
            a.date === date &&
            a.time === time &&
            (a.status === "agendado" || a.status === "concluido")
        );
        return found ? { id: found.id } : null;
      },
      async createAppointment(data) {
        appointments.push({
          id: appointments.length + 1,
          ...data,
        });
      },
    };
    return { tx, appointments, locks };
  }

  it("impede criar agendamento manual no mesmo dia e horário de um agendamento ativo (agendado ou concluido)", async () => {
    for (const status of ["agendado", "concluido"]) {
      const { tx, appointments, locks } = setupManualTx([
        {
          id: 1,
          serviceId: 1,
          serviceName: "Volume Brasileiro",
          price: 160,
          duration: "1h 45min",
          date: "2026-12-10",
          time: "09:00",
          clientName: "Ana",
          clientPhone: "77999990000",
          status,
        },
      ]);

      // Tenta inclusive com "9:00" (sem zero à esquerda) para garantir que não burla
      const res = await executeManualAppointmentCreate(tx, {
        serviceId: 1,
        date: "2026-12-10",
        time: "9:00",
        clientName: "Beatriz",
        clientPhone: "77988881111",
      });

      assert.ok("error" in res);
      assert.equal(res.status, 409);
      assert.equal(res.error, SLOT_ALREADY_BOOKED_MESSAGE);
      assert.equal(appointments.length, 1);
      assert.deepEqual(locks, ["2026-12-10:09:00"]);
    }
  });

  it("permite criar agendamento manual quando o horário anterior foi cancelado", async () => {
    const { tx, appointments } = setupManualTx([
      {
        id: 1,
        serviceId: 1,
        serviceName: "Volume Brasileiro",
        price: 160,
        duration: "1h 45min",
        date: "2026-12-10",
        time: "09:00",
        clientName: "Ana",
        clientPhone: "77999990000",
        status: "cancelado",
      },
    ]);

    const res = await executeManualAppointmentCreate(tx, {
      serviceId: 1,
      date: "2026-12-10",
      time: "9:00",
      clientName: "Beatriz",
      clientPhone: "77988881111",
    });

    assert.deepEqual(res, { ok: true });
    assert.equal(appointments.length, 2);
    assert.equal(appointments[1].time, "09:00");
  });

  it("persiste valor real customizado no agendamento manual sem sobrescrever com preço do catálogo", async () => {
    const { tx, appointments } = setupManualTx([]);

    const res = await executeManualAppointmentCreate(tx, {
      serviceId: 1,
      price: "65,50",
      date: "2026-12-20",
      time: "17:00",
      clientName: "Ketellen",
      clientPhone: "77988881111",
    });

    assert.deepEqual(res, { ok: true });
    assert.equal(appointments.length, 1);
    assert.equal(appointments[0].price, 65.5);

    const invalid = await executeManualAppointmentCreate(tx, {
      serviceId: 1,
      price: "-10",
      date: "2026-12-20",
      time: "18:00",
      clientName: "Ana",
      clientPhone: "77988882222",
    });
    assert.ok("error" in invalid);
    assert.equal(invalid.status, 400);
  });
});

describe("executeAppointmentStatusUpdate — bloqueio ao reativar horário ocupado", () => {
  function setupStatusTx(initial: StoredAppointment[]) {
    const appointments = [...initial];
    const locks: string[] = [];
    const tx: StatusUpdateTx = {
      async acquireSlotLock(date, time) {
        locks.push(`${date}:${time}`);
      },
      async findAppointmentById(id) {
        return appointments.find((a) => a.id === id) ?? null;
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
      async updateAppointmentStatus(id, data: { status: AppointmentStatus }) {
        const target = appointments.find((a) => a.id === id);
        if (target) target.status = data.status;
      },
    };
    return { tx, appointments, locks };
  }

  it("impede reativar ou concluir um agendamento cancelado se outro já ocupou o mesmo dia e horário", async () => {
    for (const nextStatus of ["agendado", "concluido"]) {
      const { tx, appointments, locks } = setupStatusTx([
        {
          id: 1,
          serviceId: 1,
          serviceName: "Volume Brasileiro",
          price: 160,
          duration: "1h 45min",
          date: "2026-12-10",
          time: "15:00",
          clientName: "Cliente A",
          clientPhone: "77911111111",
          status: "cancelado",
        },
        {
          id: 2,
          serviceId: 1,
          serviceName: "Volume Brasileiro",
          price: 160,
          duration: "1h 45min",
          date: "2026-12-10",
          time: "15:00",
          clientName: "Cliente B",
          clientPhone: "77922222222",
          status: "agendado",
        },
      ]);

      const res = await executeAppointmentStatusUpdate(tx, {
        id: 1,
        status: nextStatus,
      });

      assert.ok("error" in res);
      assert.equal(res.status, 409);
      assert.equal(res.error, REACTIVATE_SLOT_CONFLICT_MESSAGE);
      assert.equal(appointments[0].status, "cancelado");
      assert.deepEqual(locks, ["2026-12-10:15:00"]);
    }
  });

  it("permite reativar quando o dia e horário estão livres", async () => {
    const { tx, appointments } = setupStatusTx([
      {
        id: 1,
        serviceId: 1,
        serviceName: "Volume Brasileiro",
        price: 160,
        duration: "1h 45min",
        date: "2026-12-10",
        time: "15:00",
        clientName: "Cliente A",
        clientPhone: "77911111111",
        status: "cancelado",
      },
    ]);

    const res = await executeAppointmentStatusUpdate(tx, {
      id: 1,
      status: "agendado",
    });

    assert.deepEqual(res, { ok: true });
    assert.equal(appointments[0].status, "agendado");
  });
});

describe("lock de transação e concorrência na edição de agendamento", () => {
  it("adquire lock no slot destino ao mudar data/horário e impede corrida simultânea", async () => {
    const locks: string[] = [];
    const appointments: StoredAppointment[] = [
      {
        id: 10,
        serviceId: 1,
        serviceName: "Volume Brasileiro",
        price: 160,
        duration: "1h 45min",
        date: "2026-12-10",
        time: "15:00",
        clientName: "Cliente 1",
        clientPhone: "77988350460",
        status: "agendado",
      },
      {
        id: 20,
        serviceId: 1,
        serviceName: "Volume Brasileiro",
        price: 160,
        duration: "1h 45min",
        date: "2026-12-10",
        time: "17:00",
        clientName: "Cliente 2",
        clientPhone: "77988350461",
        status: "agendado",
      },
    ];

    // Simula mutex por slot como pg_advisory_xact_lock faz no PostgreSQL
    let lockChain = Promise.resolve();
    async function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
      let release!: () => void;
      const next = new Promise<void>((resolve) => {
        release = resolve;
      });
      const prev = lockChain;
      lockChain = prev.then(() => next);
      await prev;
      try {
        return await fn();
      } finally {
        release();
      }
    }

    const createTx = (): AppointmentEditTx => ({
      async acquireSlotLock(date, time) {
        locks.push(`${date}:${time}`);
      },
      async findAppointmentById(id) {
        return appointments.find((a) => a.id === id) ?? null;
      },
      async findServiceById() {
        return {
          id: 1,
          name: "Volume Brasileiro",
          price: 160,
          duration: "1h 45min",
          active: true,
        };
      },
      async findStudioConfig() {
        return {
          minAdvanceHours: 1,
          availableSlotsJson: JSON.stringify(["14:00", "15:00", "17:00"]),
          weeklySlotsJson: "{}",
        };
      },
      async findScheduleBlocksByDate() {
        return [];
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
        appointments[idx] = { ...appointments[idx], date: data.date, time: data.time };
        return appointments[idx];
      },
      async createWhatsappEvent() {},
    });

    const fixedNow = new Date("2026-12-10T13:00:00.000Z");

    // Duas clientes tentando remarcar exatamente para 2026-12-11 às 14:00 ao mesmo tempo
    const [r1, r2] = await Promise.all([
      runSerialized(() =>
        executeAppointmentEdit(
          createTx(),
          { id: 10, clientPhone: "77988350460", date: "2026-12-11", time: "14:00" },
          fixedNow
        )
      ),
      runSerialized(() =>
        executeAppointmentEdit(
          createTx(),
          { id: 20, clientPhone: "77988350461", date: "2026-12-11", time: "14:00" },
          fixedNow
        )
      ),
    ]);

    const successes = [r1, r2].filter((r) => "appointment" in r);
    const conflicts = [r1, r2].filter((r) => "error" in r && r.status === 409);

    assert.equal(successes.length, 1);
    assert.equal(conflicts.length, 1);
    assert.deepEqual(locks, ["2026-12-11:14:00", "2026-12-11:14:00"]);
  });
});

describe("acquireAppointmentSlotLock", () => {
  it("usa $executeRawUnsafe para adquirir advisory lock sem desserializar coluna void", async () => {
    const calls: Array<{ query: string; values: unknown[] }> = [];
    const tx = {
      async $executeRawUnsafe(query: string, ...values: unknown[]) {
        calls.push({ query, values });
        return 1;
      },
    };

    await acquireAppointmentSlotLock(tx, "2026-12-11", "14:00");

    assert.equal(calls.length, 1);
    assert.equal(calls[0].query, "SELECT pg_advisory_xact_lock(hashtext($1))");
    assert.deepEqual(calls[0].values, ["appointment_slot:2026-12-11:14:00"]);
  });
});

describe("migração PostgreSQL de unicidade de horário ativo", () => {
  it("define índice único parcial para (date, time) em agendamentos ativos", () => {
    const migrationPath = path.resolve(
      process.cwd(),
      "prisma/migrations/20261208161000_unique_active_appointment_slot/migration.sql"
    );
    const sql = fs.readFileSync(migrationPath, "utf8");
    assert.match(sql, /CREATE UNIQUE INDEX/i);
    assert.match(sql, new RegExp(ACTIVE_SLOT_UNIQUE_INDEX_NAME));
    assert.match(sql, /ON\s+"Appointment"\s*\("date",\s*"time"\)/i);
    assert.match(sql, /WHERE\s+"status"\s+IN\s*\('agendado',\s*'concluido'\)/i);
  });
});
