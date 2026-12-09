import { requireContext, ADMIN } from "@/lib/context";
import { RulesForm } from "./rules-form";
export const metadata = { title: "Rules" };
export default async function Page() {
  const ctx = await requireContext(ADMIN);
  return <RulesForm rules={ctx.settings.rules} />;
}
