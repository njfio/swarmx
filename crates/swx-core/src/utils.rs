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
}
