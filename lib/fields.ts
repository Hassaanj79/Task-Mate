import { format } from "date-fns";
import { toLocalDay } from "@/lib/dates";
import type { CustomField, FieldType, FieldValue } from "@/lib/database.types";

export const FIELD_TYPES: { value: FieldType; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
  { value: "select", label: "Dropdown" },
  { value: "multi_select", label: "Multi-select" },
  { value: "date", label: "Date" },
  { value: "checkbox", label: "Checkbox" },
  { value: "url", label: "Link" },
];
export const fieldTypeLabel = (t: FieldType) =>
  FIELD_TYPES.find((x) => x.value === t)?.label ?? t;

export const hasOptions = (t: FieldType) => t === "select" || t === "multi_select";

/** Options chosen, leaving out ones deleted since. */
export function chosenOptions(field: CustomField, value: FieldValue | undefined) {
  const ids = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  return field.options.filter((o) => ids.includes(o.id));
}

/** What a value looks like as text. "" when there's nothing to show. */
export function fieldText(field: CustomField, value: FieldValue | undefined): string {
  if (value === undefined) return "";
  switch (field.type) {
    case "select":
    case "multi_select":
      return chosenOptions(field, value)
        .map((o) => o.name)
        .join(", ");
    case "date":
      return format(toLocalDay(String(value)), "MMM d, yyyy");
    case "checkbox":
      return value ? "Yes" : "";
    case "number":
      return Number(value).toLocaleString("en-US", { maximumFractionDigits: 10 });
    default:
      return String(value);
  }
}

/** For sorting: null goes last. Options sort in their own order. */
export function fieldSortKey(
  field: CustomField,
  value: FieldValue | undefined,
): string | number | null {
  if (value === undefined) return null;
  if (field.type === "number") return Number(value);
  if (field.type === "checkbox") return value ? 1 : null;
  if (hasOptions(field.type)) {
    const first = chosenOptions(field, value)[0];
    return first ? field.options.indexOf(first) : null;
  }
  return String(value).toLowerCase();
}

/** What someone typed, as a value. null clears it; undefined isn't valid. */
export function parseFieldInput(type: FieldType, text: string): FieldValue | null | undefined {
  const t = text.trim();
  if (!t) return null;
  if (type === "number") {
    const n = Number(t.replace(/,/g, ""));
    return Number.isFinite(n) ? n : undefined;
  }
  if (type === "url") {
    const url = /^[a-z][a-z\d+.-]*:/i.test(t) && !/^[^/]+:\d/.test(t) ? t : `https://${t}`;
    return /^https?:\/\/[^\s/]+\S*$/i.test(url) ? url : undefined;
  }
  return t;
}
