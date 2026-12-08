import { NextRequest, NextResponse } from "next/server";
import { prisma, ensureSeedData } from "@/lib/prisma";
import { parseSlots, parseWeeklySlots, slotsForWeekday, weekdayForDate } from "@/lib/schedule";
import { getBrazilNowParts, timeToMinutes } from "@/lib/appointment-edit";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date");

  try {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: "Data inválida" }, { status: 400 });
    }

    const weekday = weekdayForDate(date);
    if (weekday === null) {
      return NextResponse.json({ error: "Data inválida" }, { status: 400 });
    }

    // Calculate current date/time in Brazil timezone (-03:00) with 00:xx midnight normalization
    const { date: todayStr, time: currentTimeStr } = getBrazilNowParts();
    if (date < todayStr) {
      return NextResponse.json({
        date,
        isFullDayBlocked: true,
        blockReason: "Esta data já passou.",
        slots: [],
      });
    }

    let [config, blocks, appointments] = await Promise.all([
      prisma.studioConfig.findUnique({
        where: { id: 1 },
        select: {
          availableSlotsJson: true,
          weeklySlotsJson: true,
          minAdvanceHours: true,
        },
      }),
      prisma.scheduleBlock.findMany({
        where: { date },
        select: {
          type: true,
          startTime: true,
          endTime: true,
          reason: true,
        },
      }),
      prisma.appointment.findMany({
        where: {
          date,
          status: { in: ["agendado", "concluido"] },
        },
        select: { time: true },
      }),
    ]);

    if (!config) {
      await ensureSeedData();
      [config, blocks, appointments] = await Promise.all([
        prisma.studioConfig.findUnique({
          where: { id: 1 },
          select: {
            availableSlotsJson: true,
            weeklySlotsJson: true,
            minAdvanceHours: true,
          },
        }),
        prisma.scheduleBlock.findMany({
          where: { date },
          select: {
            type: true,
            startTime: true,
            endTime: true,
            reason: true,
          },
        }),
        prisma.appointment.findMany({
          where: {
            date,
            status: { in: ["agendado", "concluido"] },
          },
          select: { time: true },
        }),
      ]);
    }

    const defaultSlots = parseSlots(config?.availableSlotsJson);
    const allSlots = slotsForWeekday(
      parseWeeklySlots(config?.weeklySlotsJson),
      weekday,
      defaultSlots
    );
    const minAdvanceHours = config?.minAdvanceHours ?? 1;

    const fullDayBlock = blocks.find((b) => b.type === "dia");
    if (fullDayBlock) {
      return NextResponse.json({
        date,
        isFullDayBlocked: true,
        blockReason: fullDayBlock.reason || "Agenda fechada neste dia",
        slots: [],
      });
    }

    if (allSlots.length === 0) {
      return NextResponse.json({
        date,
        isFullDayBlocked: true,
        blockReason: "Não há atendimento neste dia da semana.",
        slots: [],
      });
    }

    const bookedTimes = new Set(appointments.map((a) => a.time));
    const currentMinutes = timeToMinutes(currentTimeStr);

    const slots = allSlots
      .slice()
      .sort()
      .map((time) => {
        const slotMin = timeToMinutes(time);
        const isBooked = bookedTimes.has(time);

        const isBlockedByPeriod = blocks.some((b) => {
          if (b.type !== "horario") return false;
          const start = timeToMinutes(b.startTime);
          const end = timeToMinutes(b.endTime);
          return slotMin >= start && slotMin < end;
        });

        let isPastAdvance = false;
        if (date === todayStr) {
          isPastAdvance = slotMin < currentMinutes + minAdvanceHours * 60;
        }

        const available = !isBooked && !isBlockedByPeriod && !isPastAdvance;
        let reason = "";
        if (isBooked) reason = "Ocupado";
        else if (isBlockedByPeriod) reason = "Indisponível";
        else if (isPastAdvance) reason = "Horário encerrado";

        return {
          time,
          available,
          reason,
        };
      });

    return NextResponse.json(
      {
        date,
        isFullDayBlocked: false,
        blockReason: "",
        slots,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Error in GET /api/slots:", error);
    return NextResponse.json(
      { error: "Erro ao consultar horários disponíveis" },
      { status: 500 }
    );
  }
}
