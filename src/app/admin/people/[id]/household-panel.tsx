"use client";
import Link from "@/components/link";
import { useActionState, useState, useTransition, useEffect, useRef } from "react";
import { Card, Button, Input, Field, Select, Badge, Avatar, Empty } from "@/components/ui";
import { addToHousehold, createHousehold, removeFromHousehold, setPayer, renameHousehold } from "../actions";
import { ageFrom } from "@/lib/utils";
import { Home, Loader2, CreditCard, X } from "lucide-react";
import type { Person } from "@/lib/types";

type HH = { id: string; name: string; payer_person_id: string | null; people: { id: string; first_name: string; last_name: string; birthday: string | null; household_role: string; status: string; photo_url: string | null; email: string | null }[] };

export function HouseholdPanel({ person, household }: { person: Person; household: HH | null }) {
  const [pending, start] = useTransition();
  if (!household) {
    return (
      <Card>
        <Empty
          icon={<Home size={20} />}
          title="Not part of a family yet"
          body="Create a household to link parents and kids. One person pays for everyone, and parents can sign waivers and book for their kids."
          action={<Button disabled={pending} onClick={() => start(() => createHousehold(person.id))}>{pending && <Loader2 size={16} className="animate-spin" />}Create a household</Button>}
        />
      </Card>
    );
  }
  return (
    <div className="grid lg:grid-cols-3 gap-5">
      <Card className="lg:col-span-2">
        <form action={(fd) => start(() => renameHousehold(household.id, person.id, fd))} className="flex items-center gap-2 px-5 pt-4 pb-3">
          <Home size={18} className="text-muted" />
          <input name="name" defaultValue={household.name} className="font-semibold bg-transparent rounded-lg px-1 -mx-1 hover:bg-bg focus:bg-bg focus:outline-none flex-1" aria-label="Household name" onBlur={(e) => e.currentTarget.form?.requestSubmit()} />
        </form>
        <ul className="divide-y divide-line">
          {household.people.map((m) => {
            const age = ageFrom(m.birthday);
            const payer = household.payer_person_id === m.id;
            return (
              <li key={m.id} className="px-5 py-3 flex items-center gap-3">
                <Avatar name={`${m.first_name} ${m.last_name}`} src={m.photo_url} />
                <div className="flex-1 min-w-0">
                  <Link href={`/admin/people/${m.id}?tab=household`} className="font-medium hover:text-brand-strong">{m.first_name} {m.last_name}</Link>
                  <p className="text-xs text-muted">{m.household_role === "child" ? "Child" : "Adult"}{age !== null ? ` · ${age}` : ""}{m.id === person.id ? " · this profile" : ""}</p>
                </div>
                {payer ? <Badge tone="brand"><CreditCard size={12} />Pays</Badge> : m.household_role === "adult" && (
                  <button className="text-xs font-medium text-muted hover:text-ink" onClick={() => start(() => setPayer(household.id, m.id, person.id))}>Make payer</button>
                )}
                <button aria-label={`Remove ${m.first_name}`} title="Remove from household" className="p-2 text-muted hover:text-red-600" onClick={() => start(() => removeFromHousehold(m.id, person.id))}><X size={16} /></button>
              </li>
            );
          })}
        </ul>
        {pending && <p className="px-5 pb-3 text-xs text-muted">Saving…</p>}
      </Card>
      <AddMember householdId={household.id} personId={person.id} lastName={person.last_name} />
    </div>
  );
}

function AddMember({ householdId, personId, lastName }: { householdId: string; personId: string; lastName: string }) {
  const [state, action, pending] = useActionState(addToHousehold.bind(null, householdId, personId), null);
  const ref = useRef<HTMLFormElement>(null);
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [hits, setHits] = useState<{ id: string; first_name: string; last_name: string }[]>([]);
  const [pick, setPick] = useState<string>("");
  useEffect(() => { if (state?.ok) { ref.current?.reset(); setPick(""); setHits([]); } }, [state]);
  return (
    <Card className="p-5 h-fit">
      <p className="font-semibold mb-3">Add to this family</p>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1 text-sm font-medium mb-4">
        {(["new", "existing"] as const).map((m) => (
          <button type="button" key={m} onClick={() => setMode(m)} className={`h-8 rounded-lg ${mode === m ? "bg-white " : "text-muted"}`}>{m === "new" ? "New person" : "Existing person"}</button>
        ))}
      </div>
      <form ref={ref} action={action} className="space-y-3">
        {mode === "new" ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Field label="First name"><Input name="first_name" required /></Field>
              <Field label="Last name"><Input name="last_name" defaultValue={lastName} /></Field>
            </div>
            <Field label="Birthday"><Input type="date" name="birthday" /></Field>
            <Field label="Role">
              <Select name="household_role" defaultValue="child">
                <option value="child">Child</option>
                <option value="adult">Adult (parent, guardian, spouse)</option>
              </Select>
            </Field>
          </>
        ) : (
          <>
            <Field label="Search">
              <Input
                placeholder="Name"
                onChange={async (e) => {
                  const v = e.target.value.replace(/[%,()]/g, " ");
                  if (v.length < 2) return setHits([]);
                  const { supabaseBrowser } = await import("@/lib/supabase/client");
                  const { data } = await supabaseBrowser().from("people").select("id, first_name, last_name").is("household_id", null).is("archived_at", null).or(`first_name.ilike.%${v}%,last_name.ilike.%${v}%`).limit(5);
                  setHits(data ?? []);
                }}
              />
            </Field>
            {hits.map((h) => (
              <button type="button" key={h.id} onClick={() => setPick(h.id)} className={`w-full text-left rounded-lg border px-3 py-2 text-sm ${pick === h.id ? "border-brand bg-brand-soft" : "border-line"}`}>{h.first_name} {h.last_name}</button>
            ))}
            <input type="hidden" name="existing_id" value={pick} />
          </>
        )}
        {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
        {state?.ok && <p className="text-sm text-emerald-700">{state.ok}</p>}
        <Button className="w-full" disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Add to family</Button>
      </form>
    </Card>
  );
}
