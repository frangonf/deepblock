//! Test-only OpenAPI export. No schema generator or public docs endpoint in the binary.
use super::{CONFIG, PLAN, REPLAN, STATUS, storage};
use crate::models::*;
use schemars::generate::SchemaSettings;
use serde_json::{Value, json};

fn schemas() -> Value {
    let settings = SchemaSettings::draft2020_12().with(|s| {
        s.definitions_path = "/components/schemas".into();
    });
    let mut output = settings.clone().for_serialize().into_generator();
    output.subschema_for::<DayPlan>();
    output.subschema_for::<ClientConfigResponse>();
    output.subschema_for::<storage::StorageStatus>();
    let mut input = settings.into_generator();
    input.subschema_for::<ReplanRequest>();
    input.subschema_for::<ClientConfigUpdate>();
    let mut definitions = input.take_definitions(true);
    // Require the complete serialized snapshot for optimistic preconditions.
    definitions.extend(output.take_definitions(true));
    let mut schemas = Value::Object(definitions);
    let create = &mut schemas["ReplanOperation"]["oneOf"][0];
    assert_eq!(create["properties"]["op"]["const"], "create");
    create["required"] = json!(["op", "label", "start", "duration"]);
    for key in ["label", "start", "duration"] {
        let field = &mut create["properties"][key];
        field["type"] = json!(if key == "duration" {
            "integer"
        } else {
            "string"
        });
    }
    schemas["ReplanRequest"]["properties"]["agent"]["pattern"] =
        json!("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$");
    schemas["ReplanOperation"]["description"] = json!(
        "Create, update or delete in order. Later operations may use a batch-local block_id. Omit an update field to preserve it. Explicit null clears project_id, goal_id, next_action, content_path, focus_rating, actual_duration or artifacts."
    );
    schemas
}

fn reference(name: &str) -> Value {
    json!({"$ref": format!("#/components/schemas/{name}")})
}

fn operation(id: &str, result: &str, request: Option<(&str, Value)>, date: Option<&str>) -> Value {
    let text = |description: &str| json!({"description":description, "content":{"text/plain":{"schema":{"type":"string"}}}});
    let error = json!({"schema":{"type":"object","required":["code","detail"],"properties":{
        "code":{"type":"string"},"detail":{"type":"string"},"detail_code":{"type":"string"}
    }}});
    let mut responses = json!({
        "200":{"description":"Success","content":{"application/json":{"schema":reference(result)}}},
        "400":text("Invalid request"),"403":text("Host or origin rejected"),
        "500":{"description":"Internal error","content":{"application/json":error}}
    });
    responses["400"]["content"]["application/json"] = error.clone();
    if result != "StorageStatus" {
        responses["503"] = text("Storage recovery required");
    } else {
        responses["200"]["content"]["application/json"]["example"] = json!({"generation":"example","unavailable":false,"recovery_available":false,"capabilities":storage::CAPABILITIES});
    }
    let mut params = vec![];
    if let Some(location) = date {
        params.push(json!({"name":"date","in":location,"required":location=="path","schema":{"type":"string","format":"date"},"example":"2032-01-03"}));
    }
    if result == "DayPlan" {
        params.push(json!({"name":"active","in":"query","required":false,"schema":{"type":"boolean","default":false},"description":"Return only the active revision. Older revisions remain available on a full read."}));
    }
    let mut op = json!({"operationId":id});
    if let Some((name, example)) = request {
        params.push(json!({"name":storage::GENERATION_HEADER,"in":"header","required":true,"schema":{"type":"string"}}));
        op["requestBody"] = json!({"required":true,"content":{"application/json":{"schema":reference(name),"example":example}}});
        responses["409"] = text("Dataset changed. Reload before saving.");
        if name == "ReplanRequest" {
            responses["409"]["content"]["application/json"] = error.clone();
            responses["404"] =
                json!({"description":"Unknown block","content":{"application/json":error}});
            responses["200"]["headers"]["X-DeepBlock-Replayed"] = json!({
                "description":"True for a verified retry. The body always reflects the current saved plan.",
                "schema":{"type":"boolean"}
            });
            responses["409"]["description"] = json!(
                "Dataset changed, stale first submission, conflicting ID, or prior save undone or unverifiable."
            );
            op["description"] = json!(
                "Save one atomic batch. The first write checks base_revision. A verified retry with the same submission_id returns the current plan without another write, even on a stale base. Review conflicts before retrying. The last revision is active."
            );
        }
        responses["413"] = text("Body too large");
        responses["415"] = text("JSON content type required");
        responses["422"] = text("Invalid JSON fields");
        responses["428"] = text("Missing generation");
    }
    op["responses"] = responses;
    op["parameters"] = json!(params);
    op
}

fn document() -> Value {
    let batch = json!({"operations":[
        {"op":"create","block_id":"draft","label":"Read","start":"09:00","duration":30},
        {"op":"update","block_id":"draft","duration":45}
    ]});
    json!({"openapi":"3.1.0","info":{"title":"DeepBlock local planning","version":"1.0.0"},
        "components":{"schemas":schemas()},"paths":{
            (STATUS):{"get":operation("storageStatus","StorageStatus",None,None)},
            (PLAN):{"get":operation("getPlan","DayPlan",None,Some("path"))},
            (REPLAN):{"post":operation("replan","DayPlan",Some(("ReplanRequest",batch)),Some("query"))},
            (CONFIG):{"get":operation("getConfig","ClientConfigResponse",None,None),
                "patch":operation("patchConfig","ClientConfigResponse",Some(("ClientConfigUpdate",json!({"time_format":"24h"}))),None)}
        }
    })
}

#[test]
fn openapi_contract() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/openapi.json");
    let actual = serde_json::to_string_pretty(&document()).unwrap() + "\n";
    if std::env::var("DEEPBLOCK_EXPORT_API").as_deref() == Ok("1") {
        std::fs::write(&path, &actual).unwrap();
    }
    assert!(
        std::fs::read_to_string(path).unwrap() == actual,
        "Regenerate the API contract"
    );
}
