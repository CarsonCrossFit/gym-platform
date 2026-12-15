"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/link";
import { Button, Select } from "@/components/ui";
import { Dialog } from "@/components/dialog";
import { Result } from "@/components/form-bits";
import { setFoundations, upcomingClasses } from "@/app/admin/schedule/actions";
import { bookClass, type BookResult } from "@/lib/booking-actions";
import { CalendarPlus } from "lucide-react";

export function FoundationsButtons({ personId, status }: { personId: string; status: string }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<{ error?: string; ok?: string } | null>(null);
  const router = useRouter();
  const go = (s: "required" | "complete" | "exempt" | "not_required") => start(async () => { setRes(await setFoundations(personId, s)); router.refresh(); });
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {status === "required" ? <>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => go("exempt")}>Mark exempt</Button>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => go("complete")}>Mark complete</Button>
      </> : <Button size="sm" variant="outline" disabled={pending} onClick={() => go("required")}>Require Foundations</Button>}
      <Result state={res} />
    </div>
  );
}

export function BookForPerson({ personId }: { personId: string }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<{ id: string; label: string }[]>([]);
  const [sel, setSel] = useState("");
  const [force, setForce] = useState(false);
  const [res, setRes] = useState<BookResult | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  useEffect(() => { if (open) upcomingClasses().then((l) => { setList(l); setSel(l[0]?.id ?? ""); }); }, [open]);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => { setRes(null); setOpen(true); }}><CalendarPlus size={14} />Book a class</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Book a class">
        <div className="space-y-3">
          <Select value={sel} onChange={(e) => setSel(e.target.value)}>{list.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />Override class size, booking window and plan limits</label>
          <Button disabled={!sel || pending} onClick={() => start(async () => { const r = await bookClass(sel, personId, force); setRes(r); if (r.ok) router.refresh(); })}>Book</Button>
          {res && (res.ok ? <p className="text-sm text-emerald-700">{res.status === "waitlisted" ? `Added to the waitlist (#${res.position}).` : "Booked."}</p>
            : <p className="text-sm text-red-700">{res.message} {res.fix_href && !res.fix_href.startsWith("/app") && <Link href={res.fix_href} className="underline">{res.fix_label}</Link>}</p>)}
        </div>
      </Dialog>
    </>
  );
}
