"use client";
import { useState } from "react";
import { buttonClass } from "@/components/ui";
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
