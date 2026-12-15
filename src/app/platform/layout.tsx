import Link from "@/components/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getContext, homeFor } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Breadcrumbs, CrumbProvider } from "@/components/breadcrumbs";
import { exitSupport } from "@/lib/account-actions";
import { PlatformTabs } from "./tabs";

export const metadata = { title: "Owner console" };

/** The platform owner's console: every customer gym, plans, sign-ups. Only for the platform team. */
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: ok } = await supabase.rpc("is_platform_admin");
  if (ok !== true) {
    const ctx = await getContext();
    redirect(ctx ? homeFor(ctx.role) : "/login");
  }
  const supportGym = (await cookies()).get("support_gym")?.value;
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return (
    <div className="min-h-dvh">
      <header className="bg-[#111114] text-white pt-safe">
        <div className="max-w-[1300px] mx-auto px-4 lg:px-8 h-14 flex items-center gap-4">
          <span className="font-bold">Owner console</span>
          <span className="text-xs text-white/50 hidden sm:inline">Your gym software business</span>
          <Link href="/admin" className="ml-auto inline-flex min-h-11 items-center text-sm text-white/70 hover:text-white" data-testid="back-to-gym">Back to my gym</Link>
        </div>
        <PlatformTabs />
      </header>
      <main className="max-w-[1300px] mx-auto px-4 lg:px-8 py-6">
        <CrumbProvider>
          {supportGym && (
            <form action={exitSupport} className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-amber-100 text-amber-900 px-4 py-2.5 text-sm">
              <span className="flex-1">You still have a support view open.</span>
              <button className="rounded-lg bg-amber-900 px-3 h-8 text-xs font-semibold text-white">Close it</button>
            </form>
          )}
          {aal?.nextLevel !== "aal2" && (
            <Link href="/account/security" data-testid="two-step-nudge" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-950 px-4 py-2.5 text-sm">
              <span className="flex-1">You can see every customer gym from here. Turn on two-step sign-in so a stolen password isn&apos;t enough to get in.</span>
              <span className="font-semibold underline underline-offset-2">Turn it on</span>
            </Link>
          )}
          <Breadcrumbs className="mb-3" />
          {children}
        </CrumbProvider>
      </main>
    </div>
  );
}
