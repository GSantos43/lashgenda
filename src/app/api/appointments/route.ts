import { NextRequest, NextResponse } from "next/server";
import { prisma, normalizePhone, formatCurrencyBR } from "@/lib/prisma";
import { sendAdminPush } from "@/lib/web-push";
import { parseSlots, parseWeeklySlots, slotsForWeekday, weekdayForDate } from "@/lib/schedule";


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

    const weekday = weekdayForDate(String(date));
    if (weekday === null) {
      return NextResponse.json({ error: "Data inválida." }, { status: 400 });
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

    const config = await prisma.studioConfig.findUnique({ where: { id: 1 } });
    const slotsForDate = slotsForWeekday(
      parseWeeklySlots(config?.weeklySlotsJson),
      weekday,
      parseSlots(config?.availableSlotsJson)
    );
    if (!slotsForDate.includes(String(time))) {
      return NextResponse.json(
        { error: "Este horário não está disponível para a data selecionada." },
        { status: 409 }
      );
    }

    // Check if schedule is blocked
    const blocks = await prisma.scheduleBlock.findMany({
      where: { date },
    });
    if (blocks.some((b) => b.type === "dia")) {
      return NextResponse.json(
        { error: "A agenda está fechada nesta data. Por favor, selecione outro dia." },
        { status: 409 }
      );
    }

    const [slotH, slotM] = time.split(":").map(Number);
    const slotMin = (slotH || 0) * 60 + (slotM || 0);
    const periodBlocked = blocks.some((b) => {
      if (b.type !== "horario") return false;
      const [sh, sm] = b.startTime.split(":").map(Number);
      const [eh, em] = b.endTime.split(":").map(Number);
      return slotMin >= sh * 60 + sm && slotMin < eh * 60 + em;
    });

    if (periodBlocked) {
      return NextResponse.json(
        { error: "Este horário foi bloqueado pela profissional. Escolha outro horário." },
        { status: 409 }
      );
    }

    // Check if slot is already booked
    const existing = await prisma.appointment.findFirst({
      where: {
        date,
        time,
        status: { in: ["agendado", "concluido"] },
      },
    });
    if (existing) {
      return NextResponse.json(
        { error: "Este horário acabou de ser reservado! Por favor, escolha outro horário disponível." },
        { status: 409 }
      );
    }

    const appointment = await prisma.appointment.create({
      data: {
        service: { connect: { id: service.id } },
        serviceName: service.name,
        price: service.price,
        duration: service.duration,
        date,
        time,
        clientName: clientName.trim(),
        clientPhone: normalizedPhone,
        clientAddress: (clientAddress || "").trim(),
        clientNotes: (clientNotes || "").trim(),
        status: "agendado",
      },
    });

    const formattedDate = date.split("-").reverse().join("/");
    const msg = `✨ *Novo Agendamento Confirmado!*\n\n👩 *Cliente:* ${clientName.trim()}\n💆‍♀️ *Procedimento:* ${service.name} (${formatCurrencyBR(service.price)})\n📅 *Data:* ${formattedDate} às *${time}*\n📍 *Endereço (Domicílio):* ${(clientAddress || "").trim()}`;

    await prisma.whatsappEvent.create({
      data: {
        type: "novo_agendamento",
        appointmentId: appointment.id,
        clientName: clientName.trim(),
        clientPhone: normalizedPhone,
        serviceName: service.name,
        date,
        time,
        message: msg,
      },
    });

    await sendAdminPush({
      title: "Novo agendamento",
      body: `${clientName.trim()} marcou ${service.name} para ${formattedDate} às ${time}.`,
      url: `/atendimento/${appointment.id}`,
      tag: `appointment-${appointment.id}`,
    });

    return NextResponse.json({
      appointment,
      message: "Agendamento confirmado com sucesso!",
    });
  } catch (error) {
    console.error("Error in POST /api/appointments:", error);
    return NextResponse.json(
      { error: "Erro interno ao registrar o agendamento." },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { id, clientPhone, date, time } = await req.json();
    const phone = typeof clientPhone === "string" ? normalizePhone(clientPhone) : "";
    const parsedDate = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00Z`) : new Date(NaN);
    if (!Number.isInteger(Number(id)) || Number(id) <= 0 || phone.length < 10 || phone.length > 11 || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date || typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      return NextResponse.json({ error: "Informe uma data e horário válidos." }, { status: 400 });
    }
    const result = await prisma.$transaction(async (tx) => {
      const appointment = await tx.appointment.findUnique({ where: { id: Number(id) } });
      if (!appointment || appointment.clientPhone !== phone) return { error: "Agendamento não encontrado para este número de WhatsApp.", status: 404 };
      if (appointment.status !== "agendado") return { error: "Este agendamento já foi cancelado ou concluído.", status: 409 };
      const config = await tx.studioConfig.findUnique({ where: { id: 1 } });
      const slots = slotsForWeekday(parseWeeklySlots(config?.weeklySlotsJson), weekdayForDate(date)!, parseSlots(config?.availableSlotsJson));
      const now = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date()).split(" ");
      const minutes = (value: string) => { const [h, m] = value.split(":").map(Number); return h * 60 + m; };
      if (!slots.includes(time) || date < now[0] || (date === now[0] && minutes(time) < minutes(now[1]) + (config?.minAdvanceHours ?? 1) * 60)) return { error: "Este horário não está disponível.", status: 409 };
      const blocks = await tx.scheduleBlock.findMany({ where: { date } });
      if (blocks.some((block) => block.type === "dia" || (block.type === "horario" && minutes(time) >= minutes(block.startTime) && minutes(time) < minutes(block.endTime)))) return { error: "Este horário está bloqueado.", status: 409 };
      const occupied = await tx.appointment.findFirst({ where: { id: { not: appointment.id }, date, time, status: { in: ["agendado", "concluido"] } } });
      if (occupied) return { error: "Este horário acabou de ser reservado. Escolha outro.", status: 409 };
      if (date === appointment.date && time === appointment.time) return { error: "Escolha um horário diferente do atual.", status: 400 };
      const updated = await tx.appointment.update({ where: { id: appointment.id }, data: { date, time } });
      await tx.whatsappEvent.create({ data: { type: "remarcacao_cliente", appointmentId: appointment.id, clientName: appointment.clientName, clientPhone: phone, serviceName: appointment.serviceName, date, time, message: `📅 *Horário alterado pela cliente*\nCliente: ${appointment.clientName}\nProcedimento: ${appointment.serviceName}\nDe: ${appointment.date.split("-").reverse().join("/")} às ${appointment.time}\nPara: ${date.split("-").reverse().join("/")} às ${time}` } });
      return { appointment: updated };
    });
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    await sendAdminPush({
      title: "Horário alterado",
      body: `${result.appointment.clientName} remarcou ${result.appointment.serviceName} para ${date.split("-").reverse().join("/")} às ${time}.`,
      url: `/atendimento/${result.appointment.id}`,
      tag: `appointment-${result.appointment.id}`,
    }).catch((error) => console.error("Falha ao notificar remarcação:", error));
    return NextResponse.json(result);
  } catch (error) {
    console.error("Error in PUT /api/appointments:", error);
    return NextResponse.json({ error: "Não foi possível alterar o horário. Tente novamente." }, { status: 500 });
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
    const appointment = await prisma.appointment.findUnique({
      where: { id: Number(id) },
    });

    if (!appointment || appointment.clientPhone !== normalizedPhone) {
      return NextResponse.json(
        { error: "Agendamento não encontrado para este número de WhatsApp." },
        { status: 404 }
      );
    }

    if (appointment.status !== "agendado") {
      return NextResponse.json(
        { error: "Este agendamento já foi cancelado ou concluído." },
        { status: 400 }
      );
    }

    const updated = await prisma.appointment.update({
      where: { id: appointment.id },
      data: {
        status: "cancelado",
        cancelReason: (cancelReason || "Cancelado pela cliente via site").trim(),
        canceledBy: "cliente",
      },
    });

    const formattedDate = appointment.date.split("-").reverse().join("/");
    await prisma.whatsappEvent.create({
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

    await sendAdminPush({
      title: "Agendamento cancelado",
      body: `${appointment.clientName} cancelou ${appointment.serviceName} de ${formattedDate} às ${appointment.time}.`,
      url: `/atendimento/${appointment.id}`,
      tag: `appointment-${appointment.id}`,
    });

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
