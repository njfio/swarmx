//! Mock LSP server binary for testing.
use std::io::{self, BufRead, Read, Write};

fn main() {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut reader = stdin.lock();
    let mut writer = stdout.lock();

    loop {
        // Read Content-Length header
        let mut header = String::new();
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line).unwrap() == 0 {
                return;
            }
            if line.trim().is_empty() {
                break;
            }
            header.push_str(&line);
        }

        let content_length: usize = header
            .lines()
            .find_map(|l| l.strip_prefix("Content-Length: "))
            .and_then(|v| v.trim().parse().ok())
            .unwrap_or(0);

        if content_length == 0 {
            continue;
        }

        let mut body = vec![0u8; content_length];
        reader.read_exact(&mut body).unwrap();

        let msg: serde_json::Value = serde_json::from_slice(&body).unwrap();
        let method = msg.get("method").and_then(|m| m.as_str()).unwrap_or("");
        let id = msg.get("id");

        let response = match method {
            "initialize" => {
                serde_json::json!({"jsonrpc":"2.0","id":id,"result":{"capabilities":{"definitionProvider":true,"referencesProvider":true,"renameProvider":true}}})
            }
            "shutdown" => serde_json::json!({"jsonrpc":"2.0","id":id,"result":null}),
            "textDocument/definition" => {
                serde_json::json!({"jsonrpc":"2.0","id":id,"result":[{"uri":"file:///tmp/mock_target.rs","range":{"start":{"line":0,"character":0},"end":{"line":0,"character":5}}}]})
            }
            "textDocument/references" => serde_json::json!({"jsonrpc":"2.0","id":id,"result":[]}),
            "textDocument/rename" => {
                serde_json::json!({"jsonrpc":"2.0","id":id,"result":{"changes":{}}})
            }
            "exit" => {
                return;
            }
            _ => {
                if id.is_some() {
                    serde_json::json!({"jsonrpc":"2.0","id":id,"result":null})
                } else {
                    continue;
                }
            }
        };

        let body = serde_json::to_string(&response).unwrap();
        write!(writer, "Content-Length: {}\r\n\r\n{}", body.len(), body).unwrap();
        writer.flush().unwrap();
    }
}
