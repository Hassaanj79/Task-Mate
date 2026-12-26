import { DocsList } from "@/components/docs/docs-list";

export default async function ProjectDocsPage({ params }: { params: Promise<{ projectId: string }> }) {
  return <DocsList projectId={(await params).projectId} />;
}
