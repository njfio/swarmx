# Playwright Patterns

## Setup

If Playwright is not already present in the repo:

```bash
npm init playwright@latest
npx playwright install
```

## Navigation

```typescript
await page.goto("/");
await page.waitForURL("**/dashboard");
await page.waitForLoadState("networkidle");
```

## Assertions

```typescript
await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
await expect(page).toHaveURL(/dashboard/);
await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();
```

## Network Interception

```typescript
await page.route("**/api/tasks", async (route) => {
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify([{ id: 1, title: "Task" }]),
  });
});
```

## Authentication Reuse

```typescript
test.use({ storageState: ".auth/admin.json" });
```

## Running

```bash
npx playwright test
npx playwright test --project=chromium
npx playwright test --headed
npx playwright test --debug
npx playwright show-report
```
