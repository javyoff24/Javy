import { auth } from "../../../auth";
import { getHourlyUsage, isAdmin, usageSnapshot } from "../../lib/usage-limits";
import { monitoredApi } from "../../lib/api-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = monitoredApi("GET /api/usage", async (request, requestId) => {
  const session = await auth();
  const url = new URL(request.url);
  const guestId = url.searchParams.get("guestId") || "";
  const guestName = url.searchParams.get("guestName") || "";
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const identity = session?.user?.email ? "user:" + session.user.email.toLowerCase() : "guest:" + (guestId || ip);
  const admin = isAdmin(session?.user?.email, guestName);
  const chatUsed = Math.max(0, Math.min(30, Number(url.searchParams.get("chatUsed")) || 0));
  const clientHourlyUsed = Math.max(0, Math.min(50, Number(url.searchParams.get("localHourlyUsed")) || 0));
  const hourlyUsed = admin ? 0 : Math.max(await getHourlyUsage(identity), clientHourlyUsed);
  return Response.json({
    usage: usageSnapshot(hourlyUsed, chatUsed, admin),
    storage: "browser+memory",
    requestId,
  }, { headers: { "Cache-Control": "no-store" } });
});
