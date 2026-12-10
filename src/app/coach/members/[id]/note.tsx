"use client";
import { useActionState, useEffect, useRef } from "react";
import { addActivity } from "@/app/admin/people/actions";
import { SubmitButton, Result } from "@/components/form-bits";

export function CoachNote({ personId }: { personId: string }) {
  const [state, action] = useActionState(addActivity.bind(null, personId), null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-2">
      <input type="hidden" name="kind" value="note" />
      <textarea name="body" rows={2} placeholder="Quick note (staff only), e.g. Hit a 5 lb snatch PR today" className="w-full rounded-lg border border-line bg-surface px-3 py-2.5 text-[16px] focus:outline-none focus:ring-4 ring-brand focus:border-brand" />
      <div className="flex items-center gap-3"><SubmitButton variant="secondary">Save note</SubmitButton><Result state={state} /></div>
    </form>
  );
}
