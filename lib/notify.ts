import "server-only";
import { db } from "./db";
import { sendEmailFull } from "./email";
import { appUrl } from "./appUrl";
import { senderFor } from "./mail";

// These events already send their own email (to the club address or to the parent), so no second one.
const EMAILED_ELSEWHERE = new Set(["registration", "approve", "account"]);

export type Note = { kind: string; title: string; body?: string | null; href?: string | null };

/**
 * In-app notifications (the bell in the panel). Texts are stored in Polish, like the club emails.
 * Never throws: a failed notification must not break the action that caused it.
 */
async function toUsers(clubId: string, userIds: (string | null | undefined)[], n: Note) {
  const ids = [...new Set(userIds.filter((x): x is string => !!x))];
  if (!ids.length) return;
  await db.notification.createMany({
    data: ids.map((userId) => ({ clubId, userId, kind: n.kind, title: n.title.slice(0, 200), body: n.body?.slice(0, 500) ?? null, href: n.href ?? null })),
  }).catch((e) => console.error("[notify]", e));
  if (!EMAILED_ELSEWHERE.has(n.kind)) await emailUsers(clubId, ids, n).catch((e) => console.error("[notify:email]", e));
}

/** The same notification by email, for users who have an address and did not turn emails off. */
async function emailUsers(clubId: string, ids: string[], n: Note) {
  const [users, club] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids }, email: { not: null }, emailNotifications: true, approved: true } }),
    db.club.findUnique({ where: { id: clubId }, select: { name: true } }),
  ]);
  if (!users.length || !club) return;
  const base = appUrl();
  const from = senderFor(club.name, process.env.MAIL_INBOX?.trim() || null);
  await Promise.allSettled(users.map((u) => sendEmailFull({
    to: u.email!, from, replyTo: process.env.MAIL_INBOX || null,
    subject: `${club.name}: ${n.title}`,
    text:
      `Dzień dobry ${u.name},\n\n${n.title}\n${n.body ? n.body + "\n" : ""}\n` +
      (n.href ? `Zobacz: ${base}${n.href}\n\n` : "") +
      `Wszystkie powiadomienia: ${base}${u.role === "club_admin" || u.role === "coach" ? "/admin" : "/portal"}/notifications\n\n` +
      `Pozdrawiamy,\n${club.name}\n\n---\nNie chcesz powiadomień e-mail? Wyłącz je tutaj: ${base}/account\n`,
  })));
}

export const notifyUser = (clubId: string, userId: string | null | undefined, n: Note) => toUsers(clubId, [userId], n);

/** Every club admin of the club. */
export async function notifyAdmins(clubId: string, n: Note) {
  const admins = await db.user.findMany({ where: { clubId, role: "club_admin" }, select: { id: true } }).catch(() => []);
  await toUsers(clubId, admins.map((a) => a.id), n);
}

/** A student's own login (if any). */
export async function notifyStudent(studentId: string, n: Note) {
  const s = await db.student.findUnique({ where: { id: studentId }, select: { clubId: true, userId: true } }).catch(() => null);
  if (s) await toUsers(s.clubId, [s.userId], n);
}

/** The parents (with a login) of a student. */
export async function notifyParents(studentId: string, n: Note) {
  const s = await db.student.findUnique({ where: { id: studentId }, select: { clubId: true, parents: { select: { parent: { select: { userId: true } } } } } }).catch(() => null);
  if (s) await toUsers(s.clubId, s.parents.map((p) => p.parent.userId), n);
}

export async function unreadCount(userId: string) {
  return db.notification.count({ where: { userId, readAt: null } }).catch(() => 0);
}
