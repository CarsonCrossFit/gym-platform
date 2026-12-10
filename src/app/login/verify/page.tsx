import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getPublicBrand } from "@/lib/brand";
import { ThemeStyle, Logo } from "@/components/theme";
import { supabaseServer } from "@/lib/supabase/server";
import { VerifyForm } from "./verify-form";

export const metadata = { title: "Enter your code" };

/** Second step of sign-in for people who turned on two-step sign-in: the 6-digit code from their phone app. */
export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const hostSlug = (await headers()).get("x-gym-slug") ?? undefined;
  const [brand, sp, supabase] = await Promise.all([getPublicBrand(hostSlug), searchParams, supabaseServer()]);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const next = sp.next?.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/";
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel === "aal2" || aal?.nextLevel !== "aal2") redirect(next);
  const name = brand?.name ?? "Your gym";
  return (
    <div className="min-h-dvh flex items-center justify-center p-6 pt-safe">
      <ThemeStyle accent={brand?.brand?.accent_color} />
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-3 mb-8">
          <Logo name={name} logo={brand?.brand?.logo_url} size={40} />
          <span className="text-lg font-bold">{name}</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight">Enter your code</h1>
        <p className="text-muted mt-1 mb-6">Open your authenticator app and type the 6-digit code for {name}.</p>
        <VerifyForm next={next} />
      </div>
    </div>
  );
}
