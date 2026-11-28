import { createHash } from "node:crypto";

export const DAILY_LIMIT = 50;
export const CHAT_LIMIT = 30;
const localUsage = new Map<string, number>();

function tashkentDay() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function secondsUntilTashkentMidnight() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(p => [p.type, p.value]));
  const seconds = Number(values.hour) * 3600 + Number(values.minute) * 60 + Number(values.second);
  return Math.max(60, 86400 - seconds);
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
  return "javy:usage:" + tashkentDay() + ":" + hash;
}
export function isAdmin(email?: string | null) {
  if (!email) return false;
  const admins = (process.env.ADMIN_EMAILS || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  return admins.includes(email.toLowerCase());
}
export async function getDailyUsage(identity: string) {
  const key = keyFor(identity);
  try {
    const value = await redisCommand<number | string>(["GET", key]);
    return Math.max(0, Number(value) || 0);
  } catch (error) {
    if (redisConfig()) console.error("[javy-usage] Redis read failed:", error);
    return localUsage.get(key) || 0;
  }
}
export async function reserveDailyUsage(identity: string) {
  const key = keyFor(identity);
  try {
    const count = await redisCommand<number>(["EVAL", "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; if n>tonumber(ARGV[2]) then redis.call('DECR',KEYS[1]); return -1; end; return n", 1, key, secondsUntilTashkentMidnight(), DAILY_LIMIT]);
    return Number(count);
  } catch (error) {
    if (redisConfig()) {
      console.error("[javy-usage] Redis write failed:", error);
      throw new Error("Foydalanish limitini tekshirib bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.");
    }
    const count = (localUsage.get(key) || 0) + 1;
    if (count > DAILY_LIMIT) return -1;
    localUsage.set(key, count);
    return count;
  }
}
export function usageSnapshot(dailyUsed: number, chatUsed: number, admin = false) {
  return {
    admin,
    dailyLimit: admin ? null : DAILY_LIMIT,
    dailyUsed: admin ? 0 : dailyUsed,
    dailyRemaining: admin ? null : Math.max(0, DAILY_LIMIT - dailyUsed),
    chatLimit: CHAT_LIMIT,
    chatUsed: Math.min(chatUsed, CHAT_LIMIT),
    chatRemaining: Math.max(0, CHAT_LIMIT - chatUsed),
    resetsAt: new Date(Date.now() + secondsUntilTashkentMidnight() * 1000).toISOString(),
  };
}
