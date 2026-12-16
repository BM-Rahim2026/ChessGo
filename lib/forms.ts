"use server";
import { validEmail, validPhone } from "./format";
import { redirect } from "next/navigation";
import { db } from "./db";
import { sendEmail, appUrl } from "./email";
import { mailMember } from "./mail";

function s(fd: FormData, k: string, max = 200) {
  return String(fd.get(k) ?? "").trim().slice(0, max);
}

/** Public form handler for trial-lesson requests and registrations. */
export async function submitPublicForm(fd: FormData) {
  const slug = s(fd, "slug");
  const kind = s(fd, "kind") === "registration" ? "registration" : "trial";
  const rawBack = s(fd, "back");
  const back = /^\/(c|embed)\/[a-z0-9-]+(\/[a-z]+)?$/.test(rawBack) ? rawBack : `/c/${slug}`;
  const q = (k: string) => `${back}?${k}=1${back.startsWith("/embed/") && ["pl", "en"].includes(s(fd, "lang")) ? `&lang=${s(fd, "lang")}` : ""}`;
  const club = await db.club.findUnique({ where: { slug } });
  if (!club) redirect("/");
  if (s(fd, "website")) redirect(q("sent")); // honeypot: silently drop bots

  const email = s(fd, "parentEmail").toLowerCase();
  const phone = s(fd, "parentPhone", 40);
  const required = [s(fd, "childFirst"), s(fd, "childLast"), s(fd, "parentFirst"), s(fd, "parentLast")];
  // Email is optional (if given it must be valid); the phone number is required.
  if (required.some((v) => !v) || (email && !validEmail(email)) || !validPhone(phone) || fd.get("consent") !== "on") {
    redirect(q("error"));
  }
  const recent = await db.formSubmission.count({ where: { clubId: club.id, ...(email ? { parentEmail: email } : { parentPhone: phone }), createdAt: { gte: new Date(Date.now() - 3600_000) } } });
  if (recent >= 5) redirect(q("sent"));

  const groupId = s(fd, "groupId");
  const group = groupId ? await db.group.findFirst({ where: { id: groupId, clubId: club.id } }) : null;
  const birth = s(fd, "childBirth");
  // Sign-up through a school's link from the CRM (counted on the school's card).
  const schoolId = s(fd, "schoolLeadId", 40);
  const school = schoolId ? await db.schoolLead.findFirst({ where: { id: schoolId, clubId: club.id }, select: { id: true } }) : null;
  await db.formSubmission.create({
    data: {
      clubId: club.id, kind,
      childFirst: s(fd, "childFirst", 80), childLast: s(fd, "childLast", 80),
      childBirth: /^\d{4}-\d{2}-\d{2}$/.test(birth) ? new Date(birth) : null,
      parentFirst: s(fd, "parentFirst", 80), parentLast: s(fd, "parentLast", 80), parentEmail: email || null, parentPhone: phone || null,
      groupId: group?.id ?? null, preferredDate: s(fd, "preferredDate", 40) || null, message: s(fd, "message", 2000) || null, consent: true, schoolLeadId: school?.id ?? null,
    },
  });
  if (club.email) {
    // Club notifications are sent in Polish (the product's default language).
    await sendEmail(club.email, `${kind === "trial" ? "Nowe zgłoszenie na zajęcia próbne" : "Nowy zapis"}: ${s(fd, "childFirst")} ${s(fd, "childLast")}`,
      `${s(fd, "parentFirst")} ${s(fd, "parentLast")} (${[phone, email].filter(Boolean).join(", ")})\n` +
      `${group ? "Grupa: " + group.name + "\n" : ""}${s(fd, "message") ? "\n" + s(fd, "message", 2000) + "\n" : ""}\nOtwórz zgłoszenia: ${appUrl()}/admin/inbox\n`, email || null);
  }
  if (email) {
    // Confirmation for the family (Polish, with a short English line).
    const en = s(fd, "lang") === "en";
    const what = kind === "trial" ? (en ? "trial lesson request" : "zgłoszenie na zajęcia próbne") : en ? "registration" : "zgłoszenie zapisu";
    const child = `${s(fd, "childFirst")} ${s(fd, "childLast")}`;
    await mailMember({
      clubId: club.id, clubName: club.name, to: email,
      subject: en ? `${club.name}: we received your ${what}` : `${club.name}: otrzymaliśmy Twoje ${what}`,
      text: en
        ? `Hello ${s(fd, "parentFirst")},\n\nThank you! We received your ${what} for ${child}${group ? ` (group: ${group.name})` : ""}.\nWe will contact you soon. Once the club confirms the registration, you'll get an email with a link to create your parent portal account.\nYou can reply to this email with any questions.\n\n${club.name}\n`
        : `Dzień dobry ${s(fd, "parentFirst")},\n\ndziękujemy! Otrzymaliśmy ${what} dla: ${child}${group ? ` (grupa: ${group.name})` : ""}.\nWkrótce się z Państwem skontaktujemy. Po potwierdzeniu zapisu przez klub wyślemy e-mail z linkiem do założenia konta w portalu rodzica.\nW razie pytań wystarczy odpowiedzieć na tę wiadomość.\n\nPozdrawiamy,\n${club.name}\n`,
    }).catch(() => {}); // never block the sign-up on email
  }
  redirect(q("sent"));
}
