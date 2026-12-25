import { BoardView } from "@/components/board/board-view";
import { loadProjectView } from "@/lib/project-view-data";

export default async function BoardPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  return <BoardView {...await loadProjectView(params)} />;
}
