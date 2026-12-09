import { ComingSoon } from "@/components/coming-soon";
export const metadata = { title: "Schedule" };
export default function Page() {
  return <ComingSoon title="Schedule" phase={3} items={["Weekly class templates for every program", "Booking, waitlists and late-cancel rules", "Kiosk check-in with QR codes", "Recovery Room and PT appointments"]} />;
}
