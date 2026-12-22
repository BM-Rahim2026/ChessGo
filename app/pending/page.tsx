import { redirect } from "next/navigation";
import { currentUser, homeFor } from "@/lib/auth";
import { Logo } from "@/components/Brand";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

/** Parents who signed up online see this until the club approves the registration. */
export default async function Pending() {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (u.approved) redirect(homeFor(u.role));
  const t = await getT();
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4">
      <Logo width={180} className="-ml-[13px]" />
      <h1 className="h1 mt-2">{t("Almost there")}</h1>
      <div className="card mt-6 space-y-2 text-sm">
        <p className="font-semibold text-forest">✓ {t("Your email is confirmed and your password is set.")}</p>
        <p>{t("{club} still has to approve your registration. You'll get an email as soon as your parent portal is ready.", { club: u.club?.name ?? "" })}</p>
        {u.club?.email && <p className="text-ink-soft">{t("Questions? Write to {email}.", { email: u.club.email })}</p>}
      </div>
      <form action="/logout" method="post" className="mt-4 text-center"><button className="muted underline">{t("Sign out")}</button></form>
    </main>
  );
}
