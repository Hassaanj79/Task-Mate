"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowLeft, GripVertical, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/app/empty-state";
import { QuestionInput } from "@/components/forms/form-fields";
import { FormAnswers } from "@/components/forms/form-answers";
import { ShareForm } from "@/components/forms/share-form";
import { NewField } from "@/components/project/manage-fields";
import { useProject } from "@/components/project/project-context";
import { AssigneePicker } from "@/components/task/assignee-picker";
import { PriorityFlag } from "@/components/task/task-bits";
import { useFields } from "@/components/views/use-extras";
import { PRIORITIES } from "@/lib/constants";
import { fieldTypeLabel } from "@/lib/fields";
import { fetchForm, formKeys, updateForm, type OpenForm } from "@/lib/forms/api";
import {
  EXTRAS,
  newQuestion,
  PROPERTIES,
  questionTarget,
  type Form,
  type Question,
  type ShownQuestion,
} from "@/lib/forms/types";
import { fetchFields, fetchLabels, fetchStatuses, qk } from "@/lib/queries";
import { canConfigureOrg } from "@/lib/rbac";
import { openStatusId } from "@/lib/status";
import type { CustomField, Label as TaskLabel, TaskPriority } from "@/lib/database.types";

export function FormBuilder({ formId }: { formId: string }) {
  const { orgSlug, projectId } = useProject();
  const { data: form, isLoading } = useQuery({
    queryKey: formKeys.one(formId),
    queryFn: () => fetchForm(formId),
    // What's on screen is the newest there is: don't swap it while writing.
    staleTime: Infinity,
    gcTime: 0,
  });
  if (isLoading)
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4 p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  if (!form || form.project_id !== projectId)
    return (
      <div className="p-6">
        <EmptyState title="This form isn't here" text="It was deleted, or you don't have access to it.">
          <Button asChild variant="outline">
            <Link href={`/${orgSlug}/projects/${projectId}/forms`}>All forms</Link>
          </Button>
        </EmptyState>
      </div>
    );
  return <Builder key={form.id} initial={form} />;
}

type SaveState = "saved" | "saving" | "failed";

function Builder({ initial }: { initial: OpenForm }) {
  const { orgId, orgSlug, projectId } = useProject();
  const queryClient = useQueryClient();
  const writable = initial.my_role >= 2;
  const [form, setForm] = useState(initial);
  const [state, setState] = useState<SaveState>("saved");

  // Saves a moment after the last change, one save at a time, and whatever is
  // left when the page closes.
  const waiting = useRef<Partial<Form>>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const busy = useRef(false);
  async function flush() {
    clearTimeout(timer.current);
    if (busy.current || Object.keys(waiting.current).length === 0) return;
    busy.current = true;
    const patch = waiting.current;
    waiting.current = {};
    const error = await updateForm(initial.id, patch).catch(() => "Couldn't reach the server.");
    busy.current = false;
    if (error) {
      // Goes along with the next change, or with "Try again".
      waiting.current = { ...patch, ...waiting.current };
      setState("failed");
      toast.error(error);
      return;
    }
    if (Object.keys(waiting.current).length > 0) return void flush();
    setState("saved");
    queryClient.invalidateQueries({ queryKey: formKeys.list(orgId) });
  }
  const latest = useRef(flush);
  useEffect(() => {
    latest.current = flush;
  });
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (busy.current || Object.keys(waiting.current).length > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      void latest.current();
    };
  }, []);

  function change(patch: Partial<Form>) {
    setForm((f) => ({ ...f, ...patch }));
    const send = { ...patch };
    // These can't be empty; the last good one stays until they aren't.
    if (send.title !== undefined && !send.title.trim()) delete send.title;
    if (send.button !== undefined && !send.button.trim()) delete send.button;
    if (Object.keys(send).length === 0) return;
    waiting.current = { ...waiting.current, ...send };
    setState("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void latest.current(), 700);
  }

  return (
    <Tabs defaultValue="build" className="flex h-full min-h-0 flex-col gap-0">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 tone-wash border-b px-3 py-2 md:px-5">
        <Button asChild variant="ghost" size="icon-sm" title="All forms">
          <Link href={`/${orgSlug}/projects/${projectId}/forms`} aria-label="All forms">
            <ArrowLeft />
          </Link>
        </Button>
        <TabsList>
          <TabsTrigger value="build">Questions</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="answers">Responses</TabsTrigger>
        </TabsList>
        <div className="ml-auto flex items-center gap-2">
          {writable && (
            <span role="status" className="text-xs text-muted-foreground max-sm:sr-only">
              {state === "saved" ? "Saved" : state === "saving" ? "Saving…" : null}
              {state === "failed" && (
                <button type="button" onClick={flush} className="font-medium text-destructive underline">
                  Not saved. Try again
                </button>
              )}
            </span>
          )}
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={form.open} disabled={!writable} onCheckedChange={(open) => change({ open })} />
            {form.open ? "Open" : "Closed"}
          </label>
          <ShareForm form={form} myRole={initial.my_role} onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} />
        </div>
      </div>

      <TabsContent value="build" className="min-h-0 flex-1 overflow-y-auto">
        <Questions form={form} writable={writable} change={change} />
      </TabsContent>
      <TabsContent value="settings" className="min-h-0 flex-1 overflow-y-auto">
        <Settings form={form} writable={writable} change={change} />
      </TabsContent>
      <TabsContent value="answers" className="min-h-0 flex-1 overflow-y-auto">
        <FormAnswers form={form} />
      </TabsContent>
    </Tabs>
  );
}

type Change = (patch: Partial<Form>) => void;

function Questions({ form, writable, change }: { form: Form; writable: boolean; change: Change }) {
  const { orgId, projectId, role } = useProject();
  const queryClient = useQueryClient();
  const { fields } = useFields();
  const { data: labels = [] } = useQuery({ queryKey: ["labels", orgId], queryFn: () => fetchLabels(orgId) });
  const [added, setAdded] = useState<string | null>(null);
  const [newField, setNewField] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const { questions } = form;
  const set = (next: Question[]) => change({ questions: next });
  function add(q: Question) {
    if (questions.length >= 100) return void toast.error("A form can have up to 100 questions.");
    set([...questions, q]);
    setAdded(q.id);
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl items-start gap-6 p-4 md:p-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="space-y-3">
        <div className="space-y-1 rounded-xl border border-t-4 border-t-(--tone) bg-card p-5">
          <input
            aria-label="Form title"
            value={form.title}
            readOnly={!writable}
            maxLength={200}
            placeholder="Form title"
            onChange={(e) => change({ title: e.target.value })}
            className="w-full bg-transparent text-2xl font-semibold tracking-[-0.03em] outline-none placeholder:text-muted-foreground"
          />
          <textarea
            aria-label="Form description"
            value={form.description}
            readOnly={!writable}
            rows={1}
            maxLength={5000}
            placeholder={writable ? "Say what this form is for (optional)" : ""}
            onChange={(e) => change({ description: e.target.value })}
            className="field-sizing-content w-full resize-none bg-transparent text-sm text-muted-foreground outline-none"
          />
        </div>

        <DndContext
          id="form-questions"
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id) return;
            const at = (id: unknown) => questions.findIndex((q) => q.id === id);
            set(arrayMove(questions, at(active.id), at(over.id)));
          }}
        >
          <SortableContext items={questions.map((q) => q.id)} strategy={verticalListSortingStrategy}>
            {questions.map((q) => (
              <QuestionCard
                key={q.id}
                question={q}
                fields={fields}
                labels={labels}
                writable={writable}
                focus={added === q.id}
                onChange={(patch) => set(questions.map((x) => (x.id === q.id ? { ...x, ...patch } : x)))}
                onRemove={() => set(questions.filter((x) => x.id !== q.id))}
              />
            ))}
          </SortableContext>
        </DndContext>
        {questions.length === 0 && (
          <EmptyState title="No questions yet" text="Add the first one from the list on the right." />
        )}
      </div>

      {writable && (
        <aside aria-label="Add a question" className="space-y-5 rounded-xl border bg-card p-4 lg:sticky lg:top-6">
          <Palette title="Task details">
            {PROPERTIES.map((p) => (
              <Add
                key={p.to}
                name={p.name}
                used={questions.some((q) => q.to === p.to)}
                onClick={() => add(newQuestion({ to: p.to, label: p.label }))}
              />
            ))}
          </Palette>
          <Palette title="Your task fields">
            {fields.map((f) => (
              <Add
                key={f.id}
                name={f.name}
                hint={fieldTypeLabel(f.type)}
                used={questions.some((q) => q.field_id === f.id)}
                onClick={() => add(newQuestion({ to: "field", field_id: f.id, label: f.name }))}
              />
            ))}
            <Popover open={newField} onOpenChange={setNewField}>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" className="justify-start text-primary">
                  <Plus /> New field
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-[26rem] max-w-[calc(100vw-2rem)]">
                <p className="text-xs text-muted-foreground">
                  Added to every task in this project, and to this form.
                </p>
                <NewField
                  admin={canConfigureOrg(role)}
                  run={async (action) => {
                    const res = await action;
                    if (res.error) {
                      toast.error(res.error);
                      return false;
                    }
                    const known = new Set(fields.map((f) => f.id));
                    const all = await queryClient.fetchQuery({
                      queryKey: qk.fields(projectId),
                      queryFn: () => fetchFields(orgId, projectId),
                      staleTime: 0,
                    });
                    const made = all?.find((f) => !known.has(f.id));
                    if (made) add(newQuestion({ to: "field", field_id: made.id, label: made.name }));
                    setNewField(false);
                    return true;
                  }}
                />
              </PopoverContent>
            </Popover>
          </Palette>
          <Palette title="Other questions" text="Their answers go in the task's description.">
            {EXTRAS.map((e) => (
              <Add
                key={e.kind}
                name={e.name}
                onClick={() => add(newQuestion({ to: "answer", kind: e.kind, label: e.label }))}
              />
            ))}
          </Palette>
        </aside>
      )}
    </div>
  );
}

function Palette({ title, text, children }: { title: string; text?: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={title}>
      <p className="text-xs font-semibold">{title}</p>
      {text && <p className="text-xs text-muted-foreground">{text}</p>}
      <div className="mt-1.5 flex flex-col">{children}</div>
    </div>
  );
}

function Add({
  name,
  hint,
  used = false,
  onClick,
}: {
  name: string;
  hint?: string;
  /** Each detail of a task is asked once. */
  used?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={used}
      title={used ? "Already in the form" : `Add ${name}`}
      onClick={onClick}
      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition enabled:hover:bg-muted disabled:text-muted-foreground disabled:opacity-60"
    >
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {used ? (
        <span className="text-xs">Added</span>
      ) : (
        <>
          {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
          <Plus className="size-3.5 text-muted-foreground" />
        </>
      )}
    </button>
  );
}

/** The question as people will see it, for the example in its card. */
function shown(q: Question, field: CustomField | undefined, labels: TaskLabel[]): ShownQuestion {
  return {
    ...q,
    type:
      q.to === "field"
        ? (field?.type ?? "text")
        : q.to === "answer"
          ? (q.kind ?? "text")
          : (PROPERTIES.find((p) => p.to === q.to)?.type ?? "text"),
    options:
      q.to === "priority"
        ? PRIORITIES.filter((p) => p.value !== "none").map((p) => ({ id: p.value, name: p.label }))
        : q.to === "label"
          ? labels.map((l) => ({ id: l.id, name: l.name }))
          : (field?.options ?? []),
  };
}

function QuestionCard({
  question: q,
  fields,
  labels,
  writable,
  focus,
  onChange,
  onRemove,
}: {
  question: Question;
  fields: CustomField[];
  labels: TaskLabel[];
  writable: boolean;
  focus: boolean;
  onChange: (patch: Partial<Question>) => void;
  onRemove: () => void;
}) {
  const { setNodeRef, setActivatorNodeRef, listeners, attributes, transform, transition, isDragging } =
    useSortable({ id: q.id, disabled: !writable });
  const target = questionTarget(q, fields);
  const label = q.label || target || "Question";
  return (
    <div
      ref={setNodeRef}
      role="group"
      aria-label={label}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`group relative space-y-3 rounded-xl border bg-card p-5 ${isDragging ? "z-10 shadow-lg" : ""}`}
    >
      <div className="flex items-start gap-2">
        {writable && (
          <button
            ref={setActivatorNodeRef}
            type="button"
            aria-label={`Move ${label}`}
            title="Drag to move"
            className="-ml-3 mt-1 cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:bg-muted"
            {...attributes}
            {...listeners}
          >
            <GripVertical className="size-4" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <input
            autoFocus={focus}
            onFocus={(e) => focus && e.target.select()}
            aria-label="Question"
            value={q.label}
            readOnly={!writable}
            maxLength={300}
            placeholder={target ?? "Question"}
            onChange={(e) => onChange({ label: e.target.value })}
            className="w-full rounded bg-transparent font-semibold outline-none placeholder:text-muted-foreground"
          />
          <input
            aria-label="Help text"
            value={q.help}
            readOnly={!writable}
            maxLength={500}
            placeholder={writable ? "Add help text (optional)" : ""}
            onChange={(e) => onChange({ help: e.target.value })}
            className="w-full bg-transparent text-[13px] text-muted-foreground outline-none"
          />
        </div>
        <span
          title={target ? `The answer fills in: ${target}` : undefined}
          className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
        >
          {target ? (q.to === "answer" ? target : `→ ${target}`) : "Field deleted"}
        </span>
      </div>
      {target ? (
        <div inert className="opacity-70">
          <QuestionInput
            question={{ ...shown(q, fields.find((f) => f.id === q.field_id), labels), id: `example-${q.id}` }}
            value={undefined}
            disabled
          />
        </div>
      ) : (
        <p className="text-sm text-destructive">
          This task field was deleted, so people don&apos;t see the question. Remove it.
        </p>
      )}
      {writable && (
        <div className="flex items-center justify-end gap-3 border-t pt-3">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={q.required} onCheckedChange={(required) => onChange({ required })} />
            Required
          </label>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-destructive"
            aria-label={`Remove ${label}`}
            title="Remove question"
            onClick={onRemove}
          >
            <Trash2 />
          </Button>
        </div>
      )}
    </div>
  );
}

function Settings({ form, writable, change }: { form: Form; writable: boolean; change: Change }) {
  const { projectId, members } = useProject();
  const { data: statuses = [] } = useQuery({
    queryKey: qk.statuses(projectId),
    queryFn: () => fetchStatuses(projectId),
  });
  const status = statuses.some((s) => s.id === form.status_id) ? form.status_id! : openStatusId(statuses);
  return (
    <fieldset disabled={!writable} className="mx-auto w-full max-w-2xl space-y-8 p-4 md:p-6">
      <section className="space-y-4">
        <h2 className="font-semibold">Who can fill it in</h2>
        <div role="radiogroup" aria-label="Who can fill it in" className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["link", "Anyone with the link", "Customers and visitors, without an account."],
              ["workspace", "Workspace members", "They sign in, and the task shows who asked."],
            ] as const
          ).map(([value, name, text]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={form.audience === value}
              onClick={() => change({ audience: value })}
              className="rounded-xl border bg-card p-3 text-left transition hover:border-border-strong aria-checked:border-primary aria-checked:bg-accent"
            >
              <span className="block text-sm font-medium">{name}</span>
              <span className="text-xs text-muted-foreground">{text}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="font-semibold">The task it makes</h2>
          <p className="text-sm text-muted-foreground">
            The people below, and whoever made the form, are told about each response.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>Status</Label>
            <Select value={status ?? ""} disabled={!writable} onValueChange={(v) => v && change({ status_id: v })}>
              <SelectTrigger aria-label="Status" className="w-full bg-card">
                <SelectValue placeholder="No status" />
              </SelectTrigger>
              <SelectContent>
                {statuses.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    <span className="size-2.5 rounded-full" style={{ backgroundColor: s.color ?? "#94a3b8" }} />
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Priority, unless the form asks</Label>
            <Select
              value={form.priority}
              disabled={!writable}
              onValueChange={(v) => change({ priority: v as TaskPriority })}
            >
              <SelectTrigger aria-label="Priority" className="w-full bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORITIES.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    <PriorityFlag priority={p.value} showLabel />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label>Assign to</Label>
          <AssigneePicker
            value={form.assignee_ids}
            members={members}
            disabled={!writable}
            showNames
            onToggle={(id, on) =>
              change({ assignee_ids: on ? [...form.assignee_ids, id] : form.assignee_ids.filter((x) => x !== id) })
            }
          />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="font-semibold">Wording</h2>
        <div className="space-y-2">
          <Label htmlFor="form-button">Button</Label>
          <Input
            id="form-button"
            value={form.button}
            maxLength={40}
            onChange={(e) => change({ button: e.target.value })}
            className="max-w-60 bg-card"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="form-thanks">Message after sending</Label>
          <Textarea
            id="form-thanks"
            value={form.thanks}
            maxLength={1000}
            placeholder="Your answers were sent."
            onChange={(e) => change({ thanks: e.target.value })}
            className="bg-card"
          />
        </div>
      </section>
    </fieldset>
  );
}
