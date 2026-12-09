import { requireContext, DESK } from "@/lib/context";
import { ThemeStyle } from "@/components/theme";
import { Kiosk } from "./kiosk";

export const metadata = { title: "Check-in kiosk" };

export default async function KioskPage() {
  const ctx = await requireContext(DESK);
  return (
    <>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <Kiosk gymName={ctx.gymName} logo={ctx.settings.brand.logo_url ?? null} tz={ctx.settings.contact.timezone || "America/Los_Angeles"} />
    </>
  );
}
