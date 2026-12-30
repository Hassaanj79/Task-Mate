"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Headset } from "lucide-react";
import { useLevel } from "@/components/app/shell-context";
import { useSupport } from "@/components/support/support-context";
import { PropertyRow } from "@/components/task/property-row";
import { fetchTaskChats } from "@/lib/support/api";

/** In a task's window: the customers' conversations it came up in, if any. */
export function TaskChats({ taskId }: { taskId: string }) {
  const { base } = useSupport();
  const may = useLevel("support") > 0;
  const { data: chats } = useQuery({ queryKey: ["support-of-task", taskId], queryFn: () => fetchTaskChats(taskId), enabled: may });
  if (!chats?.length) return null;
  return (
    <PropertyRow icon={Headset} label="Support">
      <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-1.5 py-1 pl-2">
        {chats.map((c) => (
          <Link key={c.id} href={`${base}?c=${c.id}`} title="Open the chat" className="max-w-full truncate rounded-lg border bg-card px-2 py-0.5 text-[13px] font-medium hover:text-primary hover:underline">{c.name}</Link>
        ))}
      </div>
    </PropertyRow>
  );
}
