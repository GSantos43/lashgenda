import { NextRequest, NextResponse } from "next/server";
import { prisma, normalizePhone, formatCurrencyBR } from "@/lib/prisma";
import { sendAdminPush } from "@/lib/web-push";
import { parseSlots, parseWeeklySlots, slotsForWeekday, weekdayForDate } from "@/lib/schedule";
import {
  executeAppointmentEdit,
  getBrazilNowParts,
  parseAppointmentEditInput,
  timeToMinutes,
} from "@/lib/appointment-edit";
import {
  ACTIVE_APPOINTMENT_STATUSES,
  acquireAppointmentSlotLock,
  isUniqueSlotConstraintError,
  normalizeAppointmentDate,
  normalizeAppointmentTime,
} from "@/lib/appointment-slot";
import {
  calculateTotalWithRemoval,
  formatServiceNameWithRemoval,
  isRemovalServiceName,
  resolveRemovalAddon,
} from "@/lib/removal-addon";


export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const phoneParam = searchParams.get("phone") || "";
  try {
    const phone = normalizePhone(phoneParam);

    if (!phone || phone.length < 10) {
      return NextResponse.json(
        { error: "Informe um número de WhatsApp válido com DDD (10 ou 11 dígitos)." },
        { status: 400 }
      );
    }

    const appointments = await prisma.appointment.findMany({
      where: {
        clientPhone: phone,
        status: "agendado",
      },
      orderBy: [{ date: "asc" }, { time: "asc" }],
    });

    return NextResponse.json({ appointments });
  } catch (error) {
    console.error("Error in GET /api/appointments:", error);
    return NextResponse.json(
      { error: "Erro ao consultar agendamentos" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      serviceId,
      date,
      time,
      clientName,
      clientPhone,
      clientAddress,
      clientNotes,
      includeRemoval,
    } = body;

    if (!serviceId || !date || !time || !clientName || !clientPhone || !clientAddress?.trim()) {
      return NextResponse.json(
        {
          error:
            "Preencha todos os campos obrigatórios (procedimento, data, horário, nome, WhatsApp e endereço).",
        },
        { status: 400 }
      );
    }

    const normalizedDate = normalizeAppointmentDate(date);
    const normalizedTime = normalizeAppointmentTime(time);
    const weekday = normalizedDate ? weekdayForDate(normalizedDate) : null;
    if (!normalizedDate || weekday === null || !normalizedTime) {
      return NextResponse.json(
        { error: "Data ou horário inválido." },
        { status: 400 }
      );
    }

    const normalizedPhone = normalizePhone(clientPhone);
    if (normalizedPhone.length < 10 || normalizedPhone.length > 11) {
      return NextResponse.json(
        { error: "Informe um WhatsApp válido com DDD (ex: 11988887777)." },
        { status: 400 }
      );
    }

    // Check if client phone is blocked
    const blocked = await prisma.blockedClient.findUnique({
      where: { phone: normalizedPhone },
    });
    if (blocked) {
      return NextResponse.json(
        {
          error:
            "Não foi possível concluir o agendamento online para este número. Entre em contato diretamente pelo WhatsApp do estúdio.",
        },
        { status: 403 }
      );
    }

    const service = await prisma.service.findUnique({
      where: { id: Number(serviceId) },
    });
    if (!service || !service.active) {
      return NextResponse.json(
        { error: "Procedimento selecionado não encontrado ou indisponível." },
        { status: 404 }
      );
    }

    const txResult = await prisma.$transaction(async (tx) => {
      await acquireAppointmentSlotLock(tx, normalizedDate, normalizedTime);

      const config = await tx.studioConfig.findUnique({ where: { id: 1 } });
      const slotsForDate = slotsForWeekday(
        parseWeeklySlots(config?.weeklySlotsJson),
        weekday,
        parseSlots(config?.availableSlotsJson)
      );
      if (!slotsForDate.includes(normalizedTime)) {
        return {
          error: "Este horário não está disponível para a data selecionada.",
          status: 409,
        };
      }

      const { date: todayStr, time: nowTimeStr } = getBrazilNowParts();
      const minAdvanceHours = config?.minAdvanceHours ?? 1;
      const slotMin = timeToMinutes(normalizedTime);
      if (normalizedDate < todayStr) {
        return {
          error: "Esta data já passou. Por favor, selecione outra data.",
          status: 409,
        };
      }
      if (
        normalizedDate === todayStr &&
        slotMin < timeToMinutes(nowTimeStr) + minAdvanceHours * 60
      ) {
        return {
          error: "Este horário já encerrou. Por favor, escolha outro horário.",
          status: 409,
        };
      }

      // Check if schedule is blocked
      const blocks = await tx.scheduleBlock.findMany({
        where: { date: normalizedDate },
      });
      if (blocks.some((b) => b.type === "dia")) {
        return {
          error:
            "A agenda está fechada nesta data. Por favor, selecione outro dia.",
          status: 409,
        };
      }

      const periodBlocked = blocks.some((b) => {
        if (b.type !== "horario" || !b.startTime || !b.endTime) return false;
        return (
          slotMin >= timeToMinutes(b.startTime) &&
          slotMin < timeToMinutes(b.endTime)
        );
      });

      if (periodBlocked) {
        return {
          error:
            "Este horário foi bloqueado pela profissional. Escolha outro horário.",
          status: 409,
        };
      }

      // Check if slot is already booked
      const existing = await tx.appointment.findFirst({
        where: {
          date: normalizedDate,
          time: normalizedTime,
          status: { in: [...ACTIVE_APPOINTMENT_STATUSES] },
        },
        select: { id: true },
      });
      if (existing) {
        return {
          error:
            "Este horário acabou de ser reservado! Por favor, escolha outro horário disponível.",
          status: 409,
        };
      }

      const effectiveIncludeRemoval =
        Boolean(includeRemoval) && !isRemovalServiceName(service.name);
      let removalPrice = 0;
      if (effectiveIncludeRemoval) {
        const allServices = await tx.service.findMany({
          select: { id: true, name: true, price: true, active: true },
        });
        removalPrice = resolveRemovalAddon(allServices).price;
      }
      const finalServiceName = formatServiceNameWithRemoval(
        service.name,
        effectiveIncludeRemoval
      );
      const finalPrice = calculateTotalWithRemoval(
        service.price,
        effectiveIncludeRemoval,
        removalPrice,
        service.name
      );

      const created = await tx.appointment.create({
        data: {
          service: { connect: { id: service.id } },
          serviceName: finalServiceName,
          price: finalPrice,
          duration: service.duration,
          date: normalizedDate,
          time: normalizedTime,
          clientName: clientName.trim(),
          clientPhone: normalizedPhone,
          clientAddress: (clientAddress || "").trim(),
          clientNotes: (clientNotes || "").trim(),
          status: "agendado",
        },
      });

      const formattedDate = normalizedDate.split("-").reverse().join("/");
      const msg = `✨ *Novo Agendamento Confirmado!*\n\n👩 *Cliente:* ${clientName.trim()}\n💆‍♀️ *Procedimento:* ${finalServiceName} (${formatCurrencyBR(finalPrice)})\n📅 *Data:* ${formattedDate} às *${normalizedTime}*\n📍 *Endereço (Domicílio):* ${(clientAddress || "").trim()}`;

      await tx.whatsappEvent.create({
        data: {
          type: "novo_agendamento",
          appointmentId: created.id,
          clientName: clientName.trim(),
          clientPhone: normalizedPhone,
          serviceName: finalServiceName,
          date: normalizedDate,
          time: normalizedTime,
          message: msg,
        },
      });

      return { appointment: created, formattedDate };
    });

    if ("error" in txResult) {
      return NextResponse.json(
        { error: txResult.error },
        { status: txResult.status }
      );
    }

    const { appointment, formattedDate } = txResult;

    await sendAdminPush({
      title: "Novo agendamento",
      body: `${clientName.trim()} marcou ${appointment.serviceName} para ${formattedDate} às ${normalizedTime}.`,
      url: `/atendimento/${appointment.id}`,
      tag: `appointment-${appointment.id}`,
    }).catch((error) =>
      console.error("Falha ao notificar novo agendamento:", error)
    );

    return NextResponse.json({
      appointment,
      message: "Agendamento confirmado com sucesso!",
    });
  } catch (error) {
    if (isUniqueSlotConstraintError(error)) {
      return NextResponse.json(
        {
          error:
            "Este horário acabou de ser reservado! Por favor, escolha outro horário disponível.",
        },
        { status: 409 }
      );
    }
    console.error("Error in POST /api/appointments:", error);
    return NextResponse.json(
      { error: "Erro interno ao registrar o agendamento." },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Informe uma data e horário válidos." },
        { status: 400 }
      );
    }

    const parsed = parseAppointmentEditInput(body);
    if ("error" in parsed) {
      return NextResponse.json({ error: parsed.error }, { status: parsed.status });
    }

    const result = await prisma.$transaction((tx) =>
      executeAppointmentEdit(
        {
          acquireSlotLock: (date, time) =>
            acquireAppointmentSlotLock(tx, date, time),
          findAppointmentById: (id) =>
            tx.appointment.findUnique({ where: { id } }),
          findServiceById: (id) =>
            tx.service.findUnique({ where: { id } }),
          findRemovalAddonPrice: async () => {
            const allServices = await tx.service.findMany({
              select: { id: true, name: true, price: true, active: true },
            });
            return resolveRemovalAddon(allServices).price;
          },
          findStudioConfig: () =>
            tx.studioConfig.findUnique({ where: { id: 1 } }),
          findScheduleBlocksByDate: (date) =>
            tx.scheduleBlock.findMany({ where: { date } }),
          findConflictingAppointment: ({ excludeId, date, time }) =>
            tx.appointment.findFirst({
              where: {
                id: { not: excludeId },
                date,
                time,
                status: { in: [...ACTIVE_APPOINTMENT_STATUSES] },
              },
              select: { id: true },
            }),
          updateAppointment: (id, data) =>
            tx.appointment.update({
              where: { id },
              data: {
                date: data.date,
                time: data.time,
                ...(data.serviceId !== undefined
                  ? {
                      service: { connect: { id: data.serviceId } },
                      duration: data.duration,
                    }
                  : {}),
                ...(data.serviceName !== undefined
                  ? { serviceName: data.serviceName }
                  : {}),
                ...(data.price !== undefined ? { price: data.price } : {}),
              },
            }),
          createWhatsappEvent: (data) =>
            tx.whatsappEvent.create({ data }),
        },
        parsed.input
      )
    );

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    await sendAdminPush(result.pushPayload).catch((error) =>
      console.error("Falha ao notificar alteração de agendamento:", error)
    );

    return NextResponse.json({ appointment: result.appointment });
  } catch (error) {
    if (isUniqueSlotConstraintError(error)) {
      return NextResponse.json(
        { error: "Este horário acabou de ser reservado. Escolha outro." },
        { status: 409 }
      );
    }
    console.error("Error in PUT /api/appointments:", error);
    return NextResponse.json(
      { error: "Não foi possível alterar o agendamento. Tente novamente." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const { id, clientPhone, cancelReason } = body;

    if (!id || !clientPhone) {
      return NextResponse.json(
        { error: "Dados insuficientes para cancelar o agendamento." },
        { status: 400 }
      );
    }

    const normalizedPhone = normalizePhone(clientPhone);
    const appointmentId = Number(id);
    if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
      return NextResponse.json(
        { error: "Agendamento inválido." },
        { status: 400 }
      );
    }

    const cancelResult = await prisma.$transaction(async (tx) => {
      const appointment = await tx.appointment.findUnique({
        where: { id: appointmentId },
      });

      if (!appointment || appointment.clientPhone !== normalizedPhone) {
        return {
          error: "Agendamento não encontrado para este número de WhatsApp.",
          status: 404,
        };
      }

      if (appointment.status !== "agendado") {
        return {
          error: "Este agendamento já foi cancelado ou concluído.",
          status: 400,
        };
      }

      const updated = await tx.appointment.update({
        where: { id: appointment.id },
        data: {
          status: "cancelado",
          cancelReason: (
            cancelReason || "Cancelado pela cliente via site"
          ).trim(),
          canceledBy: "cliente",
        },
      });

      const formattedDate = appointment.date.split("-").reverse().join("/");
      await tx.whatsappEvent.create({
        data: {
          type: "cancelamento_cliente",
          appointmentId: appointment.id,
          clientName: appointment.clientName,
          clientPhone: appointment.clientPhone,
          serviceName: appointment.serviceName,
          date: appointment.date,
          time: appointment.time,
          message: `⚠️ *Agendamento Desmarcado pela Cliente*\nCliente: ${appointment.clientName}\nProcedimento: ${appointment.serviceName}\nData: ${formattedDate} às ${appointment.time}\nMotivo: ${updated.cancelReason}`,
        },
      });

      return { appointment, updated, formattedDate };
    });

    if ("error" in cancelResult) {
      return NextResponse.json(
        { error: cancelResult.error },
        { status: cancelResult.status }
      );
    }

    const { appointment, updated, formattedDate } = cancelResult;

    await sendAdminPush({
      title: "Agendamento cancelado",
      body: `${appointment.clientName} cancelou ${appointment.serviceName} de ${formattedDate} às ${appointment.time}.`,
      url: `/atendimento/${appointment.id}`,
      tag: `appointment-${appointment.id}`,
    }).catch((error) =>
      console.error("Falha ao notificar cancelamento de agendamento:", error)
    );

    return NextResponse.json({
      appointment: updated,
      message: "Horário desmarcado com sucesso.",
    });
  } catch (error) {
    console.error("Error in PATCH /api/appointments:", error);
    return NextResponse.json(
      { error: "Erro ao cancelar agendamento." },
      { status: 500 }
    );
  }
}
