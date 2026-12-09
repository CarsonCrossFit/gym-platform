import { redirect } from "next/navigation";

// The list lives on the Marketing page; this keeps the breadcrumb link working.
export default function Page() { redirect("/admin/marketing?tab=automations"); }
