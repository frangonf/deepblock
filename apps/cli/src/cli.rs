use clap::{Parser, Subcommand};

#[derive(Debug, Parser)]
#[command(
    name = "deepb",
    about = "Plan and review your day locally with DeepBlock",
    version
)]
pub struct Cli {
    #[arg(long, global = true, env = "DEEPBLOCK_SERVER_URL")]
    pub server: Option<String>,
    #[arg(long, global = true)]
    pub json: bool,
    #[command(subcommand)]
    pub command: Option<Command>,
}

#[derive(Debug, Subcommand)]
pub enum Command {
    /// Open the interactive day planner.
    Tui {
        #[arg(long)]
        date: Option<String>,
    },
    /// Preview a JSON batch on stdin. Use --apply to save one revision. Can move fixed times.
    Replan {
        #[arg(long)]
        date: Option<String>,
        #[arg(long)]
        apply: bool,
        /// Prepare a replay-safe JSON batch. With --apply, read its preview from stdin.
        #[arg(long)]
        receipt: bool,
    },
    /// Inspect saved moves, repeats and task sessions.
    Transactions {
        #[command(subcommand)]
        command: TransactionCommand,
    },
    /// Read saved block changes and optional agent labels for a date.
    Audit {
        #[arg(long)]
        date: Option<String>,
        #[arg(long)]
        agent: Option<String>,
        #[arg(long)]
        submission_id: Option<String>,
    },
    /// Annotate voluntary feedback without revising the schedule.
    Outcome {
        block_id: String,
        #[arg(long)]
        date: Option<String>,
        #[arg(long, conflicts_with = "clear_actual_duration")]
        actual_duration: Option<u16>,
        #[arg(long, conflicts_with = "clear_interruption_minutes")]
        interruption_minutes: Option<u16>,
        #[arg(long, conflicts_with = "clear_focus_rating")]
        focus_rating: Option<u8>,
        #[arg(long, conflicts_with = "clear_completed", action = clap::ArgAction::Set)]
        completed: Option<bool>,
        #[arg(long)]
        clear_actual_duration: bool,
        #[arg(long)]
        clear_interruption_minutes: bool,
        #[arg(long)]
        clear_focus_rating: bool,
        #[arg(long)]
        clear_completed: bool,
    },
    /// Offline migration, export and recovery (stop the server first).
    Storage {
        #[command(subcommand)]
        command: StorageCommand,
    },
    List {
        #[arg(long)]
        date: Option<String>,
    },
    Add {
        #[arg(long)]
        date: Option<String>,
        label: String,
        #[arg(long)]
        start: String,
        #[arg(long)]
        duration: u16,
        #[arg(long = "type", default_value = "shallow")]
        block_type: String,
    },
    Edit {
        #[arg(long)]
        date: Option<String>,
        block_id: String,
        #[arg(long)]
        label: Option<String>,
        #[arg(long)]
        start: Option<String>,
        #[arg(long)]
        duration: Option<u16>,
        #[arg(long = "type", value_parser = ["focus", "shallow", "urgent", "break"])]
        block_type: Option<String>,
        #[arg(long, value_parser = ["proposed", "confirmed", "cancelled", "done"])]
        status: Option<String>,
        #[arg(long)]
        focus_rating: Option<u8>,
        #[arg(long)]
        actual_duration: Option<u16>,
        #[arg(long)]
        next_action: Option<String>,
        #[arg(long)]
        content_path: Option<String>,
    },
    Delete {
        #[arg(long)]
        date: Option<String>,
        block_id: String,
    },
    /// Swap a block with the one before or after it. Other blocks keep their times.
    Move {
        #[arg(long)]
        date: Option<String>,
        block_id: String,
        #[arg(value_parser = ["up", "down"])]
        direction: String,
    },
    Reposition {
        #[arg(long)]
        date: Option<String>,
        block_id: String,
        #[arg(long)]
        start: String,
    },
    Artifact {
        #[arg(long, global = true)]
        date: Option<String>,
        #[command(subcommand)]
        command: ArtifactCommand,
    },
    Revise {
        #[arg(long)]
        reason: Option<String>,
        #[arg(long, value_parser = ["all", "from_now", "empty"])]
        copy_mode: Option<String>,
    },
    Compare {
        #[arg(long)]
        date: Option<String>,
        #[arg(long)]
        base: Option<String>,
        #[arg(long)]
        compare: Option<String>,
    },
    Undo,
    Redo,
    Note {
        #[command(subcommand)]
        command: NoteCommand,
    },
    /// Read projects and goals. Use --apply with {base,catalog} on stdin to save.
    Catalog {
        #[arg(long)]
        apply: bool,
    },
    /// List free time in saved plans over up to 31 days.
    Capacity {
        #[arg(long)]
        date: Option<String>,
        #[arg(long)]
        through: Option<String>,
        #[arg(long, default_value = "09:00")]
        from: String,
        #[arg(long, default_value = "17:00")]
        until: String,
    },
    /// Send proposed sessions for review or check the inbox.
    Proposals {
        #[command(subcommand)]
        command: ProposalCommand,
    },
    /// Preview task sessions from JSON on stdin. Use --apply with the preview to save.
    Sessions {
        #[arg(long)]
        apply: bool,
    },
    Backlog {
        #[command(subcommand)]
        command: BacklogCommand,
    },
    Config {
        #[command(subcommand)]
        command: ConfigCommand,
    },
    Mode {
        #[arg(value_parser = ["focus", "reflect"])]
        mode: Option<String>,
    },
    Aw {
        #[command(subcommand)]
        command: AwCommand,
    },
    Serve {
        #[arg(long)]
        host: Option<String>,
        #[arg(long)]
        port: Option<u16>,
    },
    Status,
    Stop,
    Review {
        #[arg(long)]
        date: Option<String>,
    },
    /// Preview an earlier schedule. Use --apply to append it as a new revision.
    RestoreRevision {
        source: String,
        /// Limit the restore to this block ID. Repeat to select more blocks.
        #[arg(long = "block", value_name = "ID")]
        blocks: Vec<String>,
        #[arg(long)]
        date: Option<String>,
        #[arg(long)]
        apply: bool,
    },
    Check,
    Open,
}

#[derive(Debug, Subcommand)]
pub enum TransactionCommand {
    List {
        #[arg(long)]
        date: Option<String>,
        #[arg(long)]
        submission_id: Option<String>,
        #[arg(long)]
        before: Option<i64>,
        #[arg(long, default_value_t = 25)]
        limit: u16,
    },
    /// Preview a reversal. With --apply, pass the saved preview on stdin.
    Undo {
        id: String,
        #[arg(long, conflicts_with = "apply")]
        preview: bool,
        #[arg(long)]
        apply: bool,
    },
    Show {
        id: String,
    },
}

#[derive(Debug, Subcommand)]
pub enum StorageCommand {
    /// Write a portable folder of plain JSON, Markdown and TOML.
    ExportText {
        destination: std::path::PathBuf,
    },
    Export {
        destination: std::path::PathBuf,
    },
    Backup {
        destination: std::path::PathBuf,
    },
    Import {
        source: std::path::PathBuf,
        destination: std::path::PathBuf,
    },
    Restore {
        source: std::path::PathBuf,
        destination: std::path::PathBuf,
    },
}

#[derive(Debug, Subcommand)]
pub enum ArtifactCommand {
    Add { block_id: String, artifact: String },
    Remove { block_id: String, artifact: String },
}

#[derive(Debug, Subcommand)]
pub enum NoteCommand {
    Ensure,
    Show {
        #[arg(long)]
        date: Option<String>,
    },
    Save {
        #[arg(long)]
        date: Option<String>,
        #[arg(long)]
        content: String,
        #[arg(long)]
        base_version: Option<String>,
    },
}

#[derive(Debug, Subcommand)]
pub enum ProposalCommand {
    /// Submit a labelled sessions proposal from stdin without changing any plans.
    Submit,
    /// List pending and recent decisions.
    List,
    /// Read one proposal by ID.
    Show { id: String },
}

#[derive(Debug, Subcommand)]
pub enum BacklogCommand {
    /// Save a task details patch from {base,details} on stdin.
    Details,
    List,
    Add {
        label: String,
    },
    Update {
        task_id: String,
        #[arg(value_parser = ["todo", "inprogress", "done"])]
        status: String,
    },
    Delete {
        task_id: String,
    },
}

#[derive(Debug, Subcommand)]
pub enum ConfigCommand {
    Get,
    Set {
        #[arg(long)]
        notifications_enabled: Option<bool>,
        #[arg(long)]
        notify_minutes_before: Option<u16>,
        #[arg(long)]
        notify_on_block_start: Option<bool>,
        #[arg(long)]
        notify_on_block_end: Option<bool>,
    },
}

#[derive(Debug, Subcommand)]
pub enum AwCommand {
    Status,
    Doctor,
}

impl Cli {
    pub fn parse_localized() -> Self {
        use clap::error::{ContextKind, ErrorKind};
        Self::try_parse().unwrap_or_else(|error| {
            let code = error.exit_code();
            if code != 0 && std::env::args_os().skip(1).take_while(|a| a!="--").any(|a| a=="--json") {
                eprintln!("{}",serde_json::json!({"error":{"code":"invalid_arguments","detail":deepblock_server::messages::text(
                    "Invalid arguments. See deepb --help", "Argumentos no válidos. Consulta deepb --help")}}));
                std::process::exit(code);
            }
            if !deepblock_server::messages::spanish() { error.exit(); }
            match error.kind() {
                ErrorKind::DisplayVersion => error.exit(),
                ErrorKind::DisplayHelp | ErrorKind::DisplayHelpOnMissingArgumentOrSubcommand => {
                    let help = spanish_help(&error.to_string());
                    if error.use_stderr() {
                        eprint!("{help}");
                    } else {
                        print!("{help}");
                    }
                }
                kind => {
                    let message = match kind {
                        ErrorKind::InvalidValue | ErrorKind::ValueValidation => "Valor no válido",
                        ErrorKind::UnknownArgument => "Argumento desconocido",
                        ErrorKind::InvalidSubcommand => "Subcomando no válido",
                        ErrorKind::ArgumentConflict => "Argumentos incompatibles",
                        ErrorKind::MissingRequiredArgument => "Falta un argumento obligatorio",
                        ErrorKind::MissingSubcommand => "Falta un subcomando",
                        ErrorKind::InvalidUtf8 => "Texto UTF-8 no válido",
                        _ => "Error al leer el comando",
                    };
                    eprintln!("Error: {message}.");
                    for key in [
                        ContextKind::InvalidSubcommand,
                        ContextKind::InvalidArg,
                        ContextKind::InvalidValue,
                    ] {
                        if let Some(value) = error.get(key) {
                            eprintln!("{value}");
                        }
                    }
                    eprintln!("Consulta las opciones con deepb --help.");
                }
            }
            std::process::exit(code)
        })
    }
}

// Clap generates these headings and built-in flag descriptions in English.
// Keep subcommand names, flags and argument values identical in both languages.
fn spanish_help(help: &str) -> String {
    let mut result = help.to_owned();
    for (english, spanish) in [
        (
            "Preview a reversal. With --apply, pass the saved preview on stdin",
            "Previsualiza la reversión. Con --apply, proporciona la vista previa por la entrada estándar",
        ),
        (
            "Inspect saved moves, repeats and task sessions",
            "Consulta traslados, repeticiones y sesiones de tarea guardados",
        ),
        (
            "Send proposed sessions for review or check the inbox",
            "Envía propuestas de sesiones para revisión o consulta la bandeja",
        ),
        (
            "Submit a labelled sessions proposal from stdin without changing any plans",
            "Envía una propuesta de sesiones con agente desde la entrada estándar sin modificar los planes",
        ),
        (
            "List pending and recent decisions",
            "Consulta las propuestas pendientes y las decisiones recientes",
        ),
        ("Read one proposal by ID", "Consulta una propuesta por ID"),
        (
            "Prepare a replay-safe JSON batch. With --apply, read its preview from stdin",
            "Prepara un lote JSON con recibo. Con --apply, lee la vista previa de la entrada estándar",
        ),
        (
            "Read saved block changes and optional agent labels for a date",
            "Consulta los cambios guardados y las etiquetas de agente de una fecha",
        ),
        (
            "Swap a block with the one before or after it. Other blocks keep their times",
            "Intercambia un bloque con el anterior o el siguiente. Los demás conservan su hora",
        ),
        (
            "Preview an earlier schedule. Use --apply to append it as a new revision",
            "Previsualiza un horario anterior. Usa --apply para añadirlo como una nueva revisión",
        ),
        (
            "Open the interactive day planner",
            "Abre el planificador diario interactivo",
        ),
        (
            "Preview a JSON batch on stdin. Use --apply to save one revision. Can move fixed times",
            "Previsualiza un lote JSON de la entrada estándar. Usa --apply para guardar una revisión. Puede mover horas fijas",
        ),
        (
            "Plan and review your day locally with DeepBlock",
            "Interfaz de línea de comandos de DeepBlock",
        ),
        (
            "Read projects and goals. Use --apply with {base,catalog} on stdin to save",
            "Consulta proyectos y objetivos. Usa --apply con {base,catalog} en la entrada estándar para guardar",
        ),
        (
            "List free time in saved plans over up to 31 days",
            "Consulta el tiempo libre de los planes guardados durante un máximo de 31 días",
        ),
        (
            "Preview task sessions from JSON on stdin. Use --apply with the preview to save",
            "Previsualiza sesiones de una tarea con JSON en la entrada estándar. Usa --apply con la vista previa para guardar",
        ),
        (
            "Save a task details patch from {base,details} on stdin",
            "Actualiza detalles de una tarea con {base,details} en la entrada estándar",
        ),
        (
            "Annotate voluntary feedback without revising the schedule",
            "Registra resultados opcionales sin cambiar el horario",
        ),
        (
            "Offline migration, export and recovery (stop the server first)",
            "Migración, exportación y recuperación sin conexión (detén primero el servidor)",
        ),
        (
            "Print this message or the help of the given subcommand(s)",
            "Muestra este mensaje o la ayuda del subcomando indicado",
        ),
        (
            "Print help (see more with '--help')",
            "Muestra la ayuda (más detalles con '--help')",
        ),
        (
            "Print help (see a summary with '-h')",
            "Muestra la ayuda (resumen con '-h')",
        ),
        (
            "Limit the restore to this block ID. Repeat to select more blocks",
            "Limita la restauración a este ID de bloque. Repite la opción para elegir más bloques",
        ),
        ("Print help", "Muestra la ayuda"),
        ("Print version", "Muestra la versión"),
        ("Usage:", "Uso:"),
        ("Commands:", "Comandos:"),
        ("Options:", "Opciones:"),
        ("Arguments:", "Argumentos:"),
        ("[OPTIONS]", "[OPCIONES]"),
        ("[COMMAND]", "[COMANDO]"),
        ("<COMMAND>", "<COMANDO>"),
        ("[possible values:", "[valores posibles:"),
        ("[default:", "[por defecto:"),
        ("[env:", "[variable:"),
    ] {
        result = result.replace(english, spanish);
    }
    result
}

#[cfg(test)]
mod tests {
    use clap::Parser;

    use super::{
        ArtifactCommand, AwCommand, BacklogCommand, Cli, Command, ConfigCommand, NoteCommand,
    };

    #[test]
    fn parses_add_command() {
        let cli = Cli::parse_from([
            "deepb",
            "add",
            "Deep Work",
            "--start",
            "09:00",
            "--duration",
            "90",
        ]);

        match cli.command {
            Some(Command::Add {
                label, duration, ..
            }) => {
                assert_eq!(label, "Deep Work");
                assert_eq!(duration, 90);
            }
            other => panic!("unexpected command: {other:?}"),
        }
    }

    #[test]
    fn defaults_to_plain_output() {
        let cli = Cli::parse_from(["deepb", "list"]);
        assert!(!cli.json);
        assert!(cli.server.is_none());
    }

    #[test]
    fn parses_edit_command_with_optional_fields() {
        let cli = Cli::parse_from([
            "deepb",
            "edit",
            "block-1",
            "--label",
            "Refined Work",
            "--status",
            "confirmed",
            "--focus-rating",
            "5",
        ]);

        match cli.command {
            Some(Command::Edit {
                block_id,
                label,
                status,
                focus_rating,
                ..
            }) => {
                assert_eq!(block_id, "block-1");
                assert_eq!(label.as_deref(), Some("Refined Work"));
                assert_eq!(status.as_deref(), Some("confirmed"));
                assert_eq!(focus_rating, Some(5));
            }
            other => panic!("unexpected command: {other:?}"),
        }
    }

    #[test]
    fn parses_nested_backlog_command() {
        let cli = Cli::parse_from(["deepb", "backlog", "update", "task-1", "done"]);

        match cli.command {
            Some(Command::Backlog {
                command: BacklogCommand::Update { task_id, status },
            }) => {
                assert_eq!(task_id, "task-1");
                assert_eq!(status, "done");
            }
            other => panic!("unexpected command: {other:?}"),
        }
    }

    #[test]
    fn parses_note_save_command() {
        let cli = Cli::parse_from([
            "deepb",
            "note",
            "save",
            "--date",
            "2026-04-16",
            "--content",
            "Ship it",
        ]);

        match cli.command {
            Some(Command::Note {
                command: NoteCommand::Save { date, content, .. },
            }) => {
                assert_eq!(date.as_deref(), Some("2026-04-16"));
                assert_eq!(content, "Ship it");
            }
            other => panic!("unexpected command: {other:?}"),
        }
    }

    #[test]
    fn parses_review_command() {
        let cli = Cli::parse_from(["deepb", "review"]);
        assert!(matches!(cli.command, Some(Command::Review { date: None })));
    }

    #[test]
    fn parses_config_set_notification_flags() {
        let cli = Cli::parse_from([
            "deepb",
            "config",
            "set",
            "--notifications-enabled",
            "false",
            "--notify-minutes-before",
            "0",
            "--notify-on-block-start",
            "true",
        ]);

        match cli.command {
            Some(Command::Config {
                command:
                    ConfigCommand::Set {
                        notifications_enabled,
                        notify_minutes_before,
                        notify_on_block_start,
                        notify_on_block_end,
                    },
            }) => {
                assert_eq!(notifications_enabled, Some(false));
                assert_eq!(notify_minutes_before, Some(0));
                assert_eq!(notify_on_block_start, Some(true));
                assert_eq!(notify_on_block_end, None);
            }
            other => panic!("unexpected command: {other:?}"),
        }
    }

    #[test]
    fn parses_artifact_remove_command() {
        let cli = Cli::parse_from([
            "deepb",
            "artifact",
            "remove",
            "block-1",
            "https://example.com/pr/1",
        ]);

        match cli.command {
            Some(Command::Artifact {
                command: ArtifactCommand::Remove { block_id, artifact },
                ..
            }) => {
                assert_eq!(block_id, "block-1");
                assert_eq!(artifact, "https://example.com/pr/1");
            }
            other => panic!("unexpected command: {other:?}"),
        }
    }

    #[test]
    fn parses_config_get_command() {
        let cli = Cli::parse_from(["deepb", "config", "get"]);

        match cli.command {
            Some(Command::Config {
                command: ConfigCommand::Get,
            }) => {}
            other => panic!("unexpected command: {other:?}"),
        }
    }

    #[test]
    fn parses_aw_doctor_command() {
        let cli = Cli::parse_from(["deepb", "aw", "doctor"]);

        match cli.command {
            Some(Command::Aw {
                command: AwCommand::Doctor,
            }) => {}
            other => panic!("unexpected command: {other:?}"),
        }
    }
}
