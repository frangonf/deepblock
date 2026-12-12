import { describe, expect, it } from 'vitest';
import type { VarianceReport } from './api';
import { describeVarianceData } from './variance';

function report(data: VarianceReport['data']): VarianceReport {
  return { block_id: 'b', block_label: 'Work', variance_type: 'duration_mismatch', severity: 'high', suggestion: '', data };
}

describe('variance report facts', () => {
  it('names duration facts with a direction and a source', () => {
    expect(describeVarianceData(report({ planned_duration: 60, observed_duration: 120, variance_minutes: 60, duration_source: 'actual_duration' })))
      .toEqual(['Planned 1h', 'Actual 2h', '1h over', 'From reported minutes']);
    expect(describeVarianceData(report({ planned_duration: 90, observed_duration: 60, variance_minutes: 30, duration_source: 'actual_duration' })))
      .toEqual(['Planned 1h 30m', 'Actual 1h', '30 min under', 'From reported minutes']);
  });
  it('does not report a difference when planned and actual match', () => {
    expect(describeVarianceData(report({ planned_duration: 45, observed_duration: 45, variance_minutes: 0 }))).toEqual(['Planned 45 min', 'Actual 45 min']);
  });
  it('distinguishes self-rated focus from category match', () => {
    expect(describeVarianceData(report({ focus_score: 40, focus_threshold: 60, focus_source: 'focus_rating', focus_rating: 2 }))).toEqual(['Self-rated focus 2/5']);
    expect(describeVarianceData(report({ focus_score: 40, focus_threshold: 60, focus_source: 'focus_rating' }))).toEqual([]);
    expect(describeVarianceData(report({ focus_score: 40, focus_threshold: 60, focus_source: 'activitywatch' }))).toEqual(['Category match 40%']);
  });
  it('describes an overrun without raw keys or block identifiers', () => {
    expect(describeVarianceData(report({ next_block_id: 'abc123', next_block_label: 'Sync', overrun_minutes: 15, assumed_start: '09:00', duration_source: 'actual_duration' })))
      .toEqual(['Overran by 15 min', 'Reached into Sync', 'Assuming a 09:00 start', 'From reported minutes']);
  });
  it('omits an unrecognised duration source instead of showing its raw key', () => {
    expect(describeVarianceData(report({ overrun_minutes: 10, duration_source: 'some_new_source' }))).toEqual(['Overran by 10 min']);
  });
  it('returns nothing when no fact is recognised', () => {
    expect(describeVarianceData(report({ something_else: 1 }))).toEqual([]);
  });
});
