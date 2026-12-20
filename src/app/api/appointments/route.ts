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
import {
  ensureClientFromAppointmentsByPhone,
  upsertClientByPhone,
} from "@/lib/loyalty-server";
import {
  LOYALTY_STAMPS_PER_REWARD,
  getCardVisualProgress,
} from "@/lib/loyalty";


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

    await ensureClientFromAppointmentsByPhone(phone).catch(() => null);

    const [appointments, client] = await Promise.all([
      prisma.appointment.findMany({
        where: {
          clientPhone: phone,
          status: "agendado",
        },
        orderBy: [{ date: "asc" }, { time: "asc" }],
      }),
      prisma.client.findUnique({
        where: { phone },
        select: {
          id: true,
          name: true,
          phone: true,
          loyaltyStampsTotal: true,
          loyaltyCurrentStamps: true,
          freeMaintenancesAvailable: true,
          freeMaintenancesRedeemed: true,
        },
      }),
    ]);

    const clientLoyalty = client
      ? {
          clientName: client.name,
          phone: client.phone,
          loyaltyStampsTotal: client.loyaltyStampsTotal,
          loyaltyCurrentStamps: client.loyaltyCurrentStamps,
          freeMaintenancesAvailable: client.freeMaintenancesAvailable,
          freeMaintenancesRedeemed: client.freeMaintenancesRedeemed,
          stampsPerReward: LOYALTY_STAMPS_PER_REWARD,
          ...getCardVisualProgress(client),
        }
      : null;

    return NextResponse.json({ appointments, clientLoyalty });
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
      useFreeProcedure,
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

      const clientRecord = await upsertClientByPhone(tx, {
        phone: normalizedPhone,
        name: clientName.trim(),
        address: (clientAddress || "").trim(),
        notes: (clientNotes || "").trim(),
      });

      const wantsFreeProcedure = Boolean(useFreeProcedure);
      let redeemedFreeProcedure = false;

      if (wantsFreeProcedure) {
        if (!clientRecord) {
          return {
            error:
              "Não foi possível localizar seu cartão fidelidade para este número.",
            status: 400,
          };
        }

        const claimed = await tx.client.updateMany({
          where: {
            id: clientRecord.id,
            freeMaintenancesAvailable: { gt: 0 },
          },
          data: {
            freeMaintenancesAvailable: { decrement: 1 },
            freeMaintenancesRedeemed: { increment: 1 },
          },
        });

        if (claimed.count !== 1) {
          return {
            error:
              "Você não possui procedimento gratuito disponível no cartão fidelidade.",
            status: 409,
          };
        }

        redeemedFreeProcedure = true;
      }

      const baseProcedurePrice = redeemedFreeProcedure ? 0 : service.price;
      const finalPrice = calculateTotalWithRemoval(
        baseProcedurePrice,
        effectiveIncludeRemoval,
        removalPrice,
        service.name
      );

      const created = await tx.appointment.create({
        data: {
          service: { connect: { id: service.id } },
          ...(clientRecord ? { client: { connect: { id: clientRecord.id } } } : {}),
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
          loyaltyFreeMaintenanceUsed: redeemedFreeProcedure,
        },
      });

      if (redeemedFreeProcedure && clientRecord) {
        await tx.loyaltyEvent.create({
          data: {
            clientId: clientRecord.id,
            type: "reward_redeemed",
            deltaStamps: 0,
            deltaRewards: -1,
            appointmentId: created.id,
            tokenId: null,
            serviceName: finalServiceName,
            note: "Procedimento gratuito resgatado no agendamento online (R$ 0,00)",
          },
        });
      }

      const formattedDate = normalizedDate.split("-").reverse().join("/");
      const priceLabel = redeemedFreeProcedure
        ? finalPrice === 0
          ? "GRÁTIS 🎁"
          : `${formatCurrencyBR(finalPrice)} (Procedimento Grátis 🎁)`
        : formatCurrencyBR(finalPrice);
      const msg = `✨ *Novo Agendamento Confirmado!*\n\n👩 *Cliente:* ${clientName.trim()}\n💆‍♀️ *Procedimento:* ${finalServiceName} (${priceLabel})\n📅 *Data:* ${formattedDate} às *${normalizedTime}*\n📍 *Endereço (Domicílio):* ${(clientAddress || "").trim()}`;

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

      const shouldRefundLoyalty = Boolean(appointment.loyaltyFreeMaintenanceUsed);

      const updated = await tx.appointment.update({
        where: { id: appointment.id },
        data: {
          status: "cancelado",
          cancelReason: (
            cancelReason || "Cancelado pela cliente via site"
          ).trim(),
          canceledBy: "cliente",
          ...(shouldRefundLoyalty ? { loyaltyFreeMaintenanceUsed: false } : {}),
        },
      });

      let loyaltyRefunded = false;
      if (shouldRefundLoyalty) {
        const targetClient = appointment.clientId
          ? await tx.client.findUnique({ where: { id: appointment.clientId } })
          : await tx.client.findUnique({
              where: { phone: normalizePhone(appointment.clientPhone) },
            });

        if (targetClient) {
          await tx.client.update({
            where: { id: targetClient.id },
            data: {
              freeMaintenancesAvailable: { increment: 1 },
              freeMaintenancesRedeemed: Math.max(
                0,
                targetClient.freeMaintenancesRedeemed - 1
              ),
            },
          });
          await tx.loyaltyEvent.create({
            data: {
              clientId: targetClient.id,
              type: "reward_refunded",
              deltaStamps: 0,
              deltaRewards: 1,
              appointmentId: appointment.id,
              tokenId: null,
              serviceName: appointment.serviceName,
              note: "Crédito devolvido automaticamente após cancelamento do agendamento",
            },
          });
          loyaltyRefunded = true;
        }
      }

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

      return { appointment, updated, formattedDate, loyaltyRefunded };
    });

    if ("error" in cancelResult) {
      return NextResponse.json(
        { error: cancelResult.error },
        { status: cancelResult.status }
      );
    }

    const { appointment, updated, formattedDate, loyaltyRefunded } = cancelResult;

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
      loyaltyRefunded,
      message: loyaltyRefunded
        ? "Horário desmarcado e seu Procedimento Gratuito foi devolvido ao cartão!"
        : "Horário desmarcado com sucesso.",
    });
  } catch (error) {
    console.error("Error in PATCH /api/appointments:", error);
    return NextResponse.json(
      { error: "Erro ao cancelar agendamento." },
      { status: 500 }
    );
  }
}
