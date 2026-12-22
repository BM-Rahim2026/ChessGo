import "server-only";
import { db } from "./db";
import { appUrl } from "./appUrl";
import { sendEmail } from "./email";
import { mailMember } from "./mail";
import { createLogin, setupLink } from "./people";
import { notifyAdmins, notifyUser } from "./notify";

type Sub = { id: string; clubId: string; parentFirst: string; parentLast: string; parentEmail: string | null; parentPhone: string | null; childFirst: string; childLast: string; kind: string; groupId: string | null; message: string | null };

/** Email the club that a new submission needs its attention. Polish, like the rest of the club mail. */
export async function notifyClub(sub: Sub, confirmed = false) {
  const kid = `${sub.childFirst} ${sub.childLast}`;
  await notifyAdmins(sub.clubId, confirmed
    ? { kind: "approve", title: `Konto rodzica do zatwierdzenia: ${kid}`, body: `${sub.parentFirst} ${sub.parentLast} potwierdził(a) e-mail. Zatwierdź zapis w Zgłoszeniach.`, href: "/admin/inbox" }
    : { kind: "registration", title: `${sub.kind === "trial" ? "Nowe zgłoszenie na zajęcia próbne" : "Nowy zapis"}: ${kid}`, body: `${sub.parentFirst} ${sub.parentLast} · ${[sub.parentPhone, sub.parentEmail].filter(Boolean).join(", ")}`, href: "/admin/inbox" });
  const club = await db.club.findUnique({ where: { id: sub.clubId } });
  if (!club?.email) return;
  const group = sub.groupId ? await db.group.findUnique({ where: { id: sub.groupId } }) : null;
  const child = `${sub.childFirst} ${sub.childLast}`;
  const subject = confirmed ? `Konto rodzica do zatwierdzenia: ${child}` : `${sub.kind === "trial" ? "Nowe zgłoszenie na zajęcia próbne" : "Nowy zapis"}: ${child}`;
  const text =
    (confirmed ? `Rodzic potwierdził adres e-mail i ustawił hasło. Zatwierdź zapis, aby otworzyć mu portal rodzica.\n\n` : "") +
    `${sub.parentFirst} ${sub.parentLast} (${[sub.parentPhone, sub.parentEmail].filter(Boolean).join(", ")})\n` +
    `${group ? "Grupa: " + group.name + "\n" : ""}${sub.message ? "\n" + sub.message + "\n" : ""}\nOtwórz zgłoszenia: ${appUrl()}/admin/inbox\n`;
  await sendEmail(club.email, subject, text, sub.parentEmail).catch(() => {});
}

/**
 * Online registration with an email: create the parent's login right away (waiting for approval)
 * and email a link to confirm the address and choose a password.
 * Returns false when no account was started (the email already has an active login, or is used elsewhere).
 */
export async function startParentAccount(sub: Sub, lang: "pl" | "en"): Promise<boolean> {
  if (!sub.parentEmail) return false;
  const email = sub.parentEmail.toLowerCase();
  let user = await db.user.findUnique({ where: { email } });
  if (user && !(user.role === "parent" && user.clubId === sub.clubId && !user.approved)) return false;
  if (!user) {
    const r = await createLogin({ clubId: sub.clubId, email, phone: sub.parentPhone, name: `${sub.parentFirst} ${sub.parentLast}`, role: "parent", approved: false });
    if (!r) return false;
    user = r.user;
  }
  await db.formSubmission.update({ where: { id: sub.id }, data: { userId: user.id } });
  await notifyAdmins(sub.clubId, { kind: "registration", title: `Nowy zapis: ${sub.childFirst} ${sub.childLast}`, body: `${sub.parentFirst} ${sub.parentLast} — czeka na potwierdzenie e-maila przez rodzica.`, href: "/admin/inbox" });
  const club = await db.club.findUniqueOrThrow({ where: { id: sub.clubId } });
  const link = await setupLink(user.id);
  const child = `${sub.childFirst} ${sub.childLast}`;
  await mailMember({
    clubId: club.id, clubName: club.name, to: email,
    subject: lang === "en" ? `${club.name}: confirm your email and set your password` : `${club.name}: potwierdź e-mail i ustaw hasło`,
    text: lang === "en"
      ? `Hello ${sub.parentFirst},\n\nthank you for registering ${child}.\n\n1. Confirm your email and choose your password (link valid 48 hours):\n${link}\n\n2. The club then approves your registration and you get an email when your parent portal is ready.\n\nYou can reply to this email with any questions.\n\n${club.name}\n`
      : `Dzień dobry ${sub.parentFirst},\n\ndziękujemy za zapisanie: ${child}.\n\n1. Potwierdź adres e-mail i ustaw hasło (link jest ważny 48 godzin):\n${link}\n\n2. Następnie klub zatwierdzi zapis — dostaniesz e-mail, gdy portal rodzica będzie gotowy.\n\nW razie pytań wystarczy odpowiedzieć na tę wiadomość.\n\nPozdrawiamy,\n${club.name}\n`,
  }).catch(() => {});
  return true;
}

/** After a password was set through a link: a parent waiting for approval has now confirmed the email. */
export async function afterPasswordSet(userId: string) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || user.approved) return { pending: false };
  const subs = await db.formSubmission.findMany({ where: { userId, emailConfirmedAt: null, status: { not: "converted" } } });
  await db.formSubmission.updateMany({ where: { userId, emailConfirmedAt: null }, data: { emailConfirmedAt: new Date() } });
  for (const s of subs) await notifyClub(s, true);
  return { pending: true };
}

/** The club accepted the registration: open the portal for the parent login started online. */
export async function approveParentAccount(submissionUserId: string, parentId: string) {
  const user = await db.user.findUnique({ where: { id: submissionUserId }, include: { club: true, parent: true } });
  if (!user || user.role !== "parent") return null;
  const parent = await db.parent.findUnique({ where: { id: parentId } });
  if (parent && !parent.userId && !user.parent) await db.parent.update({ where: { id: parent.id }, data: { userId: user.id } });
  const wasPending = !user.approved;
  if (wasPending) {
    await db.user.update({ where: { id: user.id }, data: { approved: true } });
    if (user.clubId) await notifyUser(user.clubId, user.id, { kind: "account", title: "Witamy! Twoje konto rodzica jest aktywne.", body: "Tutaj zobaczysz postępy dziecka, frekwencję i płatności.", href: "/portal" });
  }
  if (!wasPending || !user.email || !user.club) return { ok: true };
  // Not confirmed yet? Include a fresh link so they can still set the password.
  const confirmed = await db.formSubmission.count({ where: { userId: user.id, emailConfirmedAt: { not: null } } });
  const link = confirmed ? null : await setupLink(user.id);
  return mailMember({
    clubId: user.club.id, clubName: user.club.name, to: user.email,
    subject: `${user.club.name}: Twoje konto jest aktywne`,
    text:
      `Dzień dobry ${user.name},\n\nklub ${user.club.name} zatwierdził zapis. Portal rodzica jest już dostępny.\n\n` +
      (link ? `Najpierw ustaw hasło (link ważny 48 godzin):\n${link}\n\n` : "") +
      `Logowanie: ${appUrl()}/login\nLogin: ${user.email}${user.phone ? ` lub numer telefonu ${user.phone}` : ""}\n\nPozdrawiamy,\n${user.club.name}\n\n` +
      `---\nYour ${user.club.name} parent portal is active. Sign in at ${appUrl()}/login with ${user.email}.\n`,
  });
}
