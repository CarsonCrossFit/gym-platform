import Link from "@/components/link";
import { requireContext, homeFor, DESK } from "@/lib/context";
import { ThemeStyle } from "@/components/theme";
import { ChevronLeft, ShieldCheck } from "lucide-react";
import { TwoStep, RequireToggle } from "./two-step";

export const metadata = { title: "Two-step sign-in" };

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ required?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const required = ctx.settings.rules.require_two_step === true && DESK.includes(ctx.role);
  const home = ctx.platformAdmin && !ctx.gyms.length ? "/platform" : homeFor(ctx.role);
  return (
    <div className="min-h-dvh bg-bg">
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <div className="mx-auto max-w-xl px-4 pt-safe pb-10">
        <Link href={home} className="mt-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-muted"><ChevronLeft size={16} />Back to {ctx.gymName}</Link>
        <h1 className="mt-2 flex items-center gap-2 text-2xl font-semibold tracking-tight"><ShieldCheck className="text-brand-strong" aria-hidden />Two-step sign-in</h1>
        <p className="mt-1 text-muted">After your password, you type a 6-digit code from an app on your phone. Someone who gets your password still can&apos;t get in.</p>
        {sp.required && required && (
          <p role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{ctx.gymName} asks owners, managers and front desk to use two-step sign-in. Set it up below to carry on. It takes about a minute.</p>
        )}
        <div className="mt-5"><TwoStep home={home} required={required} /></div>
        {ctx.role === "owner" && !ctx.support && <div className="mt-5"><RequireToggle on={ctx.settings.rules.require_two_step === true} /></div>}
      </div>
    </div>
  );
}
