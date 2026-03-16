---
name: api-change-protocol
description: Validate API changes maintain backward compatibility, update OpenAPI specs, and verify contract conformance. Triggers when route/endpoint files change.
owner: any
trigger: api_changed
version: 1
---

# API Change Protocol

When API endpoints or route files change, verify compatibility and documentation.

## Workflow

1. Identify what API changes were made (new endpoints, changed signatures, removed endpoints)
2. Check for breaking changes (removed fields, changed types, removed endpoints)
3. Verify OpenAPI/Swagger specs are updated if they exist
4. Ensure request/response types match the spec
5. Flag any breaking changes that need a version bump
