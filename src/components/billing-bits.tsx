import { Badge } from "@/components/ui";

export function PayStatus({ status }: { status: string }) {
  const map: Record<string, ["green" | "red" | "gray" | "yellow" | "violet", string]> = {
    succeeded: ["green", "Paid"], failed: ["red", "Failed"], pending: ["yellow", "Pending"], refunded: ["gray", "Refunded"],
    partially_refunded: ["gray", "Part refunded"], disputed: ["violet", "Disputed"],
  };
  const [tone, label] = map[status] ?? ["gray", status];
  return <Badge tone={tone}>{label}</Badge>;
}

