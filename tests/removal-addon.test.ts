import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_REMOVAL_PRICE,
  calculateTotalWithRemoval,
  formatServiceNameWithRemoval,
  hasRemovalAddon,
  isRemovalServiceName,
  resolveRemovalAddon,
  stripRemovalSuffix,
} from "@/lib/removal-addon";
import {
  executeAppointmentEdit,
  hasAppointmentEditChanges,
  parseAppointmentEditInput,
} from "@/lib/appointment-edit";
import {
  executeAdminAppointmentUpdate,
  executeManualAppointmentCreate,
} from "@/lib/appointment-slot";

test("resolveRemovalAddon puxa valor do item Remoção priorizando correspondência exata e com fallback R$ 13", () => {
  assert.deepEqual(
    resolveRemovalAddon([
      { id: 1, name: "Volume Brasileiro", price: 160, active: true },
      { id: 2, name: "Remoção Segura + Spa dos Cílios", price: 50, active: true },
      { id: 3, name: "Remoção", price: 13, active: true },
    ]),
    { serviceId: 3, name: "Remoção", price: 13 }
  );

  // Também encontra se o item Remoção estiver inativo no catálogo principal
  assert.deepEqual(
    resolveRemovalAddon([
      { id: 1, name: "Volume Brasileiro", price: 160, active: true },
      { id: 4, name: "Remoção", price: 13, active: false },
    ]),
    { serviceId: 4, name: "Remoção", price: 13 }
  );

  // Fallback para R$ 13 quando não há item de remoção cadastrado
  assert.deepEqual(
    resolveRemovalAddon([
      { id: 1, name: "Volume Brasileiro", price: 160, active: true },
    ]),
    { serviceId: null, name: "Remoção", price: DEFAULT_REMOVAL_PRICE }
  );
  assert.equal(DEFAULT_REMOVAL_PRICE, 13);
});

test("helpers de nome e cálculo somam Remoção corretamente e evitam duplicação", () => {
  assert.equal(
    formatServiceNameWithRemoval("Volume Brasileiro", true),
    "Volume Brasileiro + Remoção"
  );
  assert.equal(
    formatServiceNameWithRemoval("Volume Brasileiro + Remoção", true),
    "Volume Brasileiro + Remoção"
  );
  assert.equal(
    formatServiceNameWithRemoval("Volume Brasileiro + Remoção", false),
    "Volume Brasileiro"
  );
  assert.equal(formatServiceNameWithRemoval("Remoção", true), "Remoção");

  assert.equal(hasRemovalAddon("Volume Brasileiro + Remoção"), true);
  assert.equal(hasRemovalAddon("Volume Brasileiro"), false);
  assert.equal(stripRemovalSuffix("Volume Brasileiro + Remoção"), "Volume Brasileiro");
  assert.equal(isRemovalServiceName("Remoção"), true);
  assert.equal(isRemovalServiceName("Volume Brasileiro"), false);

  assert.equal(calculateTotalWithRemoval(160, true, 13, "Volume Brasileiro"), 173);
  assert.equal(calculateTotalWithRemoval(160, false, 13, "Volume Brasileiro"), 160);
  assert.equal(calculateTotalWithRemoval(13, true, 13, "Remoção"), 13);
});

test("executeAppointmentEdit permite ligar e desligar Remoção na edição pela cliente", async () => {
  const services = new Map([
    [1, { id: 1, name: "Volume Brasileiro", price: 160, duration: "1h 45min", active: true }],
    [2, { id: 2, name: "Remoção", price: 13, duration: "30 min", active: true }],
  ]);

  let currentAppointment = {
    id: 10,
    serviceId: 1,
    serviceName: "Volume Brasileiro",
    price: 160,
    duration: "1h 45min",
    date: "2027-02-15",
    time: "14:00",
    clientName: "Ana",
    clientPhone: "77988350460",
    status: "agendado",
  };

  const makeTx = () => ({
    findAppointmentById: async (id: number) =>
      id === currentAppointment.id ? { ...currentAppointment } : null,
    findServiceById: async (id: number) => services.get(id) ?? null,
    findRemovalAddonPrice: async () => 13,
    findStudioConfig: async () => ({
      minAdvanceHours: 1,
      availableSlotsJson: JSON.stringify(["14:00", "15:00"]),
      weeklySlotsJson: "{}",
    }),
    findScheduleBlocksByDate: async () => [],
    findConflictingAppointment: async () => null,
    updateAppointment: async (
      _id: number,
      data: {
        date: string;
        time: string;
        serviceId?: number;
        serviceName?: string;
        price?: number;
        duration?: string;
      }
    ) => {
      currentAppointment = {
        ...currentAppointment,
        date: data.date,
        time: data.time,
        ...(data.serviceId !== undefined ? { serviceId: data.serviceId } : {}),
        ...(data.serviceName !== undefined ? { serviceName: data.serviceName } : {}),
        ...(data.price !== undefined ? { price: data.price } : {}),
        ...(data.duration !== undefined ? { duration: data.duration } : {}),
      };
      return { ...currentAppointment };
    },
    createWhatsappEvent: async () => undefined,
  });

  // Detecta mudança apenas do toggle de Remoção
  assert.equal(
    hasAppointmentEditChanges({
      appointment: currentAppointment,
      editDate: "2027-02-15",
      editTime: "14:00",
      editServiceId: "1",
      editIncludeRemoval: true,
    }),
    true
  );

  // 1. Liga Remoção mantendo mesmo serviço, data e horário
  const parsedOn = parseAppointmentEditInput({
    id: 10,
    clientPhone: "77988350460",
    date: "2027-02-15",
    time: "14:00",
    serviceId: 1,
    includeRemoval: true,
  });
  assert.ok("input" in parsedOn);
  const resOn = await executeAppointmentEdit(
    makeTx(),
    parsedOn.input,
    new Date("2027-02-10T12:00:00Z")
  );
  assert.ok("appointment" in resOn);
  assert.equal(resOn.appointment.serviceName, "Volume Brasileiro + Remoção");
  assert.equal(resOn.appointment.price, 173);

  // 2. Desliga Remoção voltando ao valor base
  const parsedOff = parseAppointmentEditInput({
    id: 10,
    clientPhone: "77988350460",
    date: "2027-02-15",
    time: "14:00",
    serviceId: 1,
    includeRemoval: false,
  });
  assert.ok("input" in parsedOff);
  const resOff = await executeAppointmentEdit(
    makeTx(),
    parsedOff.input,
    new Date("2027-02-10T12:00:00Z")
  );
  assert.ok("appointment" in resOff);
  assert.equal(resOff.appointment.serviceName, "Volume Brasileiro");
  assert.equal(resOff.appointment.price, 160);
});

test("executeManualAppointmentCreate e executeAdminAppointmentUpdate aplicam Remoção no nome e no total", async () => {
  let createdPayload: { serviceName: string; price: number } | null = null;
  const createRes = await executeManualAppointmentCreate(
    {
      findServiceById: async () => ({
        id: 1,
        name: "Volume Brasileiro",
        price: 160,
        duration: "1h 45min",
      }),
      findRemovalAddonPrice: async () => 13,
      findConflictingAppointment: async () => null,
      createAppointment: async (data) => {
        createdPayload = { serviceName: data.serviceName, price: data.price };
      },
    },
    {
      serviceId: 1,
      includeRemoval: true,
      date: "2027-02-15",
      time: "14:00",
      clientName: "Maria",
      clientPhone: "77988350460",
    }
  );
  assert.ok("ok" in createRes && createRes.ok);
  assert.deepEqual(createdPayload, {
    serviceName: "Volume Brasileiro + Remoção",
    price: 173,
  });

  const existing = {
    id: 20,
    serviceId: 1,
    serviceName: "Volume Brasileiro",
    price: 160,
    duration: "1h 45min",
    date: "2027-02-15",
    time: "14:00",
    clientName: "Maria",
    clientPhone: "77988350460",
    clientAddress: "",
    clientNotes: "",
    status: "agendado",
    cancelReason: "",
    canceledBy: "",
  };

  const updateRes = await executeAdminAppointmentUpdate(
    {
      findAppointmentById: async () => existing,
      findServiceById: async () => ({
        id: 1,
        name: "Volume Brasileiro",
        price: 160,
        duration: "1h 45min",
      }),
      findRemovalAddonPrice: async () => 13,
      findConflictingAppointment: async () => null,
      updateAppointment: async (_id, data) => ({
        ...existing,
        ...data,
      }),
    },
    {
      id: 20,
      serviceId: 1,
      includeRemoval: true,
      date: "2027-02-15",
      time: "14:00",
      clientName: "Maria",
      clientPhone: "77988350460",
    }
  );
  assert.ok("ok" in updateRes && updateRes.ok);
  assert.equal(updateRes.appointment.serviceName, "Volume Brasileiro + Remoção");
  assert.equal(updateRes.appointment.price, 173);
});

test("telas de agendamento e edição expõem o toggle de Remoção e a revisão soma o total", () => {
  const agendarSource = readFileSync(
    path.join(process.cwd(), "src/app/agendar/page.tsx"),
    "utf8"
  );
  const atendimentoSource = readFileSync(
    path.join(process.cwd(), "src/app/atendimento/[id]/page.tsx"),
    "utf8"
  );
  const adminSource = readFileSync(
    path.join(process.cwd(), "src/app/admin/page.tsx"),
    "utf8"
  );

  assert.match(agendarSource, /Adicionar \{removalAddon\.name\}/);
  assert.match(agendarSource, /bookingTotalPrice/);
  assert.match(agendarSource, /editIncludeRemoval/);
  assert.match(agendarSource, /handleToggleLookupRemoval/);
  assert.match(atendimentoSource, /editIncludeRemoval/);
  assert.match(atendimentoSource, /Adicionar \{removalAddon\.name\}/);
  assert.match(adminSource, /manualAppt\.includeRemoval/);
});
