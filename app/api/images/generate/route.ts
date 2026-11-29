import { auth } from "../../../../auth";
import { checkRateLimit, monitoredApi } from "../../../lib/api-monitor";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "@cf/black-forest-labs/flux-1-schnell";

export const POST = monitoredApi("POST /api/images/generate", async (request, requestId) => {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!checkRateLimit("image:" + ip, 3, 10 * 60_000)) {
    return Response.json({ error: "Rasm yaratish limiti tugadi. 10 daqiqadan keyin qayta urinib ko‘ring.", requestId }, { status: 429 });
  }

  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (!apiToken || !accountId) {
    return Response.json({
      error: "Cloudflare rasm yaratish xizmati sozlanmagan. Vercel’da CLOUDFLARE_API_TOKEN va CLOUDFLARE_ACCOUNT_ID qiymatlarini tekshiring.",
      setupRequired: true,
      requestId,
    }, { status: 503 });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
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

  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${MODEL}`;
  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiToken,
        "Content-Type": "application/json",
        Accept: "image/*",
      },
      body: JSON.stringify({ prompt }),
      signal: AbortSignal.timeout(55_000),
      cache: "no-store",
    });
  } catch (error) {
    console.error(JSON.stringify({
      type: "javy_image_provider_error",
      provider: "cloudflare",
      requestId,
      error: error instanceof Error ? error.message.slice(0, 180) : String(error),
    }));
    return Response.json({ error: "Cloudflare rasm xizmati bilan bog‘lanib bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.", requestId }, { status: 502 });
  }

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => "");
    console.error(JSON.stringify({
      type: "javy_image_provider_error",
      provider: "cloudflare",
      requestId,
      status: upstream.status,
      detail: detail.slice(0, 400),
    }));
    const message = upstream.status === 401 || upstream.status === 403
      ? "Cloudflare API tokeni noto‘g‘ri yoki Workers AI ruxsati yetarli emas. Token ruxsatlarini tekshiring."
      : upstream.status === 429
        ? "Cloudflare bepul rasm yaratish limiti vaqtincha tugadi. Limit yangilangach qayta urinib ko‘ring."
        : upstream.status === 400
          ? "Rasm tavsifini qayta yozib ko‘ring. Cloudflare so‘rovni qabul qilmadi."
          : upstream.status === 402
            ? "Cloudflare hisobida ushbu so‘rov uchun foydalanish limiti yoki billing cheklovi bor."
            : "Rasm yaratib bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.";
    return Response.json({ error: message, requestId }, { status: upstream.status === 429 ? 429 : 502 });
  }

  const contentType = upstream.headers.get("content-type") || "image/png";
  if (!contentType.startsWith("image/")) {
    const detail = await upstream.text().catch(() => "");
    console.error(JSON.stringify({
      type: "javy_image_invalid_response",
      provider: "cloudflare",
      requestId,
      contentType,
      detail: detail.slice(0, 300),
    }));
    return Response.json({ error: "Cloudflare rasm xizmati rasm o‘rniga noto‘g‘ri javob qaytardi.", requestId }, { status: 502 });
  }

  const bytes = Buffer.from(await upstream.arrayBuffer());
  if (!bytes.length || bytes.length > 12_000_000) {
    return Response.json({ error: "Yaratilgan rasm hajmi noto‘g‘ri.", requestId }, { status: 502 });
  }

  return Response.json(
    { image: "data:" + contentType + ";base64," + bytes.toString("base64"), requestId },
    { headers: { "Cache-Control": "no-store" } },
  );
});
