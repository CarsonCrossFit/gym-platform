import { requireContext } from "@/lib/context";
import { Card } from "@/components/ui";
import { CalendarDays } from "lucide-react";

const DAYS: [string, string][] = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]];
const t = (s: string) => { const [h, m] = s.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

export default async function Schedule() {
  const ctx = await requireContext();
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold tracking-tight">Schedule</h1>
      <Card className="p-5 flex gap-4">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-strong"><CalendarDays size={20} /></div>
        <div>
          <p className="font-semibold">Booking opens here soon</p>
          <p className="text-sm text-muted">You&apos;ll be able to book, cancel and join waitlists right from this screen. Until then, keep booking the way you do now.</p>
        </div>
      </Card>
      <Card>
        <p className="px-4 pt-4 font-semibold">Gym hours</p>
        <ul className="divide-y divide-line">
          {DAYS.map(([k, l]) => {
            const h = ctx.settings.hours[k];
            return <li key={k} className="px-4 py-2.5 flex justify-between text-sm"><span>{l}</span><span className="text-muted">{!h || h.closed ? "Closed" : `${t(h.open)} – ${t(h.close)}`}</span></li>;
          })}
        </ul>
      </Card>
    </div>
  );
}
