import { revalidatePath } from "next/cache";
import { requireStaff, findLoginUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageHeader, Field } from "@/components/ui";
import { str, optStr } from "@/lib/format";
import { createLogin, resetLogin, loginName, emailLoginDetails, mailNote } from "@/lib/people";
import { ActionForm, type ActionResult } from "@/components/ActionForm";
import { getT } from "@/lib/i18n/server";
import Link from "next/link";

async function addStaff(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  "use server";
  const t = await getT();
  const { clubId, club } = await requireStaff(true);
  const role = str(fd.get("role")) === "club_admin" ? "club_admin" : "coach";
  const r = await createLogin({ clubId, email: str(fd.get("email")), name: str(fd.get("name")), role });
  if (!r) return { ok: false, message: t("That email already has a login. Use “Change an existing account's role” below.") };
  const mailed = await emailLoginDetails({ clubId, clubName: club.name, user: r.user, password: r.password });
  revalidatePath("/admin/staff");
  return { ok: true, message: t("{email} added. Temporary password: {pw} (shown once).", { email: loginName(r.user), pw: r.password }) + " " + mailNote(t, mailed, r.user.email) };
}
/** Make an existing account of this club (e.g. a parent login) a coach or club admin. */
async function changeRole(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  "use server";
  const t = await getT();
  const { clubId, user: me } = await requireStaff(true);
  const role = str(fd.get("role")) === "club_admin" ? "club_admin" : "coach";
  const u = await findLoginUser(str(fd.get("login")));
  if (!u || u.clubId !== clubId || u.role === "platform_admin") return { ok: false, message: t("No account with that email or phone number in this club.") };
  if (u.id === me.id) return { ok: false, message: t("You can't change your own role.") };
  if (u.role === role) return { ok: true, message: t("{email} already has this role.", { email: loginName(u) }) };
  await db.user.update({ where: { id: u.id }, data: { role } });
  revalidatePath("/admin/staff");
  return { ok: true, message: t("{email} is now {role}. They keep their password; at the next page they open they get the staff panel.", { email: loginName(u), role: role === "club_admin" ? t("Club admin") : t("Coach") }) };
}

async function resetPw(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  "use server";
  const t = await getT();
  const { clubId, club, user } = await requireStaff(true);
  const id = str(fd.get("id"));
  if (id === user.id) return { ok: false, message: t("Use Account & password to change your own password.") };
  const r = await resetLogin(clubId, id);
  if (!r) return { ok: false, message: t("User not found.") };
  const mailed = await emailLoginDetails({ clubId, clubName: club.name, user: r.user, password: r.password, reset: true });
  return { ok: true, message: t("New temporary password for {email}: {pw} (shown once).", { email: loginName(r.user), pw: r.password }) + " " + mailNote(t, mailed, r.user.email) };
}

async function saveProfile(fd: FormData) {
  "use server";
  const t = await getT();
  const { clubId } = await requireStaff(true);
  const photo = optStr(fd.get("photoUrl"));
  await db.user.updateMany({
    where: { id: str(fd.get("id")), clubId, role: { in: ["coach", "club_admin"] } },
    data: { name: str(fd.get("name")), bio: optStr(fd.get("bio")), photoUrl: photo && /^https?:\/\//.test(photo) ? photo : null },
  });
  revalidatePath("/admin/staff");
}

export default async function Staff({ searchParams }: { searchParams: Promise<{ role?: string; q?: string }> }) {
  const t = await getT();
  const { clubId } = await requireStaff(true);
  const sp = await searchParams;
  const roleFilter = sp.role === "club_admin" || sp.role === "coach" ? sp.role : "";
  const q = (sp.q ?? "").trim().toLowerCase();
  const all = await db.user.findMany({ where: { clubId, role: { in: ["coach", "club_admin"] } }, include: { coachedGroups: true }, orderBy: [{ role: "asc" }, { name: "asc" }] });
  const count = { "": all.length, club_admin: all.filter((u) => u.role === "club_admin").length, coach: all.filter((u) => u.role === "coach").length };
  const staff = all.filter((u) => (!roleFilter || u.role === roleFilter)
    && (!q || [u.name, u.email, u.phone].some((v) => v?.toLowerCase().includes(q))));
  const href = (role: string) => {
    const p = new URLSearchParams();
    if (role) p.set("role", role);
    if (q) p.set("q", sp.q!.trim());
    const s = p.toString();
    return `/admin/staff${s ? `?${s}` : ""}`;
  };
  const tabs: [string, string][] = [["", t("All")], ["club_admin", t("Club admins")], ["coach", t("Coaches")]];
  return (
    <div>
      <PageHeader title={t("Coaches & staff")} sub={t("Coaches with a bio appear on the public club page.")} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {tabs.map(([r, l]) => (
          <Link key={r} href={href(r)} className={`pill ${roleFilter === r ? `${r === "club_admin" ? "pill-blue" : "pill-green"} font-bold ring-2 ring-current` : "opacity-70"}`}>{l} ({count[r as keyof typeof count]})</Link>
        ))}
        <form className="ml-auto flex gap-2" action="/admin/staff">
          {roleFilter && <input type="hidden" name="role" value={roleFilter} />}
          <input className="input sm:w-72" name="q" defaultValue={sp.q ?? ""} placeholder={t("Search name, email or phone")} />
          <button className="btn-secondary btn-sm">{t("Search")}</button>
        </form>
      </div>
      {!staff.length && <p className="muted mb-4">{t("No one matches this filter.")}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {staff.map((u) => (
          <div key={u.id} className="card">
          <form action={saveProfile} className="space-y-2">
            <input type="hidden" name="id" value={u.id} />
            <div className="flex items-center justify-between"><span className="muted">{u.email}</span><span className={`pill ${u.role === "club_admin" ? "pill-blue" : "pill-green"}`}>{u.role === "club_admin" ? t("Club admin") : t("Coach")}</span></div>
            <Field label={t("Name")}><input className="input" name="name" defaultValue={u.name} /></Field>
            <Field label={t("Bio (public)")}><textarea className="input" name="bio" rows={2} defaultValue={u.bio ?? ""} /></Field>
            <Field label={t("Photo URL")}><input className="input" name="photoUrl" defaultValue={u.photoUrl ?? ""} /></Field>
            <div className="flex items-center justify-between"><span className="muted">{t("Groups")}: {u.coachedGroups.map((g) => g.name).join(", ") || "—"}</span><button className="btn-secondary btn-sm">{t("Save")}</button></div>
          </form>
          <ActionForm action={resetPw} className="mt-2"><input type="hidden" name="id" value={u.id} /><button className="text-xs text-ink-soft underline">{t("Reset password")}</button></ActionForm>
          </div>
        ))}
      </div>
      <div className="card mt-6">
        <h2 className="h2 mb-3">{t("Add coach or admin")}</h2>
        <ActionForm action={addStaff} className="flex flex-wrap items-end gap-2">
          <Field label={t("Name")}><input className="input" name="name" required /></Field>
          <Field label={t("Email")}><input className="input" name="email" type="email" required /></Field>
          <Field label={t("Role")}><select className="input" name="role"><option value="coach">{t("Coach")}</option><option value="club_admin">{t("Club admin")}</option></select></Field>
          <button className="btn">{t("Add")}</button>
        </ActionForm>
      </div>
      <div className="card mt-6">
        <h2 className="h2 mb-1">{t("Change an existing account's role")}</h2>
        <p className="muted mb-3">{t("For someone who already has a login (e.g. a parent account). One login has one role: as admin or coach they no longer see the parent portal.")}</p>
        <ActionForm action={changeRole} className="flex flex-wrap items-end gap-2">
          <Field label={t("Email or phone number")}><input className="input" name="login" required autoCapitalize="none" spellCheck={false} /></Field>
          <Field label={t("New role")}><select className="input" name="role" defaultValue="club_admin"><option value="club_admin">{t("Club admin")}</option><option value="coach">{t("Coach")}</option></select></Field>
          <button className="btn">{t("Change role")}</button>
        </ActionForm>
      </div>
    </div>
  );
}
