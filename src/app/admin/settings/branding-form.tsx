"use client";
import { useActionState, useState } from "react";
import { Card, CardHeader, Field, Input, Select } from "@/components/ui";
import { SubmitButton, Result, FormActions } from "@/components/form-bits";
import { Logo } from "@/components/theme";
import { saveBranding } from "./actions";
import { readableOn } from "@/lib/utils";
import type { Brand, Contact } from "@/lib/types";
import { iconUrl } from "@/lib/app-icon";
import { IconMaker } from "@/components/icon-maker";

const SWATCHES = ["#E4572E", "#D7263D", "#F2A541", "#2BB673", "#1F7AE0", "#6C4CF1", "#111111", "#0E9AA7"];

export function BrandingForm({ gymId, brand, contact }: { gymId: string; brand: Brand; contact: Contact }) {
  const [state, action] = useActionState(saveBranding, null);
  const [color, setColor] = useState(brand.accent_color ?? "#E4572E");
  const [name, setName] = useState(brand.name ?? "");
  const [logo, setLogo] = useState<string | null>(brand.logo_url ?? null);
  const [icon, setIcon] = useState<string | null>(null);
  const [short, setShort] = useState(brand.short_name ?? "");
  const [making, setMaking] = useState(!!brand.icon_made);
  return (
    <form action={action} className="space-y-6">
      <Card>
        <CardHeader title="Brand" subtitle="Changing these updates the admin, coach app, member app and sign-in page." />
        <div className="grid xl:grid-cols-[1fr_280px] gap-6 px-5 pb-5">
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Gym name"><Input name="name" value={name} onChange={(e) => setName(e.target.value)} required /></Field>
              <Field label="Short name" hint="Shown under the app icon on phones"><Input name="short_name" value={short} onChange={(e) => setShort(e.target.value)} maxLength={14} /></Field>
            </div>
            <Field label="Tagline"><Input name="tagline" defaultValue={brand.tagline ?? ""} /></Field>
            <Field label="Brand color">
              <div className="flex flex-wrap items-center gap-2">
                {SWATCHES.map((s) => (
                  <button type="button" key={s} onClick={() => setColor(s)} aria-label={`Use ${s}`} className={`h-9 w-9 rounded-full border-2 ${color.toLowerCase() === s.toLowerCase() ? "border-ink scale-110" : "border-white "}`} style={{ background: s }} />
                ))}
                <label className="inline-flex items-center gap-2 text-sm text-muted ml-1">
                  <input type="color" name="accent_color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 rounded border border-line bg-transparent" /> Custom
                </label>
              </div>
            </Field>
            <Field label="Logo" hint="PNG, SVG, JPG or WebP under 600 KB. A square or wide logo on a transparent background looks best.">
              <input type="file" name="logo" aria-label="Logo file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="block w-full min-w-0 max-w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-ink file:px-3 file:py-2 file:text-white file:font-semibold" onChange={(e) => { const f = e.target.files?.[0]; if (f) setLogo(URL.createObjectURL(f)); }} />
              {brand.logo_url && <label className="mt-2 flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="remove_logo" onChange={(e) => setLogo(e.target.checked ? null : brand.logo_url ?? null)} /> Remove current logo</label>}
            </Field>
            <Field label="Phone app icon" hint="Members who already added the app to their home screen remove it and add it again to see a new icon.">
              {logo && !icon && (
                <div className="mb-4">
                  <input type="hidden" name="icon_maker_shown" value="1" />
                  <IconMaker key={logo} logo={logo} label={short || name || "Gym"} initialZoom={brand.icon_zoom} initialBg={brand.icon_bg ?? undefined} initialMade={!!brand.icon_made} onChange={setMaking} />
                </div>
              )}
              {!making && <p className="mb-2 text-sm text-muted">Or upload your own square PNG or JPG (at least 512 x 512, filling the whole square).</p>}
              <div className={`flex items-start gap-3 ${making ? "hidden" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={icon ?? iconUrl(gymId, brand, 180)} alt="Your app icon" data-testid="app-icon-preview" className="h-16 w-16 shrink-0 rounded-[22%] border border-line object-cover" />
                <div className="min-w-0 flex-1">
                  <input type="file" name="icon" aria-label="App icon file" accept="image/png,image/jpeg" className="block w-full min-w-0 max-w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-ink file:px-3 file:py-2 file:text-white file:font-semibold" onChange={(e) => { const f = e.target.files?.[0]; if (f) setIcon(URL.createObjectURL(f)); }} />
                  {brand.icon_url && !brand.icon_made && <label className="mt-2 flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="remove_icon" /> Remove the app icon (use the logo)</label>}
                </div>
              </div>
            </Field>
          </div>
          <div>
            <p className="text-sm font-medium mb-2">Preview</p>
            <div className="rounded-2xl border border-line overflow-hidden">
              <div className="bg-[#111114] p-4 flex items-center gap-3"><Logo name={name || "Gym"} logo={logo} size={34} /><span className="text-white font-bold truncate">{name || "Your gym"}</span></div>
              <div className="p-4 space-y-3 bg-bg">
                <div className="h-10 rounded-xl grid place-items-center text-sm font-semibold" style={{ background: color, color: readableOn(color) }}>Book a class</div>
                <div className="h-2 rounded-full bg-zinc-200 overflow-hidden"><div className="h-full w-2/3" style={{ background: color }} /></div>
              </div>
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Contact and location" />
        <div className="grid sm:grid-cols-2 gap-4 px-5 pb-5">
          <Field label="Website"><Input name="website" defaultValue={contact.website ?? ""} placeholder="https://" /></Field>
          <Field label="Public phone"><Input name="phone" type="tel" autoComplete="tel" inputMode="tel" defaultValue={contact.phone ?? ""} /></Field>
          <Field label="Public email"><Input name="email" type="email" defaultValue={contact.email ?? ""} /></Field>
          <Field label="Time zone">
            <Select name="timezone" defaultValue={contact.timezone ?? "America/Los_Angeles"}>
              {["America/Los_Angeles", "America/Denver", "America/Phoenix", "America/Chicago", "America/New_York", "Pacific/Honolulu", "America/Anchorage"].map((t) => <option key={t}>{t}</option>)}
            </Select>
          </Field>
          <Field label="Street address" className="sm:col-span-2"><Input name="address" defaultValue={contact.address ?? ""} /></Field>
          <Field label="City"><Input name="city" defaultValue={contact.city ?? ""} /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="State"><Input name="state" defaultValue={contact.state ?? ""} /></Field>
            <Field label="ZIP"><Input name="postal_code" defaultValue={contact.postal_code ?? ""} /></Field>
          </div>
          <Field label="Lift Check app link" hint="Members and coaches get a button to it"><Input name="lift_check_url" defaultValue={contact.lift_check_url ?? ""} placeholder="https://" /></Field>
          <Field label="Google review link" hint="Used by the review-request automation later"><Input name="google_review_url" defaultValue={contact.google_review_url ?? ""} placeholder="https://g.page/r/..." /></Field>
        </div>
      </Card>
      <FormActions state={state}><SubmitButton>Save settings</SubmitButton></FormActions>
    </form>
  );
}
