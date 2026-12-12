//! A local, read-only estimate based only on explicit reports in completed days.
use crate::models::{Block, BlockStatus, BlockType};
use serde::Serialize;

#[derive(Default)]
pub(crate) struct Evidence {
    eligible: usize,
    days: usize,
    ratios: Vec<f64>,
}

#[derive(Serialize)]
pub struct Estimate {
    pub start: String,
    pub end: String,
    pub eligible: usize,
    pub reported: usize,
    pub days: usize,
    pub median_ratio: Option<f64>,
    pub suggested_minutes: Option<u16>,
}

impl Evidence {
    pub fn add_day(&mut self, project: &str, blocks: &[Block]) {
        let before = self.ratios.len();
        for block in blocks {
            if block.status == BlockStatus::Cancelled
                || block.block_type == BlockType::Break
                || block.duration == 0
                || block.metadata.get("project_id").and_then(|v| v.as_str()) != Some(project)
            {
                continue;
            }
            self.eligible += 1;
            if let Some(minutes) = block.actual_duration {
                self.ratios
                    .push(f64::from(minutes) / f64::from(block.duration));
            }
        }
        self.days += usize::from(self.ratios.len() > before);
    }

    pub fn summarize(mut self, start: String, end: String, minutes: u16) -> Estimate {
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
        Estimate {
            start,
            end,
            eligible: self.eligible,
            reported: n,
            days: self.days,
            median_ratio,
            suggested_minutes,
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
            "p",
            &[
                report(Some(0)),
                report(Some(45)),
                report(Some(60)),
                report(None),
                cancelled,
                rest,
            ],
        );
        sample.add_day("other", &[report(Some(1))]);
        let result = sample.summarize(String::new(), String::new(), 40);
        assert_eq!((result.eligible, result.reported, result.days), (4, 3, 1));
        assert_eq!(result.suggested_minutes, None);
        let mut sample = Evidence::default();
        sample.add_day("p", &[report(Some(0)), report(Some(45))]);
        sample.add_day("p", &[report(Some(60)), report(Some(45))]);
        let result = sample.summarize(String::new(), String::new(), 40);
        assert_eq!(result.median_ratio, Some(1.5));
        assert_eq!(result.suggested_minutes, Some(60));
    }
}
