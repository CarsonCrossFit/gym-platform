"use client";
import { useMemo, useState } from "react";
import Papa from "papaparse";
import Link from "next/link";
import { Card, Button, Badge, Select } from "@/components/ui";
import { FIELDS, autoMap, type ImportKind } from "@/lib/import-fields";
import { runImport, type ImportSummary } from "./actions";
import { supabaseBrowser } from "@/lib/supabase/client";
import { normPhone, cn } from "@/lib/utils";
import { Upload, Users, CreditCard, CalendarCheck2, Target, Loader2, CheckCircle2, AlertTriangle, ArrowLeft, Trophy, ListChecks } from "lucide-react";

const KINDS: { k: ImportKind; label: string; help: string; icon: React.ReactNode }[] = [
  { k: "members", label: "Members", help: "Names, contact details, birthdays, status. Start here.", icon: <Users size={20} /> },
  { k: "memberships", label: "Memberships", help: "Which plan or package each person has, dates and credits left.", icon: <CreditCard size={20} /> },
  { k: "attendance", label: "Attendance history", help: "Every check-in. Powers last-visit and at-risk colors.", icon: <CalendarCheck2 size={20} /> },
  { k: "leads", label: "Leads", help: "Prospects who haven't joined yet.", icon: <Target size={20} /> },
  { k: "prs", label: "PR history", help: "Best lifts from another app, like Fenyx. Goes to each member's Lifts page.", icon: <Trophy size={20} /> },
  { k: "results", label: "Results history", help: "Past workout scores from another app, like Fenyx.", icon: <ListChecks size={20} /> },
];
const HISTORY: ImportKind[] = ["prs", "results"];

type Row = Record<string, string>;

export function ImportWizard({ gymId }: { gymId: string }) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [kind, setKind] = useState<ImportKind>("members");
  const [file, setFile] = useState<string>("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [raw, setRaw] = useState<Row[]>([]);
  const [map, setMap] = useState<Record<string, string>>({});
  const [existing, setExisting] = useState<{ emails: Set<string>; phones: Set<string>; kilo: Set<string>; names: Set<string> } | null>(null);
  const history = HISTORY.includes(kind);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportSummary | null>(null);
  const [err, setErr] = useState("");

  const onFile = (f: File) => {
    setErr("");
    Papa.parse<Row>(f, {
      header: true,
      skipEmptyLines: "greedy",
      complete: (res) => {
        const hs = (res.meta.fields ?? []).filter(Boolean);
        if (!hs.length || !res.data.length) return setErr("That file looks empty. Export a CSV from Kilo and try again.");
        setFile(f.name); setHeaders(hs); setRaw(res.data); setMap(autoMap(kind, hs)); setStep(2);
      },
      error: () => setErr("Couldn't read that file. Make sure it's a .csv export."),
    });
  };

  const mapped = useMemo(() => raw.map((r) => Object.fromEntries(Object.entries(map).filter(([, h]) => h).map(([k, h]) => [k, (r[h] ?? "").trim()]))), [raw, map]);

  const checks = useMemo(() => {
    const seenE = new Map<string, number>(), seenP = new Map<string, number>();
    return mapped.map((r, i) => {
      const issues: string[] = [];
      const hasName = r.first_name || r.full_name;
      const hasId = r.kilo_id || r.email || r.phone;
      if (!hasName && !hasId) issues.push("No name or contact");
      else if (!hasName && kind !== "attendance" && kind !== "memberships" && !HISTORY.includes(kind)) issues.push("Missing name");
      if (kind === "members" && !r.email) issues.push("Missing email");
      if (r.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email)) issues.push("Email looks wrong");
      if (kind === "attendance" && !r.checked_in_at) issues.push("Missing date");
      if (kind === "memberships" && !r.plan_name) issues.push("Missing plan");
      if (kind === "prs" && !r.lift) issues.push("Missing lift");
      if (kind === "prs" && !r.weight) issues.push("Missing weight");
      if (kind === "results" && !r.workout) issues.push("Missing workout");
      if (kind === "results" && !r.score) issues.push("Missing score");
      if (kind === "results" && !r.on_date) issues.push("Missing date");
      const e = r.email?.toLowerCase(), p = normPhone(r.phone);
      let dupe: number | null = null;
      if (kind === "members" || kind === "leads") {
        if (e && seenE.has(e)) dupe = seenE.get(e)!;
        else if (p && seenP.has(p)) dupe = seenP.get(p)!;
        if (e && !seenE.has(e)) seenE.set(e, i + 2);
        if (p && !seenP.has(p)) seenP.set(p, i + 2);
      }
      if (dupe) issues.push(`Duplicate of row ${dupe}`);
      const name = (r.full_name || `${r.first_name ?? ""} ${r.last_name ?? ""}`).toLowerCase().replace(/\s+/g, " ").trim();
      const exists = !!existing && ((r.kilo_id && existing.kilo.has(r.kilo_id)) || (e && existing.emails.has(e)) || (p && existing.phones.has(p))
        || (HISTORY.includes(kind) && !!name && existing.names.has(name)));
      // history files never add people, so a row nobody matches is skipped
      if (HISTORY.includes(kind) && existing && !exists) issues.push("No matching member");
      return { issues, exists };
    });
  }, [mapped, existing, kind]);

  const toPreview = async () => {
    setBusy(true);
    const sb = supabaseBrowser();
    const emails = new Set<string>(), phones = new Set<string>(), kilo = new Set<string>(), names = new Set<string>();
    for (let from = 0; ; from += 1000) {
      const { data } = await sb.from("people").select("email, phone, kilo_id, first_name, last_name").eq("gym_id", gymId).is("archived_at", null).range(from, from + 999);
      (data ?? []).forEach((p) => {
        if (p.email) emails.add(p.email.toLowerCase()); if (p.phone) phones.add(normPhone(p.phone)!); if (p.kilo_id) kilo.add(p.kilo_id);
        names.add(`${p.first_name} ${p.last_name}`.toLowerCase().replace(/\s+/g, " ").trim());
      });
      if (!data || data.length < 1000) break;
    }
    setExisting({ emails, phones, kilo, names });
    setBusy(false);
    setStep(3);
  };

  const doImport = async () => {
    setBusy(true);
    try {
      setResult(await runImport(kind, file, map, mapped));
      setStep(4);
    } catch {
      setErr("Import failed part way. Nothing is duplicated if you run it again.");
    }
    setBusy(false);
  };

  const problems = checks.filter((c) => c.issues.length).length;
  const updates = checks.filter((c) => c.exists).length;
  const required = FIELDS[kind].filter((f) => f.required).every((f) => map[f.key]);
  const hasPersonKey = ["kilo_id", "email", "phone", "first_name", "full_name"].some((k) => map[k]);

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 px-5 py-4 border-b border-line">
        {["Choose file", "Match columns", "Check", "Done"].map((l, i) => (
          <div key={l} className="flex items-center gap-2">
            <span className={cn("grid h-7 w-7 place-items-center rounded-full text-xs font-bold", step > i + 1 ? "bg-emerald-600 text-white" : step === i + 1 ? "bg-brand text-brand-fg" : "bg-zinc-100 text-muted")}>{i + 1}</span>
            <span className={cn("text-sm hidden sm:inline", step === i + 1 ? "font-semibold" : "text-muted")}>{l}</span>
            {i < 3 && <span className="w-6 h-px bg-line hidden sm:block" />}
          </div>
        ))}
      </div>

      <div className="p-5">
        {step === 1 && (
          <div className="space-y-5">
            <div>
              <p className="font-semibold">What are you importing?</p>
              <p className="text-sm text-muted">In Kilo, export each report as CSV. Import members first, then memberships, then attendance.</p>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              {KINDS.map((k) => (
                <button key={k.k} onClick={() => setKind(k.k)} className={cn("text-left rounded-lg border p-4 flex gap-3 transition", kind === k.k ? "border-brand ring-4 ring-brand bg-brand-soft/40" : "border-line hover:border-zinc-400")}>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface border border-line">{k.icon}</span>
                  <span><span className="font-semibold block">{k.label}</span><span className="text-sm text-muted">{k.help}</span></span>
                </button>
              ))}
            </div>
            <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line py-10 cursor-pointer hover:border-brand hover:bg-brand-soft/30 transition"
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}>
              <Upload size={26} className="text-muted" />
              <span className="font-semibold">Drop your CSV here or tap to choose</span>
              <span className="text-xs text-muted">.csv files from Kilo, PushPress, Wodify, a spreadsheet…</span>
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
            </label>
            {history && (
              <div className="rounded-xl border border-line bg-bg p-4 text-sm space-y-1" data-testid="history-help">
                <p className="font-semibold">Getting the file out of Fenyx Core</p>
                <p className="text-muted">Exporting only reads your data; nothing in Fenyx changes. In Base44, open your app, then <b>Dashboard</b> &rsaquo; <b>Data</b>, pick the {kind === "prs" ? "PR" : "results"} table, click the <b>&middot;&middot;&middot;</b> (More actions) button and choose <b>Export</b>. Clear any search first so every row comes out.</p>
                <p className="text-muted">Members are matched by email, then name. Nobody new is added: import members from Kilo first. Running the same file twice doesn&apos;t double anything.{kind === "prs" ? " Times and rep counts (like a Fran time) are kept as results." : ""}</p>
              </div>
            )}
            {err && <p className="text-sm text-red-600">{err}</p>}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <p className="text-sm text-muted"><span className="font-semibold text-ink">{file}</span> · {raw.length} rows. We matched what we could. Fix anything that looks wrong; leave a field on &ldquo;Skip&rdquo; to ignore it.</p>
            <div className="rounded-xl border border-line divide-y divide-line">
              {FIELDS[kind].map((f) => (
                <div key={f.key} className="grid sm:grid-cols-[1fr_1fr_1.2fr] gap-2 sm:gap-4 items-center px-4 py-2.5">
                  <span className="text-sm font-medium">{f.label}{f.required && <span className="text-red-600"> *</span>}</span>
                  <Select value={map[f.key] ?? ""} onChange={(e) => setMap({ ...map, [f.key]: e.target.value })} className={cn("h-10", map[f.key] && "border-emerald-400")}>
                    <option value="">Skip</option>
                    {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </Select>
                  <span className="text-xs text-muted truncate">{map[f.key] ? `e.g. ${raw.slice(0, 3).map((r) => r[map[f.key]]).filter(Boolean).join(", ") || "(blank)"}` : ""}</span>
                </div>
              ))}
            </div>
            {!hasPersonKey && <p className="text-sm text-red-600">Match at least one of: Kilo ID, email, phone or name, so we know who each row is.</p>}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setStep(1)}><ArrowLeft size={16} />Back</Button>
              <Button disabled={!required || !hasPersonKey || busy} onClick={toPreview}>{busy && <Loader2 size={16} className="animate-spin" />}Check the data</Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            {history ? (
              <div className="flex flex-wrap gap-2" data-testid="history-badges">
                <Badge tone="green">{updates} matched to a member</Badge>
                <Badge tone={raw.length - updates ? "yellow" : "gray"}>{raw.length - updates} no matching member (skipped)</Badge>
                <Badge tone={problems ? "yellow" : "gray"}>{problems} with problems</Badge>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Badge tone="green">{raw.length - updates - problems} new</Badge>
                <Badge tone="blue">{updates} already here (will update, not duplicate)</Badge>
                <Badge tone={problems ? "yellow" : "gray"}>{problems} with problems</Badge>
              </div>
            )}
            <div className="rounded-xl border border-line overflow-auto max-h-[420px]">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-bg text-xs text-muted text-left">
                  <tr><th className="px-3 py-2">Row</th>{Object.keys(map).filter((k) => map[k]).slice(0, 5).map((k) => <th key={k} className="px-3 py-2">{FIELDS[kind].find((f) => f.key === k)?.label}</th>)}<th className="px-3 py-2">Check</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {mapped.slice(0, 300).map((r, i) => (
                    <tr key={i} className={checks[i].issues.length ? "bg-amber-50/70" : ""}>
                      <td className="px-3 py-2 text-muted">{i + 2}</td>
                      {Object.keys(map).filter((k) => map[k]).slice(0, 5).map((k) => <td key={k} className="px-3 py-2 truncate max-w-48">{r[k]}</td>)}
                      <td className="px-3 py-2">
                        {checks[i].issues.length ? <span className="text-amber-800 inline-flex items-center gap-1"><AlertTriangle size={14} />{checks[i].issues.join(", ")}</span> : history ? <span className="text-emerald-700">Matched</span> : checks[i].exists ? <span className="text-sky-700">Update</span> : <span className="text-emerald-700">New</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {raw.length > 300 && <p className="text-xs text-muted">Showing the first 300 rows. All {raw.length} will be imported.</p>}
            {history ? <p className="text-sm text-muted">Only rows matched to a member are imported. Lifts land on each member&apos;s Lifts page and PR chart; scores show under &ldquo;Past results&rdquo;. Imported PRs don&apos;t earn challenge points.</p> : <p className="text-sm text-muted">Rows with problems are still imported where possible (a missing email is fine); rows that can&apos;t be matched or named are skipped and listed afterwards. Duplicates in the file are merged into one person.</p>}
            {err && <p className="text-sm text-red-600">{err}</p>}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setStep(2)}><ArrowLeft size={16} />Fix columns</Button>
              <Button onClick={doImport} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />}Import {raw.length} rows</Button>
            </div>
          </div>
        )}

        {step === 4 && result && (
          <div className="space-y-4">
            <div className="flex items-center gap-3"><CheckCircle2 className="text-emerald-600" size={28} /><p className="text-lg font-semibold">Import finished</p></div>
            <div className="flex flex-wrap gap-2">
              <Badge tone="green">{result.created} added</Badge><Badge tone="blue">{result.updated} updated</Badge>{result.skipped > 0 && <Badge tone="yellow">{result.skipped} skipped</Badge>}
            </div>
            {result.problems.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm max-h-60 overflow-auto">
                {result.problems.slice(0, 100).map((p, i) => <p key={i}>Row {p.row}: {p.issue}</p>)}
              </div>
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => { setStep(1); setResult(null); setRaw([]); }}>Import another file</Button>
              <Link href="/admin/people" className="inline-flex items-center h-10 px-4 rounded-lg bg-ink text-white text-sm font-semibold">See people</Link>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
