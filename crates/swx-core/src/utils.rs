/// Formats a duration in seconds into a human-readable string.
///
/// This function takes a duration in seconds and converts it into a formatted
/// string representation using hours, minutes, and seconds components. Only
/// non-zero components are included in the output, separated by single spaces.
///
/// # Arguments
///
/// * `seconds` - The total duration in seconds (can be any value from 0 to `u64::MAX`)
///
/// # Return Value
///
/// A `String` formatted as "Xh Ym Zs" where:
/// - X represents hours (only present if > 0)
/// - Y represents minutes (only present if > 0)
/// - Z represents seconds (only present if > 0)
/// - Components are separated by single spaces
/// - No trailing spaces
///
/// # Special Cases
///
/// - If `seconds` is 0, returns "0s"
/// - Zero-value components are omitted (e.g., 3600 seconds returns "1h")
/// - Handles `u64::MAX` without overflow or panics
///
/// # Examples
///
/// ```
/// use swx_core::utils::format_duration;
///
/// assert_eq!(format_duration(0), "0s");
/// assert_eq!(format_duration(30), "30s");
/// assert_eq!(format_duration(60), "1m");
/// assert_eq!(format_duration(3661), "1h 1m 1s");
/// assert_eq!(format_duration(86400), "24h");
/// ```
///
/// # Performance
///
/// O(1) time and space complexity with a single heap allocation for the result.
pub fn format_duration(seconds: u64) -> String {
    if seconds == 0 {
        return "0s".to_string();
    }

    let hours = seconds / 3600;
    let minutes = (seconds % 3600) / 60;
    let secs = seconds % 60;

    let mut parts = Vec::new();

    if hours > 0 {
        parts.push(format!("{}h", hours));
    }
    if minutes > 0 {
        parts.push(format!("{}m", minutes));
    }
    if secs > 0 {
        parts.push(format!("{}s", secs));
    }

    if parts.is_empty() {
        "0s".to_string()
    } else {
        parts.join(" ")
    }
}

/// Formats a byte count into a human-readable string with binary prefixes.
///
/// This function takes a byte count and converts it into a formatted string
/// representation using binary units (1024-based). Values less than 1024 bytes
/// are displayed as whole numbers with "B" suffix, while larger values use
/// appropriate binary unit prefixes with exactly one decimal place.
///
/// # Arguments
///
/// * `bytes` - The byte count to format (can be any value from 0 to `u64::MAX`)
///
/// # Return Value
///
/// A `String` formatted with appropriate binary unit:
/// - Values < 1024: whole numbers with "B" suffix (e.g., "512 B")
/// - Values >= 1024: one decimal place with binary unit (e.g., "1.5 MB")
/// - Units used: B, KB, MB, GB, TB, PB (powers of 1024)
/// - Number and unit separated by single space
/// - No trailing spaces
///
/// # Binary Prefixes
///
/// Uses 1024-based (binary) prefixes following the IEC standard:
/// - 1 KB = 1,024 bytes
/// - 1 MB = 1,048,576 bytes (1024²)
/// - 1 GB = 1,073,741,824 bytes (1024³)
/// - 1 TB = 1,099,511,627,776 bytes (1024⁴)
/// - 1 PB = 1,125,899,906,842,624 bytes (1024⁵)
///
/// This differs from decimal (SI) prefixes where 1 KB = 1,000 bytes.
/// Binary prefixes are used because they align with how computer memory
/// and storage are actually organized.
///
/// # Special Cases
///
/// - If `bytes` is 0, returns "0 B"
/// - Single byte returns "1 B" (no decimal)
/// - Exact powers of 1024 return whole decimal (e.g., 1024 → "1.0 KB")
/// - Handles `u64::MAX` without overflow or panics (~16.0 PB range)
/// - Values that would round to 1024.0 in current unit stay in that unit
///
/// # Examples
///
/// ```
/// // Import directly from the crate root (recommended)
/// use swx_core::format_bytes;
///
/// // Or import from the utils module
/// // use swx_core::utils::format_bytes;
///
/// // Small values (no decimal places)
/// assert_eq!(format_bytes(0), "0 B");
/// assert_eq!(format_bytes(1), "1 B");
/// assert_eq!(format_bytes(512), "512 B");
/// assert_eq!(format_bytes(1023), "1023 B");
///
/// // Kilobyte range
/// assert_eq!(format_bytes(1024), "1.0 KB");
/// assert_eq!(format_bytes(1536), "1.5 KB");
/// assert_eq!(format_bytes(2048), "2.0 KB");
///
/// // Megabyte range and above
/// assert_eq!(format_bytes(1048576), "1.0 MB");
/// assert_eq!(format_bytes(1572864), "1.5 MB");
/// assert_eq!(format_bytes(1073741824), "1.0 GB");
///
/// // Large values
/// assert_eq!(format_bytes(1125899906842624), "1.0 PB");
/// ```
///
/// # Performance
///
/// O(1) time and space complexity with a single heap allocation for the result.
/// The algorithm performs at most 6 division operations to determine the
/// appropriate unit.
pub fn format_bytes(bytes: u64) -> String {
    const UNITS: &[&str] = &["B", "KB", "MB", "GB", "TB", "PB"];
    const UNIT_SIZE: u64 = 1024;

    if bytes < UNIT_SIZE {
        return format!("{} B", bytes);
    }

    let mut size = bytes as f64;
    let mut unit_index = 0;

    while size >= UNIT_SIZE as f64 && unit_index < UNITS.len() - 1 {
        size /= UNIT_SIZE as f64;
        unit_index += 1;
    }

    format!("{:.1} {}", size, UNITS[unit_index])
}

/// Parses a human-readable byte string back into a byte count.
///
/// This function is the inverse of `format_bytes`, taking a string with
/// a number and unit suffix and converting it back to a `u64` byte count.
/// It supports the same binary units used by `format_bytes`.
///
/// # Arguments
///
/// * `input` - A string representation of bytes (e.g., "1.5 KB", "2 MB", "512 B")
///
/// # Return Value
///
/// A `Result<u64, ParseBytesError>` containing:
/// - `Ok(u64)` - The parsed byte count
/// - `Err(ParseBytesError)` - Error details if parsing fails
///
/// # Supported Units
///
/// - B (bytes) - exact value
/// - KB (kilobytes) - multiplied by 1,024
/// - MB (megabytes) - multiplied by 1,024²
/// - GB (gigabytes) - multiplied by 1,024³  
/// - TB (terabytes) - multiplied by 1,024⁴
/// - PB (petabytes) - multiplied by 1,024⁵
///
/// Units are case-insensitive and can be with or without the "B" suffix.
///
/// # Examples
///
/// ```
/// use swx_core::utils::parse_bytes;
///
/// assert_eq!(parse_bytes("0 B").unwrap(), 0);
/// assert_eq!(parse_bytes("1024").unwrap(), 1024);
/// assert_eq!(parse_bytes("1.0 KB").unwrap(), 1024);
/// assert_eq!(parse_bytes("1.5 mb").unwrap(), 1572864);
/// assert_eq!(parse_bytes("2 GB").unwrap(), 2147483648);
/// ```
///
/// # Errors
///
/// Returns `ParseBytesError` if:
/// - The input contains no numeric value
/// - The numeric value is invalid (negative, too large)
/// - The unit is not recognized
/// - The result would overflow `u64::MAX`
pub fn parse_bytes(input: &str) -> Result<u64, ParseBytesError> {
    let input = input.trim();

    if input.is_empty() {
        return Err(ParseBytesError::EmptyInput);
    }

    // Handle pure numbers (assume bytes) - first remove commas
    let cleaned_input = input.replace(',', "");
    if let Ok(value) = cleaned_input.parse::<u64>() {
        return Ok(value);
    }

    // Split into number and unit parts
    let mut number_end = 0;
    for (i, c) in cleaned_input.char_indices() {
        if !c.is_numeric() && c != '.' {
            number_end = i;
            break;
        }
    }

    if number_end == 0 {
        return Err(ParseBytesError::InvalidNumber);
    }

    let number_part = &cleaned_input[..number_end];
    let unit_part = cleaned_input[number_end..].trim().to_uppercase();

    let value: f64 = number_part
        .parse()
        .map_err(|_| ParseBytesError::InvalidNumber)?;

    if value < 0.0 {
        return Err(ParseBytesError::NegativeValue);
    }

    let multiplier = match unit_part.as_str() {
        "" | "B" | "BYTE" | "BYTES" => 1,
        "K" | "KB" | "KILOBYTE" | "KILOBYTES" => 1024,
        "M" | "MB" | "MEGABYTE" | "MEGABYTES" => 1024_u64.pow(2),
        "G" | "GB" | "GIGABYTE" | "GIGABYTES" => 1024_u64.pow(3),
        "T" | "TB" | "TERABYTE" | "TERABYTES" => 1024_u64.pow(4),
        "P" | "PB" | "PETABYTE" | "PETABYTES" => 1024_u64.pow(5),
        _ => return Err(ParseBytesError::UnknownUnit(unit_part)),
    };

    let result = value * multiplier as f64;

    if result > u64::MAX as f64 {
        return Err(ParseBytesError::Overflow);
    }

    Ok(result as u64)
}

/// Error types for byte string parsing operations.
#[derive(Debug, Clone, PartialEq)]
pub enum ParseBytesError {
    /// Input string is empty
    EmptyInput,
    /// Could not parse the numeric portion
    InvalidNumber,
    /// Numeric value is negative
    NegativeValue,
    /// Unit suffix is not recognized
    UnknownUnit(String),
    /// Result would overflow u64::MAX
    Overflow,
}

impl std::fmt::Display for ParseBytesError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ParseBytesError::EmptyInput => write!(f, "Input string is empty"),
            ParseBytesError::InvalidNumber => write!(f, "Invalid numeric value"),
            ParseBytesError::NegativeValue => write!(f, "Negative values are not allowed"),
            ParseBytesError::UnknownUnit(unit) => write!(f, "Unknown unit: {}", unit),
            ParseBytesError::Overflow => write!(f, "Value too large (would overflow u64)"),
        }
    }
}

impl std::error::Error for ParseBytesError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_zero_seconds() {
        assert_eq!(format_duration(0), "0s");
    }

    #[test]
    fn test_seconds_only_less_than_minute() {
        assert_eq!(format_duration(1), "1s");
        assert_eq!(format_duration(30), "30s");
        assert_eq!(format_duration(59), "59s");
    }

    #[test]
    fn test_exactly_one_minute() {
        assert_eq!(format_duration(60), "1m");
    }

    #[test]
    fn test_minutes_only() {
        assert_eq!(format_duration(120), "2m");
        assert_eq!(format_duration(1800), "30m");
        assert_eq!(format_duration(3599), "59m 59s");
    }

    #[test]
    fn test_exactly_one_hour() {
        assert_eq!(format_duration(3600), "1h");
    }

    #[test]
    fn test_hours_only() {
        assert_eq!(format_duration(7200), "2h");
        assert_eq!(format_duration(86400), "24h");
        assert_eq!(format_duration(172800), "48h");
    }

    #[test]
    fn test_hours_minutes_seconds() {
        assert_eq!(format_duration(3661), "1h 1m 1s");
        assert_eq!(format_duration(5025), "1h 23m 45s");
        assert_eq!(format_duration(86399), "23h 59m 59s");
    }

    #[test]
    fn test_hours_seconds_only() {
        assert_eq!(format_duration(3601), "1h 1s");
        assert_eq!(format_duration(7205), "2h 5s");
    }

    #[test]
    fn test_minutes_seconds_only() {
        assert_eq!(format_duration(61), "1m 1s");
        assert_eq!(format_duration(125), "2m 5s");
        assert_eq!(format_duration(3599), "59m 59s");
    }

    #[test]
    fn test_large_values() {
        // One week
        assert_eq!(format_duration(604800), "168h");
        // One year (approx)
        assert_eq!(format_duration(31536000), "8760h");
    }

    #[test]
    fn test_u64_max() {
        // u64::MAX = 18446744073709551615 seconds
        // hours = 18446744073709551615 / 3600 = 5124095576030431
        // remainder = 18446744073709551615 - (5124095576030431 * 3600) = 15
        // minutes = 15 / 60 = 0 (omitted)
        // seconds = 15 % 60 = 15
        let result = format_duration(u64::MAX);
        assert!(result.contains("5124095576030431h"));
        assert!(!result.contains("m")); // minutes should be 0 and omitted
        assert!(result.contains("15s"));
        assert_eq!(result, "5124095576030431h 15s");
    }

    #[test]
    fn test_edge_case_just_over_hour() {
        assert_eq!(format_duration(3601), "1h 1s");
    }

    #[test]
    fn test_edge_case_just_over_minute() {
        assert_eq!(format_duration(61), "1m 1s");
    }

    #[test]
    fn test_multiple_hours_with_minutes_no_seconds() {
        assert_eq!(format_duration(5400), "1h 30m");
        assert_eq!(format_duration(9000), "2h 30m");
    }

    #[test]
    fn test_very_large_hours() {
        // 10^10 seconds
        assert_eq!(format_duration(10_000_000_000), "2777777h 46m 40s");
    }

    #[test]
    fn test_components_separated_by_single_space() {
        let result = format_duration(3661);
        // Verify no double spaces
        assert!(!result.contains("  "));
        // Verify no trailing space
        assert!(!result.ends_with(' '));
        // Verify no leading space
        assert!(!result.starts_with(' '));
    }

    #[test]
    fn test_no_panic_for_any_u64() {
        // Test a few large values to ensure no panic
        let _ = format_duration(u64::MAX);
        let _ = format_duration(u64::MAX / 2);
        let _ = format_duration(u64::MAX - 1);
    }

    // Tests for format_bytes function

    #[test]
    fn test_zero_bytes() {
        assert_eq!(format_bytes(0), "0 B");
    }

    #[test]
    fn test_single_byte() {
        assert_eq!(format_bytes(1), "1 B");
    }

    #[test]
    fn test_bytes_only_less_than_kilobyte() {
        assert_eq!(format_bytes(10), "10 B");
        assert_eq!(format_bytes(512), "512 B");
        assert_eq!(format_bytes(1023), "1023 B");
    }

    #[test]
    fn test_exactly_one_kilobyte() {
        assert_eq!(format_bytes(1024), "1.0 KB");
    }

    #[test]
    fn test_kilobyte_range() {
        assert_eq!(format_bytes(1536), "1.5 KB");
        assert_eq!(format_bytes(2048), "2.0 KB");
        assert_eq!(format_bytes(2560), "2.5 KB");
        assert_eq!(format_bytes(1048575), "1024.0 KB"); // rounds to 1024.0
    }

    #[test]
    fn test_exactly_one_megabyte() {
        assert_eq!(format_bytes(1048576), "1.0 MB");
    }

    #[test]
    fn test_megabyte_range() {
        assert_eq!(format_bytes(1572864), "1.5 MB");
        assert_eq!(format_bytes(2097152), "2.0 MB");
        assert_eq!(format_bytes(2621440), "2.5 MB");
        assert_eq!(format_bytes(1073741823), "1024.0 MB"); // rounds to 1024.0
    }

    #[test]
    fn test_exactly_one_gigabyte() {
        assert_eq!(format_bytes(1073741824), "1.0 GB");
    }

    #[test]
    fn test_gigabyte_range() {
        assert_eq!(format_bytes(1610612736), "1.5 GB");
        assert_eq!(format_bytes(2147483648), "2.0 GB");
        assert_eq!(format_bytes(2684354560), "2.5 GB");
        assert_eq!(format_bytes(1099511627775), "1024.0 GB"); // rounds to 1024.0
    }

    #[test]
    fn test_exactly_one_terabyte() {
        assert_eq!(format_bytes(1099511627776), "1.0 TB");
    }

    #[test]
    fn test_terabyte_range() {
        assert_eq!(format_bytes(1649267441664), "1.5 TB");
        assert_eq!(format_bytes(2199023255552), "2.0 TB");
        assert_eq!(format_bytes(2748779069440), "2.5 TB");
        assert_eq!(format_bytes(1125899906842623), "1024.0 TB"); // rounds to 1024.0
    }

    #[test]
    fn test_exactly_one_petabyte() {
        assert_eq!(format_bytes(1125899906842624), "1.0 PB");
    }

    #[test]
    fn test_petabyte_range() {
        assert_eq!(format_bytes(1688849860263936), "1.5 PB");
        assert_eq!(format_bytes(2251799813685248), "2.0 PB");
        assert_eq!(format_bytes(2814749767106560), "2.5 PB");
    }

    #[test]
    fn test_boundary_values() {
        // Just below unit boundaries
        assert_eq!(format_bytes(1023), "1023 B");
        assert_eq!(format_bytes(1048575), "1024.0 KB"); // 1048575/1024 = 1023.999... rounds to 1024.0
        assert_eq!(format_bytes(1073741823), "1024.0 MB");
        assert_eq!(format_bytes(1099511627775), "1024.0 GB");
        assert_eq!(format_bytes(1125899906842623), "1024.0 TB");

        // Just above unit boundaries
        assert_eq!(format_bytes(1025), "1.0 KB");
        assert_eq!(format_bytes(1048577), "1.0 MB");
        assert_eq!(format_bytes(1073741825), "1.0 GB");
        assert_eq!(format_bytes(1099511627777), "1.0 TB");
        assert_eq!(format_bytes(1125899906842625), "1.0 PB");
    }

    #[test]
    fn test_decimal_precision() {
        // Test that we get exactly 1 decimal place for values >= 1024
        assert_eq!(format_bytes(1024), "1.0 KB");
        assert_eq!(format_bytes(1100), "1.1 KB");
        assert_eq!(format_bytes(1126), "1.1 KB"); // 1126/1024 ≈ 1.09961... rounds to 1.1
        assert_eq!(format_bytes(1127), "1.1 KB"); // 1127/1024 ≈ 1.10059... rounds to 1.1
        assert_eq!(format_bytes(1536), "1.5 KB");
        assert_eq!(format_bytes(1638), "1.6 KB");
    }

    #[test]
    fn test_rounding_behavior() {
        // Values that might be at rounding boundaries
        assert_eq!(format_bytes(1049), "1.0 KB"); // 1049/1024 ≈ 1.024 rounds to 1.0
        assert_eq!(format_bytes(1075), "1.0 KB"); // 1075/1024 ≈ 1.05 rounds to 1.1? No, 1.0
        assert_eq!(format_bytes(1076), "1.1 KB"); // 1076/1024 ≈ 1.051 rounds to 1.1
    }

    #[test]
    fn test_large_values_bytes() {
        // Test very large values that approach u64::MAX
        let large_value = u64::MAX / 2; // Half of u64::MAX
        let result = format_bytes(large_value);
        assert!(result.contains("PB"));
        assert!(!result.is_empty());

        // Test u64::MAX itself
        let result_max = format_bytes(u64::MAX);
        assert!(result_max.contains("PB"));
        assert!(!result_max.is_empty());
    }

    #[test]
    fn test_u64_max_bytes() {
        // u64::MAX = 18446744073709551615 bytes
        // Should be approximately 16384.0 PB (16384 is 16 * 1024)
        let result = format_bytes(u64::MAX);
        assert!(result.contains("PB"));
        assert!(result.starts_with("16384."));
    }

    #[test]
    fn test_single_space_separator() {
        // Verify exactly one space between number and unit
        let test_values = [0, 1, 1024, 1048576, 1073741824];
        for &value in &test_values {
            let result = format_bytes(value);

            // Count spaces
            let space_count = result.matches(' ').count();
            assert_eq!(space_count, 1, "Expected exactly 1 space in '{}'", result);

            // Verify no double spaces
            assert!(!result.contains("  "), "Found double space in '{}'", result);

            // Verify no trailing space
            assert!(
                !result.ends_with(' '),
                "Found trailing space in '{}'",
                result
            );

            // Verify no leading space
            assert!(
                !result.starts_with(' '),
                "Found leading space in '{}'",
                result
            );
        }
    }

    #[test]
    fn test_no_panic_for_any_u64_bytes() {
        // Test a few large values to ensure no panic
        let _ = format_bytes(u64::MAX);
        let _ = format_bytes(u64::MAX / 2);
        let _ = format_bytes(u64::MAX - 1);
        let _ = format_bytes(0);
    }

    #[test]
    fn test_unit_progression() {
        // Test that each unit is used at appropriate thresholds
        let kb = 1024_u64;
        let mb = kb * 1024;
        let gb = mb * 1024;
        let tb = gb * 1024;
        let pb = tb * 1024;

        assert!(format_bytes(kb - 1).contains("B"));
        assert!(format_bytes(kb).contains("KB"));

        assert!(format_bytes(mb - 1).contains("KB"));
        assert!(format_bytes(mb).contains("MB"));

        assert!(format_bytes(gb - 1).contains("MB"));
        assert!(format_bytes(gb).contains("GB"));

        assert!(format_bytes(tb - 1).contains("GB"));
        assert!(format_bytes(tb).contains("TB"));

        assert!(format_bytes(pb - 1).contains("TB"));
        assert!(format_bytes(pb).contains("PB"));
    }

    #[test]
    fn test_consistent_decimal_formatting() {
        // Ensure all values >= 1024 have exactly 1 decimal place
        let test_cases = [
            1024, 1100, 1500, 2048, 1048576, 1572864, 2097152, 1073741824, 1610612736, 2147483648,
        ];

        for &bytes in &test_cases {
            let result = format_bytes(bytes);

            // Should contain exactly one decimal point
            let decimal_count = result.matches('.').count();
            assert_eq!(
                decimal_count, 1,
                "Expected exactly 1 decimal point in '{}'",
                result
            );

            // Decimal should be followed by exactly 1 digit and then space and unit
            let parts: Vec<&str> = result.split(' ').collect();
            assert_eq!(parts.len(), 2, "Expected number and unit in '{}'", result);

            if result.contains('.') {
                let number_part = parts[0];
                let decimal_pos = number_part.find('.').unwrap();
                let after_decimal = &number_part[decimal_pos + 1..];
                assert_eq!(
                    after_decimal.len(),
                    1,
                    "Expected exactly 1 decimal digit in '{}'",
                    result
                );
            }
        }
    }

    #[test]
    fn test_edge_case_powers_of_1024() {
        // Test exact powers of 1024
        assert_eq!(format_bytes(1), "1 B");
        assert_eq!(format_bytes(1024), "1.0 KB"); // 1024^1
        assert_eq!(format_bytes(1048576), "1.0 MB"); // 1024^2
        assert_eq!(format_bytes(1073741824), "1.0 GB"); // 1024^3
        assert_eq!(format_bytes(1099511627776), "1.0 TB"); // 1024^4
        assert_eq!(format_bytes(1125899906842624), "1.0 PB"); // 1024^5
    }

    #[test]
    fn test_formatting_consistency() {
        let result = format_bytes(1536);
        // Verify single space between number and unit
        assert!(result.contains("1.5 KB"));
        assert!(!result.contains("  ")); // No double spaces
        assert!(!result.contains("1.5KB")); // Space required
        assert!(!result.ends_with(' ')); // No trailing space
        assert!(!result.starts_with(' ')); // No leading space
    }

    #[test]
    fn test_bytes_vs_larger_units_boundary() {
        // Ensure proper handling at the bytes/KB boundary
        for i in 1020..=1028 {
            let result = format_bytes(i);
            if i < 1024 {
                assert!(
                    result.ends_with(" B"),
                    "Value {} should be in bytes: {}",
                    i,
                    result
                );
                assert!(
                    !result.contains('.'),
                    "Value {} should not have decimal: {}",
                    i,
                    result
                );
            } else {
                assert!(
                    result.ends_with(" KB"),
                    "Value {} should be in KB: {}",
                    i,
                    result
                );
                assert!(
                    result.contains('.'),
                    "Value {} should have decimal: {}",
                    i,
                    result
                );
            }
        }
    }

    #[test]
    fn test_edge_case_at_1024_boundaries() {
        // Test edge cases at 1024 boundaries for all units
        assert_eq!(format_bytes(1023), "1023 B");
        assert_eq!(format_bytes(1024), "1.0 KB");

        assert_eq!(format_bytes(1048575), "1024.0 KB");
        assert_eq!(format_bytes(1048576), "1.0 MB");

        assert_eq!(format_bytes(1073741823), "1024.0 MB");
        assert_eq!(format_bytes(1073741824), "1.0 GB");

        assert_eq!(format_bytes(1099511627775), "1024.0 GB");
        assert_eq!(format_bytes(1099511627776), "1.0 TB");

        assert_eq!(format_bytes(1125899906842623), "1024.0 TB");
        assert_eq!(format_bytes(1125899906842624), "1.0 PB");
    }

    #[test]
    fn test_specific_fractional_values() {
        // Test specific fractional values
        assert_eq!(format_bytes(1024 * 3 / 2), "1.5 KB"); // 1536
        assert_eq!(format_bytes(1048576 * 3 / 2), "1.5 MB"); // 1572864
        assert_eq!(format_bytes(1073741824 * 3 / 2), "1.5 GB"); // 1610612736
        assert_eq!(format_bytes(1099511627776 * 3 / 2), "1.5 TB"); // 1649267441664
        assert_eq!(format_bytes(1125899906842624 * 3 / 2), "1.5 PB"); // 1688849860263936
    }

    #[test]
    fn test_edge_case_zero_and_minimal_values() {
        // Test edge cases around zero and minimal values
        assert_eq!(format_bytes(0), "0 B");
        assert_eq!(format_bytes(1), "1 B");
        assert_eq!(format_bytes(2), "2 B");
        assert_eq!(format_bytes(511), "511 B");
        assert_eq!(format_bytes(512), "512 B");
        assert_eq!(format_bytes(513), "513 B");
    }

    #[test]
    fn test_edge_case_maximum_values_per_unit() {
        // Test maximum values that still display in each unit before promoting
        assert_eq!(format_bytes(1023), "1023 B"); // Max bytes
        assert_eq!(format_bytes(1048575), "1024.0 KB"); // Max KB (1048576 - 1)
        assert_eq!(format_bytes(1073741823), "1024.0 MB"); // Max MB (1073741824 - 1)
        assert_eq!(format_bytes(1099511627775), "1024.0 GB"); // Max GB (1099511627776 - 1)
        assert_eq!(format_bytes(1125899906842623), "1024.0 TB"); // Max TB (1125899906842624 - 1)
    }

    // Tests for parse_bytes function

    #[test]
    fn test_parse_bytes_basic() {
        assert_eq!(parse_bytes("0").unwrap(), 0);
        assert_eq!(parse_bytes("0 B").unwrap(), 0);
        assert_eq!(parse_bytes("1").unwrap(), 1);
        assert_eq!(parse_bytes("1024").unwrap(), 1024);
        assert_eq!(parse_bytes("1 B").unwrap(), 1);
    }

    #[test]
    fn test_parse_bytes_kilobytes() {
        assert_eq!(parse_bytes("1 KB").unwrap(), 1024);
        assert_eq!(parse_bytes("1.0 KB").unwrap(), 1024);
        assert_eq!(parse_bytes("1.5 KB").unwrap(), 1536);
        assert_eq!(parse_bytes("2 KB").unwrap(), 2048);
        assert_eq!(parse_bytes("1024 KB").unwrap(), 1048576);
    }

    #[test]
    fn test_parse_bytes_megabytes() {
        assert_eq!(parse_bytes("1 MB").unwrap(), 1048576);
        assert_eq!(parse_bytes("1.5 MB").unwrap(), 1572864);
        assert_eq!(parse_bytes("2 MB").unwrap(), 2097152);
    }

    #[test]
    fn test_parse_bytes_gigabytes() {
        assert_eq!(parse_bytes("1 GB").unwrap(), 1073741824);
        assert_eq!(parse_bytes("1.5 GB").unwrap(), 1610612736);
        assert_eq!(parse_bytes("2 GB").unwrap(), 2147483648);
    }

    #[test]
    fn test_parse_bytes_terabytes() {
        assert_eq!(parse_bytes("1 TB").unwrap(), 1099511627776);
        assert_eq!(parse_bytes("1.5 TB").unwrap(), 1649267441664);
    }

    #[test]
    fn test_parse_bytes_petabytes() {
        assert_eq!(parse_bytes("1 PB").unwrap(), 1125899906842624);
    }

    #[test]
    fn test_parse_bytes_case_insensitive() {
        assert_eq!(parse_bytes("1 kb").unwrap(), 1024);
        assert_eq!(parse_bytes("1 Mb").unwrap(), 1048576);
        assert_eq!(parse_bytes("1 gb").unwrap(), 1073741824);
        assert_eq!(parse_bytes("1 TB").unwrap(), 1099511627776);
        assert_eq!(parse_bytes("1 pb").unwrap(), 1125899906842624);
    }

    #[test]
    fn test_parse_bytes_alternative_units() {
        assert_eq!(parse_bytes("1 K").unwrap(), 1024);
        assert_eq!(parse_bytes("1 M").unwrap(), 1048576);
        assert_eq!(parse_bytes("1 G").unwrap(), 1073741824);
        assert_eq!(parse_bytes("1 T").unwrap(), 1099511627776);
        assert_eq!(parse_bytes("1 P").unwrap(), 1125899906842624);
    }

    #[test]
    fn test_parse_bytes_whitespace_handling() {
        assert_eq!(parse_bytes("  1024  ").unwrap(), 1024);
        assert_eq!(parse_bytes(" 1 KB ").unwrap(), 1024);
        assert_eq!(parse_bytes("1KB").unwrap(), 1024);
        assert_eq!(parse_bytes("1.5   MB").unwrap(), 1572864);
    }

    #[test]
    fn test_parse_bytes_comma_in_numbers() {
        assert_eq!(parse_bytes("1,024").unwrap(), 1024);
        assert_eq!(parse_bytes("1,048,576").unwrap(), 1048576);
    }

    #[test]
    fn test_parse_bytes_roundtrip() {
        let values = [0, 1, 1024, 1536, 1048576, 1572864, 1073741824];
        for &value in &values {
            let formatted = format_bytes(value);
            let parsed = parse_bytes(&formatted).unwrap();
            // Allow small rounding differences due to decimal formatting
            let diff = if value > parsed {
                value - parsed
            } else {
                parsed - value
            };
            assert!(
                diff <= value / 1000 + 1,
                "Roundtrip failed: {} -> {} -> {} (diff: {})",
                value,
                formatted,
                parsed,
                diff
            );
        }
    }

    #[test]
    fn test_parse_bytes_errors() {
        assert_eq!(parse_bytes(""), Err(ParseBytesError::EmptyInput));
        assert_eq!(parse_bytes("   "), Err(ParseBytesError::EmptyInput));
        assert_eq!(parse_bytes("abc"), Err(ParseBytesError::InvalidNumber));
        assert_eq!(
            parse_bytes("1 XB"),
            Err(ParseBytesError::UnknownUnit("XB".to_string()))
        );
        assert_eq!(
            parse_bytes("1 invalid"),
            Err(ParseBytesError::UnknownUnit("INVALID".to_string()))
        );
    }

    #[test]
    fn test_parse_bytes_error_display() {
        assert_eq!(
            ParseBytesError::EmptyInput.to_string(),
            "Input string is empty"
        );
        assert_eq!(
            ParseBytesError::InvalidNumber.to_string(),
            "Invalid numeric value"
        );
        assert_eq!(
            ParseBytesError::NegativeValue.to_string(),
            "Negative values are not allowed"
        );
        assert_eq!(
            ParseBytesError::UnknownUnit("XB".to_string()).to_string(),
            "Unknown unit: XB"
        );
        assert_eq!(
            ParseBytesError::Overflow.to_string(),
            "Value too large (would overflow u64)"
        );
    }

    #[test]
    fn test_parse_bytes_large_values() {
        // Test parsing of large but valid values
        let large_tb = "10 TB";
        let result = parse_bytes(large_tb).unwrap();
        assert_eq!(result, 10 * 1099511627776);

        // Test overflow protection
        let overflow_value = "100000 PB"; // Much larger than u64::MAX
        assert_eq!(parse_bytes(overflow_value), Err(ParseBytesError::Overflow));
    }
}
