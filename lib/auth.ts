import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { randomBytes, createHash } from "crypto";
import bcrypt from "bcryptjs";
import { db } from "./db";
import type { Role } from "./types";
import { phoneDigits } from "./format";

const COOKIE = "cg_session";
const TTL_MS = 30 * 24 * 3600 * 1000;

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 10);
}

/**
 * Find the account for what was typed in the login field: an email address, or a phone number
 * ("600 100 200", "+48 600-100-200"). A parent account is also found through the parent's phone.
 */
export async function findLoginUser(identifier: string) {
  const id = identifier.trim();
  if (!id) return null;
  if (id.includes("@")) return db.user.findUnique({ where: { email: id.toLowerCase() } });
  const digits = phoneDigits(id);
  if (digits.length < 9) return null;
  const direct = await db.user.findUnique({ where: { phone: digits } });
  if (direct) return direct;
  // Fallback: parent records with this phone that have a login (only when it is unambiguous).
  const parents = await db.parent.findMany({ where: { userId: { not: null }, phone: { not: null } }, select: { phone: true, userId: true } });
  const ids = [...new Set(parents.filter((p) => phoneDigits(p.phone) === digits).map((p) => p.userId!))];
  if (ids.length !== 1) return null;
  const user = await db.user.findUnique({ where: { id: ids[0] } });
  if (user && !user.phone) await db.user.update({ where: { id: user.id }, data: { phone: digits } }).catch(() => {}); // remember it
  return user;
}

export async function login(identifier: string, password: string) {
  let user = await findLoginUser(identifier);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) return null;
  user = await promoteListedAdmin(user);
  const id = randomBytes(32).toString("hex");
  await db.authSession.create({ data: { id, userId: user.id, expiresAt: new Date(Date.now() + TTL_MS) } });
  (await cookies()).set(COOKIE, id, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: TTL_MS / 1000,
  });
  return user;
}

export async function verifyPassword(userId: string, password: string) {
  const u = await db.user.findUnique({ where: { id: userId } });
  return !!u && (await bcrypt.compare(password, u.passwordHash));
}

export const MIN_PASSWORD = 8;

/** Set a new password and sign out every other session of this user. */
export async function setPassword(userId: string, password: string, keepSessionId?: string) {
  await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(password), mustChangePassword: false } });
  await db.authSession.deleteMany({ where: { userId, ...(keepSessionId ? { NOT: { id: keepSessionId } } : {}) } });
}

export async function currentSessionId() {
  return (await cookies()).get(COOKIE)?.value;
}

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

/** Create a one-hour reset token. Only its hash is stored. */
export async function createResetToken(userId: string, ttlMs = 3600_000) {
  const token = randomBytes(32).toString("base64url");
  await db.passwordResetToken.create({ data: { id: sha(token), userId, expiresAt: new Date(Date.now() + ttlMs) } });
  return token;
}

export async function findResetToken(token: string) {
  const t = await db.passwordResetToken.findUnique({ where: { id: sha(token) } });
  return t && !t.usedAt && t.expiresAt > new Date() ? t : null;
}

export async function consumeResetToken(token: string, password: string) {
  const t = await findResetToken(token);
  if (!t) return null;
  await db.passwordResetToken.update({ where: { id: t.id }, data: { usedAt: new Date() } });
  await setPassword(t.userId, password);
  return t.userId;
}

export async function logout() {
  const jar = await cookies();
  const id = jar.get(COOKIE)?.value;
  if (id) await db.authSession.deleteMany({ where: { id } });
  jar.delete(COOKIE);
}

export async function currentUser() {
  const id = (await cookies()).get(COOKIE)?.value;
  if (!id) return null;
  const s = await db.authSession.findUnique({ where: { id }, include: { user: { include: { club: true } } } });
  if (!s || s.expiresAt < new Date()) return null;
  return promoteListedAdmin(s.user);
}

/**
 * ADMIN_EMAILS (Vercel setting, comma separated): these club accounts are made club admins
 * the next time they open a page. Only someone with access to the hosting can set it,
 * so it is the safe way to recover admin access (e.g. an owner who only has a parent login).
 */
async function promoteListedAdmin<U extends { id: string; email: string | null; role: string; clubId: string | null }>(u: U): Promise<U> {
  const list = (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (!list.length || !u.email || !u.clubId || u.role === "club_admin" || u.role === "platform_admin") return u;
  if (!list.includes(u.email.toLowerCase())) return u;
  await db.user.update({ where: { id: u.id }, data: { role: "club_admin" } });
  return { ...u, role: "club_admin" };
}

export type SessionUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;

export async function requireRole(...roles: Role[]): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (u.mustChangePassword) redirect("/account?first=1");
  // A parent who signed up online waits until the club approves the registration.
  if (!u.approved) redirect("/pending");
  if (!roles.includes(u.role as Role)) redirect(homeFor(u.role as Role));
  return u;
}

/** Staff of a club: returns user plus a guaranteed clubId. */
export async function requireStaff(adminOnly = false) {
  const u = await requireRole(...((adminOnly ? ["club_admin"] : ["club_admin", "coach"]) as Role[]));
  if (!u.clubId || !u.club) redirect("/login");
  return { user: u, clubId: u.clubId, club: u.club };
}

export function homeFor(role: Role | string) {
  switch (role) {
    case "platform_admin": return "/platform";
    case "club_admin":
    case "coach": return "/admin";
    default: return "/portal";
  }
}
