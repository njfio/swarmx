# SwarmX Core - Byte Utilities

This document describes the byte formatting and parsing utilities provided by the `swx-core` crate.

## Overview

The byte utilities provide a complete solution for converting between raw byte counts and human-readable string representations using binary prefixes (powers of 1024).

## Functions

### `format_bytes(bytes: u64) -> String`

Converts a byte count into a human-readable string with appropriate binary unit prefixes.

**Features:**
- Uses binary prefixes (1024-based): B, KB, MB, GB, TB, PB
- Values < 1024 displayed as whole numbers with "B" suffix
- Values ≥ 1024 displayed with exactly one decimal place
- Handles the full `u64` range without overflow
- O(1) performance with single allocation

**Example:**
```rust
use swx_core::format_bytes;

assert_eq!(format_bytes(0), "0 B");
assert_eq!(format_bytes(1024), "1.0 KB");
assert_eq!(format_bytes(1572864), "1.5 MB");
assert_eq!(format_bytes(u64::MAX), "16384.0 PB");
```

### `parse_bytes(input: &str) -> Result<u64, ParseBytesError>`

Parses a human-readable byte string back into a byte count. This is the inverse operation of `format_bytes`.

**Features:**
- Case-insensitive unit parsing
- Supports short forms (K, M, G, T, P) and long forms (KB, MB, etc.)
- Handles comma separators in numbers
- Robust error handling with descriptive error types
- Overflow protection

**Example:**
```rust
use swx_core::parse_bytes;

assert_eq!(parse_bytes("1.5 KB").unwrap(), 1536);
assert_eq!(parse_bytes("2 gb").unwrap(), 2147483648);
assert_eq!(parse_bytes("1,024").unwrap(), 1024);
```

### Error Handling

The `ParseBytesError` enum provides detailed error information:

- `EmptyInput` - Input string is empty or whitespace only
- `InvalidNumber` - Could not parse the numeric portion
- `NegativeValue` - Numeric value is negative (not supported)
- `UnknownUnit(String)` - Unit suffix is not recognized
- `Overflow` - Result would exceed `u64::MAX`

## Usage

The utilities are available directly from the crate root:

```rust
use swx_core::{format_bytes, parse_bytes, ParseBytesError};

// Format bytes to string
let formatted = format_bytes(1048576);
println!("{}", formatted); // "1.0 MB"

// Parse string back to bytes
let bytes = parse_bytes("1.0 MB")?;
assert_eq!(bytes, 1048576);

// Round-trip conversion
let original = 1572864;
let formatted = format_bytes(original);
let parsed = parse_bytes(&formatted)?;
assert_eq!(original, parsed);
```

## Binary vs Decimal Prefixes

These utilities use **binary prefixes** (IEC standard) where:
- 1 KB = 1,024 bytes (not 1,000)
- 1 MB = 1,048,576 bytes (1024²)
- 1 GB = 1,073,741,824 bytes (1024³)

This aligns with how computer systems actually organize memory and storage.

## Testing

The utilities include comprehensive test coverage with 74+ tests covering:
- All supported units and ranges
- Edge cases and boundary values  
- Error conditions and overflow protection
- Round-trip conversion accuracy
- Performance characteristics

Run tests with:
```bash
cargo test utils
```

## Examples

See `examples/bytes_utils.rs` for a complete demonstration:
```bash
cargo run --example bytes_utils
```