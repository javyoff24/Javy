import { createHash } from "node:crypto";

export const HOURLY_LIMIT = 50;
export const CHAT_LIMIT = 30;

// Redis-free fallback: counters live in this server instance and reset on the next hour bucket.
// The browser also keeps a per-device counter so a page refresh does not reset the visible usage.
const localUsage = new Map<string, number>();

function currentHourBucket() {
  return Math.floor(Date.now() / 3_600_000);
}
function secondsUntilNextHour() {
  const now = new Date();
  return Math.max(1, 3600 - now.getUTCMinutes() * 60 - now.getUTCSeconds());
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
  return localUsage.get(keyFor(identity)) || 0;
}
export async function reserveHourlyUsage(identity: string, observedClientUsage = 0) {
  const key = keyFor(identity);
  const count = Math.max(localUsage.get(key) || 0, Math.max(0, Math.floor(observedClientUsage))) + 1;
  if (count > HOURLY_LIMIT) return -1;
  localUsage.set(key, count);
  return count;
}
export function usageSnapshot(hourlyUsed: number, chatUsed: number, admin = false) {
  return {
    admin,
    hourlyLimit: admin ? null : HOURLY_LIMIT,
    hourlyUsed: admin ? 0 : hourlyUsed,
    hourlyRemaining: admin ? null : Math.max(0, HOURLY_LIMIT - hourlyUsed),
    chatLimit: CHAT_LIMIT,
    chatUsed: Math.min(chatUsed, CHAT_LIMIT),
    chatRemaining: Math.max(0, CHAT_LIMIT - chatUsed),
    resetsAt: new Date(Date.now() + secondsUntilNextHour() * 1000).toISOString(),
  };
}
