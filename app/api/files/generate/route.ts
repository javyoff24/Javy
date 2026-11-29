import Groq from "groq-sdk";
import { auth } from "../../../../auth";
import { checkRateLimit, monitoredApi } from "../../../lib/api-monitor";

export const runtime = "nodejs";
export const maxDuration = 60;

const FORMATS = ["txt", "md", "html", "csv", "json", "docx", "pdf"] as const;

export const POST = monitoredApi("POST /api/files/generate", async (request, requestId) => {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!checkRateLimit("filegen:" + ip, 8, 10 * 60_000)) {
    return Response.json({ error: "Fayl yaratish limiti tugadi. 10 daqiqadan keyin qayta urinib ko‘ring.", requestId }, { status: 429 });
  }
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return Response.json({ error: "Fayl yaratish uchun AI xizmati hozircha ulanmagan.", requestId }, { status: 503 });
  let body: any;
  try { body = await request.json(); } catch {
    return Response.json({ error: "So‘rov formati noto‘g‘ri.", requestId }, { status: 400 });
  }
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const format = typeof body?.format === "string" ? body.format.toLowerCase() : "";
  if (prompt.length < 4 || prompt.length > 3000 || !FORMATS.includes(format as any)) {
    return Response.json({ error: "Vazifa 4–3000 belgi bo‘lishi, format esa TXT, MD, HTML, CSV, JSON, DOCX yoki PDF bo‘lishi kerak.", requestId }, { status: 400 });
  }
  const session = await auth();
  const guestName = typeof body?.guestName === "string" ? body.guestName.trim() : "";
  if (!session?.user && guestName.length < 2) {
    return Response.json({ error: "Avval Javy’da mehmon sifatida ism kiriting.", requestId }, { status: 401 });
  }
  const instructions: Record<string, string> = {
    txt: "Oddiy matn qaytar. Markdown ishlatma.",
    md: "To‘liq, tartibli Markdown hujjat qaytar.",
    html: "To‘liq, mustaqil ishlaydigan HTML5 hujjat qaytar. Faqat HTML kod, tashqi kutubxona shart emas.",
    csv: "Faqat valid CSV qaytar. Birinchi qatorda ustun nomlari bo‘lsin. Kerak bo‘lsa qiymatlarni qo‘shtirnoqqa ol.",
    json: "Faqat valid JSON qaytar. Izoh yoki markdown code fence qo‘shma.",\n    docx: "DOCX hujjatiga mos, sarlavha va bo‘limlari aniq ajratilgan matn/Markdown qaytar.",\n    pdf: "PDF hujjatiga mos, sarlavha va bo‘limlari aniq ajratilgan matn/Markdown qaytar."
  };
  const groq = new Groq({ apiKey, timeout: 50_000, maxRetries: 1 });
  const completion = await groq.chat.completions.create({
    model: "openai/gpt-oss-20b",
    temperature: 0.25,
    max_completion_tokens: 4096,
    stream: false,
    messages: [
      { role: "system", content: "Sen Javy fayl yaratuvchisisan. Foydalanuvchi vazifasiga mos, to‘liq va foydalanishga tayyor fayl mazmunini yarat. Ortiqcha izoh, salomlashuv va code fence yozma. " + instructions[format] },
      { role: "user", content: prompt }
    ]
  });
  const content = String(completion.choices?.[0]?.message?.content || "").trim().replace(/^\x60{3}(?:[a-zA-Z0-9_-]+)?\s*/, "").replace(/\s*\x60{3}$/, "");
  if (!content) return Response.json({ error: "AI fayl mazmunini yaratolmadi. Qayta urinib ko‘ring.", requestId }, { status: 502 });
  if (content.length > 150_000) return Response.json({ error: "Fayl juda katta bo‘ldi. Vazifani qisqartiring.", requestId }, { status: 502 });
  return Response.json({ content, format, requestId }, { headers: { "Cache-Control": "no-store" } });
});
