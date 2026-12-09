import { ComingSoon } from "@/components/coming-soon";
export const metadata = { title: "Marketing" };
export default function Page() {
  return <ComingSoon title="Marketing" phase={5} items={["Segments and broadcasts", "Automations (welcome, at-risk, win-back)", "Event and offer landing pages"]} />;
}
