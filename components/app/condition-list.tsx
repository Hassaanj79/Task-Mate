"use client";

import { Fragment } from "react";
import { keepRules, orsOf, setOr, setRule, type Joined } from "@/lib/conditions";
import { cn } from "@/lib/utils";

/** The conditions of an automation, with AND or OR to choose between each two. */
export function ConditionList<R>({ value, onChange, children }: {
  value: Joined<R>;
  onChange: (value: Joined<R>) => void;
  /** One condition's own fields. */
  children: (rule: R, change: (rule: R) => void, remove: () => void) => React.ReactNode;
}) {
  const ors = orsOf(value);
  const mixed = value.match === "mixed";
  return (
    <div className="space-y-2">
      {value.rules.map((rule, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <div className={cn("flex items-center gap-2", mixed && !ors[i] && "border-l-2 border-primary/40 pl-3")}>
              <select
                aria-label={`How conditions ${i} and ${i + 1} go together`}
                className="h-7 rounded-md border bg-background px-1.5 text-xs font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={ors[i] ? "or" : "and"}
                onChange={(e) => onChange(setOr(value, i, e.target.value === "or"))}
              >
                <option value="and">AND</option>
                <option value="or">OR</option>
              </select>
              {ors[i] && <span aria-hidden className="h-px flex-1 bg-border" />}
            </div>
          )}
          <div className={cn(mixed && "border-l-2 border-primary/40 pl-3")}>
            {children(rule, (next) => onChange(setRule(value, i, next)), () => onChange(keepRules(value, (_, at) => at !== i)))}
          </div>
        </Fragment>
      ))}
      {mixed && (
        <p className="text-xs text-muted-foreground">
          Conditions joined by AND belong together, shown by the line beside them. It&apos;s enough that one of these groups is true.
        </p>
      )}
    </div>
  );
}
