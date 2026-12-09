"use client";
import { Button } from "@/components/ui";
import { Printer } from "lucide-react";

export function PrintButton() {
  return <Button variant="outline" size="sm" className="print:hidden" onClick={() => window.print()}><Printer size={16} />Save as PDF</Button>;
}
