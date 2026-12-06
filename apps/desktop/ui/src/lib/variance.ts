import type { VarianceReport } from '@/lib/api';
import { formatMinutes } from '@/lib/utils';

const durationSources: Record<string, string> = {
  actual_duration: 'reported minutes',
  activitywatch: 'computer activity',
};

/** Facts from a variance report's data, in reading order and without raw keys or identifiers. */
export function describeVarianceData(report: VarianceReport): string[] {
  const data = report.data;
  const number = (key: string) => (typeof data[key] === 'number' ? (data[key] as number) : null);
  const text = (key: string) => (typeof data[key] === 'string' ? (data[key] as string) : null);
  const facts: string[] = [];

  const planned = number('planned_duration');
  const actual = number('observed_duration');
  if (planned !== null) facts.push(`Planned ${formatMinutes(planned)}`);
  if (actual !== null) facts.push(`Actual ${formatMinutes(actual)}`);
  if (planned !== null && actual !== null && planned !== actual) {
    facts.push(planned > actual ? `${formatMinutes(planned - actual)} under` : `${formatMinutes(actual - planned)} over`);
  }

  const score = number('focus_score');
  if (score !== null) {
    // A self-rated focus of 1–5 is reported as a percentage (rating × 20).
    facts.push(text('focus_source') === 'focus_rating' ? `Self-rated focus ${score / 20}/5` : `Category match ${score}%`);
  }

  const overrun = number('overrun_minutes');
  if (overrun !== null) facts.push(`Overran by ${formatMinutes(overrun)}`);
  const nextLabel = text('next_block_label');
  if (nextLabel) facts.push(`Reached into ${nextLabel}`);
  const assumedStart = text('assumed_start');
  if (assumedStart) facts.push(`Assuming a ${assumedStart} start`);

  const source = text('duration_source');
  if (source) facts.push(`From ${durationSources[source] ?? source}`);
  return facts;
}
