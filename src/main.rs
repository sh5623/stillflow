mod live;
mod sources;

use serde::Deserialize;
use std::io::{self, Read};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    live: live::Options,
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    if std::env::args().nth(1).as_deref() != Some("desktop") {
        return Err("Stillflow expects a desktop request".into());
    }
    let req: Request = serde_json::from_reader(io::stdin().lock().take(16 * 1024 * 1024))?;
    let reading = live::collect(req.live)?;
    serde_json::to_writer(io::stdout().lock(), &reading)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn accepts_only_explicit_read_only_requests() {
        for request in [
            json!({"agent": {"command": "send"}}),
            json!({"snapshot": {}}),
            json!({"live": {"claude":true}}),
            json!({"live": {"claude":true,"codex":false,"gemini":false,"grok":false,"folder":"/tmp"}}),
        ] {
            assert!(serde_json::from_value::<Request>(request).is_err());
        }
    }
}
