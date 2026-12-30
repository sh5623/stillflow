/// Session events use Unix milliseconds or an ISO timestamp with an explicit offset.
pub(super) fn time(v: &serde_json::Value) -> Option<i64> {
    v.as_i64().or_else(|| {
        chrono::DateTime::parse_from_rfc3339(v.as_str()?)
            .ok()
            .map(|d| d.timestamp_millis())
    })
}
