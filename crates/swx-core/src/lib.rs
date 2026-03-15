//! # SwarmX Core
//!
//! Core types and utilities for the SwarmX multi-agent system.
//!
//! This crate provides:
//! - **Core types**: Task, Message, Agent definitions, and workflow structures
//! - **Configuration**: Project and global configuration management
//! - **Utilities**: Byte and duration formatting functions
//!
//! ## Utilities
//!
//! The crate exports several utility functions for common formatting tasks:
//!
//! ```rust
//! use swx_core::{format_bytes, format_duration, parse_bytes};
//!
//! // Byte formatting with binary prefixes (1024-based)
//! assert_eq!(format_bytes(1572864), "1.5 MB");
//! assert_eq!(parse_bytes("1.5 MB").unwrap(), 1572864);
//!
//! // Duration formatting as "Xh Ym Zs"
//! assert_eq!(format_duration(3661), "1h 1m 1s");
//! ```
//!
//! See [`UTILITIES.md`](./UTILITIES.md) for complete documentation.

pub mod id;
pub mod task;
pub mod message;
pub mod agent;
pub mod artifact;
pub mod config;
pub mod gate;
pub mod evolution;
pub mod library;
pub mod skill;
pub mod ownership;
pub mod evolution_applicator;
pub mod utils;

// Re-export commonly used utilities for convenience
pub use utils::{format_bytes, format_duration, parse_bytes, ParseBytesError};
