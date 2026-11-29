import { auth } from "../../../../auth";
import { checkRateLimit, monitoredApi } from "../../../lib/api-monitor";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = monitoredApi("POST /api/images/generate", async (request, requestId) => {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!checkRateLimit("image:" + ip, 3, 10 * 60_000)) {
    return Response.json({ error: "Rasm yaratish limiti tugadi. 10 daqiqadan keyin qayta urinib ko‘ring.", requestId }, { status: 429 });
  }
  const apiKey = process.env.POLLINATIONS_API_KEY?.trim();
  if (!apiKey) {
    return Response.json({ error: "Rasm yaratish xizmati ulanmagan. Vercel’da POLLINATIONS_API_KEY kalitini kiriting.", setupRequired: true, requestId }, { status: 503 });
  }
  let body: any;
  try { body = await request.json(); } catch {
    return Response.json({ error: "So‘rov formati noto‘g‘ri.", requestId }, { status: 400 });
  }
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (prompt.length < 4 || prompt.length > 1200) {
    return Response.json({ error: "Rasm tavsifi 4–1200 belgi orasida bo‘lishi kerak.", requestId }, { status: 400 });
  }
  const session = await auth();
  const guestName = typeof body?.guestName === "string" ? body.guestName.trim() : "";
  if (!session?.user && guestName.length < 2) {
    return Response.json({ error: "Avval Javy’da mehmon sifatida ism kiriting.", requestId }, { status: 401 });
  }
  const url = "https://gen.pollinations.ai/image/" + encodeURIComponent(prompt) + "?model=black-forest-labs/flux.1-schnell&width=1024&height=1024";
  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method: "GET",
      headers: { Authorization: "Bearer " + apiKey, Accept: "image/*" },
      signal: AbortSignal.timeout(55_000),
      cache: "no-store",
    });
  } catch (error) {
    console.error(JSON.stringify({ type: "javy_image_provider_error", requestId, error: error instanceof Error ? error.message.slice(0, 180) : String(error) }));
    return Response.json({ error: "Rasm xizmati bilan bog‘lanib bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.", requestId }, { status: 502 });
  }
  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => "");
    console.error(JSON.stringify({ type: "javy_image_provider_error", requestId, status: upstream.status, detail: detail.slice(0, 400) }));
    const message = upstream.status === 401 || upstream.status === 403
      ? "Pollinations API kaliti noto‘g‘ri yoki rasm yaratish ruxsati yo‘q."
      : upstream.status === 402
        ? "Pollinations hisobidagi bepul balans tugagan. Hisobingizni tekshiring."
        : upstream.status === 429
          ? "Rasm xizmati vaqtincha band. Keyinroq urinib ko‘ring."
          : "Rasm yaratib bo‘lmadi. Tavsifni o‘zgartirib qayta urinib ko‘ring.";
    return Response.json({ error: message, requestId }, { status: upstream.status === 429 ? 429 : 502 });
  }
  const contentType = upstream.headers.get("content-type") || "image/jpeg";
  if (!contentType.startsWith("image/")) {
    const detail = await upstream.text().catch(() => "");
    console.error(JSON.stringify({ type: "javy_image_invalid_response", requestId, contentType, detail: detail.slice(0, 300) }));
    return Response.json({ error: "Rasm xizmati noto‘g‘ri javob qaytardi.", requestId }, { status: 502 });
  }
  const bytes = Buffer.from(await upstream.arrayBuffer());
  if (!bytes.length || bytes.length > 12_000_000) {
    return Response.json({ error: "Yaratilgan rasm hajmi noto‘g‘ri.", requestId }, { status: 502 });
  }
  return Response.json({ image: "data:" + contentType + ";base64," + bytes.toString("base64"), requestId }, { headers: { "Cache-Control": "no-store" } });
});
