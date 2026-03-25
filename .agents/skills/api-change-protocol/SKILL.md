---
name: api-change-protocol
description: Validate API changes maintain backward compatibility, update OpenAPI specs, and verify contract conformance. Triggers when route/endpoint files change.
owner: any
trigger: api_changed
version: 1
---

# API Change Protocol

When API endpoints or route files change, verify compatibility and documentation.

## Interface-First Workflow

For greenfield projects or when creating new modules:

1. **Read existing types and interfaces first** - Before any implementation, survey all type definitions, interfaces, and contracts in the codebase
2. **Establish complete interface contracts** - Define ALL method signatures, return types, and parameter types before implementation
3. **Implement stubs with correct signatures** - Create method stubs that compile with correct signatures but empty bodies
4. **Verify compilation and interface compatibility** - Ensure the project compiles with stubs before adding implementation logic
5. **Implement incrementally** - Add stub bodies one method at a time, testing at each step

**Key principle**: Integration gates test signatures and types, not implementation quality. Establish contracts before code.

## Workflow

**CRITICAL: For ANY new classes or modules, you MUST complete Phases 1-2 before writing implementation logic.**

### Phase 1: Interface-First (MANDATORY)

1. **Read existing types and interfaces first** - Survey all type definitions, interfaces, and contracts in the codebase
2. **Create stub classes with EXACT method signatures** - Write method signatures from spec with empty bodies or logging only. DO NOT write any logic.
3. **Verify compilation** - Ensure the project compiles with stubs before proceeding
4. **Implement incrementally** - Add logic to one method at a time, testing after each addition

### Phase 2: Contract Verification

5. Identify what API changes were made (new endpoints, changed signatures, removed endpoints)
6. Check for breaking changes (removed fields, changed types, removed endpoints)
7. Verify OpenAPI/Swagger specs are updated if they exist
8. Ensure request/response types match the spec
9. Flag any breaking changes that need a version bump