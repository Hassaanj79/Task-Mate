import { ListView } from "@/components/list/list-view";
import { loadProjectView } from "@/lib/project-view-data";

export default async function ListPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  return <ListView {...await loadProjectView(params)} />;
}
