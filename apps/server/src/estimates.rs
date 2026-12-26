//! Local estimates from voluntary reports in the last saved plans of past days.
use crate::models::{Block, BlockStatus, BlockType};
use serde::Serialize;

#[derive(Default)]
pub(crate) struct Evidence {
    eligible: usize,
    all: Sample,
    finished: Sample,
    with_interruptions: Sample,
}

#[derive(Default)]
struct Sample {
    days: usize,
    ratios: Vec<f64>,
}

#[derive(Serialize)]
pub struct Calibration {
    pub reported: usize,
    pub days: usize,
    pub median_ratio: Option<f64>,
    pub suggested_minutes: Option<u16>,
}

#[derive(Serialize)]
pub struct Estimate {
    pub start: String,
    pub end: String,
    pub eligible: usize,
    // Preserve the original project estimate response for existing clients.
    #[serde(flatten)]
    pub all: Calibration,
    pub finished: Calibration,
    pub with_interruptions: Calibration,
}

impl Sample {
    fn summarize(mut self, minutes: u16) -> Calibration {
        let n = self.ratios.len();
        let median_ratio = (n >= 3 && self.days >= 2).then(|| {
            self.ratios.sort_unstable_by(f64::total_cmp);
            (self.ratios[(n - 1) / 2] + self.ratios[n / 2]) / 2.0
        });
        // Keep zero reports as evidence, but never offer an empty or out-of-range task.
        let suggested_minutes = median_ratio
            .map(|r| (r * f64::from(minutes) / 5.0).round() * 5.0)
            .filter(|m| (15.0..=1440.0).contains(m) && *m != f64::from(minutes))
            .map(|m| m as u16);
        Calibration {
            reported: n,
            days: self.days,
            median_ratio,
            suggested_minutes,
        }
    }
}

impl Evidence {
    pub fn add_day(&mut self, project: Option<&str>, blocks: &[Block]) {
        let before = self.all.ratios.len();
        let finished_before = self.finished.ratios.len();
        let paired_before = self.with_interruptions.ratios.len();
        for block in blocks {
            if block.status == BlockStatus::Cancelled
                || block.block_type == BlockType::Break
                || block.duration == 0
                || block.metadata.get("project_id").and_then(|v| v.as_str()) != project
            {
                continue;
            }
            self.eligible += 1;
            let Some(minutes) = block.actual_duration else {
                continue;
            };
            let planned = f64::from(block.duration);
            let work = f64::from(minutes);
            self.all.ratios.push(work / planned);
            let finished = block
                .metadata
                .get("outcome_completed")
                .and_then(|v| v.as_bool())
                .unwrap_or(block.status == BlockStatus::Done);
            if !finished {
                continue;
            }
            self.finished.ratios.push(work / planned);
            // Pair reports on the same block. Missing interruption time never
            // implies zero, and separate medians must not be added together.
            if let Some(extra) = block
                .metadata
                .get("outcome_interruption_minutes")
                .and_then(|v| v.as_u64())
                .filter(|v| *v <= 1440)
            {
                self.with_interruptions
                    .ratios
                    .push((work + extra as f64) / planned);
            }
        }
        self.all.days += usize::from(self.all.ratios.len() > before);
        self.finished.days += usize::from(self.finished.ratios.len() > finished_before);
        self.with_interruptions.days +=
            usize::from(self.with_interruptions.ratios.len() > paired_before);
    }

    pub fn summarize(self, start: String, end: String, minutes: u16) -> Estimate {
        Estimate {
            start,
            end,
            eligible: self.eligible,
            all: self.all.summarize(minutes),
            finished: self.finished.summarize(minutes),
            with_interruptions: self.with_interruptions.summarize(minutes),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn report(minutes: Option<u16>) -> Block {
        Block::from_request(serde_json::from_value(serde_json::json!({"label":"Reading","start":"10:00","duration":30,"actual_duration":minutes,"metadata":{"project_id":"p"}})).unwrap(),&[])
    }
    #[test]
    fn enough_independent_days_and_only_explicit_same_project_reports() {
        let mut sample = Evidence::default();
        let mut cancelled = report(Some(125));
        cancelled.status = BlockStatus::Cancelled;
        let mut rest = report(Some(100));
        rest.block_type = BlockType::Break;
        sample.add_day(
            Some("p"),
            &[
                report(Some(0)),
                report(Some(45)),
                report(Some(60)),
                report(None),
                cancelled,
                rest,
            ],
        );
        sample.add_day(Some("other"), &[report(Some(1))]);
        let result = sample.summarize(String::new(), String::new(), 40);
        assert_eq!(
            (result.eligible, result.all.reported, result.all.days),
            (4, 3, 1)
        );
        assert_eq!(result.all.suggested_minutes, None);
        let mut sample = Evidence::default();
        sample.add_day(Some("p"), &[report(Some(0)), report(Some(45))]);
        sample.add_day(Some("p"), &[report(Some(60)), report(Some(45))]);
        let result = sample.summarize(String::new(), String::new(), 40);
        assert_eq!(result.all.median_ratio, Some(1.5));
        assert_eq!(result.all.suggested_minutes, Some(60));
    }

    fn finished(actual: u16, extra: Option<u16>) -> Block {
        let mut block = report(Some(actual));
        block.status = BlockStatus::Done;
        if let Some(extra) = extra {
            block.metadata.insert(
                "outcome_interruption_minutes".into(),
                serde_json::json!(extra),
            );
        }
        block
    }

    #[test]
    fn completion_and_interruption_samples_require_their_own_day_coverage() {
        let mut sample = Evidence::default();
        sample.add_day(
            Some("p"),
            &[
                finished(30, Some(0)),
                finished(45, Some(5)),
                finished(60, Some(5)),
            ],
        );
        let mut partial = finished(3, Some(10));
        partial
            .metadata
            .insert("outcome_completed".into(), serde_json::json!(false));
        sample.add_day(Some("p"), &[partial, finished(45, None)]);
        let result = sample.summarize(String::new(), String::new(), 60);
        assert_eq!(result.all.reported, 5);
        assert_eq!(result.finished.reported, 4);
        assert_eq!(result.finished.suggested_minutes, Some(90));
        assert_eq!(result.with_interruptions.reported, 3);
        assert_eq!(result.with_interruptions.days, 1);
        assert_eq!(result.with_interruptions.suggested_minutes, None);
    }

    #[test]
    fn outliers_cannot_dominate_a_paired_estimate_and_unknown_time_is_excluded() {
        let mut sample = Evidence::default();
        sample.add_day(Some("p"), &[finished(30, Some(0)), finished(45, Some(15))]);
        let mut missing = finished(15, Some(1));
        missing.actual_duration = None;
        sample.add_day(
            Some("p"),
            &[missing, finished(900, Some(20)), finished(15, None)],
        );
        let result = sample.summarize(String::new(), String::new(), 40);
        assert_eq!(result.with_interruptions.reported, 3);
        assert_eq!(result.with_interruptions.median_ratio, Some(2.0));
        assert_eq!(result.with_interruptions.suggested_minutes, Some(80));
        assert_eq!(result.finished.suggested_minutes, Some(50));
    }
}
