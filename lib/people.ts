import "server-only";
import { randomBytes } from "crypto";
import { db } from "./db";
import { hashPassword, createResetToken } from "./auth";
import { phoneDigits } from "./format";
import { mailMember } from "./mail";
import { appUrl } from "./appUrl";

/** How an account signs in: its email, or its phone number. */
export const loginName = (u: { email: string | null; phone: string | null }) => u.email ?? (u.phone ? `tel. ${u.phone}` : "—");

export function tempPassword() {
  return randomBytes(6).toString("base64url");
}

/**
 * Find or create a club parent, so the same parent is reused for siblings.
 * Matched by email when given, otherwise by phone number (email is optional).
 */
export async function findOrCreateParent(clubId: string, p: { firstName: string; lastName: string; email?: string | null; phone?: string | null }) {
  const email = p.email?.toLowerCase().trim() || null;
  const phone = p.phone?.trim() || null;
  let existing = email ? await db.parent.findFirst({ where: { clubId, email } }) : null;
  if (!existing && phone) {
    const digits = phoneDigits(phone);
    const candidates = await db.parent.findMany({ where: { clubId, phone: { not: null } } });
    existing = candidates.find((c) => phoneDigits(c.phone) === digits && (!email || !c.email)) ?? null;
  }
  if (existing) {
    const fill: { phone?: string; email?: string } = {};
    if (phone && !existing.phone) fill.phone = phone;
    if (email && !existing.email) fill.email = email;
    if (Object.keys(fill).length) existing = await db.parent.update({ where: { id: existing.id }, data: fill });
    return existing;
  }
  return db.parent.create({ data: { clubId, firstName: p.firstName, lastName: p.lastName, email, phone } });
}

/**
 * Create a login. It signs in with the email and/or the phone number (at least one is needed).
 * Returns the temporary password, or null if the email or phone already has a login.
 */
export async function createLogin(opts: { clubId: string; email?: string | null; phone?: string | null; name: string; role: "parent" | "student" | "coach" | "club_admin"; password?: string }) {
  const email = opts.email?.toLowerCase().trim() || null;
  const digits = opts.phone ? phoneDigits(opts.phone) : "";
  const phone = digits.length >= 9 ? digits : null;
  if (!email && !phone) return null;
  if (email && (await db.user.findUnique({ where: { email } }))) return null;
  if (!email && phone && (await db.user.findUnique({ where: { phone } }))) return null;
  // With an email the phone is a bonus: skip it if another account already uses it.
  const phoneFree = phone && !(await db.user.findUnique({ where: { phone } })) ? phone : null;
  const password = opts.password || tempPassword();
  const user = await db.user.create({ data: { email, phone: phoneFree, name: opts.name, role: opts.role, clubId: opts.clubId, passwordHash: await hashPassword(password), mustChangePassword: true } });
  return { user, password };
}

/** Give a club member a new temporary password (they must change it at next sign-in). */
export async function resetLogin(clubId: string, userId: string) {
  const user = await db.user.findFirst({ where: { id: userId, clubId, role: { not: "platform_admin" } } });
  if (!user) return null;
  const password = tempPassword();
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password), mustChangePassword: true } });
  await db.authSession.deleteMany({ where: { userId: user.id } });
  return { user, password };
}

/**
 * Email the sign-in details to a new member (or after a password reset).
 * Returns null when the account has no email address (share the password in person / by phone).
 */
export async function emailLoginDetails(o: {
  clubId: string; clubName: string; password: string; reset?: boolean;
  user: { name: string; email: string | null; phone: string | null };
}): Promise<{ ok: boolean; error?: string } | null> {
  if (!o.user.email) return null;
  const login = [o.user.email, o.user.phone && `numer telefonu ${o.user.phone}`].filter(Boolean).join(" lub ");
  const text =
    `Dzień dobry ${o.user.name},\n\n` +
    (o.reset ? `ustawiliśmy nowe hasło tymczasowe do Twojego konta w ${o.clubName}.\n\n` : `utworzyliśmy dla Ciebie konto w portalu ${o.clubName}.\n\n`) +
    `Strona logowania: ${appUrl()}/login\nLogin: ${login}\nHasło tymczasowe: ${o.password}\n\n` +
    `Po zalogowaniu system poprosi o ustawienie własnego hasła.\n\nPozdrawiamy,\n${o.clubName}\n\n` +
    `---\nYour ${o.clubName} sign-in: ${appUrl()}/login — login ${o.user.email}, temporary password ${o.password}. You will be asked to choose your own password.\n`;
  return mailMember({
    clubId: o.clubId, clubName: o.clubName, to: o.user.email,
    subject: o.reset ? `Nowe hasło tymczasowe — ${o.clubName}` : `Twoje konto w ${o.clubName} — dane logowania`,
    text,
  });
}

/** One sentence for the admin: was the email with the login details sent? */
export function mailNote(t: (s: string, v?: Record<string, string | number>) => string, r: { ok: boolean; error?: string } | null, email: string | null) {
  if (!r) return t("No email address, so nothing was emailed — share the password with the family.");
  return r.ok ? t("The login details were emailed to {email}.", { email: email ?? "" }) : t("The email to {email} could not be sent ({error}) — share the password with the family.", { email: email ?? "", error: r.error ?? "?" });
}

export const INVITE_TTL_MS = 48 * 3600_000;

/**
 * Give a parent access to the portal: create their login if needed (email from the club's records)
 * and email a link to choose their own password. Returns null when the parent has no email.
 */
export async function inviteParent(parentId: string): Promise<{ ok: boolean; error?: string } | null> {
  const parent = await db.parent.findUnique({ where: { id: parentId }, include: { club: true, user: true } });
  if (!parent?.email) return null;
  let user = parent.user;
  if (!user) {
    const r = await createLogin({ clubId: parent.clubId, email: parent.email, phone: parent.phone, name: `${parent.firstName} ${parent.lastName}`, role: "parent" });
    if (r) user = r.user;
    else {
      // The email already has a login: reuse it only if it is a parent account of the same club.
      const existing = await db.user.findUnique({ where: { email: parent.email.toLowerCase() } });
      if (!existing || existing.role !== "parent" || existing.clubId !== parent.clubId) return { ok: false, error: "email used by another account" };
      user = existing;
    }
    await db.parent.update({ where: { id: parent.id }, data: { userId: user.id } }).catch(() => {});
  }
  const token = await createResetToken(user.id, INVITE_TTL_MS);
  const link = `${appUrl()}/reset-password/${token}`;
  const login = [user.email, user.phone && `numer telefonu ${user.phone}`].filter(Boolean).join(" lub ");
  return mailMember({
    clubId: parent.clubId, clubName: parent.club.name, to: parent.email,
    subject: `Ustaw hasło do konta w ${parent.club.name}`,
    text:
      `Dzień dobry ${parent.firstName},\n\n` +
      `zapraszamy do portalu ${parent.club.name}: zobaczysz tam postępy dziecka, frekwencję i płatności.\n\n` +
      `1. Kliknij link i ustaw swoje hasło (link jest ważny 48 godzin):\n${link}\n\n` +
      `2. Potem loguj się na ${appUrl()}/login\n   Login: ${login}\n\n` +
      `Link wygasł? Wejdź na ${appUrl()}/activate i wpisz swój e-mail, a wyślemy nowy.\n\nPozdrawiamy,\n${parent.club.name}\n\n` +
      `---\nSet your password for the ${parent.club.name} portal (link valid 48 h): ${link}\nThen sign in at ${appUrl()}/login with ${user.email}.\n`,
  });
}
