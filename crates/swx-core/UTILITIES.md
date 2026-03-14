# SwarmX Core - Utility Functions

This document describes all utility functions provided by the `swx-core` crate. These utilities are available both directly from the crate root and through the `utils` module for convenience.

## Overview

The `swx-core` utilities provide commonly needed formatting and parsing functions used throughout the SwarmX system. All utilities are designed for safety, performance, and consistency.

## Available Utilities

### Byte Formatting & Parsing

#### `format_bytes(bytes: u64) -> String`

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

#### `parse_bytes(input: &str) -> Result<u64, ParseBytesError>`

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

### Duration Formatting

#### `format_duration(seconds: u64) -> String`

Converts a duration in seconds into a human-readable string.

**Features:**
- Formats as "Xh Ym Zs" with only non-zero components
- Components separated by spaces
- Special case: 0 seconds returns "0s"
- Handles `u64::MAX` without overflow
- O(1) performance

**Example:**
```rust
use swx_core::format_duration;

assert_eq!(format_duration(0), "0s");
assert_eq!(format_duration(30), "30s");
assert_eq!(format_duration(60), "1m");
assert_eq!(format_duration(3661), "1h 1m 1s");
assert_eq!(format_duration(86400), "24h");
```

## Error Handling

### `ParseBytesError`

The `ParseBytesError` enum provides detailed error information for byte parsing:

- `EmptyInput` - Input string is empty or whitespace only
- `InvalidNumber` - Could not parse the numeric portion
- `NegativeValue` - Numeric value is negative (not supported)
- `UnknownUnit(String)` - Unit suffix is not recognized
- `Overflow` - Result would exceed `u64::MAX`

## Usage

The utilities are available in two ways for convenience:

### Direct Import (Recommended)
```rust
use swx_core::{format_bytes, format_duration, parse_bytes, ParseBytesError};

// Byte formatting
let bytes_str = format_bytes(1048576); // "1.0 MB"
let bytes = parse_bytes("1.5 KB")?; // 1536

// Duration formatting
let duration_str = format_duration(3661); // "1h 1m 1s"
```

### Via Utils Module
```rust
use swx_core::utils::{format_bytes, format_duration, parse_bytes};

// Same functionality, different import path
let bytes_str = format_bytes(1048576);
let duration_str = format_duration(3661);
```

## Round-Trip Conversion

The byte utilities support accurate round-trip conversion:

```rust
use swx_core::{format_bytes, parse_bytes};

let original = 1572864;
let formatted = format_bytes(original); // "1.5 MB"
let parsed = parse_bytes(&formatted)?;   // 1572864
assert_eq!(original, parsed);
```

## Binary vs Decimal Prefixes

The byte utilities use **binary prefixes** (IEC standard) where:
- 1 KB = 1,024 bytes (not 1,000)
- 1 MB = 1,048,576 bytes (1024²)
- 1 GB = 1,073,741,824 bytes (1024³)

This aligns with how computer systems actually organize memory and storage.

## Testing

The utilities include comprehensive test coverage:
- All supported units and ranges
- Edge cases and boundary values  
- Error conditions and overflow protection
- Round-trip conversion accuracy
- Performance characteristics

Run tests with:
```bash
cargo test -p swx-core utils
```

## Examples

See the `examples/` directory for complete demonstrations:
```bash
cargo run -p swx-core --example bytes_utils
```

## Performance

All utilities are designed for high performance:
- O(1) time complexity
- Single heap allocation per call
- No dependencies on external crates for core functionality
- Handles extreme values (u64::MAX) safely