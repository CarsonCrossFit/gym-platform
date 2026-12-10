import { notFound, redirect } from "next/navigation";
import { getContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { ThemeStyle, Logo } from "@/components/theme";
import { ageFrom } from "@/lib/utils";
import { SignForm } from "./sign-form";
export const metadata = { title: "Sign waiver" };

export default async function SignPage({ params, searchParams }: { params: Promise<{ personId: string }>; searchParams: Promise<{ back?: string }> }) {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  const [{ personId }, sp] = await Promise.all([params, searchParams]);
  const supabase = await supabaseServer();
  const { data: person } = await supabase.from("people").select("id, first_name, last_name, birthday, household_id").eq("id", personId).single();
  if (!person) notFound();
  const { data: tmpl } = await supabase.from("waiver_templates").select("id, version, title, body").eq("gym_id", ctx.gymId).eq("is_current", true).single();
  if (!tmpl) notFound();
  let me: { first_name: string; last_name: string } | null = null;
  if (ctx.personId) ({ data: me } = await supabase.from("people").select("first_name, last_name").eq("id", ctx.personId).single());
  const age = ageFrom(person.birthday);
  const minor = age !== null && age < 18;
  const isStaff = ctx.role !== "member";
  const signingForSelf = !isStaff && ctx.personId === person.id;
  const safeBack = sp.back && sp.back.startsWith("/") && !sp.back.startsWith("//") && !sp.back.startsWith("/\\") ? sp.back : undefined;
  const back = safeBack ?? (isStaff ? `/admin/people/${person.id}?tab=waivers` : "/app/account");
  return (
    <div className="min-h-dvh bg-bg">
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <header className="sticky top-0 z-10 bg-surface/90 backdrop-blur border-b border-line pt-safe">
        <div className="max-w-2xl mx-auto flex items-center gap-3 px-4 h-14">
          <Logo name={ctx.gymName} logo={ctx.settings.brand.logo_url} size={28} />
          <span className="font-semibold truncate">{ctx.gymName}</span>
          <a href={back} className="ml-auto text-sm text-muted">Cancel</a>
        </div>
      </header>
      <main className="max-w-2xl mx-auto px-4 py-6 pb-safe">
        <p className="text-sm text-brand-strong font-semibold">Version {tmpl.version}</p>
        <h1 className="text-2xl font-bold tracking-tight">{tmpl.title}</h1>
        <p className="text-muted mt-1">For <span className="font-semibold text-ink">{person.first_name} {person.last_name}</span>{minor ? ` (age ${age}). A parent or guardian signs on their behalf.` : ""}</p>
        <div className="mt-5 rounded-2xl border border-line bg-surface p-5 max-h-[45dvh] overflow-y-auto text-base leading-relaxed space-y-3">
          {tmpl.body.split(/\n\s*\n/).map((para: string, i: number) => <p key={i}>{para}</p>)}
        </div>
        <SignForm
          personId={person.id}
          templateId={tmpl.id}
          minor={minor}
          defaultName={signingForSelf ? `${person.first_name} ${person.last_name}` : !isStaff && me ? `${me.first_name} ${me.last_name}` : minor ? "" : `${person.first_name} ${person.last_name}`}
          guardianDefault={minor || (!isStaff && !signingForSelf)}
          back={back}
        />
      </main>
    </div>
  );
}
