use anyhow::{Result, anyhow, bail, ensure};
use chrono::{Days, NaiveDate};
use deepblock_server::{
    messages::text,
    models::{
        Block, BlockStatus, BlockType, DayPlan, ReplanOperation as Op, ReplanRequest, Revision,
        RevisionCopyMode, UpdateBlockRequest, today_string,
    },
    routes::plans::preview_replan,
};
use ratatui::crossterm::event::{KeyCode as Key, KeyEvent, KeyModifiers as Mod};

use crate::client::parse_block_type;

#[derive(Clone, Debug, PartialEq)]
pub enum Action {
    Stay,
    Quit,
    Save,
    Load(String),
}

pub struct Editor {
    pub id: Option<String>,
    pub value: String,
    pub cursor: usize,
}

pub struct Planner {
    pub plan: DayPlan,
    pub selected: usize,
    pub view: usize,
    pub editor: Option<Editor>,
    pub confirm: Option<Action>,
    pub message: String,
    pub operations: Vec<Vec<Op>>,
    redo: Vec<Vec<Op>>,
    draft: Option<Revision>,
    pub recovered_stale: bool,
}

pub fn kind(value: BlockType) -> &'static str {
    match value {
        BlockType::Focus => "focus",
        BlockType::Break => "break",
        BlockType::Shallow => "shallow",
        BlockType::Urgent => "urgent",
    }
}

fn minutes(start: &str) -> Result<u16> {
    let (h, m) = start
        .split_once(':')
        .ok_or_else(|| anyhow!(text("Use HH:MM", "Usa HH:MM")))?;
    let (h, m) = (h.parse::<u16>()?, m.parse::<u16>()?);
    ensure!(
        h < 24 && m < 60,
        "{}",
        text("Invalid time", "Hora no válida")
    );
    Ok(h * 60 + m)
}

pub fn fixed(block: &Block) -> bool {
    block
        .metadata
        .get("fixed_time")
        .and_then(|v| v.as_bool())
        .unwrap_or(block.status == BlockStatus::Confirmed)
}

// An indirect displacement must also respect protected time.
fn protect(before: &Revision, after: &Revision) -> Result<()> {
    for old in before
        .blocks
        .iter()
        .filter(|b| fixed(b) && b.status != BlockStatus::Cancelled)
    {
        let Some(now) = after.blocks.iter().find(|b| b.id == old.id) else {
            continue;
        };
        ensure!(
            old.start == now.start && old.duration == now.duration,
            "{} {}",
            text("Fixed time for", "Hora fija de"),
            old.label
        );
        let start = minutes(&old.start)?;
        for other in after
            .blocks
            .iter()
            .filter(|b| b.id != old.id && b.status != BlockStatus::Cancelled)
        {
            if before
                .blocks
                .iter()
                .any(|b| b.id == other.id && b.start == other.start && b.duration == other.duration)
            {
                continue;
            }
            let other_start = minutes(&other.start)?;
            ensure!(
                other_start >= start.saturating_add(old.duration)
                    || start >= other_start.saturating_add(other.duration),
                "{} {}",
                text("Conflicts with", "En conflicto con"),
                old.label
            );
        }
    }
    Ok(())
}

impl Planner {
    pub fn new(plan: DayPlan) -> Result<Self> {
        let view = plan
            .revisions
            .len()
            .checked_sub(1)
            .ok_or_else(|| anyhow!(text("Missing revision", "Falta la revisión")))?;
        Ok(Self {
            plan,
            view,
            selected: 0,
            editor: None,
            confirm: None,
            message: String::new(),
            operations: vec![],
            redo: vec![],
            draft: None,
            recovered_stale: false,
        })
    }

    pub fn resume(&mut self, base: Revision, groups: Vec<Vec<Op>>) -> Result<()> {
        ensure!(
            !groups.is_empty() && groups.iter().all(|g| !g.is_empty()),
            "Empty draft"
        );
        let stale = self.plan.active_revision() != Some(&base);
        let mut original = self.plan.clone();
        *original
            .active_revision_mut()
            .ok_or_else(|| anyhow!("Missing base"))? = base;
        let mut loaded = Self::new(original)?;
        loaded.operations = groups;
        loaded.refresh("", false)?;
        self.operations = loaded.operations;
        self.draft = loaded.draft;
        self.view = self.last();
        self.recovered_stale = stale;
        self.message = if stale {
            Self::stale_message()
        } else {
            text(
                "Draft recovered. Review before saving.",
                "Borrador recuperado. Revísalo antes de guardar.",
            )
        }
        .to_owned();
        Ok(())
    }

    pub fn stale_message() -> &'static str {
        text(
            "Recovered draft differs from saved base. Read only. r to reload.",
            "La base del borrador recuperado cambió. Solo lectura. r para recargar.",
        )
    }

    pub fn last(&self) -> usize {
        self.plan.revisions.len() - 1 + usize::from(self.draft.is_some())
    }

    pub fn revision(&self) -> &Revision {
        self.plan
            .revisions
            .get(self.view)
            .or(self.draft.as_ref())
            .unwrap_or(&self.plan.revisions[0])
    }

    pub fn dirty(&self) -> bool {
        self.draft.is_some()
    }

    pub fn editable(&self) -> bool {
        !self.recovered_stale && self.view == self.last() && self.plan.date >= today_string()
    }

    pub fn request(&self) -> ReplanRequest {
        ReplanRequest {
            base_revision: self.plan.active_revision().cloned(),
            copy_mode: Some(RevisionCopyMode::All),
            operations: self.operations.iter().flatten().cloned().collect(),
            reason: Some(text("Terminal plan", "Plan del terminal").to_owned()),
        }
    }

    fn select_id(&mut self, id: &str) {
        let blocks = &self.revision().blocks;
        self.selected = blocks
            .iter()
            .position(|b| b.id == id)
            .unwrap_or_else(|| self.selected.min(blocks.len().saturating_sub(1)));
    }

    fn refresh(&mut self, id: &str, check: bool) -> Result<()> {
        let draft = if self.operations.is_empty() {
            None
        } else {
            let mut plan = preview_replan(&self.plan, self.request())?;
            if check && let Some(next) = plan.active_revision() {
                protect(self.revision(), next)?;
            }
            plan.revisions.pop()
        };
        self.draft = draft;
        self.view = self.last();
        self.select_id(id);
        Ok(())
    }

    fn stage(&mut self, op: Op) -> Result<()> {
        let id = match &op {
            Op::Create { block_id, .. } => block_id.clone().unwrap_or_default(),
            Op::Delete { block_id } | Op::Update { block_id, .. } => block_id.clone(),
        };
        self.stage_group(vec![op], &id)
    }

    fn stage_group(&mut self, ops: Vec<Op>, id: &str) -> Result<()> {
        self.operations.push(ops);
        if let Err(e) = self.refresh(id, true) {
            self.operations.pop();
            return Err(e);
        }
        Ok(())
    }

    fn edit_key(&mut self, key: KeyEvent) -> Result<()> {
        let Some(editor) = &mut self.editor else {
            return Ok(());
        };
        let control = key.modifiers.contains(Mod::CONTROL);
        let at = editor.cursor;
        let prev = editor.value[..at]
            .char_indices()
            .next_back()
            .map(|(i, _)| i)
            .unwrap_or(0);
        let next = editor.value[at..]
            .chars()
            .next()
            .map_or(at, |c| at + c.len_utf8());
        match key.code {
            Key::Esc => self.editor = None,
            Key::Left => editor.cursor = prev,
            Key::Right => editor.cursor = next,
            Key::Home => editor.cursor = 0,
            Key::End => editor.cursor = editor.value.len(),
            Key::Backspace => {
                editor.value.drain(prev..at);
                editor.cursor = prev;
            }
            Key::Delete => {
                editor.value.drain(at..next);
            }
            Key::Char('u') if control => {
                editor.value.clear();
                editor.cursor = 0;
            }
            Key::Char(c) if !control && !c.is_control() => {
                editor.value.insert(at, c);
                editor.cursor += c.len_utf8();
            }
            Key::Enter => {
                let mut words = editor.value.split_whitespace();
                let start = words.next().unwrap_or_default();
                let duration = words.next().unwrap_or_default().parse::<u16>().ok();
                let ty = words.next().unwrap_or_default();
                let label = words.collect::<Vec<_>>().join(" ");
                ensure!(
                    duration.is_some() && !label.is_empty(),
                    "{}",
                    text(
                        "Enter time, minutes, type and label",
                        "Indica hora, minutos, tipo y título"
                    )
                );
                let fields = UpdateBlockRequest {
                    start: Some(start.to_owned()),
                    duration,
                    block_type: Some(parse_block_type(ty)?),
                    label: Some(label),
                    ..Default::default()
                };
                let op = if let Some(id) = editor.id.clone() {
                    Op::Update {
                        block_id: id,
                        payload: fields,
                    }
                } else {
                    Op::Create {
                        block_id: Some(format!("draft-{}", self.operations.len())),
                        fields,
                    }
                };
                self.stage(op)?;
                self.redo.clear();
                self.editor = None;
            }
            _ => {}
        }
        Ok(())
    }

    pub fn handle(&mut self, key: KeyEvent) -> Result<Action> {
        self.message.clear();
        let control = key.modifiers.contains(Mod::CONTROL);
        if key.modifiers.intersects(Mod::ALT | Mod::SUPER)
            || (control && !matches!(key.code, Key::Char('c' | 's' | 'u' | 'z')))
        {
            return Ok(Action::Stay);
        }
        if let Some(action) = self.confirm.take() {
            return Ok(if key.code == Key::Char('y') {
                action
            } else {
                Action::Stay
            });
        }
        if self.editor.is_some() {
            if control && key.code == Key::Char('c') {
                self.editor = None;
            } else {
                self.edit_key(key)?;
            }
            return Ok(Action::Stay);
        }
        let count = self.revision().blocks.len();
        let current = self.revision().blocks.get(self.selected).cloned();
        let id = current.as_ref().map(|b| b.id.as_str()).unwrap_or_default();
        let code = if control {
            match key.code {
                Key::Char('c') => Key::Esc,
                Key::Char('z') => Key::Char('u'),
                Key::Char('s') => key.code,
                _ => return Ok(Action::Stay),
            }
        } else {
            key.code
        };
        if self.recovered_stale
            && !matches!(
                code,
                Key::Char('q' | 'r' | 'j' | 'k')
                    | Key::Esc
                    | Key::Up
                    | Key::Down
                    | Key::Home
                    | Key::End
                    | Key::Left
                    | Key::Right
            )
        {
            bail!(Self::stale_message());
        }
        match code {
            Key::Char('q') | Key::Esc => {
                if !self.dirty() {
                    return Ok(Action::Quit);
                }
                self.confirm = Some(Action::Quit);
            }
            Key::Char('r') => {
                let load = Action::Load(self.plan.date.clone());
                if !self.dirty() {
                    return Ok(load);
                }
                self.confirm = Some(load);
            }
            Key::Char('[' | ']' | 't') => {
                ensure!(
                    !self.dirty(),
                    "{}",
                    text(
                        "Save or discard this draft first",
                        "Guarda o descarta el borrador primero"
                    )
                );
                let date = NaiveDate::parse_from_str(&self.plan.date, "%Y-%m-%d")?;
                let dest = match code {
                    Key::Char('[') => date.checked_sub_days(Days::new(1)),
                    Key::Char(']') => date.checked_add_days(Days::new(1)),
                    _ => return Ok(Action::Load(today_string())),
                };
                if let Some(date) = dest {
                    return Ok(Action::Load(date.to_string()));
                }
            }
            Key::Up | Key::Char('k') => self.selected = self.selected.saturating_sub(1),
            Key::Down | Key::Char('j') => {
                self.selected = (self.selected + 1).min(count.saturating_sub(1))
            }
            Key::Home => self.selected = 0,
            Key::End => self.selected = count.saturating_sub(1),
            Key::Left | Key::Right => {
                self.view = if code == Key::Left {
                    self.view.saturating_sub(1)
                } else {
                    (self.view + 1).min(self.last())
                };
                self.select_id(id);
            }
            _ if !self.editable() => bail!(
                "{}",
                text(
                    "Read only. Use → for the latest revision",
                    "Solo lectura. Usa → para ir a la última revisión"
                )
            ),
            Key::Char('s') if self.dirty() => return Ok(Action::Save),
            Key::Char('u') => {
                if let Some(op) = self.operations.pop() {
                    self.redo.push(op);
                    self.refresh(id, false)?;
                }
            }
            Key::Char('U') => {
                if let Some(group) = self.redo.pop() {
                    self.stage_group(group, id)?;
                }
            }
            Key::Char('>') => {
                // Shift from the end back so touching blocks are moved only once.
                let mut group = Vec::new();
                for b in self.revision().blocks.iter().skip(self.selected).rev() {
                    if fixed(b) || b.status == BlockStatus::Cancelled {
                        continue;
                    }
                    let start = minutes(&b.start)? + 15;
                    group.push(Op::Update {
                        block_id: b.id.clone(),
                        payload: UpdateBlockRequest {
                            start: Some(format!("{:02}:{:02}", start / 60, start % 60)),
                            ..Default::default()
                        },
                    });
                }
                if !group.is_empty() {
                    self.stage_group(group, id)?;
                    self.redo.clear();
                }
            }
            Key::Char('a' | 'e') => {
                let (block_id, value) = if code == Key::Char('e') {
                    let Some(b) = current else {
                        return Ok(Action::Stay);
                    };
                    (
                        Some(b.id),
                        format!(
                            "{} {} {} {}",
                            b.start,
                            b.duration,
                            kind(b.block_type),
                            b.label
                        ),
                    )
                } else {
                    let start = if let Some(b) = current {
                        minutes(&b.start)?.saturating_add(b.duration).min(1410)
                    } else {
                        540
                    };
                    (
                        None,
                        format!("{:02}:{:02} 30 focus ", start / 60, start % 60),
                    )
                };
                self.editor = Some(Editor {
                    id: block_id,
                    cursor: value.len(),
                    value,
                });
            }
            Key::Char(c @ ('d' | 'J' | 'K' | '+' | '-')) => {
                let Some(b) = current else {
                    return Ok(Action::Stay);
                };
                let mut payload = UpdateBlockRequest::default();
                if c == 'J' || c == 'K' {
                    let start = i32::from(minutes(&b.start)?) + if c == 'J' { 15 } else { -15 };
                    ensure!(
                        start >= 0,
                        "{}",
                        text("Before midnight", "Antes de medianoche")
                    );
                    payload.start = Some(format!("{:02}:{:02}", start / 60, start % 60));
                } else if c != 'd' {
                    payload.duration = Some(if c == '+' {
                        b.duration.saturating_add(15)
                    } else {
                        b.duration.saturating_sub(15)
                    });
                }
                self.stage(if c == 'd' {
                    Op::Delete { block_id: b.id }
                } else {
                    Op::Update {
                        block_id: b.id,
                        payload,
                    }
                })?;
                self.redo.clear();
            }
            _ => {}
        }
        Ok(Action::Stay)
    }
}
