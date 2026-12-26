//! Bilingual application messages. Render after crossing blocking storage tasks.
use std::fmt::{self, Display};

tokio::task_local! { static SPANISH: bool; }

pub fn spanish() -> bool {
    SPANISH.try_with(|es| *es).unwrap_or(false)
}

pub async fn in_language<T>(language: &str, task: impl Future<Output = T>) -> T {
    let primary = language
        .split(['-', '_', ',', ';', '.'])
        .next()
        .unwrap_or_default();
    SPANISH
        .scope(primary.trim().eq_ignore_ascii_case("es"), task)
        .await
}

pub fn text<'a>(english: &'a str, spanish_text: &'a str) -> &'a str {
    if spanish() { spanish_text } else { english }
}

#[derive(Debug)]
pub struct Message {
    pub code: &'static str,
    english: String,
    spanish: String,
}

impl Display for Message {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(text(&self.english, &self.spanish))
    }
}

// Both formats must accept the same arguments. Function names are stable detail codes.
macro_rules! message {
    ($name:ident ($($arg:ident),*), $en:literal, $es:literal) => {
        pub fn $name($($arg: &impl Display),*) -> Message {
            Message {
                code: stringify!($name),
                english: format!($en, $($arg=$arg),*),
                spanish: format!($es, $($arg=$arg),*),
            }
        }
    };
}

message!(
    storage_owned(),
    "DeepBlock storage already has a writer, but its backend is unavailable or incompatible. Stop that owner before starting a replacement.",
    "Ya hay un proceso que gestiona los datos de DeepBlock, pero su servidor no está disponible o es incompatible. Detén ese proceso antes de iniciar otro."
);
message!(
    review_start(),
    "Invalid review start",
    "Fecha inicial de revisión no válida"
);
message!(
    review_end(),
    "Invalid review end",
    "Fecha final de revisión no válida"
);
message!(
    review_range(),
    "Review range must contain 1–31 days",
    "El periodo de revisión debe abarcar entre 1 y 31 días"
);
message!(
    date_format(),
    "Invalid date format",
    "Formato de fecha no válido"
);
message!(
    calendar_date(),
    "Invalid calendar date",
    "Fecha de calendario no válida"
);
message!(
    queue_capacity(),
    "Worker queue capacity must be 1–64",
    "La capacidad de la cola debe estar entre 1 y 64"
);
message!(
    worker_paused(),
    "Worker disabled or paused",
    "Proceso desactivado o en pausa"
);
message!(
    invalid_job(),
    "Invalid processing contract, deadline or payload size",
    "Contrato de procesamiento, plazo o tamaño de datos no válido"
);
message!(
    execution_denied(),
    "Execution location is unsupported or transmission is not permitted",
    "Ubicación de ejecución no compatible o transmisión no permitida"
);
message!(
    duplicate_job(),
    "Idempotency key already belongs to a different task",
    "La clave de idempotencia ya pertenece a otra tarea"
);
message!(
    result_capacity(),
    "Worker result capacity reached",
    "Se ha alcanzado el límite de resultados"
);
message!(
    queue_full(),
    "Worker queue saturated or unavailable",
    "La cola está llena o no está disponible"
);
message!(
    unknown_module(),
    "Unknown module identity",
    "Módulo desconocido"
);
message!(
    duplicate_module(),
    "Module already registered",
    "El módulo ya está registrado"
);
message!(
    missing_revision(),
    "No active revision found",
    "No se encontró ninguna versión activa"
);
message!(
    dev_mode(),
    "DEEPBLOCK_DEV_ORIGINS requires DEEPBLOCK_DEV_MODE=1; do not expose an unauthenticated production backend",
    "DEEPBLOCK_DEV_ORIGINS requiere DEEPBLOCK_DEV_MODE=1. No expongas un servidor de producción sin autenticación."
);
message!(
    dev_origins(error),
    "Invalid DEEPBLOCK_DEV_ORIGINS: {error}",
    "DEEPBLOCK_DEV_ORIGINS no válido: {error}"
);
message!(
    invalid_origin(origin),
    "Invalid development origin '{origin}': expected an exact http(s) origin without credentials, path, query, wildcard, or fragment",
    "Origen de desarrollo no válido «{origin}». Indica un origen HTTP(S) exacto, sin credenciales, ruta, consulta, comodines ni fragmento"
);
message!(
    loopback(),
    "DeepBlock server must bind to a loopback IP address (127.0.0.1 or ::1)",
    "El servidor de DeepBlock debe usar una dirección IP local (127.0.0.1 o ::1)"
);
message!(
    planning_size(),
    "Planning JSON exceeds 64 MiB; no partial export was created",
    "El JSON de planificación supera 64 MiB. No se creó una exportación parcial"
);
message!(
    bundle_size(),
    "Bundle too large",
    "El archivo es demasiado grande"
);
message!(
    export_expanded(),
    "Expanded bundle exceeds 1 GiB; no partial export was created",
    "El archivo descomprimido supera 1 GiB. No se creó una exportación parcial"
);
message!(
    manifest_size(),
    "Bundle manifest too large",
    "El manifiesto del archivo es demasiado grande"
);
message!(
    export_compressed(),
    "Compressed bundle exceeds 1 GiB; no partial export was created",
    "El archivo comprimido supera 1 GiB. No se creó una exportación parcial"
);
message!(
    import_size(),
    "Import exceeds 1 GiB",
    "La importación supera 1 GiB"
);
message!(
    legacy_size(),
    "Legacy JSON exceeds 64 MiB",
    "El JSON antiguo supera 64 MiB"
);
message!(
    unsafe_entry(),
    "Unsafe, duplicate or unexpected archive entry",
    "Entrada de archivo no segura, duplicada o inesperada"
);
message!(
    archive_size(),
    "Archive too large",
    "El archivo es demasiado grande"
);
message!(
    expanded_size(),
    "Expanded bundle exceeds 1 GiB",
    "El archivo descomprimido supera 1 GiB"
);
message!(
    bundle_version(),
    "Unsupported bundle version",
    "Versión de archivo no compatible"
);
message!(
    bundle_entries(),
    "Missing or undeclared bundle entries",
    "Faltan entradas o hay entradas sin declarar"
);
message!(
    bundle_entry_size(),
    "Bundle entry exceeds its size limit",
    "Una entrada del archivo supera su límite de tamaño"
);
message!(
    checksum(),
    "Bundle size or checksum mismatch",
    "El tamaño o la suma de verificación del archivo no coinciden"
);
message!(
    missing_planning(),
    "Missing planning data",
    "Faltan datos de planificación"
);
message!(
    separate_files(),
    "ZIP planning data must reference separate notes and configuration",
    "Los datos de planificación del ZIP deben hacer referencia a notas y configuración independientes"
);
message!(
    archive_entry_size(),
    "Archive entry exceeds its size limit",
    "Una entrada supera su límite de tamaño"
);
message!(
    archive_expansion(),
    "Archive expansion exceeds its declared size",
    "El archivo descomprimido supera el tamaño declarado"
);
message!(
    portable_version(),
    "Unsupported portable format version",
    "Versión de formato portátil no compatible"
);
message!(
    portable_resource(),
    "Unknown portable resource",
    "Recurso portátil desconocido"
);
message!(
    portable_intent(),
    "Invalid portable intent snapshot",
    "Registro de intención no válido"
);
message!(
    plan_schema(),
    "Invalid daily plan date or schema",
    "Fecha o esquema del plan diario no válido"
);
message!(
    revision_id(),
    "Duplicate or empty revision identity",
    "Identificador de versión duplicado o vacío"
);
message!(
    block_id(),
    "Duplicate or empty block identity",
    "Identificador de bloque duplicado o vacío"
);
message!(
    unresolved(key),
    "Unresolved {key}",
    "No se pudo resolver {key}"
);
message!(
    database_version(),
    "Unsupported planning database version",
    "Versión de la base de datos de planificación no compatible"
);
message!(
    orphan_journal(),
    "Planning database missing. Preserve the journal files and restore a verified backup.",
    "Falta la base de datos de planificación. Conserva los archivos de registro y restaura una copia verificada."
);
message!(
    wal_unavailable(),
    "SQLite write-ahead logging requires a writable local data directory.",
    "El registro de escritura anticipada de SQLite requiere un directorio de datos local con permisos de escritura."
);
message!(
    database_integrity(),
    "Planning database integrity check failed",
    "Falló la comprobación de integridad de la base de datos"
);
message!(
    migration_verification(),
    "Migration verification failed",
    "Falló la verificación de la migración"
);
message!(
    migration_integrity(),
    "Migration integrity check failed",
    "Falló la comprobación de integridad de la migración"
);
message!(
    replacement_verification(),
    "Replacement verification failed",
    "Falló la verificación de la sustitución"
);
message!(
    context_changed(),
    "Context changed; reload before saving",
    "El contexto ha cambiado. Recarga antes de guardar"
);
message!(
    context_ids(),
    "Existing context identities must be retained",
    "Deben conservarse los identificadores de contexto existentes"
);
message!(
    intent_timestamp(),
    "Invalid intent timestamp",
    "Marca de tiempo de intención no válida"
);
message!(
    note_files(),
    "Managed notes must be regular Markdown files",
    "Las notas gestionadas deben ser archivos Markdown normales"
);
message!(
    day_filename(),
    "Invalid daily filename",
    "Nombre de archivo diario no válido"
);
message!(
    restore_destination(),
    "Restore requires a new destination directory",
    "La restauración requiere una carpeta de destino nueva"
);
message!(
    export_destination(),
    "Export destination already exists",
    "El destino de exportación ya existe"
);
message!(
    backup_destination(),
    "Backup destination already exists",
    "El destino de la copia de seguridad ya existe"
);
message!(
    backup_manifest(),
    "Backup database does not match its portable manifest",
    "La base de datos de la copia no coincide con su manifiesto portátil"
);
message!(
    start_hour(),
    "start_hour must be between 0 and 23",
    "La hora de inicio debe estar entre 0 y 23"
);
message!(
    end_hour(),
    "end_hour must be between 1 and 24",
    "La hora de fin debe estar entre 1 y 24"
);
message!(
    hour_order(),
    "start_hour must be before end_hour",
    "La hora de inicio debe ser anterior a la hora de fin"
);
message!(
    home(),
    "Unable to resolve home directory",
    "No se pudo localizar la carpeta personal"
);
message!(
    context_version(),
    "Unsupported context schema version",
    "Versión del esquema de contexto no compatible"
);
message!(
    context_labels(),
    "Context requires unique UUIDs and nonempty labels",
    "El contexto requiere identificadores UUID únicos y nombres no vacíos"
);
message!(
    invalid_time(value),
    "Invalid time '{value}', expected HH:MM",
    "Hora no válida «{value}». Usa HH:MM"
);
message!(
    duration(limit),
    "Duration must be between 1 and {limit} minutes",
    "La duración debe estar entre 1 y {limit} minutos"
);
message!(
    past_midnight(start, duration),
    "Block starting at {start} with duration {duration}m would end after 24:00",
    "El bloque de {duration} min que comienza a las {start} terminaría después de las 24:00"
);
message!(
    block_missing(id),
    "Block '{id}' was not found",
    "No se encontró el bloque «{id}»"
);
message!(
    block_overflow(label),
    "Block '{label}' would end after 24:00",
    "El bloque «{label}» terminaría después de las 24:00"
);
message!(
    displacement(label, time),
    "Displacing '{label}' to {time} would push it past 24:00",
    "Desplazar «{label}» a las {time} haría que terminara después de las 24:00"
);
message!(
    direction(),
    "direction must be -1 or 1",
    "La dirección debe ser -1 o 1"
);
message!(
    first_block(),
    "Block is already first",
    "El bloque ya es el primero"
);
message!(
    last_block(),
    "Block is already last",
    "El bloque ya es el último"
);
message!(
    cancelled_move(),
    "Restore the cancelled block before moving it",
    "Restaura el bloque cancelado antes de moverlo"
);
message!(
    empty_artifact(),
    "Artifact cannot be empty",
    "El entregable no puede estar vacío"
);
message!(
    duplicate_artifact(),
    "Artifact is already attached to this block",
    "Este entregable ya está adjunto al bloque"
);
message!(
    missing_artifact(artifact, id),
    "Artifact '{artifact}' was not found on block '{id}'",
    "No se encontró el entregable «{artifact}» en el bloque «{id}»"
);
message!(
    restore_date(),
    "Only today or a future day can be restored.",
    "Solo se puede restaurar el plan de hoy o de un día futuro."
);
message!(
    restore_source(),
    "This version is no longer available. Choose an earlier saved version.",
    "Esta versión ya no está disponible. Elige una versión anterior guardada."
);
message!(
    restore_same(),
    "This schedule already matches the saved plan.",
    "Este horario ya coincide con el plan guardado."
);
message!(
    restore_fixed(label, start),
    "Restoring would affect '{label}', fixed at {start}. Unlock it first.",
    "Restaurar afectaría a «{label}», con horario fijo a las {start}. Desbloquéalo primero."
);
message!(
    restore_reason(id),
    "Restored from revision {id}",
    "Plan restaurado a partir de la versión {id}"
);
message!(
    outcome_date(),
    "Outcomes can only be recorded for today or past days.",
    "Solo se pueden registrar resultados de hoy o de días anteriores."
);
message!(
    actual_duration(),
    "Actual duration must be 0–1440 minutes.",
    "La duración real debe estar entre 0 y 1440 minutos."
);
message!(
    interruption_minutes(),
    "Interruption time must be 0–1440 minutes.",
    "El tiempo de interrupciones debe estar entre 0 y 1440 minutos."
);
message!(
    focus_rating(),
    "Focus rating must be 1–5.",
    "La concentración debe estar entre 1 y 5."
);
message!(
    no_revision(),
    "No active revision",
    "No hay ninguna versión activa"
);
message!(
    cancelled_outcome(),
    "Cancelled blocks do not need outcomes.",
    "Los bloques cancelados no necesitan resultados."
);
message!(
    activity_disabled(),
    "ActivityWatch is disabled in the current configuration",
    "ActivityWatch está desactivado en la configuración actual"
);
message!(
    activity_unreachable(),
    "ActivityWatch is not currently reachable",
    "No se puede conectar a ActivityWatch en este momento"
);
message!(undo(), "Nothing to undo", "No hay nada que deshacer");
message!(redo(), "Nothing to redo", "No hay nada que rehacer");
message!(
    group_reversed(),
    "This transaction was reversed or is itself a reversal.",
    "Esta transacción ya se revirtió o es una reversión."
);
message!(
    group_reason(),
    "Undo grouped schedule change",
    "Deshacer cambio de planificación agrupado"
);
message!(
    group_past(date),
    "Cannot undo this group because a block on {date} has already started.",
    "No se puede deshacer el grupo porque ya ha comenzado un bloque del {date}."
);
message!(
    group_conflict(date),
    "Review {date}. A block changed or its original time is occupied. No days were changed.",
    "Revisa {date}. Un bloque cambió o su hora original está ocupada. No se modificó ningún día."
);
message!(
    group_missing(),
    "No such transaction in this dataset.",
    "No se encontró la transacción en estos datos."
);
message!(
    group_range(),
    "Use a positive cursor and a limit of 1–100.",
    "Usa un cursor positivo y un límite de 1 a 100."
);
message!(
    group_committed(),
    "This transaction or session ID has already been saved. Check its history before retrying.",
    "Esta transacción o ID de sesiones ya se guardó. Consulta el historial antes de reintentar."
);
message!(
    agent_label(),
    "Use 1–64 ASCII letters, digits, dots, underscores or hyphens for the agent label. Start with a letter or digit.",
    "Usa de 1 a 64 letras ASCII, números, puntos, guiones bajos o guiones en la etiqueta del agente. Empieza por una letra o un número."
);
message!(
    agent_operations(),
    "An attributed save needs at least one operation.",
    "Para atribuir un guardado se necesita al menos una operación."
);
message!(
    submission_id(),
    "The save id must have between 1 and 64 characters",
    "El identificador del guardado debe tener entre 1 y 64 caracteres"
);
message!(
    submission_reused(),
    "This save ID was already used for different edits. Review the saved plan.",
    "Este identificador de guardado ya se usó para otros cambios. Revisa el plan guardado."
);
message!(
    submission_undone(),
    "This save was accepted but is no longer in the current history. Review the plan before making a new edit.",
    "Se aceptó el guardado, pero ya no está en el historial actual. Revisa el plan antes de modificarlo."
);
message!(
    submission_unverified(),
    "The plan contains this save ID without a matching receipt. Check the saved edits before retrying.",
    "El plan contiene este identificador sin un comprobante. Revisa los cambios guardados antes de reintentar."
);
message!(
    draft_conflict(),
    "The plan changed since this draft started. Your draft has not been saved; review the current plan before retrying.",
    "El plan ha cambiado desde que empezaste el borrador. El borrador no se ha guardado. Revisa el plan actual antes de volver a intentarlo."
);
message!(
    missing_label(),
    "create operation requires a label",
    "Se necesita un nombre para crear el bloque"
);
message!(
    missing_start(),
    "create operation requires a start",
    "Se necesita una hora de inicio para crear el bloque"
);
message!(
    missing_duration(),
    "create operation requires a duration",
    "Se necesita una duración para crear el bloque"
);
message!(
    revision_missing(id),
    "Revision '{id}' was not found",
    "No se encontró la versión «{id}»"
);
message!(
    empty_history(),
    "No revisions available",
    "No hay versiones disponibles"
);
message!(
    recovery_required(),
    "Storage recovery is required; restart the backend before editing",
    "Es necesario recuperar los datos. Reinicia el servidor antes de editar"
);
message!(
    dataset_changed(),
    "Dataset changed; reload before continuing",
    "Los datos han cambiado. Recarga antes de continuar"
);
message!(
    upload(),
    "Could not read uploaded file",
    "No se pudo leer el archivo enviado"
);
message!(
    import_large(),
    "Import too large",
    "El archivo que intentas importar es demasiado grande"
);
message!(
    no_recovery(),
    "No recovery copy is available",
    "No hay ninguna copia de recuperación disponible"
);
message!(
    preview_expired(),
    "Preview expired; select the file again",
    "La vista previa ha caducado. Vuelve a seleccionar el archivo"
);
message!(
    preview_mismatch(),
    "Preview does not match; select the file again",
    "La vista previa no coincide. Vuelve a seleccionar el archivo"
);
message!(
    preview_stale(),
    "Data changed since preview; preview the import again",
    "Los datos cambiaron desde la vista previa. Vuelve a previsualizar la importación"
);
message!(
    task_details(),
    "Check task details and dependencies for invalid values or cycles",
    "Revisa los datos y las dependencias de la tarea por si hay valores inválidos o ciclos"
);
message!(
    task_progress_changed(),
    "Linked sessions or reported time changed. Check the remaining effort again.",
    "Las sesiones vinculadas o el tiempo registrado cambiaron. Revisa el trabajo pendiente."
);
message!(
    task_changed(),
    "Task changed. Reopen its details before saving",
    "La tarea cambió. Vuelve a abrir sus detalles antes de guardar"
);
message!(
    empty_task(),
    "Backlog task label cannot be empty",
    "El nombre de la tarea no puede estar vacío"
);
message!(
    task_missing(task_id),
    "Backlog task '{task_id}' was not found",
    "No se encontró la tarea «{task_id}»"
);
message!(
    intent_time(),
    "Intent lookup requires an RFC3339 timestamp",
    "La consulta de intenciones requiere una marca de tiempo RFC3339"
);
message!(
    invalid_archive(detail),
    "{detail}",
    "No se pudo procesar el archivo: {detail}"
);
message!(
    embedded_owner(),
    "The embedded backend did not acquire the expected runtime; refusing to connect to another storage owner.",
    "El servidor integrado no obtuvo el control esperado. Se rechazó la conexión a otro propietario de los datos."
);
message!(
    no_port(),
    "No free embedded backend port is available (5605–5609).",
    "No hay puertos libres para el servidor integrado (5605–5609)."
);

message!(
    invalid_block_limits(),
    "Set a default of 15–480 minutes within the configured block limits (1–480 minutes).",
    "Elige una duración de 15 a 480 minutos dentro de los límites configurados (1 a 480 minutos)."
);
message!(
    invalid_rounding(),
    "The rounding interval must be at least one minute.",
    "El intervalo de redondeo debe ser de al menos un minuto."
);

message!(
    note_changed(),
    "This note changed elsewhere. Review the saved version before replacing it.",
    "La nota cambió en otro lugar. Revisa la versión guardada antes de sustituirla."
);

message!(
    week_selection(),
    "Choose a Monday and 1–256 moves within that week.",
    "Elige un lunes y entre 1 y 256 cambios de hora dentro de esa semana."
);
message!(
    week_protected(),
    "Only future flexible blocks without reported outcomes can move.",
    "Solo se pueden mover bloques flexibles futuros sin resultados registrados."
);
message!(
    week_reason(),
    "Applied weekly alternative",
    "Alternativa semanal aplicada"
);
message!(
    schedule_dates(),
    "Choose 1–52 distinct dates from today onwards. Move to one other day or repeat after the original day.",
    "Elige de 1 a 52 fechas distintas a partir de hoy. Mueve a otro día o repite después del día original."
);
message!(
    schedule_fixed(),
    "Moving requires an unfinished flexible block without recorded outcomes.",
    "Solo se puede mover un bloque flexible sin terminar y sin resultados registrados."
);
message!(
    schedule_conflict(),
    "One or more dates have no free slot or already contain this occurrence. Preview again.",
    "Una o más fechas no tienen hueco o ya contienen esta repetición. Vuelve a previsualizar."
);
message!(
    schedule_changed(),
    "The proposal or a day has changed. Preview again before saving.",
    "La propuesta o un día ha cambiado. Vuelve a previsualizar antes de guardar."
);
message!(
    session_dates(),
    "Choose one session per selected day, starting today or later, within the displayed week or month.",
    "Elige una sesión por día seleccionado, a partir de hoy, dentro de la semana o el mes que se muestra."
);
message!(
    session_duration(minimum, maximum),
    "Choose a session of {minimum} to {maximum} minutes.",
    "Elige una sesión de entre {minimum} y {maximum} minutos."
);
message!(
    session_task(),
    "Choose an estimated task that is ready to start.",
    "Elige una tarea con estimación que esté lista para empezar."
);
message!(
    session_reason(label),
    "Scheduled a session for {label}",
    "Sesión programada para {label}"
);
message!(schedule_move(date), "Moved to {date}", "Movido al {date}");
message!(
    schedule_from(date),
    "Moved from {date}",
    "Movido desde el {date}"
);
message!(
    schedule_repeat(date),
    "Repeated from {date}",
    "Repetido desde el {date}"
);

message!(
    restore_selection(),
    "Select distinct blocks in either revision.",
    "Elige bloques distintos de cualquiera de las versiones."
);
message!(
    restore_overlap(label),
    "The selected changes overlap at “{label}”. Include the related change or leave its current time.",
    "Los cambios elegidos se solapan en «{label}». Incluye el cambio relacionado o mantén su hora actual."
);
message!(
    restore_selected(id),
    "Restored selected changes from revision {id}",
    "Cambios seleccionados restaurados desde la versión {id}"
);

message!(
    proposal_missing(),
    "Proposal not found",
    "No se encontró la propuesta"
);
message!(
    proposal_closed(),
    "This proposal has expired or was already decided. Refresh the inbox",
    "La propuesta ha caducado o ya se ha resuelto. Actualiza la bandeja"
);
message!(
    proposal_limit(),
    "Review pending proposals before adding more",
    "Revisa las propuestas pendientes antes de añadir más"
);
message!(
    proposal_elapsed(),
    "Choose a future start for each proposed session",
    "Elige un inicio futuro para cada sesión propuesta"
);
