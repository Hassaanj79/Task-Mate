import { FormsList } from "@/components/forms/forms-list";

export default async function ProjectFormsPage({ params }: { params: Promise<{ projectId: string }> }) {
  return <FormsList projectId={(await params).projectId} />;
}
