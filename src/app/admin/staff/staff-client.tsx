"use client";
import { askText } from "@/components/confirm";
import { useActionState, useTransition } from "react";
import { Card, CardHeader, Field, Input, Select } from "@/components/ui";
import { SubmitButton } from "@/components/form-bits";
import { CopyField } from "@/components/dialog";
import { inviteStaff, changeRole, removeAccess } from "./actions";
import type { Role } from "@/lib/types";

export function InviteForm({ canOwner }: { canOwner: boolean }) {
  const [state, action] = useActionState(inviteStaff, null);
  return (
    <Card>
      <CardHeader title="Invite someone" subtitle="They get a link to set a password." />
      <form action={action} className="space-y-3 px-5 pb-5">
        <div className="grid grid-cols-2 gap-2">
          <Field label="First name"><Input name="first_name" /></Field>
          <Field label="Last name"><Input name="last_name" /></Field>
        </div>
        <Field label="Email"><Input name="email" type="email" required /></Field>
        <Field label="Role">
          <Select name="role" defaultValue="coach">
            <option value="coach">Coach</option>
            <option value="front_desk">Front desk / Sales</option>
            <option value="manager">Manager</option>
            <option value="member">Member (app only)</option>
            {canOwner && <option value="owner">Owner</option>}
          </Select>
        </Field>
        <SubmitButton className="w-full">Send invite</SubmitButton>
        {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
        {state?.link && (
          <div className="space-y-2 text-sm">
            <p className="text-emerald-700">{state.emailed ? `Invite emailed to ${state.name}.` : `${state.name}'s login is ready. Email isn't set up yet, so send them this link:`}</p>
            <CopyField value={state.link} />
          </div>
        )}
      </form>
    </Card>
  );
}

export function RoleControls({ id, role, canOwner }: { id: string; role: Role; canOwner: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-2">
      <select aria-label="Role" defaultValue={role} disabled={pending} onChange={(e) => start(() => changeRole(id, e.target.value as Role))} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm">
        <option value="coach">Coach</option>
        <option value="front_desk">Front desk / Sales</option>
        <option value="manager">Manager</option>
        {canOwner && <option value="owner">Owner</option>}
      </select>
      <button disabled={pending} onClick={async () => { if (await askText("Remove this person's access? Their profile and history stay.", "Remove access", true)) start(() => removeAccess(id)); }} className="text-xs text-muted hover:text-red-600 px-2">Remove</button>
    </div>
  );
}
