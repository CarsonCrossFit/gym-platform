import { ThemeStyle, Logo } from "@/components/theme";
import type { Brand } from "@/lib/types";

export function JoinShell({ name, brand, step, children }: { name: string; brand: Brand; step?: { n: number; of: number; label: string }; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg">
      <ThemeStyle accent={brand.accent_color} />
      <header className="bg-surface border-b border-line pt-safe">
        <div className="max-w-xl mx-auto flex items-center gap-3 px-4 h-14">
          <Logo name={name} logo={brand.logo_url} size={30} />
          <span className="font-semibold truncate">{name}</span>
          {step && <span className="ml-auto text-xs text-muted">Step {step.n} of {step.of} · {step.label}</span>}
        </div>
        {step && <div className="h-1 bg-zinc-100"><div className="h-1 bg-brand transition-all" style={{ width: `${(step.n / step.of) * 100}%` }} /></div>}
      </header>
      <main className="max-w-xl mx-auto px-4 py-6 pb-safe">{children}</main>
    </div>
  );
}
