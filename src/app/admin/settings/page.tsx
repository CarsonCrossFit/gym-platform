import { requireContext, ADMIN } from "@/lib/context";
import { BrandingForm } from "./branding-form";
export const metadata = { title: "Settings" };
export default async function Page() {
  const ctx = await requireContext(ADMIN);
  return <BrandingForm brand={ctx.settings.brand} contact={ctx.settings.contact} />;
}
