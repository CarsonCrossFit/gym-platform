"use client";
import { useActionState, useState, useTransition } from "react";
import { MoreHorizontal, Archive, ArchiveRestore, Merge, Send, Loader2 } from "lucide-react";
import { Dialog, CopyField } from "@/components/dialog";
import { Button, Field } from "@/components/ui";
import { setArchived, mergeInto } from "../actions";
import { invitePerson, type InviteResult } from "../../staff/actions";
import { supabaseBrowser } from "@/lib/supabase/client";

export function ProfileActions({ personId, archived, isAdmin, hasEmail, hasLogin, gymId }: { personId: string; archived: boolean; isAdmin: boolean; hasEmail: boolean; hasLogin: boolean; gymId: string }) {
  const [menu, setMenu] = useState(false);
  const [dlg, setDlg] = useState<null | "merge" | "invite">(null);
  const [pending, start] = useTransition();
  const [invite, setInvite] = useState<InviteResult>(null);

  return (
    <div className="relative">
      <button onClick={() => setMenu((m) => !m)} onBlur={() => setTimeout(() => setMenu(false), 150)} className="grid h-11 w-11 place-items-center rounded-lg border border-line hover:bg-bg" aria-label="More actions">
        {pending ? <Loader2 size={18} className="animate-spin" /> : <MoreHorizontal size={18} />}
      </button>
      {menu && (
        <div className="absolute right-0 z-20 mt-2 w-56 rounded-xl border border-line bg-surface p-1 shadow-[var(--shadow-float)]">
          {hasEmail && (
            <MenuItem icon={<Send size={16} />} label={hasLogin ? "Resend app invite" : "Invite to the app"} onClick={() => { setDlg("invite"); setInvite(null); start(async () => setInvite(await invitePerson(personId))); }} />
          )}
          {isAdmin && <MenuItem icon={<Merge size={16} />} label="Merge a duplicate into this" onClick={() => setDlg("merge")} />}
          <MenuItem icon={archived ? <ArchiveRestore size={16} /> : <Archive size={16} />} label={archived ? "Restore profile" : "Archive profile"} onClick={() => start(() => setArchived(personId, !archived))} />
        </div>
      )}

      <Dialog open={dlg === "invite"} onClose={() => setDlg(null)} title="App invite">
        {!invite ? <p className="text-sm text-muted flex items-center gap-2"><Loader2 size={16} className="animate-spin" />Creating their login…</p> : invite.error ? <p className="text-sm text-red-600">{invite.error}</p> : (
          <div className="space-y-3 text-sm">
            <p>{invite.emailed ? `We emailed ${invite.name} an invite.` : `Email isn't set up yet, so copy this link and text or email it to ${invite.name}.`} It works once and expires in 24 hours.</p>
            <CopyField value={invite.link!} />
          </div>
        )}
      </Dialog>

      <Dialog open={dlg === "merge"} onClose={() => setDlg(null)} title="Merge a duplicate" wide>
        <MergeForm keepId={personId} gymId={gymId} />
      </Dialog>
    </div>
  );
}

function MenuItem({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button onMouseDown={onClick} className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm hover:bg-bg text-left">
      {icon}{label}
    </button>
  );
}

type Hit = { id: string; first_name: string; last_name: string; email: string | null; phone: string | null };

function MergeForm({ keepId, gymId }: { keepId: string; gymId: string }) {
  const [state, action, pending] = useActionState(mergeInto.bind(null, keepId), null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [pick, setPick] = useState<Hit | null>(null);
  if (state?.ok) return <p className="text-sm text-emerald-700">{state.ok}</p>;
  return (
    <form action={action} className="space-y-4">
      <p className="text-sm text-muted">Pick the duplicate record. Its visits, notes, waivers and memberships move to this profile, missing contact details are filled in, and the duplicate is archived.</p>
      <Field label="Find the duplicate">
        <input
          value={q}
          onChange={async (e) => {
            setQ(e.target.value);
            if (e.target.value.length < 2) return setHits([]);
            const s = e.target.value.replace(/[%,()]/g, " ");
            const { data } = await supabaseBrowser().from("people").select("id, first_name, last_name, email, phone").eq("gym_id", gymId).neq("id", keepId).is("archived_at", null)
              .or(`first_name.ilike.%${s}%,last_name.ilike.%${s}%,email.ilike.%${s}%`).limit(6);
            setHits((data as Hit[]) ?? []);
          }}
          className="w-full h-11 rounded-lg border border-line px-3"
          placeholder="Name or email"
        />
      </Field>
      <div className="space-y-1">
        {hits.map((h) => (
          <button type="button" key={h.id} onClick={() => setPick(h)} className={`w-full text-left rounded-lg border px-3 py-2 text-sm ${pick?.id === h.id ? "border-brand bg-brand-soft" : "border-line"}`}>
            <span className="font-medium">{h.first_name} {h.last_name}</span> <span className="text-muted">{h.email ?? h.phone}</span>
          </button>
        ))}
      </div>
      <input type="hidden" name="dupe_id" value={pick?.id ?? ""} />
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      <Button disabled={!pick || pending} variant="danger">{pending && <Loader2 size={16} className="animate-spin" />}Merge {pick ? `${pick.first_name} ${pick.last_name}` : ""} into this profile</Button>
    </form>
  );
}
