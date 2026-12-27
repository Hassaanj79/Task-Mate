"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Download, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { useProject } from "@/components/project/project-context";
import { displayName } from "@/lib/format";
import { fetchAnswers, formKeys } from "@/lib/forms/api";
import { qk } from "@/lib/queries";
import type { Form } from "@/lib/forms/types";

/** A cell for a spreadsheet. Text that starts like a formula must not run as one. */
function cell(value: string) {
  const safe = /^[=+\-@\t\r]/.test(value) && !/^[+-]?\d+([.,]\d+)*$/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function FormAnswers({ form }: { form: Form }) {
  const { members, projectId, setOpenTaskId } = useProject();
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: formKeys.answers(form.id),
    queryFn: () => fetchAnswers(form.id),
    refetchOnMount: "always",
  });
  if (isLoading || !data)
    return (
      <div className="p-6">
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  const { rows, total } = data;
  if (rows.length === 0)
    return (
      <div className="mx-auto max-w-3xl p-6">
        <EmptyState title="No responses yet" text="Share the form's link; each response shows up here and as a task." />
      </div>
    );
  // Every question ever answered, in the order they first came up.
  const columns = [...new Set(rows.flatMap((r) => r.answers.map((a) => a.label)))];
  const from = (id: string | null) => {
    if (!id) return "";
    const m = members.find((x) => x.id === id);
    return m ? displayName(m) : "Former member";
  };
  const value = (r: (typeof rows)[number], label: string) =>
    r.answers
      .filter((a) => a.label === label)
      .map((a) => a.value)
      .join(", ");

  function download() {
    const lines = [
      ["Sent", "By", ...columns],
      ...rows.map((r) => [
        format(new Date(r.created_at), "yyyy-MM-dd HH:mm"),
        from(r.user_id),
        ...columns.map((c) => value(r, c)),
      ]),
    ];
    // The mark at the start makes Excel read accents correctly.
    const blob = new Blob(["\uFEFF" + lines.map((l) => l.map(cell).join(",")).join("\r\n")], {
      type: "text/csv;charset=utf-8",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${form.title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "form"} responses.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-3 p-4 md:p-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {total} {total === 1 ? "response" : "responses"}
          {total > rows.length && `, showing the newest ${rows.length}`}
        </p>
        <Button variant="outline" onClick={download}>
          <Download /> Download CSV
        </Button>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th className="whitespace-nowrap px-3 py-2 font-medium">Sent</th>
              {form.audience === "workspace" && <th className="px-3 py-2 font-medium">By</th>}
              {columns.map((c) => (
                <th key={c} className="max-w-64 truncate px-3 py-2 font-medium" title={c}>
                  {c}
                </th>
              ))}
              <th className="px-3 py-2 font-medium">Task</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} className="align-top hover:bg-muted/40">
                <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                  {format(new Date(r.created_at), "MMM d, h:mm a")}
                </td>
                {form.audience === "workspace" && (
                  <td className="whitespace-nowrap px-3 py-2">{from(r.user_id)}</td>
                )}
                {columns.map((c) => (
                  <td key={c} className="max-w-64 px-3 py-2">
                    <span className="line-clamp-3 whitespace-pre-line wrap-anywhere" title={value(r, c)}>
                      {value(r, c)}
                    </span>
                  </td>
                ))}
                <td className="px-3 py-1.5">
                  {r.task_id ? (
                    <Button variant="ghost" size="sm" onClick={() => {
                        // Its field values may be newer than what this page has.
                        void queryClient.invalidateQueries({ queryKey: qk.extras(projectId) });
                        setOpenTaskId(r.task_id);
                      }}>
                      <ExternalLink /> Open
                    </Button>
                  ) : (
                    <span className="px-2.5 text-xs text-muted-foreground">Deleted</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
