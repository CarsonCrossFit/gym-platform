import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/context";
import { myFamily } from "@/lib/member";
import { coveredPrograms, PROGRAM_BLURB } from "@/lib/program-access";
import { Card, Badge, ButtonLink } from "@/components/ui";
import { AskAbout } from "./ask";
import { SetCrumb } from "@/components/breadcrumbs";
import { ChevronLeft } from "lucide-react";

export const metadata = { title: "Program" };

/** One program, from the Home "Add to your training" row: what it is, whether it's in their membership, and one tap to ask about it. */
export default async function ProgramPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const ctx = await requireContext();
  const p = ctx.settings.programs.find((x) => x.key === key && (x.enabled || x.coming_soon));
  if (!p) notFound();
  const { me } = await myFamily(ctx);
  const covered = await coveredPrograms(ctx.gymId, me?.id ?? null, ctx.settings.programs);
  const has = !p.coming_soon && !!covered?.has(p.key);
  const soon = !!p.coming_soon;
  return (
    <div className="space-y-4">
      <SetCrumb id={p.key} label={p.name} />
      <Link href="/app" className="inline-flex items-center gap-1 text-sm text-muted -mb-2"><ChevronLeft size={16} />Home</Link>
      <div className="flex items-center gap-2"><h1 className="text-2xl font-bold tracking-tight">{p.name}</h1>{soon ? <Badge tone="violet">Coming soon</Badge> : has ? <Badge tone="green">In your membership</Badge> : null}</div>
      <Card className="p-5 space-y-4" data-testid="program-page" data-state={soon ? "soon" : has ? "has" : "add"}>
        <p>{p.blurb || PROGRAM_BLURB[p.key] || `${p.name} at ${ctx.gymName}.`}</p>
        {has ? (
          <ButtonLink href={`/app/schedule?program=${p.key}`} size="lg" className="w-full">See {p.name} classes</ButtonLink>
        ) : (
          <>
            <p className="text-sm text-muted">{soon ? `We're getting ${p.name} ready. Want a heads-up when it starts?` : `${p.name} isn't part of your membership right now. Ask us about adding it and we'll reply in Messages.`}</p>
            <AskAbout message={soon ? `Hi! Please let me know when ${p.name} launches. I'm interested.` : `Hi! I'm interested in adding ${p.name} to my membership. What are the options?`} label={soon ? "Tell me when it starts" : `Ask about adding ${p.name}`} />
            {!soon && <Link href={`/app/schedule?program=${p.key}&all=1`} className="block text-center text-sm font-medium text-muted underline underline-offset-2">See when {p.name} classes run</Link>}
          </>
        )}
      </Card>
    </div>
  );
}
