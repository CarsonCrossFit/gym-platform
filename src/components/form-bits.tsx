"use client";
import { useFormStatus } from "react-dom";
import { Button } from "./ui";
import { Loader2, Check } from "lucide-react";

export function SubmitButton({ children, className, variant }: { children: React.ReactNode; className?: string; variant?: "primary" | "danger" | "outline" | "secondary" }) {
  const { pending } = useFormStatus();
  return <Button disabled={pending} className={className} variant={variant}>{pending && <Loader2 size={16} className="animate-spin" />}{children}</Button>;
}

export function Result({ state }: { state: { error?: string; ok?: string } | null }) {
  if (!state) return null;
  return state.error ? <p className="text-sm text-red-600" role="alert">{state.error}</p> : <p className="text-sm text-emerald-700 inline-flex items-center gap-1" role="status"><Check size={16} />{state.ok}</p>;
}
