import { translate } from '@/i18n';
import type { VarianceReport } from '@/lib/api';
import { formatMinutes } from '@/lib/utils';

/** Facts from a variance report's data, in reading order and without raw keys or identifiers. */
export function describeVarianceData(report: VarianceReport): string[] {
  const data = report.data;
  const number = (key: string) => (typeof data[key] === 'number' ? (data[key] as number) : null);
  const text = (key: string) => (typeof data[key] === 'string' ? (data[key] as string) : null);
  const facts: string[] = [];

  const planned = number('planned_duration');
  const actual = number('observed_duration');
  if (planned !== null) facts.push(translate('variance.planned', { duration: formatMinutes(planned) }));
  if (actual !== null) facts.push(translate('review.actual', { duration: formatMinutes(actual) }));
  if (planned !== null && actual !== null && planned !== actual) {
    facts.push(planned > actual ? translate('variance.under', { duration: formatMinutes(planned - actual) }) : translate('variance.over', { duration: formatMinutes(actual - planned) }));
  }

  const score = number('focus_score');
  const rating = number('focus_rating');
  if (text('focus_source') === 'focus_rating') {
    if (rating !== null) facts.push(translate('review.focusRatingSummary', { rating }));
  } else if (score !== null) {
    facts.push(translate('variance.categoryMatch', { score }));
  }

  const overrun = number('overrun_minutes');
  if (overrun !== null) facts.push(translate('variance.overranBy', { duration: formatMinutes(overrun) }));
  const nextLabel = text('next_block_label');
  if (nextLabel) facts.push(translate('variance.reachedInto', { label: nextLabel }));
  const assumedStart = text('assumed_start');
  if (assumedStart) facts.push(translate('variance.assumingAStart', { time: assumedStart }));

  const source = text('duration_source');
  const sourceLabel = source === 'actual_duration' ? translate('variance.reportedMinutes') : undefined;
  if (sourceLabel) facts.push(translate('variance.from', { source: sourceLabel }));
  return facts;
}
