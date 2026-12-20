import { NextRequest, NextResponse } from "next/server";
import { ACTIVE_APPOINTMENT_STATUSES } from "@/lib/appointment-slot";
import {
  executeMorningSummary,
  verifyCronAuthorization,
} from "@/lib/morning-summary";
import { prisma } from "@/lib/prisma";
import { sendAdminPush } from "@/lib/web-push";

export async function GET(req: NextRequest) {
  const auth = verifyCronAuthorization(
    req.headers.get("authorization"),
    process.env.CRON_SECRET
  );

  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error },
      { status: auth.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const result = await executeMorningSummary({
      getProfessionalName: async () => {
        const config = await prisma.studioConfig.findUnique({
          where: { id: 1 },
          select: { professionalName: true },
        });
        return config?.professionalName;
      },
      countActiveAppointmentsForDate: (date) =>
        prisma.appointment.count({
          where: {
            date,
            status: { in: [...ACTIVE_APPOINTMENT_STATUSES] },
          },
        }),
      sendPush: (payload) => sendAdminPush(payload),
    });

    return NextResponse.json(
      { ok: true, ...result },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Erro no cron de resumo matinal:", error);
    return NextResponse.json(
      { error: "Falha ao enviar notificação matinal." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
