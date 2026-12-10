import { headers } from "next/headers";
import { getPublicBrand } from "@/lib/brand";
import { ThemeStyle, Logo } from "@/components/theme";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const hostSlug = (await headers()).get("x-gym-slug") ?? undefined;
  const [brand, sp] = await Promise.all([getPublicBrand(hostSlug), searchParams]);
  const name = brand?.name ?? "Your gym";
  return (
    <div className="min-h-dvh grid lg:grid-cols-2">
      <ThemeStyle accent={brand?.brand?.accent_color} />
      <div className="hidden lg:flex flex-col justify-between bg-ink text-white p-12 relative overflow-hidden">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand opacity-30 blur-3xl" />
        <div className="absolute -left-10 bottom-0 h-72 w-72 rounded-full bg-brand opacity-20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <Logo name={name} logo={brand?.brand?.logo_url} size={40} />
          <span className="text-lg font-bold">{name}</span>
        </div>
        <div className="relative">
          <p className="text-4xl font-black leading-tight tracking-tight">Run your gym.<br />Not your software.</p>
          <p className="mt-4 text-white/70 max-w-md">Members, classes, billing, leads and retention in one place, built for coaches and members on their phones.</p>
        </div>
        <p className="relative text-white/50 text-sm">{brand?.brand?.tagline ?? ""}</p>
      </div>
      <div className="flex items-center justify-center p-6 pt-safe">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <Logo name={name} logo={brand?.brand?.logo_url} size={40} />
            <span className="text-lg font-bold">{name}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Welcome back</h1>
          <p className="text-muted mt-1 mb-6">Sign in to {name}.</p>
          <LoginForm next={sp.next} error={sp.error} />
        </div>
      </div>
    </div>
  );
}
