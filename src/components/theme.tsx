import { readableOn } from "@/lib/utils";

/** Injects the gym's brand color so every component picks it up. */
export function ThemeStyle({ accent }: { accent?: string | null }) {
  const c = /^#[0-9a-f]{3,8}$/i.test(accent ?? "") ? accent! : "#e4572e";
  return <style>{`:root{--brand:${c};--brand-fg:${readableOn(c)}}`}</style>;
}

export function Logo({ name, logo, size = 32 }: { name: string; logo?: string | null; size?: number }) {
  if (logo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logo} alt={name} style={{ height: size, width: "auto" }} className="object-contain" />;
  }
  const ini = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <span className="grid place-items-center rounded-lg bg-brand text-brand-fg font-black tracking-tight" style={{ height: size, width: size, fontSize: size * 0.4 }}>
      {ini}
    </span>
  );
}
