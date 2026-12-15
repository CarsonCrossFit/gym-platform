"use client";
import { useEffect, useRef, useState } from "react";
import Link from "@/components/link";
import { Avatar, Badge, Input } from "@/components/ui";
import { searchPeople } from "@/lib/booking-actions";
import { startNav } from "@/components/tap-feedback";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

type Hit = Awaited<ReturnType<typeof searchPeople>>[number];

export function PersonPick({ selected, hrefBase }: { selected: { id: string; name: string; status: string } | null; hrefBase: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [list, setList] = useState<Hit[]>([]);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(async () => setList(q.trim().length >= 2 ? await searchPeople(q) : []), 200);
  }, [q]);
  const go = (id: string) => { startNav(); router.push(`${hrefBase}${hrefBase.includes("?") ? "&" : "?"}person=${id}`); };
  if (selected) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3" data-testid="desk-person">
        <Avatar name={selected.name} size={36} />
        <span className="flex-1 font-medium">{selected.name}</span>
        <Badge tone={selected.status === "lead" ? "blue" : "gray"}>{selected.status.replace("_", " ")}</Badge>
        <Link href={hrefBase} className="text-sm font-medium text-brand-strong hover:underline min-h-11 grid place-items-center">Change</Link>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="relative"><Search size={16} className="absolute left-3 top-3.5 text-muted" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email or last 4 of phone" className="pl-9" data-testid="desk-person-search" /></div>
      {list.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {list.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => go(p.id)} className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-subtle min-h-11">
                <Avatar name={`${p.first_name} ${p.last_name}`} src={p.photo_url} size={32} />
                <span className="flex-1 font-medium">{p.first_name} {p.last_name}</span>
                <Badge tone={p.status === "lead" ? "blue" : "gray"}>{p.status.replace("_", " ")}</Badge>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
