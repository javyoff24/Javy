import { createHash } from "node:crypto";

export const HOURLY_LIMIT = 50;
export const CHAT_LIMIT = 30;
const localUsage = new Map<string, number>();

function currentHourBucket() {
  return Math.floor(Date.now() / 3_600_000);
}
function secondsUntilNextHour() {
  const now = new Date();
  return Math.max(1, 3600 - now.getUTCMinutes() * 60 - now.getUTCSeconds());
}
function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_KV_REST_API_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.UPSTASH_KV_REST_API_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}
async function redisCommand<T>(command: (string | number)[]): Promise<T> {
  const config = redisConfig();
  if (!config) throw new Error("Upstash Redis REST credentials are not configured");
  const response = await fetch(config.url, { method: "POST", headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" }, body: JSON.stringify(command), cache: "no-store" });
  if (!response.ok) throw new Error("Usage store request failed: " + response.status);
  const data = await response.json();
  if (data.error) throw new Error(String(data.error));
  return data.result as T;
}
function keyFor(identity: string) {
  const hash = createHash("sha256").update(identity).digest("hex");
  return "javy:usage:hour:" + currentHourBucket() + ":" + hash;
}
export function isAdmin(email?: string | null, username?: string | null) {
  if (email) {
    const admins = (process.env.ADMIN_EMAILS || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
    if (admins.includes(email.toLowerCase())) return true;
  }
  const normalizedUsername = (username || "").trim().toLowerCase().replace(/^@/, "");
  return !email && normalizedUsername === "javy";
}
export async function getHourlyUsage(identity: string) {
  const key = keyFor(identity);
  try {
    const value = await redisCommand<number | string>(["GET", key]);
    return Math.max(0, Number(value) || 0);
  } catch (error) {
    if (redisConfig()) console.error("[javy-usage] Redis read failed:", error);
    return localUsage.get(key) || 0;
  }
}
export async function reserveHourlyUsage(identity: string) {
  const key = keyFor(identity);
  try {
    const count = await redisCommand<number>(["EVAL", "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; if n>tonumber(ARGV[2]) then redis.call('DECR',KEYS[1]); return -1; end; return n", 1, key, secondsUntilNextHour(), HOURLY_LIMIT]);
    return Number(count);
  } catch (error) {
    if (redisConfig()) {
      console.error("[javy-usage] Redis write failed:", error);
      throw new Error("Foydalanish limitini tekshirib bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.");
    }
    const count = (localUsage.get(key) || 0) + 1;
    if (count > HOURLY_LIMIT) return -1;
    localUsage.set(key, count);
    return count;
  }
}
export function usageSnapshot(dailyUsed: number, chatUsed: number, admin = false) {
  return {
    admin,
    hourlyLimit: admin ? null : HOURLY_LIMIT,
    hourlyUsed: admin ? 0 : dailyUsed,
    hourlyRemaining: admin ? null : Math.max(0, HOURLY_LIMIT - dailyUsed),
    chatLimit: CHAT_LIMIT,
    chatUsed: Math.min(chatUsed, CHAT_LIMIT),
    chatRemaining: Math.max(0, CHAT_LIMIT - chatUsed),
    resetsAt: new Date(Date.now() + secondsUntilNextHour() * 1000).toISOString(),
  };
}
