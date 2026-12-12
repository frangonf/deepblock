use super::planner::{Action, Planner, fixed, kind};
use deepblock_server::{
    messages::text,
    models::{BlockStatus, Revision},
};
use ratatui::{
    Frame,
    layout::{Constraint, Layout, Rect},
    style::{Color, Modifier, Style},
    text::{Line, Span},
    widgets::{Block, Borders, Paragraph},
};

fn clean(s: &str) -> String {
    s.chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect()
}

fn time_bar(start: &str, duration: u16) -> String {
    let Some((hours, minutes)) = start.split_once(':') else {
        return String::new();
    };
    let (Ok(hours), Ok(minutes)) = (hours.parse::<usize>(), minutes.parse::<usize>()) else {
        return String::new();
    };
    if hours > 23 || minutes > 59 {
        return String::new();
    }
    let begin = hours * 60 + minutes;
    let end = begin + usize::from(duration);
    (0..24)
        .map(|h| {
            if (h + 1) * 60 > begin && h * 60 < end {
                if h * 60 >= begin && (h + 1) * 60 <= end {
                    '█'
                } else {
                    '▪'
                }
            } else if h % 6 == 0 {
                '│'
            } else {
                '·'
            }
        })
        .collect()
}

fn pane(
    frame: &mut Frame,
    area: Rect,
    rev: &Revision,
    selected: usize,
    current: bool,
    draft: bool,
) {
    let accent = if current {
        Color::Cyan
    } else {
        Color::DarkGray
    };
    let label = if draft {
        text("Draft", "Borrador")
    } else {
        text("Revision", "Revisión")
    };
    let total = rev.blocks.len();
    let height = usize::from(area.height.saturating_sub(2));
    let offset = selected
        .saturating_sub(height / 2)
        .min(total.saturating_sub(height));
    let count = if total == 0 { 0 } else { selected + 1 };
    let border = Block::default()
        .borders(Borders::ALL)
        .border_style(Style::new().fg(accent))
        .title(format!(
            " {label} {}   {count}/{total}   {} ",
            clean(&rev.id),
            clean(rev.reason.as_deref().unwrap_or_default())
        ));
    let inner = border.inner(area);
    frame.render_widget(border, area);
    let mut rows = Vec::new();
    if total == 0 {
        rows.push(Line::from(text("  Open day", "  Día libre")));
    }
    for (index, b) in rev.blocks.iter().enumerate().skip(offset).take(height) {
        let marker = if b.status == BlockStatus::Cancelled {
            "×"
        } else if b.status == BlockStatus::Done {
            "✓"
        } else if fixed(b) {
            "◆"
        } else {
            " "
        };
        let color = match kind(b.block_type) {
            "focus" => Color::Cyan,
            "break" => Color::Green,
            "urgent" => Color::Red,
            _ => Color::Yellow,
        };
        let kind_label = if inner.width >= 46 {
            format!(" {:7}", kind(b.block_type))
        } else {
            String::new()
        };
        let mut line = Line::from(vec![
            Span::raw(format!(
                " {} {} {:>3}m ",
                marker,
                clean(&b.start),
                b.duration
            )),
            Span::styled(
                if inner.width >= 72 {
                    time_bar(&b.start, b.duration)
                } else {
                    String::new()
                },
                Style::new().fg(color),
            ),
            Span::styled(kind_label, Style::new().fg(color)),
            Span::raw(format!(" {}", clean(&b.label))),
        ]);
        if index == selected {
            line = line.style(if current {
                Style::new()
                    .bg(Color::DarkGray)
                    .fg(Color::White)
                    .add_modifier(Modifier::BOLD)
            } else {
                Style::new().add_modifier(Modifier::UNDERLINED)
            });
        }
        rows.push(line);
    }
    frame.render_widget(Paragraph::new(rows), inner);
}

pub fn draw(frame: &mut Frame, p: &Planner, busy: Option<&str>) {
    let area = frame.area();
    let [header, body, status, keys] = Layout::vertical([
        Constraint::Length(1),
        Constraint::Min(1),
        Constraint::Length(1),
        Constraint::Length(2),
    ])
    .areas(area);
    let mode = if p.dirty() {
        text("UNSAVED", "SIN GUARDAR")
    } else if !p.editable() {
        text("READ ONLY", "SOLO LECTURA")
    } else {
        text("Saved", "Guardado")
    };
    frame.render_widget(
        Paragraph::new(Line::from(vec![
            Span::styled(
                " DeepBlock  ",
                Style::new().fg(Color::Cyan).add_modifier(Modifier::BOLD),
            ),
            Span::raw(format!("{}    ", p.plan.date)),
            Span::styled(
                mode,
                Style::new().fg(if p.dirty() {
                    Color::Yellow
                } else {
                    Color::Green
                }),
            ),
            Span::raw(format!("    {}/{}", p.view + 1, p.last() + 1)),
        ])),
        header,
    );
    let current = p.revision();
    let target = if area.width >= 104 && p.view > 0 {
        let [left, right] =
            Layout::horizontal([Constraint::Percentage(50), Constraint::Percentage(50)])
                .areas(body);
        let previous = &p.plan.revisions[p.view - 1];
        let index = current
            .blocks
            .get(p.selected)
            .and_then(|b| previous.blocks.iter().position(|old| old.id == b.id))
            .unwrap_or(p.selected.min(previous.blocks.len().saturating_sub(1)));
        pane(frame, left, previous, index, false, false);
        right
    } else {
        body
    };
    pane(
        frame,
        target,
        current,
        p.selected,
        true,
        p.dirty() && p.view == p.last(),
    );
    let message = if let Some(action) = &p.confirm {
        if action == &Action::Quit {
            text("Discard draft and quit? y / n", "¿Descartar y salir? y / n")
        } else {
            text(
                "Discard draft and reload? y / n",
                "¿Descartar y recargar? y / n",
            )
        }
    } else if p.recovered_stale {
        Planner::stale_message()
    } else if !p.message.is_empty() {
        &p.message
    } else {
        text(
            " ↑↓ select   ←→ revisions   [ ] day   t today   r reload   q quit",
            " ↑↓ elegir   ←→ revisiones   [ ] día   t hoy   r recargar   q salir",
        )
    };
    frame.render_widget(
        Paragraph::new(clean(busy.unwrap_or(message))).style(Style::new().fg(Color::Yellow)),
        status,
    );
    if let Some(editor) = &p.editor {
        let [value, hint] =
            Layout::vertical([Constraint::Length(1), Constraint::Length(1)]).areas(keys);
        let cursor = Line::from(clean(&editor.value[..editor.cursor])).width() as u16;
        let scroll = cursor.saturating_sub(value.width.saturating_sub(1));
        frame.render_widget(
            Paragraph::new(clean(&editor.value)).scroll((0, scroll)),
            value,
        );
        if value.width > 0 && value.height > 0 {
            frame.set_cursor_position((value.x + cursor - scroll, value.y));
        }
        frame.render_widget(Paragraph::new(text("HH:MM min focus|shallow|urgent|break label · Enter apply · Esc cancel · Ctrl+U clear","HH:MM min focus|shallow|urgent|break título · Intro aplicar · Esc cancelar")),hint);
    } else {
        let shortcuts = if p.editable() {
            text(
                " a add   e edit   d remove   J/K shift 15m   +/- resize   u/U undo/redo\n s save   > shift rest 15m   ◆ fixed   ✓ done   × cancelled",
                " a añadir   e editar   d quitar   J/K mover 15m   +/- duración   u/U deshacer/rehacer\n s guardar   > aplazar resto 15m   ◆ fijo   ✓ hecho   × cancelado",
            )
        } else {
            text(
                " Use → to return to the latest revision. Past days are read only.",
                " Usa → para volver a la última revisión. Los días pasados son de solo lectura.",
            )
        };
        frame.render_widget(Paragraph::new(shortcuts), keys);
    }
}
