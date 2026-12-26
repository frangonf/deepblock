import { translate, displayValue } from '@/i18n';
import { formatMinutes } from "@/lib/utils";

function fieldValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "")
    return translate('comparison.notRecorded');
  if (field === "duration" || field === "actual_duration" || field === "interruption_minutes")
    return formatMinutes(Number(value));
  if (field === "focus_rating") return `${String(value)}/5`;
  if (field === "type" || field === "status" || typeof value === "boolean") return displayValue(String(value));
  if (Array.isArray(value))
    return value.length ? value.map((item) => fieldValue("", item)).join(", ") : displayValue("none");
  if (typeof value === "object")
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${displayValue(key)}: ${fieldValue("", item)}`)
      .join("; ") || displayValue("none");
  return String(value);
}

export function describeBlockChanges(
  details: Record<string, unknown>,
): string[] {
  return Object.entries(details).map(([field, value]) => {
    const label =
      field === "start"
        ? translate('comparison.startTime')
        : displayValue(field).charAt(0).toUpperCase() + displayValue(field).slice(1);
    if (
      value &&
      typeof value === "object" &&
      "before" in value &&
      "after" in value
    ) {
      const change = value as { before: unknown; after: unknown };
      return `${label}: ${fieldValue(field, change.before)} → ${fieldValue(field, change.after)}`;
    }
    return `${label}: ${fieldValue(field, value)}`;
  });
}
