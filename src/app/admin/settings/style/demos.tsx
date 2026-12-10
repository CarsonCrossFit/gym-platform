"use client";
import { useState } from "react";
import { buttonClass, Button, Card } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { ShowMore } from "@/components/show-more";
import { PhoneFold } from "@/components/phone-fold";
import { ask } from "@/components/confirm";
import { toast } from "@/components/toast";
import { Sheet } from "@/components/sheet";
import { MoreMenu } from "@/components/more-menu";
import { Copy, Ban, Pencil } from "lucide-react";

export function Demos() {
  const [sheet, setSheet] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={buttonClass("secondary")} onClick={async () => {
        if (await ask({ title: "Charge Maria Lopez $159.00?", body: "Visa ending 4242. This can be refunded from her billing tab.", confirm: "Charge $159.00" })) toast("Charged $159.00 (example, nothing was charged)");
      }}>Confirm a charge</button>
      <button type="button" className={buttonClass("secondary")} onClick={async () => {
        if (await ask({ title: "Delete this segment?", body: "Campaigns already sent keep their results.", confirm: "Delete segment", danger: true })) toast("Segment deleted (example)", { undo: () => toast("Brought back") });
      }}>Confirm a delete</button>
      <button type="button" className={buttonClass("secondary")} onClick={() => toast("Changes saved")}>Show a message</button>
      <button type="button" className={buttonClass("secondary")} onClick={() => setSheet(true)}>Open a sheet</button>
      <MoreMenu items={[{ label: "Edit", icon: <Pencil size={18} />, onSelect: () => toast("Edit (example)") }, { label: "Copy a day", icon: <Copy size={18} />, onSelect: () => toast("Copy (example)") }, { label: "Close a day", icon: <Ban size={18} />, onSelect: () => toast("Close (example)"), danger: true }]} />
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Book 6:00 PM CrossFit?">
        <p className="text-muted">Thu, Dec 10 with Frank. 4 spots left.</p>
        <div className="mt-4 grid gap-2"><button type="button" className={buttonClass("primary", "lg")} onClick={() => { setSheet(false); toast("Booked (example)"); }}>Book class</button><button type="button" className={buttonClass("ghost", "lg")} onClick={() => setSheet(false)}>Not now</button></div>
      </Sheet>
    </div>
  );
}

/** Phone-first pieces: button states, a disabled button that explains itself, Undo, Show more, and a phone fold. */
export function PhoneDemos() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ActionButton onAction={() => new Promise((r) => setTimeout(r, 900))} busyLabel="Booking…" doneLabel="Booked">Book</ActionButton>
        <ActionButton variant="secondary" onAction={() => undefined} disabledReason="Sign your waiver first, then you can book.">Book</ActionButton>
        <Button variant="secondary" onClick={() => toast("Class cancelled.", { undo: () => toast("Back in. Your spot is booked again.") })}>Cancel booking</Button>
      </div>
      <p className="text-sm text-muted">Tap Book: it shows Booking… then Booked, and a second tap does nothing. Tap the faded one: it says why. Cancel shows Undo for 6 seconds.</p>
      <Card className="overflow-hidden">
        <ShowMore className="divide-y divide-line" first={3} step={5} noun="members">
          {["Ana Ruiz", "Ben Cole", "Cara Diaz", "Dev Rivers", "Eli Park", "Fay Moss", "Gus Lee"].map((n) => <li key={n} className="px-4 py-3 text-sm">{n}</li>)}
        </ShowMore>
      </Card>
      <PhoneFold header title="Pay rates" summary="2 rates" subtitle="On a phone this folds to one tappable row; on a computer it is always open.">
        <p className="px-5 pb-4 max-sm:px-4 max-sm:pt-3 text-sm">Coaching $25.00 an hour · Personal training $40.00 an hour</p>
      </PhoneFold>
    </div>
  );
}
