"use client";
import { Children, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A long list shows its first few rows and a "Show 10 more" button, so pages stay short on a phone.
 * Children are the rows (usually <li>s); `as` is the list element around them.
 */
export function ShowMore({ children, first = 5, step = 10, as = "ul", className, noun = "more" }:
  { children: React.ReactNode; first?: number; step?: number; as?: "ul" | "ol" | "div" | "tbody"; className?: string; noun?: string }) {
  const rows = Children.toArray(children);
  const [n, setN] = useState(first);
  const Tag = as;
  const left = rows.length - n;
  const button = left > 0 && (
    <button type="button" onClick={() => setN(n + step)} data-testid="show-more"
      className="flex w-full items-center justify-center gap-1.5 border-t border-line px-4 min-h-11 text-sm font-medium text-brand-strong hover:bg-subtle">
      <ChevronDown size={16} aria-hidden />Show {Math.min(step, left)} {noun} <span className="font-normal text-muted">({left} left)</span>
    </button>
  );
  if (as === "tbody") {
    return (
      <>
        <tbody className={className}>{rows.slice(0, n)}</tbody>
        {button && <tbody><tr><td colSpan={99} className="p-0">{button}</td></tr></tbody>}
      </>
    );
  }
  return (
    <>
      <Tag className={cn(className)}>{rows.slice(0, n)}</Tag>
      {button}
    </>
  );
}
