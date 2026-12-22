import { redirect } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/db";
import { phoneDigits } from "@/lib/format";
import { inviteParent, INVITE_TTL_MS, sendSetupLink } from "@/lib/people";
import { Logo } from "@/components/Brand";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { SubmitButton } from "@/components/SubmitButton";
import { getLocale } from "@/lib/i18n/server";
import { makeT } from "@/lib/i18n/core";

export const dynamic = "force-dynamic";

/**
 * First sign-in for parents: the club already has their email from the registration.
 * We send a link to set a password to the email on record (never to what was typed if it differs),
 * and answer the same way whether or not the address is known.
 */
async function request(fd: FormData) {
  "use server";
  const raw = String(fd.get("id") ?? "").trim().slice(0, 120);
  let parents: { id: string; email: string | null; userId: string | null }[] = [];
  if (raw.includes("@")) {
    parents = await db.parent.findMany({ where: { email: { equals: raw.toLowerCase(), mode: "insensitive" } }, select: { id: true, email: true, userId: true }, take: 5 });
  } else {
    const digits = phoneDigits(raw);
    if (digits.length >= 9) {
      const all = await db.parent.findMany({ where: { phone: { not: null }, email: { not: null } }, select: { id: true, email: true, userId: true, phone: true } });
      parents = all.filter((p) => phoneDigits(p.phone) === digits).slice(0, 5);
    }
  }
  const since = new Date(Date.now() + INVITE_TTL_MS - 3600_000); // tokens created in the last hour
  // A parent who registered online but lost the confirmation link: send a new one.
  if (raw.includes("@")) {
    const pending = await db.user.findFirst({ where: { email: raw.toLowerCase(), role: "parent", approved: false }, include: { club: true } });
    if (pending?.club && (await db.passwordResetToken.count({ where: { userId: pending.id, expiresAt: { gt: since } } })) < 3) {
      await sendSetupLink({ clubId: pending.club.id, clubName: pending.club.name, user: pending }).catch(() => null);
    }
  }
  for (const p of parents) {
    if (!p.email) continue;
    if (p.userId) {
      const recent = await db.passwordResetToken.count({ where: { userId: p.userId, expiresAt: { gt: since } } });
      if (recent >= 3) continue;
    }
    await inviteParent(p.id).catch(() => null);
  }
  redirect("/activate?sent=1");
}

export default async function Activate({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  const locale = await getLocale();
  const t = makeT(locale);
  const contact = process.env.CONTACT_EMAIL;
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4">
      <div className="flex items-center justify-between gap-3">
        <Logo width={180} className="-ml-[13px]" />
        <LanguageSwitch locale={locale} />
      </div>
      <h1 className="h1 mt-2">{t("Create your account")}</h1>
      <p className="muted mt-1">{t("For parents whose child is registered at the club.")}</p>
      {sent ? (
        <div className="card mt-6 space-y-2 text-sm">
          <p className="font-semibold text-forest">✉ {t("Check your email.")}</p>
          <p>{t("If this email or phone number is in the club's records, we've sent a link to set your password (valid for 48 hours) to the email address the club has. Check the spam folder too.")}</p>
          <p className="text-ink-soft">{t("Nothing arrived? The club may not have confirmed your registration yet, or has a different email for you. Contact the club{contact} and they will set up your account.", { contact: contact ? `: ${contact}` : "" })}</p>
        </div>
      ) : (
        <form action={request} className="card mt-6 space-y-3">
          <label className="block">
            <span className="label">{t("Email or phone number given at registration")}</span>
            <input className="input" name="id" type="text" required autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder={t("e.g. jan@poczta.pl or 600 100 200")} />
          </label>
          <SubmitButton className="btn btn-lg w-full" pending={t("Sending…")}>{t("Send me a link")}</SubmitButton>
          <p className="text-xs text-ink-soft">{t("We'll email you a link where you choose your password. Then you sign in with your email or phone number.")}</p>
        </form>
      )}
      <Link href="/login" className="mt-4 text-center text-sm font-semibold text-forest underline">{t("Back to sign in")}</Link>
    </main>
  );
}
