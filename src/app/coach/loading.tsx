import { PageSkeleton } from "@/components/ui";

// Shown right away while a screen loads, shaped like the page, instead of a spinner.
export default function Loading() {
  return <PageSkeleton tiles={2} rows={4} />;
}
