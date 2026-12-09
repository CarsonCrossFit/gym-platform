import { ComingSoon } from "@/components/coming-soon";
export const metadata = { title: "Messages" };
export default function Page() {
  return <ComingSoon title="Messages" phase={5} items={["Two-way text and email inbox", "Saved replies with merge fields", "Opt-in and STOP handling"]} />;
}
