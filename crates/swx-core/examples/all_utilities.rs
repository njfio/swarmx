/// Example demonstrating all SwarmX Core utilities
///
/// This example shows how to use the format_bytes, parse_bytes, and format_duration
/// functions from the swx-core utilities module.
use swx_core::{format_bytes, format_duration, parse_bytes, ParseBytesError};

fn main() -> Result<(), ParseBytesError> {
    println!("SwarmX Core Utilities Demo");
    println!("==========================\n");

    // 1. Byte formatting
    println!("1. Byte Formatting (format_bytes):");
    let byte_values = [0, 512, 1024, 1572864, 1073741824, u64::MAX];

    for &bytes in &byte_values {
        let formatted = format_bytes(bytes);
        println!("  {:>15} bytes -> {}", bytes, formatted);
    }

    // 2. Duration formatting
    println!("\n2. Duration Formatting (format_duration):");
    let duration_values = [0, 30, 60, 3600, 3661, 86400, 90061];

    for &seconds in &duration_values {
        let formatted = format_duration(seconds);
        println!("  {:>6} seconds -> {}", seconds, formatted);
    }

    // 3. Round-trip conversion
    println!("\n3. Round-trip Conversion (format_bytes + parse_bytes):");
    let test_values = [1024, 1572864, 2147483648u64];

    for &original in &test_values {
        let formatted = format_bytes(original);
        let parsed = parse_bytes(&formatted)?;
        let success = original == parsed;
        println!(
            "  {} -> '{}' -> {} [{}]",
            original,
            formatted,
            parsed,
            if success { "✓" } else { "✗" }
        );
    }

    // 4. Error handling
    println!("\n4. Error Handling (parse_bytes with invalid input):");
    let invalid_inputs = ["invalid", "1.5 ZB", "-100 MB", ""];

    for input in &invalid_inputs {
        match parse_bytes(input) {
            Ok(bytes) => println!("  '{}' -> {} bytes", input, bytes),
            Err(e) => println!("  '{}' -> Error: {:?}", input, e),
        }
    }

    // 5. Real-world scenarios
    println!("\n5. Real-world Examples:");

    // File size reporting
    let file_size = 15_728_640; // 15 MB file
    println!("  Log file size: {}", format_bytes(file_size));

    // Process duration
    let process_time = 125; // 2 minutes 5 seconds
    println!("  Process duration: {}", format_duration(process_time));

    // Memory usage
    let memory_usage = 8_589_934_592; // 8 GB
    println!("  Memory usage: {}", format_bytes(memory_usage));

    // Task runtime
    let task_runtime = 7_265; // ~2 hours
    println!("  Task runtime: {}", format_duration(task_runtime));

    Ok(())
}
