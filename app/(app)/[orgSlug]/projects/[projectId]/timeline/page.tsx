import { TimelineView } from "@/components/timeline/timeline-view";
import { loadProjectView } from "@/lib/project-view-data";

export default async function TimelinePage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  return <TimelineView {...await loadProjectView(params)} />;
}
