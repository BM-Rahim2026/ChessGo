import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageHeader, Field, Pill, Stat } from "@/components/ui";
import { fmtDate, money, str, optStr, dayKey, validParent, phoneDigits, PHONE_PATTERN } from "@/lib/format";
import { setXp, studentMetrics, evaluateBadges } from "@/lib/gamification";
import { displayStreak } from "@/lib/streak";
import { LeagueBadge } from "@/components/Brand";
import { findOrCreateParent, createLogin, clubMember, loginName, sendSetupLink, mailNote } from "@/lib/people";
import { ActionForm, type ActionResult } from "@/components/ActionForm";
import { getT } from "@/lib/i18n/server";

async function load(id: string, clubId: string) {
  const s = await db.student.findFirst({ where: { id, clubId } });
  if (!s) throw new Error("Not found");
  return s;
}

async function updateStudent(fd: FormData) {
  "use server";
  const t = await getT();
  const { clubId } = await requireStaff(true);
  const s = await load(str(fd.get("id")), clubId);
  const status = str(fd.get("status")) === "inactive" ? "inactive" : "active";
  const groupId = optStr(fd.get("groupId"));
  const birth = optStr(fd.get("birthDate"));
  await db.student.update({
    where: { id: s.id },
    data: {
      firstName: str(fd.get("firstName")), lastName: str(fd.get("lastName")), birthDate: birth ? new Date(birth) : null,
      notes: optStr(fd.get("notes")), status, school: optStr(fd.get("school"))?.slice(0, 120) ?? null,
      planId: await (async () => { const pid = optStr(fd.get("planId")); return pid && (await db.plan.findFirst({ where: { id: pid, clubId } })) ? pid : null; })(),
      groupId: groupId && (await db.group.findFirst({ where: { id: groupId, clubId } })) ? groupId : null,
      leftAt: status === "inactive" ? (s.leftAt ?? new Date()) : null,
    },
  });
  if (groupId) await db.studentGroup.deleteMany({ where: { studentId: s.id, groupId } }); // main group is not also an extra group
  revalidatePath(`/admin/students/${s.id}`);
}

/** Groups: move to another main group, add to / remove from extra groups, make an extra group the main one. */
async function changeGroups(fd: FormData) {
  "use server";
  const { clubId } = await requireStaff(true);
  const s = await load(str(fd.get("id")), clubId);
  const op = str(fd.get("op"));
  const gid = optStr(fd.get("groupId"));
  const g = gid ? await db.group.findFirst({ where: { id: gid, clubId } }) : null;
  if (op === "move") {
    await db.student.update({ where: { id: s.id }, data: { groupId: g?.id ?? null } });
    if (g) await db.studentGroup.deleteMany({ where: { studentId: s.id, groupId: g.id } });
  } else if (op === "add" && g && g.id !== s.groupId) {
    await db.studentGroup.upsert({ where: { studentId_groupId: { studentId: s.id, groupId: g.id } }, update: {}, create: { studentId: s.id, groupId: g.id } });
  } else if (op === "remove" && g) {
    await db.studentGroup.deleteMany({ where: { studentId: s.id, groupId: g.id } });
  } else if (op === "main" && g) {
    // Swap: the extra group becomes the main one, the old main group becomes an extra group.
    await db.studentGroup.deleteMany({ where: { studentId: s.id, groupId: g.id } });
    if (s.groupId && s.groupId !== g.id) await db.studentGroup.upsert({ where: { studentId_groupId: { studentId: s.id, groupId: s.groupId } }, update: {}, create: { studentId: s.id, groupId: s.groupId } });
    await db.student.update({ where: { id: s.id }, data: { groupId: g.id } });
  }
  redirect(`/admin/students/${s.id}?saved=groups#groups`);
}

async function bonusXp(fd: FormData) {
  "use server";
  const t = await getT();
  const { clubId, user } = await requireStaff();
  const s = await load(str(fd.get("id")), clubId);
  const amount = Math.trunc(Number(fd.get("amount")));
  if (!amount || Math.abs(amount) > 500) return;
  await setXp({ clubId, studentId: s.id, sourceKey: null, amount, reason: "bonus", note: optStr(fd.get("note")), awardedById: user.id });
  revalidatePath(`/admin/students/${s.id}`);
}

async function awardBadge(fd: FormData) {
  "use server";
  const t = await getT();
  const { clubId } = await requireStaff();
  const s = await load(str(fd.get("id")), clubId);
  const badge = await db.badge.findFirst({ where: { id: str(fd.get("badgeId")), clubId } });
  if (badge) await db.studentBadge.upsert({ where: { studentId_badgeId: { studentId: s.id, badgeId: badge.id } }, update: {}, create: { studentId: s.id, badgeId: badge.id } });
  revalidatePath(`/admin/students/${s.id}`);
}

async function addParent(fd: FormData) {
  "use server";
  const t = await getT();
  const { clubId } = await requireStaff(true);
  const s = await load(str(fd.get("id")), clubId);
  const parent = { firstName: str(fd.get("firstName")), lastName: str(fd.get("lastName")), email: str(fd.get("email")), phone: str(fd.get("phone")) };
  if (!validParent(parent)) redirect(`/admin/students/${s.id}?err=parent`);
  const p = await findOrCreateParent(clubId, parent);
  await db.studentParent.upsert({ where: { studentId_parentId: { studentId: s.id, parentId: p.id } }, update: {}, create: { studentId: s.id, parentId: p.id } });
  revalidatePath(`/admin/students/${s.id}`);
}

async function updateParent(fd: FormData) {
  "use server";
  const { clubId } = await requireStaff(true);
  const sid = str(fd.get("id"));
  const parent = { firstName: str(fd.get("firstName")), lastName: str(fd.get("lastName")), email: str(fd.get("email")).toLowerCase() || null, phone: str(fd.get("phone")) };
  if (!validParent(parent)) redirect(`/admin/students/${sid}?err=parent`);
  const existing = await db.parent.findFirst({ where: { id: str(fd.get("parentId")), clubId } });
  if (!existing) redirect(`/admin/students/${sid}`);
  if (parent.email && parent.email !== existing.email && (await db.parent.findFirst({ where: { clubId, email: parent.email, NOT: { id: existing.id } } }))) {
    redirect(`/admin/students/${sid}?err=email`);
  }
  await db.parent.update({ where: { id: existing.id }, data: parent });
  // Keep the parent's login phone in step with the new number (if no other account uses it).
  if (existing.userId) {
    const digits = phoneDigits(parent.phone);
    const taken = await db.user.findFirst({ where: { phone: digits, NOT: { id: existing.userId } } });
    if (!taken) await db.user.update({ where: { id: existing.userId }, data: { phone: digits } });
  }
  redirect(`/admin/students/${sid}?saved=parent`);
}

async function makeLogin(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  "use server";
  const t = await getT();
  const { clubId } = await requireStaff(true);
  const s = await load(str(fd.get("id")), clubId);
  const kind = str(fd.get("kind"));
  let r;
  if (kind === "student") {
    r = await createLogin({ clubId, email: str(fd.get("email")), name: `${s.firstName} ${s.lastName}`, role: "student" });
    if (r) await db.student.update({ where: { id: s.id }, data: { userId: r.user.id } });
  } else {
    const parent = await db.parent.findFirst({ where: { id: str(fd.get("parentId")), clubId } });
    if (!parent) return { ok: false, message: t("Parent not found.") };
    r = await createLogin({ clubId, email: parent.email, phone: parent.phone, name: `${parent.firstName} ${parent.lastName}`, role: "parent" });
    if (r) await db.parent.update({ where: { id: parent.id }, data: { userId: r.user.id } });
  }
  if (!r) return { ok: false, message: t("That email or phone number already has a login.") };
  // No revalidatePath here: refreshing would remove this form together with the message (and the link).
  const how = [r.user.email, r.user.phone && `tel. ${r.user.phone}`].filter(Boolean).join(t(" or "));
  const club = await db.club.findUniqueOrThrow({ where: { id: clubId }, select: { name: true } });
  const sent = await sendSetupLink({ clubId, clubName: club.name, user: r.user });
  return { ok: true, message: t("Login created — sign in with {email}.", { email: how }) + " " + mailNote(t, sent, r.user.email) };
}

async function resetPw(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  "use server";
  const t = await getT();
  const { clubId } = await requireStaff(true);
  const s = await load(str(fd.get("id")), clubId);
  const userId = str(fd.get("userId"));
  const linked = s.userId === userId || (await db.parent.findFirst({ where: { userId, children: { some: { studentId: s.id } } } }));
  if (!linked) return { ok: false, message: t("Login not linked to this student.") };
  const u = await clubMember(clubId, userId);
  if (!u) return { ok: false, message: t("Login not found.") };
  const club = await db.club.findUniqueOrThrow({ where: { id: clubId }, select: { name: true } });
  const sent = await sendSetupLink({ clubId, clubName: club.name, user: u, reset: true });
  return { ok: true, message: mailNote(t, sent, u.email) + " " + t("The current password keeps working until a new one is set.") };
}

async function deleteStudent(fd: FormData) {
  "use server";
  const { clubId } = await requireStaff(true);
  const s = await db.student.findFirst({ where: { id: str(fd.get("id")), clubId }, include: { user: true } });
  if (!s) redirect("/admin/students");
  const full = `${s.firstName} ${s.lastName}`;
  // Second check on the server: the typed name must match.
  if (str(fd.get("confirm")).trim().toLowerCase() !== full.trim().toLowerCase()) redirect(`/admin/students/${s.id}`);
  await db.$transaction([
    db.formSubmission.updateMany({ where: { clubId, convertedStudentId: s.id }, data: { convertedStudentId: null, status: "archived" } }),
    db.student.delete({ where: { id: s.id } }), // attendance, XP, badges, payments, tournament games cascade
    ...(s.user?.role === "student" ? [db.user.delete({ where: { id: s.user.id } })] : []),
  ]);
  redirect(`/admin/students?deleted=${encodeURIComponent(full)}`);
}

export default async function StudentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; saved?: string }> }) {
  const t = await getT();
  const sp = await searchParams;
  const { clubId, club, user } = await requireStaff();
  const { id } = await params;
  const s = await db.student.findFirst({
    where: { id, clubId },
    include: {
      group: true, user: true, extraGroups: { include: { group: true }, orderBy: { createdAt: "asc" } }, parents: { include: { parent: { include: { user: true } } } },
      badges: { include: { badge: true }, orderBy: { earnedAt: "desc" } },
      xpEvents: { orderBy: { createdAt: "desc" }, take: 25, include: { awardedBy: true } },
      feeInvoices: { orderBy: { period: "desc" }, take: 6 },
      _count: { select: { attendance: true, feeInvoices: true, xpEvents: true, entries: true } },
    },
  });
  if (!s) notFound();
  await evaluateBadges(s.id);
  const [groups, badges, m, plans, schoolRows, crmSchools] = await Promise.all([
    db.group.findMany({ where: { clubId }, orderBy: { name: "asc" } }),
    db.badge.findMany({ where: { clubId }, orderBy: { name: "asc" } }),
    studentMetrics(s.id),
    db.plan.findMany({ where: { clubId, active: true }, orderBy: { priceCts: "asc" } }),
    db.student.findMany({ where: { clubId, school: { not: null } }, distinct: ["school"], select: { school: true } }),
    db.schoolLead.findMany({ where: { clubId }, select: { schoolName: true } }),
  ]);
  const schoolOptions = [...new Set([...schoolRows.map((r) => r.school!), ...crmSchools.map((c) => c.schoolName)])].filter(Boolean).sort((a, b) => a.localeCompare(b, "pl"));
  const isAdmin = user.role === "club_admin";
  const owned = new Set(s.badges.map((b) => b.badgeId));

  return (
    <div>
      <PageHeader title={`${s.firstName} ${s.lastName}`} sub={`${s.group?.name ?? t("No group")} · ${t("joined")} ${fmtDate(s.joinedAt)}`}>
        <LeagueBadge level={Math.floor(s.xp / 100) + 1} />
        <Pill v={s.status} />
      </PageHeader>
      {sp.err === "parent" && <div className="card mb-4 text-sm text-red-800">{t("Parent first name, last name and phone number are required (email is optional, but must be valid if given).")}</div>}
      {sp.err === "email" && <div className="card mb-4 text-sm text-red-800">{t("Another parent in the club already uses this email.")}</div>}
      {sp.saved === "parent" && <div className="card mb-4 text-sm text-forest">{t("Parent details saved.")}</div>}
      {sp.saved === "approved" && <div className="card mb-4 text-sm text-forest">✓ {t("Registration approved. The parent's account is active and they got an email that the portal is ready.")}</div>}
      {sp.saved === "invited" && <div className="card mb-4 text-sm text-forest">✉ {t("Registration accepted. The parent got an email with a link to set their password for the portal.")}</div>}
      {sp.saved === "noemail" && <div className="card mb-4 text-sm text-forest">{t("Registration accepted. The parent gave no email — create their login below and share the password by phone.")}</div>}
      {sp.saved === "invitefail" && <div className="card mb-4 text-sm text-red-800">{t("Registration accepted, but the invitation email could not be sent. Check Poczta → Send test email, or create the login below.")}</div>}
      {s.parents.length === 0 && <div className="card mb-4 border-l-4 border-go text-sm">{t("This student has no parent yet — add a parent with name and phone below.")}</div>}

      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label={t("XP")} value={s.xp} />
        <Stat label={t("Move Trail")} value={`${displayStreak(s.lastPuzzleDay, dayKey(), s.streak)} ${t("days")}`} hint={t("best {n} in a row", { n: s.bestStreak })} />
        <Stat label={t("Sessions")} value={m.sessions} />
        <Stat label={t("Puzzles")} value={m.puzzles} />
        <Stat label={t("Tournaments")} value={m.tournaments} />
        <Stat label={t("Wins")} value={m.tournament_wins} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="h2 mb-3">{t("Badges")}</h2>
          <div className="flex flex-wrap gap-2">
            {s.badges.length === 0 && <span className="muted">{t("None yet.")}</span>}
            {s.badges.map((b) => <span key={b.badgeId} className="pill gap-1" title={t(b.badge.description)}>{b.badge.icon} {t(b.badge.name)}</span>)}
          </div>
          <form action={awardBadge} className="mt-4 flex gap-2">
            <input type="hidden" name="id" value={s.id} />
            <select className="input" name="badgeId">{badges.filter((b) => !owned.has(b.id)).map((b) => <option key={b.id} value={b.id}>{b.icon} {t(b.name)}</option>)}</select>
            <button className="btn-secondary whitespace-nowrap">{t("Award badge")}</button>
          </form>
        </div>

        <div className="card">
          <h2 className="h2 mb-3">{t("Bonus XP")}</h2>
          <form action={bonusXp} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={s.id} />
            <Field label={t("Amount")}><input className="input w-24" type="number" name="amount" defaultValue={20} min={-500} max={500} required /></Field>
            <Field label={t("Reason")} className="flex-1"><input className="input" name="note" placeholder={t("Great sportsmanship")} /></Field>
            <button className="btn">{t("Award")}</button>
          </form>
          <h3 className="label mt-5">{t("Recent XP")}</h3>
          <ul className="divide-y divide-ink/10 text-sm">
            {s.xpEvents.map((e) => (
              <li key={e.id} className="flex justify-between py-1.5">
                <span>{t(`xp:${e.reason}`)}{e.note ? ` — ${e.note}` : ""}{e.awardedBy ? <span className="muted"> · {t("by")} {e.awardedBy.name}</span> : null}</span>
                <span className={`tabular-nums ${e.amount < 0 ? "text-red-600" : "text-forest"}`}>{e.amount > 0 ? "+" : ""}{e.amount}</span>
              </li>
            ))}
          </ul>
        </div>

        {isAdmin && (
          <div id="groups" className="card scroll-mt-6">
            <h2 className="h2 mb-1">{t("Groups")}</h2>
            <p className="muted mb-3 text-sm">{t("The main group is used for fees and the student's ranking. Extra groups: the student also appears in their attendance, rankings and tournaments.")}</p>
            {sp.saved === "groups" && <p className="mb-3 rounded-control bg-mint px-3 py-2 text-sm text-forest">{t("Groups updated.")}</p>}
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-mint/60 p-3">
                <span><span className="pill pill-green mr-2">{t("Main")}</span><b>{s.group?.name ?? t("No group")}</b></span>
                <form action={changeGroups} className="flex flex-wrap gap-1">
                  <input type="hidden" name="id" value={s.id} /><input type="hidden" name="op" value="move" />
                  <select className="input w-auto py-1" name="groupId" defaultValue={s.groupId ?? ""}>
                    <option value="">{t("No group")}</option>
                    {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                  <button className="btn-secondary btn-sm">{t("Move")}</button>
                </form>
              </div>
              {s.extraGroups.map((x) => (
                <div key={x.groupId} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-ink/10 p-3">
                  <span><span className="pill mr-2">{t("Extra")}</span><b>{x.group.name}</b></span>
                  <span className="flex gap-1">
                    <form action={changeGroups}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="op" value="main" /><input type="hidden" name="groupId" value={x.groupId} /><button className="btn-secondary btn-sm">{t("Make main")}</button></form>
                    <form action={changeGroups}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="op" value="remove" /><input type="hidden" name="groupId" value={x.groupId} /><button className="btn-secondary btn-sm">✕ {t("Remove")}</button></form>
                  </span>
                </div>
              ))}
              {groups.some((g) => g.id !== s.groupId && !s.extraGroups.some((x) => x.groupId === g.id)) && (
                <form action={changeGroups} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={s.id} /><input type="hidden" name="op" value="add" />
                  <select className="input w-auto py-1" name="groupId" required defaultValue="">
                    <option value="" disabled>{t("Choose a group…")}</option>
                    {groups.filter((g) => g.id !== s.groupId && !s.extraGroups.some((x) => x.groupId === g.id)).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                  <button className="btn btn-sm">+ {t("Add to another group")}</button>
                </form>
              )}
            </div>
          </div>
        )}

        {isAdmin && (
          <div className="card">
            <h2 className="h2 mb-3">{t("Details")}</h2>
            <form key={`${s.firstName}|${s.lastName}|${s.groupId}|${s.status}|${s.birthDate?.toISOString()}|${s.notes}|${s.planId}|${s.school}`} action={updateStudent} className="grid-form">
              <input type="hidden" name="id" value={s.id} />
              <Field label={t("First name")}><input className="input" name="firstName" defaultValue={s.firstName} required /></Field>
              <Field label={t("Last name")}><input className="input" name="lastName" defaultValue={s.lastName} required /></Field>
              <Field label={t("Birth date")}><input className="input" type="date" name="birthDate" defaultValue={s.birthDate?.toISOString().slice(0, 10)} /></Field>
              <Field label={t("Main group")}><select className="input" name="groupId" defaultValue={s.groupId ?? ""}><option value="">—</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
              <Field label={t("Price plan")}>
                <select className="input" name="planId" defaultValue={s.planId ?? ""}>
                  <option value="">{t("Group monthly fee")}</option>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {money(p.priceCts, club.currency)} / {t(`interval:${p.interval}`)}</option>)}
                </select>
              </Field>
              <Field label={t("School")}><input className="input" name="school" list="school-options" maxLength={120} defaultValue={s.school ?? ""} /></Field>
              <datalist id="school-options">{schoolOptions.map((n) => <option key={n} value={n} />)}</datalist>
              <Field label={t("Status")}><select className="input" name="status" defaultValue={s.status}><option value="active">{t("Active")}</option><option value="inactive">{t("Inactive")}</option></select></Field>
              <Field label={t("Notes")} className="sm:col-span-2"><textarea className="input" name="notes" rows={2} defaultValue={s.notes ?? ""} /></Field>
              <div className="sm:col-span-2 flex justify-end"><button className="btn">{t("Save")}</button></div>
            </form>
          </div>
        )}

        <div className="card">
          <h2 className="h2 mb-3">{t("Family & logins")}</h2>
          <ul className="space-y-2 text-sm">
            {s.parents.map(({ parent: p }) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words">{p.firstName} {p.lastName}{p.email ? ` · ${p.email}` : ""} · {p.phone ? p.phone : <span className="pill bg-red-50 text-red-800">{t("phone missing")}</span>}</span>
                {p.user ? (
                  <span className="flex items-center gap-2"><span className="pill pill-green">{t("has login")}</span>{isAdmin && <ActionForm action={resetPw}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="userId" value={p.user.id} /><button className="text-xs text-ink-soft underline">{t("Reset password")}</button></ActionForm>}</span>
                ) : isAdmin && (
                  <ActionForm action={makeLogin}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="kind" value="parent" /><input type="hidden" name="parentId" value={p.id} /><button className="btn-secondary btn-sm">{t("Create parent login")}</button></ActionForm>
                )}
                {isAdmin && (
                  <details className="w-full" open={!p.phone}>
                    <summary className="cursor-pointer text-xs text-ink-soft underline">{t("Edit parent details")}</summary>
                    <form key={`${p.firstName}|${p.lastName}|${p.email}|${p.phone}`} action={updateParent} className="grid-form mt-2">
                      <input type="hidden" name="id" value={s.id} /><input type="hidden" name="parentId" value={p.id} />
                      <Field label={t("First name") + " *"}><input className="input" name="firstName" required maxLength={80} defaultValue={p.firstName} /></Field>
                      <Field label={t("Last name") + " *"}><input className="input" name="lastName" required maxLength={80} defaultValue={p.lastName} /></Field>
                      <Field label={t("Email (optional)")}><input className="input" name="email" type="email" defaultValue={p.email ?? ""} /></Field>
                      <Field label={t("Phone") + " *"}><input className="input" name="phone" type="tel" required pattern={PHONE_PATTERN} title={t("Phone number, at least 9 digits")} maxLength={40} defaultValue={p.phone ?? ""} /></Field>
                      <div className="sm:col-span-2 flex justify-end"><button className="btn-secondary">{t("Save")}</button></div>
                    </form>
                  </details>
                )}
              </li>
            ))}
            <li className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-2">
              <span>{t("Student login")}: {s.user ? loginName(s.user) : t("none")}</span>
              {s.user && isAdmin && <ActionForm action={resetPw}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="userId" value={s.user.id} /><button className="text-xs text-ink-soft underline">{t("Reset password")}</button></ActionForm>}
              {!s.user && isAdmin && (
                <ActionForm action={makeLogin} className="flex gap-1"><input type="hidden" name="id" value={s.id} /><input type="hidden" name="kind" value="student" /><input className="input py-1" name="email" type="email" placeholder={t("student email")} required /><button className="btn-secondary btn-sm">{t("Create")}</button></ActionForm>
              )}
            </li>
          </ul>
          {isAdmin && (
            <details className="mt-4"><summary className="cursor-pointer text-sm text-brand">{t("Add parent")}</summary>
              <form action={addParent} className="grid-form mt-3">
                <input type="hidden" name="id" value={s.id} />
                <input className="input" name="firstName" placeholder={t("First name")} required />
                <input className="input" name="lastName" placeholder={t("Last name")} required />
                <input className="input" name="email" type="email" placeholder={t("Email (optional)")} />
                <input className="input" name="phone" type="tel" placeholder={t("Phone")} required pattern={PHONE_PATTERN} title={t("Phone number, at least 9 digits")} maxLength={40} />
                <button className="btn-secondary">{t("Add")}</button>
              </form>
            </details>
          )}
          {isAdmin && s.feeInvoices.length > 0 && (
            <>
              <h3 className="label mt-5">{t("Tuition")}</h3>
              <ul className="text-sm">{s.feeInvoices.map((f) => <li key={f.id} className="flex justify-between py-0.5"><span>{f.period} · {money(f.amountCts, club.currency)}</span><Pill v={f.paidAt ? "paid" : f.dueDate < new Date() ? "overdue" : "unpaid"} /></li>)}</ul>
              <Link className="text-sm text-brand" href="/admin/payments">{t("All payments →")}</Link>
            </>
          )}
        </div>
      </div>
      {isAdmin && (
        <div className="card mt-6 border border-red-200">
          <h2 className="h2 mb-1 text-red-900">{t("Delete student")}</h2>
          <p className="muted mb-3 text-sm">{t("If the student just stopped attending, set the status to inactive instead — that keeps their history.")}</p>
          <ConfirmDelete action={deleteStudent} id={s.id} name={`${s.firstName} ${s.lastName}`} labels={{
            open: t("Delete student…"), title: t("Delete {name} permanently? This cannot be undone.", { name: `${s.firstName} ${s.lastName}` }),
            typeToConfirm: t("To confirm, type the student's full name:"), confirm: t("Delete permanently"), cancel: t("Cancel"),
          }} warnings={[
            t("{n} attendance records will be deleted.", { n: s._count.attendance }),
            t("{n} tuition payments (paid and unpaid) will be deleted.", { n: s._count.feeInvoices }),
            t("All XP, badges and {n} tournament entries will be deleted.", { n: s._count.entries }),
            ...(s.user ? [t("The student's login will be deleted.")] : []),
            t("Parent accounts are kept."),
          ]} />
        </div>
      )}
    </div>
  );
}
