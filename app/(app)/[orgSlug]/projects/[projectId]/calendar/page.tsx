import { CalendarView } from "@/components/calendar/calendar-view";
import { loadProjectView } from "@/lib/project-view-data";

export default async function CalendarPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  return <CalendarView {...await loadProjectView(params)} />;
}
