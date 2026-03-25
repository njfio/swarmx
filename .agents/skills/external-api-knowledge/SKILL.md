---
name: external-api-knowledge
description: Look up current external API docs and common patterns instead of relying on training data. Contains reference docs for PhaserJS, TypeScript patterns, and other frameworks. Activate when working with external libraries.
owner: any
trigger: null
version: 1
---

# External API Knowledge

Reference documentation for external APIs and frameworks that agents commonly work with. Use this skill when you encounter type errors, missing methods, or API mismatches.

## How to Use

1. Activate this skill when working with external libraries (PhaserJS, React, etc.)
2. Check the `references/` directory for framework-specific documentation
3. Follow the exact patterns shown — don't guess at API signatures

## Incremental Integration Protocol

When integrating multiple external systems (e.g., Phaser + Q-learning + procedural generation):

1. **Start with minimal demo**: Verify one system works in isolation before combining
2. **Test at module boundaries**: Run build/compile checks after adding each dependency
3. **Add error boundaries**: Wrap integration points with try-catch and logging
4. **Verify incrementally**: Complete integration gate successfully before adding next system

**Warning**: Complex multi-system integration can crash immediately at final verification if issues accumulate. Test each boundary before proceeding.

## Quick Reference: Common TypeScript Patterns

### Null Safety
```typescript
// BAD: Object is possibly null
sprite.body.setVelocityX(100);

// GOOD: Non-null assertion (when you know it exists)
sprite.body!.setVelocityX(100);

// GOOD: Null check
if (sprite.body) {
  sprite.body.setVelocityX(100);
}
```

### Type Narrowing
```typescript
// BAD: Property X doesn't exist on type A | B
sprite.body.setVelocityX(100); // body is Body | StaticBody

// GOOD: Cast to specific type
(sprite.body as Phaser.Physics.Arcade.Body).setVelocityX(100);

// GOOD: Type guard
if (sprite.body instanceof Phaser.Physics.Arcade.Body) {
  sprite.body.setVelocityX(100);
}
```

### Unused Variables
```typescript
// BAD: 'x' is declared but never read
const x = getValue();

// GOOD: Prefix with underscore
const _x = getValue();

// GOOD: Just remove it if not needed
```