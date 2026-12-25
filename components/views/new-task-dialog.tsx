"use client";

import { useState } from "react";
import { QuickAddTask } from "@/components/board/quick-add-task";
import { useProject } from "@/components/project/project-context";

/** Opens the "New task" dialog for the header button and the `c` shortcut. */
export function NewTaskShortcut() {
  const { addTick } = useProject();
  // Requests made before this view opened belong to another view.
  const [handled, setHandled] = useState(addTick);
  const open = addTick !== handled;
  return (
    <QuickAddTask
      key={addTick}
      open={open}
      onOpenChange={(o) => !o && setHandled(addTick)}
    />
  );
}
