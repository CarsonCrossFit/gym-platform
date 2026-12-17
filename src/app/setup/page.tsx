import { redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/server";
import { SetupForm } from "./setup-form";

export const metadata = { title: "Set up your gym" };
// Checks the database on every visit (never baked in at build time).
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const { count } = await supabaseAdmin().from("gyms").select("id", { count: "exact", head: true });
  if (count) redirect("/login");
  return (
    <div className="min-h-dvh grid place-items-center p-6 bg-[radial-gradient(ellipse_at_top,_var(--color-zinc-200),_transparent_60%)]">
      <div className="w-full max-w-lg">
        <p className="text-sm font-semibold text-brand-strong mb-2">Step 1 of 1</p>
        <h1 className="text-3xl font-black tracking-tight">Set up your gym</h1>
        <p className="text-muted mt-2 mb-8">This creates your gym and your Owner account. You can change everything later in Settings.</p>
        <SetupForm />
      </div>
    </div>
  );
}
