// Own password auth (DECISIONS #17): scrypt hashing (Node stdlib), HMAC-signed session tokens.
// Not locked to Supabase Auth / Clerk so student username+password works.
import { scryptSync, randomBytes, createHmac, createHash, timingSafeEqual } from "node:crypto";

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const expected = Buffer.from(parts[2], "hex");
  const actual = scryptSync(password, Buffer.from(parts[1], "hex"), 64, { N: 16384, r: 8, p: 1 });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function newToken(bytes = 32): string { return randomBytes(bytes).toString("base64url"); }
export function hashToken(token: string): string { return createHash("sha256").update(token).digest("hex"); }
export function newId(): string { return randomBytes(16).toString("hex"); }
export function newLinkCode(): string { return randomBytes(4).toString("hex").toUpperCase(); }

const SECRET = process.env.JWT_SECRET || "dev-only-change-me-in-production";
export function signSession(userId: string, tokenVersion = 0, ttlDays = 7): string {
  const payload = Buffer.from(JSON.stringify({ sub: userId, tv: tokenVersion, exp: Date.now() + ttlDays * 86400000 })).toString("base64url");
  const sig = createHmac("sha256", SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}
export function verifySession(token: string): { sub: string; tv: number } | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", SECRET).update(payload).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as { sub: string; tv?: number; exp: number };
    return data.exp > Date.now() ? { sub: data.sub, tv: data.tv ?? 0 } : null;
  } catch { return null; }
}

/** Common-password blocklist (security gate C3, partial: min length stays 8 for the pilot; raising to 10 is a recorded pre-real-data policy change). */
const COMMON = new Set(["password", "password1", "12345678", "123456789", "qwerty123", "11111111", "abc12345", "iloveyou", "admin123", "letmein1"]);
export function passwordPolicyError(password: string): string | null {
  if (password.length < 8) return "Password must be 8+ characters";
  if (COMMON.has(password.toLowerCase())) return "Password is too common — choose a stronger one";
  return null;
}
