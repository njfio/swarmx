//! Integration tests using the mock LSP server.
use std::path::PathBuf;
use swx_lsp::LspBridge;

#[test]
fn test_bridge_new() {
    let bridge = LspBridge::new(PathBuf::from("/tmp"));
    let rt = tokio::runtime::Runtime::new().unwrap();
    rt.block_on(async {
        bridge.shutdown().await;
    });
}

#[tokio::test]
#[ignore]
async fn test_go_to_definition_with_rust_analyzer() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    let bridge = LspBridge::new(root);
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/lib.rs");
    if path.exists() {
        let result = bridge.go_to_definition(&path, 0, 0).await;
        match result {
            Ok(_) | Err(swx_lsp::LspError::Timeout(_)) => {}
            Err(e) => panic!("unexpected error: {e}"),
        }
    }
    bridge.shutdown().await;
}
