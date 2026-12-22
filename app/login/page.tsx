import { redirect } from "next/navigation";
import { login, homeFor } from "@/lib/auth";
import { Logo } from "@/components/Brand";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { LegalLinks } from "@/components/LegalLinks";
import { SubmitButton } from "@/components/SubmitButton";
import { getLocale } from "@/lib/i18n/server";
import { makeT } from "@/lib/i18n/core";

async function doLogin(formData: FormData) {
  "use server";
  const u = await login(String(formData.get("email") ?? ""), String(formData.get("password") ?? ""));
  if (!u) redirect("/login?error=1");
  redirect(u.mustChangePassword ? "/account?first=1" : !u.approved ? "/pending" : homeFor(u.role));
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; reset?: string; confirmed?: string }> }) {
  const { error, reset, confirmed } = await searchParams;
  const locale = await getLocale();
  const t = makeT(locale);
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4">
      <div className="flex items-center justify-between gap-3"><Logo width={220} className="-ml-[15px]" /><LanguageSwitch locale={locale} /></div>
      <h1 className="h1 mt-2">{t("Welcome back")}</h1>
      <p className="muted mt-1">{t("Sign in to your club.")}</p>
      <form action={doLogin} className="card mt-6 space-y-3">
        {error && <p className="rounded-control bg-red-50 p-2 text-sm text-red-700">{t("Wrong email or password.")} {t("First time here? Create your account below.")}</p>}
        {confirmed && <p className="rounded-control bg-mint p-2 text-sm text-forest">{t("Email confirmed and password saved. The club still has to approve your registration — we'll email you when your portal is ready.")}</p>}
        {reset && <p className="rounded-control bg-mint p-2 text-sm text-forest">{t("Password changed. Please sign in.")}</p>}
        <label className="block"><span className="label">{t("Email or phone number")}</span><input className="input" name="email" type="text" required autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder={t("e.g. jan@poczta.pl or 600 100 200")} /></label>
        <label className="block"><span className="label">{t("Password")}</span><input className="input" name="password" type="password" required autoComplete="current-password" /></label>
        <SubmitButton className="btn btn-lg w-full" pending={t("Signing in…")}>{t("Sign in")}</SubmitButton>
        <a href="/forgot-password" className="block text-center text-sm font-semibold text-forest underline">{t("Forgot password?")}</a>
      </form>
      <div className="card mt-4 flex flex-col gap-2 border-2 border-chess/60 text-sm">
        <p><b className="text-forest">{t("First time here?")}</b> {t("Your child is registered at the club but you don't have a password yet?")}</p>
        <a href="/activate" className="btn-secondary w-full">{t("Create your account")}</a>
      </div>
      <LegalLinks t={t} className="mt-6 justify-center text-center" />
    </main>
  );
}
