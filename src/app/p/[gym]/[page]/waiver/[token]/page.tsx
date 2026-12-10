import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { supabaseAdmin } from "@/lib/supabase/server";
import { JoinShell } from "@/app/join/shell";
import { ageFrom } from "@/lib/utils";
import { SignForm } from "@/app/sign/[personId]/sign-form";
import { landingData } from "../../data";
import { signGuestWaiver } from "./actions";

export const metadata = { title: "Sign waiver" };

type G = { gym_id: string; person_id: string; first_name: string; last_name: string; birthday: string | null; event: string; signed: boolean };

export default async function GuestWaiver({ params }: { params: Promise<{ gym: string; page: string; token: string }> }) {
  const { gym, page, token } = await params;
  const d = await landingData(gym, page);
  if (!d || !/^[0-9a-f]{32}$/i.test(token)) notFound();
  const admin = supabaseAdmin();
  const { data } = await admin.rpc("guest_for_token", { p_token: token });
  const g = data as G | null;
  if (!g || g.gym_id !== d.gym.id) notFound();
  const { data: tmpl } = await admin.from("waiver_templates").select("id, version, title, body").eq("gym_id", d.gym.id).eq("is_current", true).maybeSingle();
  if (!tmpl) notFound();
  const age = ageFrom(g.birthday);
  const minor = age !== null && age < 18;
  return (
    <JoinShell name={d.name} brand={d.brand}>
      {g.signed ? (
        <div className="text-center py-8">
          <CheckCircle2 size={56} className="mx-auto text-brand-strong" />
          <h1 className="text-2xl font-bold tracking-tight mt-4">You&apos;re all set, {g.first_name}!</h1>
          <p className="text-muted mt-2">Your waiver is signed. See you at {g.event}.</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-brand-strong font-semibold">{g.event}</p>
          <h1 className="text-2xl font-bold tracking-tight">{tmpl.title}</h1>
          <p className="text-muted mt-1">For <span className="font-semibold text-ink">{g.first_name} {g.last_name}</span>{minor ? ` (age ${age}). A parent or guardian signs on their behalf.` : ""}</p>
          <div className="mt-5 rounded-2xl border border-line bg-surface p-5 max-h-[45dvh] overflow-y-auto text-base leading-relaxed space-y-3">
            {tmpl.body.split(/\n\s*\n/).map((para: string, i: number) => <p key={i}>{para}</p>)}
          </div>
          <SignForm personId={g.person_id} templateId={tmpl.id} minor={minor} defaultName={minor ? "" : `${g.first_name} ${g.last_name}`}
            guardianDefault={minor} back={`/p/${gym}/${page}/waiver/${token}`} submit={signGuestWaiver.bind(null, token)} guest />
        </>
      )}
    </JoinShell>
  );
}
