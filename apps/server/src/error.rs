use crate::messages::{self, Message};
use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;
use thiserror::Error;
use tracing::error;

pub type AppResult<T> = Result<T, AppError>;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("{0}")]
    BadRequest(Message),
    #[error("{0}")]
    NotFound(Message),
    #[error("{0}")]
    Conflict(Message),
    #[error("Database error: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("TOML deserialize error: {0}")]
    TomlDeserialize(#[from] toml::de::Error),
    #[error("TOML serialize error: {0}")]
    TomlSerialize(#[from] toml::ser::Error),
    #[error("HTTP client error: {0}")]
    Reqwest(#[from] reqwest::Error),
    #[error("Address parse error: {0}")]
    AddrParse(#[from] std::net::AddrParseError),
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, code, message) = match self {
            Self::BadRequest(message) => (StatusCode::BAD_REQUEST, "invalid_request", message),
            Self::NotFound(message) => (StatusCode::NOT_FOUND, "not_found", message),
            Self::Conflict(message) => (StatusCode::CONFLICT, "conflict", message),
            other => {
                // Never leak internal failure details (filesystem paths,
                // upstream hosts, parse internals) to clients; log them for
                // local diagnosis instead.
                error!(error = %other, "internal error while handling request");
                return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({
                    "code": "internal_error",
                    "detail": messages::text("Internal server error", "Error interno del servidor"),
                }))).into_response();
            }
        };

        (
            status,
            Json(
                json!({ "code": code, "detail_code": message.code, "detail": message.to_string() }),
            ),
        )
            .into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn response_body(response: Response) -> String {
        let bytes = axum::body::to_bytes(response.into_body(), 1024)
            .await
            .expect("body should be readable");
        String::from_utf8(bytes.to_vec()).expect("body should be utf-8")
    }

    #[tokio::test]
    async fn internal_errors_return_generic_detail() {
        let io_error = std::fs::read_to_string("/nonexistent/deepblock/missing.json").unwrap_err();
        let response = AppError::from(io_error).into_response();

        assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
        let body = response_body(response).await;
        assert_eq!(
            body,
            "{\"code\":\"internal_error\",\"detail\":\"Internal server error\"}"
        );
    }

    #[tokio::test]
    async fn public_errors_keep_status_and_codes_in_both_languages() {
        for (error, status, code, detail_code, detail) in [
            (
                AppError::BadRequest(messages::invalid_time(&"99:99")),
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "invalid_time",
                "Invalid time '99:99', expected HH:MM",
            ),
            (
                AppError::Conflict(messages::context_changed()),
                StatusCode::CONFLICT,
                "conflict",
                "context_changed",
                "Context changed; reload before saving",
            ),
            (
                AppError::NotFound(messages::block_missing(&"x")),
                StatusCode::NOT_FOUND,
                "not_found",
                "block_missing",
                "Block 'x' was not found",
            ),
        ] {
            let response = error.into_response();
            assert_eq!(response.status(), status);
            let body: serde_json::Value =
                serde_json::from_str(&response_body(response).await).unwrap();
            assert_eq!(
                body,
                json!({"code":code,"detail_code":detail_code,"detail":detail})
            );
        }
        let error = AppError::NotFound(messages::block_missing(&"x"));
        let response = messages::in_language("es-ES", async { error.into_response() }).await;
        let body: serde_json::Value = serde_json::from_str(&response_body(response).await).unwrap();
        assert_eq!(
            body,
            json!({"code":"not_found","detail_code":"block_missing","detail":"No se encontró el bloque «x»"})
        );
    }
}
