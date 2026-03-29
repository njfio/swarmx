/// Example demonstrating the byte formatting and parsing utilities
///
/// This example shows how to use the format_bytes and parse_bytes functions
/// for converting between byte counts and human-readable strings.
use swx_core::{format_bytes, parse_bytes, ParseBytesError};

fn main() -> Result<(), ParseBytesError> {
    println!("SwarmX Byte Utilities Demo");
    println!("==========================\n");

    // Demonstrate format_bytes
    println!("1. Formatting byte counts to human-readable strings:");
    let byte_values = [
        0,
        1,
        512,
        1023,
        1024,
        1536,
        2048,
        1048576,
        1572864,
        1073741824,
        1610612736,
        1099511627776,
        1125899906842624,
    ];

    for &bytes in &byte_values {
        let formatted = format_bytes(bytes);
        println!("  {:>15} bytes -> {}", bytes, formatted);
    }

    println!("\n2. Parsing human-readable strings back to byte counts:");
    let string_values = [
        "0 B", "1 KB", "1.5 MB", "2 GB", "1.5 TB", "1 PB", "1024", "512 B", "1.0 KB", "2.5 MB",
    ];

    for input in &string_values {
        match parse_bytes(input) {
            Ok(bytes) => println!("  {:>8} -> {:>15} bytes", input, bytes),
            Err(e) => println!("  {:>8} -> Error: {}", input, e),
        }
    }

    println!("\n3. Round-trip conversion examples:");
    let test_values = [1536, 1572864, 1610612736];

    for &original in &test_values {
        let formatted = format_bytes(original);
        let parsed = parse_bytes(&formatted)?;
        let diff = if original > parsed {
            original - parsed
        } else {
            parsed - original
        };

        println!(
            "  {} -> {} -> {} (diff: {})",
            original, formatted, parsed, diff
        );
    }

    println!("\n4. Case insensitive parsing:");
    let case_examples = ["1 kb", "1.5 MB", "2 gb", "1 TB", "1 pb"];

    for input in &case_examples {
        let bytes = parse_bytes(input)?;
        println!("  {:>8} -> {:>15} bytes", input, bytes);
    }

    println!("\n5. Error handling examples:");
    let error_examples = ["", "abc", "1 XB", "invalid input"];

    for input in &error_examples {
        match parse_bytes(input) {
            Ok(bytes) => println!("  {:>15} -> {} bytes", input, bytes),
            Err(e) => println!("  {:>15} -> Error: {}", input, e),
        }
    }

    println!("\n6. Large value handling:");
    let large_value = u64::MAX / 2;
    let formatted = format_bytes(large_value);
    println!("  u64::MAX/2 ({}) -> {}", large_value, formatted);

    // Test overflow protection
    match parse_bytes("999999 PB") {
        Ok(bytes) => println!("  999999 PB -> {} bytes", bytes),
        Err(e) => println!("  999999 PB -> Error: {}", e),
    }

    Ok(())
}
