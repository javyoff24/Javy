import { auth } from "../../../../auth";
import { checkRateLimit, monitoredApi } from "../../../lib/api-monitor";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = monitoredApi("POST /api/images/generate", async (request, requestId) => {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!checkRateLimit("image:" + ip, 3, 10 * 60_000)) {
    return Response.json({ error: "Rasm yaratish limiti tugadi. 10 daqiqadan keyin qayta urinib ko‘ring.", requestId }, { status: 429 });
  }
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (!accountId || !token) {
    return Response.json({ error: "Rasm yaratish xizmati hali sozlanmagan. Cloudflare API kalitlari kerak.", setupRequired: true, requestId }, { status: 503 });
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
  const url = "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(accountId) + "/ai/run/@cf/black-forest-labs/flux-1-schnell";
  const upstream = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, steps: 4 }),
    signal: AbortSignal.timeout(55_000),
  });
  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => "");
    console.error(JSON.stringify({ type: "javy_image_provider_error", requestId, status: upstream.status, detail: detail.slice(0, 400) }));
    const dailyLimit = /3036|daily free allocation|10,000 neurons/i.test(detail);
    const message = upstream.status === 401 || upstream.status === 403
      ? "Rasm xizmati kaliti noto‘g‘ri yoki ruxsati yetarli emas."
      : upstream.status === 429 && dailyLimit
        ? "Bugungi bepul rasm limiti tugadi. Limit UTC 00:00 da yangilanadi."
        : upstream.status === 429
          ? "Rasm xizmati vaqtincha band. Keyinroq urinib ko‘ring."
          : "Rasm yaratib bo‘lmadi. Tavsifni o‘zgartirib qayta urinib ko‘ring.";
    return Response.json({ error: message, requestId }, { status: upstream.status === 429 ? 429 : 502 });
  }
  const contentType = upstream.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const result: any = await upstream.json();
    const encoded = result?.result?.image || result?.image || result?.result?.image_base64;
    if (typeof encoded === "string" && encoded.length > 100) {
      return Response.json({ image: "data:image/png;base64," + encoded, requestId }, { headers: { "Cache-Control": "no-store" } });
    }
    return Response.json({ error: "Rasm xizmati bo‘sh natija qaytardi.", requestId }, { status: 502 });
  }
  const bytes = Buffer.from(await upstream.arrayBuffer());
  if (!bytes.length || bytes.length > 12_000_000) {
    return Response.json({ error: "Yaratilgan rasm hajmi noto‘g‘ri.", requestId }, { status: 502 });
  }
  return Response.json({ image: "data:" + (contentType.startsWith("image/") ? contentType : "image/png") + ";base64," + bytes.toString("base64"), requestId }, { headers: { "Cache-Control": "no-store" } });
});
