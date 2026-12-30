import { requireModule } from "@/lib/auth";
import { ProjectTree } from "@/components/project/project-tree";

export default async function ProjectsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  await requireModule((await params).orgSlug, "tasks");
  return <ProjectTree />;
}
