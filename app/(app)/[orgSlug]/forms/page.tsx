import { requireModule } from "@/lib/auth";
import { FormsList } from "@/components/forms/forms-list";

export default async function FormsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  await requireModule((await params).orgSlug, "tasks");
  return <FormsList />;
}
