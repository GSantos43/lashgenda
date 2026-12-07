import { NextResponse, connection } from "next/server";
import { prisma, ensureSeedData } from "@/lib/prisma";
import { parseSlots, parseWeeklySlots } from "@/lib/schedule";

export async function GET() {
  await connection();
  try {
    await ensureSeedData();

    const config = await prisma.studioConfig.findUnique({ where: { id: 1 } });
    const links = await prisma.linkItem.findMany({
      where: { active: true },
      orderBy: { order: "asc" },
    });
    const services = await prisma.service.findMany({
      where: { active: true },
      orderBy: [{ order: "asc" }, { id: "asc" }],
    });
    const blocks = await prisma.scheduleBlock.findMany({
      orderBy: { date: "asc" },
    });

    if (!config) {
      return NextResponse.json({ error: "Configuração não encontrada" }, { status: 404 });
    }

    const safeConfig = {
      id: config.id,
      studioName: config.studioName,
      professionalName: config.professionalName.trim() || "Isabele",
      tagline: config.tagline,
      bio: config.bio,
      address: config.address,
      whatsapp: config.whatsapp,
      instagram: config.instagram,
      logoUrl: config.logoUrl,
      coverUrl: config.coverUrl,
      badges: JSON.parse(config.badgesJson || "[]"),
      themeMode: config.themeMode,
      minAdvanceHours: config.minAdvanceHours,
      availableSlots: parseSlots(config.availableSlotsJson),
      weeklySlots: parseWeeklySlots(config.weeklySlotsJson),
      portfolio: JSON.parse(config.portfolioJson || "[]"),
      whatsappMessageTemplate:
        config.whatsappMessageTemplate ===
        "Olá Camila! Vim pelo seu link da bio e gostaria de tirar uma dúvida sobre os procedimentos de cílios ✨"
          ? "Olá! Vim pelo seu link da bio e gostaria de tirar uma dúvida sobre os procedimentos de cílios ✨"
          : config.whatsappMessageTemplate,
    };

    return NextResponse.json({
      config: safeConfig,
      links,
      services,
      blocks,
    });
  } catch (error: unknown) {
    console.error("Error in GET /api/public:", error);
    return NextResponse.json(
      { error: "Erro ao carregar dados do estúdio" },
      { status: 500 }
    );
  }
}
