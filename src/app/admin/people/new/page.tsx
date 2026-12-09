import { requireContext, DESK } from "@/lib/context";
import { Card, PageHeader } from "@/components/ui";
import { PersonForm } from "../person-form";
import { createPerson } from "../actions";

export const metadata = { title: "Add person" };

export default async function NewPerson() {
  await requireContext(DESK);
  return (
    <>
      <PageHeader title="Add a person" subtitle="A member, lead, child or guest. You can add family members from their profile." back={{ href: "/admin/people", label: "People" }} />
      <Card className="p-5 max-w-3xl">
        <PersonForm action={createPerson} submitLabel="Add person" person={{ status: "active" }} />
      </Card>
    </>
  );
}
