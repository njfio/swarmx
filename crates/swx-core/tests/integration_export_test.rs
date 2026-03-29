/// Integration test to verify that format_bytes is properly exported from the module root
use swx_core::format_bytes;

#[test]
fn test_format_bytes_export() {
    // Test that format_bytes can be imported directly from swx_core
    assert_eq!(format_bytes(1024), "1.0 KB");
    assert_eq!(format_bytes(0), "0 B");
    assert_eq!(format_bytes(1572864), "1.5 MB");
}

#[test]
fn test_format_bytes_from_utils_module() {
    // Test that format_bytes can also be accessed via the utils module
    assert_eq!(swx_core::utils::format_bytes(2048), "2.0 KB");
    assert_eq!(swx_core::utils::format_bytes(1), "1 B");
}
