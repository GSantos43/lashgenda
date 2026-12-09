import { NextRequest, NextResponse, connection } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildServiceImageCacheControl,
  parseDataImageUrl,
  parseServiceImageId,
} from "@/lib/service-image";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await connection();

  try {
    const { id: rawId } = await context.params;
    const serviceId = parseServiceImageId(rawId);
    if (!serviceId) {
      return NextResponse.json(
        { error: "Procedimento inválido." },
        { status: 400 }
      );
    }

    const service = await prisma.service.findUnique({
      where: { id: serviceId },
      select: { imageUrl: true },
    });

    const imageUrl = service?.imageUrl?.trim() || "";
    if (!imageUrl) {
      return NextResponse.json(
        { error: "Imagem não encontrada." },
        { status: 404 }
      );
    }

    const parsedDataImage = parseDataImageUrl(imageUrl);
    if (parsedDataImage) {
      const hasVersion = Boolean(req.nextUrl.searchParams.get("v"));
      return new NextResponse(new Uint8Array(parsedDataImage.buffer), {
        status: 200,
        headers: {
          "Content-Type": parsedDataImage.mimeType,
          "Content-Length": String(parsedDataImage.buffer.byteLength),
          "Cache-Control": buildServiceImageCacheControl(hasVersion),
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    if (imageUrl.startsWith("/") || /^https?:\/\//i.test(imageUrl)) {
      return NextResponse.redirect(new URL(imageUrl, req.url), 302);
    }

    return NextResponse.json(
      { error: "Formato de imagem inválido." },
      { status: 404 }
    );
  } catch (error) {
    console.error("Error in GET /api/services/[id]/image:", error);
    return NextResponse.json(
      { error: "Erro ao carregar imagem do procedimento." },
      { status: 500 }
    );
  }
}
