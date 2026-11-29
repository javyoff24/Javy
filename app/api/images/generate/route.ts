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
        Accept: "application/json, image/*",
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

  const contentType = upstream.headers.get("content-type") || "";
  let imageBytes: Buffer;
  let outputType = contentType.split(";")[0] || "image/jpeg";

  if (contentType.includes("application/json")) {
    let payload: any;
    try {
      payload = await upstream.json();
    } catch {
      return Response.json({ error: "Cloudflare javobini o‘qib bo‘lmadi. Qayta urinib ko‘ring.", requestId }, { status: 502 });
    }

    const encoded = typeof payload?.result?.image === "string"
      ? payload.result.image
      : typeof payload?.image === "string"
        ? payload.image
        : "";

    if (!encoded) {
      const providerMessage = Array.isArray(payload?.errors)
        ? payload.errors.map((item: any) => item?.message).filter(Boolean).join("; ")
        : "";
      console.error(JSON.stringify({ type: "javy_image_invalid_response", provider: "cloudflare", requestId, detail: providerMessage.slice(0, 300) }));
      return Response.json({ error: "Cloudflare rasm qaytarmadi. Tavsifni o‘zgartirib qayta urinib ko‘ring.", requestId }, { status: 502 });
    }

    const cleanBase64 = encoded.includes(",") ? encoded.slice(encoded.indexOf(",") + 1) : encoded;
    imageBytes = Buffer.from(cleanBase64, "base64");
    outputType = "image/jpeg";
  } else if (contentType.startsWith("image/")) {
    imageBytes = Buffer.from(await upstream.arrayBuffer());
  } else {
    const detail = await upstream.text().catch(() => "");
    console.error(JSON.stringify({ type: "javy_image_invalid_response", provider: "cloudflare", requestId, contentType, detail: detail.slice(0, 300) }));
    return Response.json({ error: "Cloudflare rasm o‘rniga noto‘g‘ri javob qaytardi.", requestId }, { status: 502 });
  }

  if (imageBytes?.length >= 8 && imageBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) outputType = "image/png";
  else if (imageBytes?.length >= 3 && imageBytes[0] === 0xff && imageBytes[1] === 0xd8 && imageBytes[2] === 0xff) outputType = "image/jpeg";
  else if (imageBytes?.length >= 12 && imageBytes.toString("ascii", 0, 4) === "RIFF" && imageBytes.toString("ascii", 8, 12) === "WEBP") outputType = "image/webp";

  if (!imageBytes?.length || imageBytes.length > 12_000_000) {
    return Response.json({ error: "Yaratilgan rasm hajmi noto‘g‘ri.", requestId }, { status: 502 });
  }

  // Store the generated image permanently in Cloudflare Images.
  // The API token must include both Workers AI:Read and Cloudflare Images:Edit permissions.
  const uploadForm = new FormData();
  uploadForm.append("file", new Blob([new Uint8Array(imageBytes)], { type: outputType }), "javy-generated-image." + (outputType === "image/png" ? "png" : outputType === "image/webp" ? "webp" : "jpg"));
  uploadForm.append("requireSignedURLs", "false");
  uploadForm.append("metadata", JSON.stringify({ source: "javy-ai", requestId }));
  let stored: Response;
  try {
    stored = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/images/v1`, {
      method: "POST",
      headers: { Authorization: "Bearer " + apiToken },
      body: uploadForm,
      signal: AbortSignal.timeout(25_000),
      cache: "no-store",
    });
  } catch (error) {
    console.error(JSON.stringify({ type: "javy_image_storage_error", requestId, error: error instanceof Error ? error.message.slice(0, 180) : String(error) }));
    return Response.json({ error: "Rasm yaratildi, lekin Cloudflare bulutiga saqlab bo‘lmadi. API tokenida Cloudflare Images:Edit ruxsatini yoqing.", requestId }, { status: 502 });
  }
  const storedPayload: any = await stored.json().catch(() => null);
  const storedImage = storedPayload?.result;
  const imageUrl = Array.isArray(storedImage?.variants)
    ? storedImage.variants.find((variant: unknown) => typeof variant === "string" && variant.endsWith("/public")) || storedImage.variants.find((variant: unknown) => typeof variant === "string")
    : "";
  if (!stored.ok || !storedPayload?.success || !imageUrl) {
    const detail = Array.isArray(storedPayload?.errors) ? storedPayload.errors.map((item: any) => item?.message).filter(Boolean).join("; ") : "";
    console.error(JSON.stringify({ type: "javy_image_storage_error", requestId, status: stored.status, detail: detail.slice(0, 350) }));
    return Response.json({
      error: stored.status === 403
        ? "Cloudflare tokenida Images:Edit ruxsati yo‘q. Token ruxsatlariga Cloudflare Images:Edit qo‘shing."
        : "Rasm yaratildi, ammo bulutga saqlash amalga oshmadi. Cloudflare Images sozlamalarini tekshiring.",
      requestId,
    }, { status: 502 });
  }

  return Response.json({
    imageUrl,
    imageId: storedImage.id,
    stored: true,
    requestId,
  }, {
    status: 200,
    headers: { "Cache-Control": "no-store", "X-Request-Id": requestId },
  });
});
