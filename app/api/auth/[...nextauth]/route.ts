import { handlers } from "../../../../auth";
import { monitoredApi } from "../../../lib/api-monitor";

export const GET = monitoredApi("GET /api/auth", async (request) => handlers.GET(request as any));
export const POST = monitoredApi("POST /api/auth", async (request) => handlers.POST(request as any));
