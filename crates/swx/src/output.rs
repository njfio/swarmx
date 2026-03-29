use serde::Serialize;

#[derive(Clone, Copy)]
pub enum OutputFormat {
    Human,
    Json,
}

impl OutputFormat {
    pub fn from_json_flag(json: bool) -> Self {
        if json {
            Self::Json
        } else {
            Self::Human
        }
    }

    pub fn print<T: Serialize>(&self, value: &T, human_fn: impl FnOnce(&T)) {
        match self {
            Self::Human => human_fn(value),
            Self::Json => {
                println!("{}", serde_json::to_string_pretty(value).unwrap());
            }
        }
    }

    pub fn print_error(&self, msg: &str) {
        match self {
            Self::Human => eprintln!("Error: {}", msg),
            Self::Json => {
                println!("{}", serde_json::json!({"error": msg}));
            }
        }
    }
}
