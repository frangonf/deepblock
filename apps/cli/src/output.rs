use anyhow::Result;
use deepblock_server::messages::{spanish, text};
use deepblock_server::models::{Backlog, DayPlan, PlanReviewResponse};
use deepblock_server::models::{BacklogStatus, BlockType, VarianceSeverity, VarianceType};
use serde::Serialize;

pub fn print_json<T: Serialize>(value: &T) -> Result<()> {
    println!("{}", serde_json::to_string_pretty(value)?);
    Ok(())
}

pub fn print_plan(plan: &DayPlan) {
    println!("DeepBlock {}", plan.date);
    for revision in &plan.revisions {
        println!("{} {}", text("Revision", "Versión"), revision.id);
        if revision.blocks.is_empty() {
            println!("{}", text("  (no blocks)", "  (sin bloques)"));
            continue;
        }
        for block in &revision.blocks {
            let kind = match block.block_type {
                BlockType::Focus => text("Focus", "concentración"),
                BlockType::Shallow => text("Shallow", "superficial"),
                BlockType::Break => text("Break", "descanso"),
                BlockType::Urgent => text("Urgent", "urgente"),
            };
            println!(
                "  [{}] {} {} ({} min, {})",
                block.id, block.start, block.label, block.duration, kind
            );
        }
    }
}

pub fn print_status(status: &str, version: &str, pid: Option<u32>) {
    let label = text("status", "estado");
    if let Some(pid) = pid {
        println!("{label}: {status} (v{version}, pid {pid})");
    } else {
        println!("{label}: {status} (v{version})");
    }
}

pub fn print_backlog(backlog: &[Backlog]) {
    if backlog.is_empty() {
        println!("{}", text("Backlog is empty", "No hay tareas pendientes"));
        return;
    }

    for task in backlog {
        let status = match task.status {
            BacklogStatus::Todo => text("Todo", "por hacer"),
            BacklogStatus::InProgress => text("InProgress", "en curso"),
            BacklogStatus::Done => text("Done", "hecho"),
        };
        println!("[{}] {} ({status})", task.id, task.label);
    }
}

pub fn print_review(review: &PlanReviewResponse) {
    let count = review.summary.total_reports;
    let unit = if count == 1 {
        text("report", "informe")
    } else {
        text("reports", "informes")
    };
    println!(
        "{} {} {} {} · {count} {unit}",
        text("Plan review", "Revisión del plan"),
        review.date,
        text("revision", "versión"),
        review.revision_id
    );

    if review.reports.is_empty() {
        println!(
            "{}",
            text("No variance reports.", "No hay informes de desviaciones.")
        );
        return;
    }

    for report in &review.reports {
        if spanish() {
            let severity = match report.severity {
                VarianceSeverity::Low => "baja",
                VarianceSeverity::Medium => "media",
                VarianceSeverity::High => "alta",
            };
            let kind = match report.variance_type {
                VarianceType::DurationMismatch => "Diferencia de duración",
                VarianceType::FocusMismatch => "Diferencia de concentración",
                VarianceType::StartTimeDrift => "Diferencia de inicio",
                VarianceType::Overrun => "Exceso de tiempo",
            };
            let suggestion = match report.suggestion_code.as_deref() {
                Some("adjust_estimate") => "Revisa la duración estimada para este tipo de tarea.",
                Some("activity_mix") => {
                    "La actividad registrada muestra menos minutos en categorías de concentración de los previstos. No mide la atención ni la duración de la tarea."
                }
                Some("refine_focus") => {
                    "Acorta el bloque, reduce las distracciones o concreta la siguiente acción."
                }
                Some("check_overlap") => {
                    "Si la tarea empezó a la hora prevista, se solaparía con el siguiente bloque. Tenlo en cuenta al planificar."
                }
                _ => &report.suggestion,
            };
            println!(
                "- [{severity}] {kind} · {} · {suggestion}",
                report.block_label
            );
            continue;
        }
        println!(
            "- [{:?}] {:?} · {} · {}",
            report.severity, report.variance_type, report.block_label, report.suggestion
        );
    }
}
