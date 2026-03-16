---
name: schema-migration-review
description: Review database schema changes and migrations for correctness, reversibility, and data safety. Triggers when migration or schema files change.
owner: any
trigger: schema_changed
version: 1
---

# Schema Migration Review

When schema or migration files change, verify safety and correctness.

## Workflow

1. Read the migration files to understand what changes are being made
2. Check for:
   - Destructive operations (DROP TABLE, DROP COLUMN) without backup plan
   - Missing rollback/down migration
   - Index additions on large tables (may need concurrent index creation)
   - NOT NULL additions without default values on existing tables
3. Verify the migration is idempotent where possible
4. Flag any data loss risks
