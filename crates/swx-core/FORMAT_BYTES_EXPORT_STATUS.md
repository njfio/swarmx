# format_bytes Function Export Status

## Summary

The `format_bytes` function is **properly exported** in the `swx-core` module and can be imported in two ways:

### 1. Direct Import (Recommended)
```rust
use swx_core::format_bytes;

// Usage
let formatted = format_bytes(1572864);
assert_eq!(formatted, "1.5 MB");
```

### 2. Via Utils Module
```rust
use swx_core::utils::format_bytes;

// Usage
let formatted = format_bytes(1572864);
assert_eq!(formatted, "1.5 MB");
```

## Export Implementation

### In `src/lib.rs`:
```rust
pub mod utils;

// Re-export commonly used utilities for convenience
pub use utils::{format_bytes, format_duration, parse_bytes, ParseBytesError};
```

### In `src/utils.rs`:
```rust
pub fn format_bytes(bytes: u64) -> String {
    // Function implementation...
}
```

## Verification

✅ Function is declared as `pub` in `utils.rs`
✅ Function is re-exported in `lib.rs` via `pub use utils::format_bytes`
✅ Both import methods work correctly
✅ Integration tests pass
✅ Documentation examples work
✅ Example code runs successfully

## Testing

The export status has been verified through:
- Integration tests that import the function both ways
- Running the example code that uses the function
- Documentation tests that compile and run successfully
- Manual verification of the export declarations

The `format_bytes` function is fully accessible and properly exported from the `swx-core` crate.