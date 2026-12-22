import "server-only";
import { db } from "./db";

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
