---
name: playwright-browser-automation
description: Use Playwright for browser automation, UI validation, E2E tests, and interaction debugging. Useful for flows that need real page navigation, assertions, screenshots, or request interception.
owner: any
trigger: null
version: 2
---

# Playwright Browser Automation

Use this when you need to validate browser behavior with real interactions instead of static reasoning.

## Setup

If Playwright is not already present in the repo:

```bash
npm init playwright@latest
npx playwright install
```

## Locator Priority

1. `getByRole`, `getByLabel`, `getByText`, `getByTitle`, `getByAltText`
2. `getByTestId`
3. CSS selectors only as a last resort

## Core Patterns

### Navigation
```typescript
await page.goto('/');
await page.waitForURL('**/dashboard');
await page.waitForLoadState('networkidle');
```

### Assertions
```typescript
await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
await expect(page).toHaveURL(/dashboard/);
await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
```

### Network interception
```typescript
await page.route('**/api/tasks', async route => {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{ id: 1, title: 'Task' }]),
  });
});
```

### Authentication reuse
```typescript
test.use({ storageState: '.auth/admin.json' });
```

## Good Uses

- Task and dashboard interaction flows
- Regression checks for UI state transitions
- Request/response mocking for hard-to-reproduce states
- Screenshot-based checks when visual output matters
- Reproducing browser-only failures

## Running

```bash
npx playwright test
npx playwright test --project=chromium
npx playwright test --headed
npx playwright test --debug
npx playwright show-report
```

Keep tests focused on user-visible behavior and resilient locators.
