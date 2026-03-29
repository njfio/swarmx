use swx_intel::Language;

/// Configuration for a language server binary.
#[derive(Debug, Clone)]
pub(crate) struct ServerConfig {
    pub binary: &'static str,
    pub args: &'static [&'static str],
    #[allow(dead_code)]
    pub language: Language,
}

/// Returns the server config for a language, or None if no server is configured.
pub(crate) fn config_for(lang: Language) -> Option<ServerConfig> {
    match lang {
        Language::Rust => Some(ServerConfig {
            binary: "rust-analyzer",
            args: &[],
            language: Language::Rust,
        }),
        Language::TypeScript | Language::Tsx => Some(ServerConfig {
            binary: "typescript-language-server",
            args: &["--stdio"],
            language: Language::TypeScript,
        }),
        Language::Python => Some(ServerConfig {
            binary: "pyright-langserver",
            args: &["--stdio"],
            language: Language::Python,
        }),
    }
}

/// The canonical language for server lookup.
/// TypeScript and Tsx share a single server instance.
pub(crate) fn canonical_language(lang: Language) -> Language {
    match lang {
        Language::Tsx => Language::TypeScript,
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_config_for_rust() {
        let config = config_for(Language::Rust).unwrap();
        assert_eq!(config.binary, "rust-analyzer");
        assert!(config.args.is_empty());
    }

    #[test]
    fn test_config_for_typescript() {
        let config = config_for(Language::TypeScript).unwrap();
        assert_eq!(config.binary, "typescript-language-server");
        assert_eq!(config.args, &["--stdio"]);
    }

    #[test]
    fn test_config_for_tsx_shares_typescript() {
        let ts_config = config_for(Language::TypeScript).unwrap();
        let tsx_config = config_for(Language::Tsx).unwrap();
        assert_eq!(ts_config.binary, tsx_config.binary);
    }

    #[test]
    fn test_config_for_python() {
        let config = config_for(Language::Python).unwrap();
        assert_eq!(config.binary, "pyright-langserver");
    }

    #[test]
    fn test_canonical_language() {
        assert_eq!(canonical_language(Language::Tsx), Language::TypeScript);
        assert_eq!(canonical_language(Language::Rust), Language::Rust);
        assert_eq!(canonical_language(Language::Python), Language::Python);
        assert_eq!(
            canonical_language(Language::TypeScript),
            Language::TypeScript
        );
    }
}
