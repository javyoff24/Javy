import { NextResponse } from "next/server";
import mammoth from "mammoth";
import { monitoredApi } from "../../../lib/api-monitor";

export const runtime = "nodejs";

export const POST = monitoredApi("POST /api/files/preview", async (request, requestId) => {
  try {
    const body = await request.json();
    const data = typeof body?.data === "string" ? body.data : "";
    const match = data.match(/^data:([^;,]+);base64,([\\s\\S]+)$/);
    if (!match || !/\\.docx$/i.test(String(body?.name || ""))) {
      return NextResponse.json({ error: "Yaroqli DOCX hujjat yuboring.", requestId }, { status: 400 });
    }
    const buffer = Buffer.from(match[2], "base64");
    if (buffer.length > 2_500_000) {
      return NextResponse.json({ error: "Hujjat hajmi 2.5 MB dan oshmasin.", requestId }, { status: 413 });
    }
    const result = await mammoth.extractRawText({ buffer });
    return NextResponse.json({ text: result.value || "", requestId });
  } catch (error) {
    console.error(JSON.stringify({
      type: "javy_file_preview_error",
      requestId,
      message: error instanceof Error ? error.message.slice(0, 300) : String(error),
    }));
    return NextResponse.json({
      error: "DOCX hujjatini ochib bo‘lmadi. Fayl buzilmaganini tekshirib, qayta yuklang.",
      requestId,
    }, { status: 422 });
  }
});
