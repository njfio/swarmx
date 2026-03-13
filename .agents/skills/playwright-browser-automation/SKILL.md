---
name: playwright-browser-automation
description: Use Playwright for browser automation, end-to-end testing, visual regression testing, and web scraping. Covers page navigation, element interaction, network interception, screenshot comparison, and multi-browser testing. Triggers when writing E2E tests, automating browser workflows, or validating UI behavior programmatically.
owner: "@tester"
triggers: []
---

# Playwright Browser Automation

## When to Use

- Writing end-to-end tests for web applications
- Automating browser interactions (form filling, navigation, file uploads)
- Visual regression testing with screenshot comparison
- Network request interception and mocking
- Testing across multiple browsers (Chromium, Firefox, WebKit)
- Scraping or extracting data from web pages
- Validating accessibility programmatically
- Performance measurement via browser APIs

## Prerequisites

```bash
# Install Playwright
npm init playwright@latest
# or add to existing project
npm install -D @playwright/test
npx playwright install  # downloads browser binaries
```

## Project Setup

### Configuration (`playwright.config.ts`)

```typescript
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [
    ['html'],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
    {
      name: 'mobile-chrome',
      use: { ...devices['Pixel 5'] },
    },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
  },
});
```

### Directory Structure

```
e2e/
├── fixtures/          # Custom fixtures and page objects
│   ├── base.ts        # Extended test with common fixtures
│   └── pages/         # Page object models
├── tests/
│   ├── auth.spec.ts
│   ├── dashboard.spec.ts
│   └── api.spec.ts
├── global-setup.ts    # Runs once before all tests
└── global-teardown.ts # Runs once after all tests
```

## Core Concepts

### Navigation and Waiting

```typescript
import { test, expect } from '@playwright/test';

test('navigation', async ({ page }) => {
  // Navigate and wait for load
  await page.goto('/dashboard');

  // Wait strategies (Playwright auto-waits for most actions)
  await page.waitForURL('**/dashboard');
  await page.waitForLoadState('networkidle');
  await page.waitForSelector('.content-loaded');
  await page.waitForResponse(resp =>
    resp.url().includes('/api/data') && resp.status() === 200
  );

  // Wait for a function to return truthy
  await page.waitForFunction(() =>
    document.querySelectorAll('.item').length > 5
  );
});
```

### Locators (Preferred Element Selection)

```typescript
test('locators', async ({ page }) => {
  // Recommended: role-based (accessible, resilient)
  await page.getByRole('button', { name: 'Submit' }).click();
  await page.getByRole('textbox', { name: 'Email' }).fill('user@example.com');
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await page.getByRole('heading', { name: 'Welcome' }).isVisible();
  await page.getByRole('checkbox', { name: 'Remember me' }).check();

  // Text-based
  await page.getByText('Sign in').click();
  await page.getByLabel('Password').fill('secret');
  await page.getByPlaceholder('Search...').fill('query');
  await page.getByAltText('Company logo').isVisible();
  await page.getByTitle('Close dialog').click();

  // Test ID (when role/text isn't sufficient)
  await page.getByTestId('nav-menu').click();

  // CSS/XPath (last resort)
  await page.locator('.card >> nth=0').click();
  await page.locator('xpath=//div[@class="special"]').click();

  // Filtering and chaining
  await page.getByRole('listitem')
    .filter({ hasText: 'Active' })
    .getByRole('button', { name: 'Edit' })
    .click();

  // nth element
  await page.getByRole('listitem').nth(2).click();

  // Has child locator
  await page.locator('article').filter({
    has: page.getByRole('heading', { name: 'Featured' })
  }).click();
});
```

### Assertions

```typescript
test('assertions', async ({ page }) => {
  // Visibility
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('alert')).toBeHidden();

  // Text content
  await expect(page.getByRole('heading')).toHaveText('Dashboard');
  await expect(page.getByRole('heading')).toContainText('Dash');

  // Attributes
  await expect(page.getByRole('link')).toHaveAttribute('href', '/home');
  await expect(page.getByRole('button')).toBeEnabled();
  await expect(page.getByRole('button')).toBeDisabled();

  // CSS
  await expect(page.locator('.alert')).toHaveClass(/alert-danger/);
  await expect(page.locator('.box')).toHaveCSS('color', 'rgb(255, 0, 0)');

  // Count
  await expect(page.getByRole('listitem')).toHaveCount(5);

  // Input values
  await expect(page.getByRole('textbox')).toHaveValue('hello');
  await expect(page.getByRole('textbox')).toBeEmpty();

  // Page
  await expect(page).toHaveURL(/dashboard/);
  await expect(page).toHaveTitle('My App');

  // Screenshot comparison (visual regression)
  await expect(page.locator('.chart')).toHaveScreenshot('chart-baseline.png', {
    maxDiffPixelRatio: 0.01,
  });

  // Soft assertions (don't stop test on failure)
  await expect.soft(page.getByTestId('status')).toHaveText('Active');
  await expect.soft(page.getByTestId('count')).toHaveText('42');
});
```

### Forms and Input

```typescript
test('forms', async ({ page }) => {
  // Text input
  await page.getByLabel('Name').fill('John Doe');
  await page.getByLabel('Name').clear();
  await page.getByLabel('Name').pressSequentially('John', { delay: 100 }); // simulates typing

  // Select/dropdown
  await page.getByLabel('Country').selectOption('us');
  await page.getByLabel('Country').selectOption({ label: 'United States' });

  // Checkbox and radio
  await page.getByLabel('I agree').check();
  await page.getByLabel('I agree').uncheck();
  await page.getByLabel('Option A').check(); // radio

  // File upload
  await page.getByLabel('Upload').setInputFiles('path/to/file.pdf');
  await page.getByLabel('Upload').setInputFiles(['file1.pdf', 'file2.pdf']);
  await page.getByLabel('Upload').setInputFiles([]); // clear

  // Drag and drop
  await page.locator('#source').dragTo(page.locator('#target'));

  // Submit
  await page.getByRole('button', { name: 'Submit' }).click();
});
```

### Network Interception

```typescript
test('network mocking', async ({ page }) => {
  // Mock an API endpoint
  await page.route('**/api/users', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
      ]),
    });
  });

  // Modify a response
  await page.route('**/api/config', async route => {
    const response = await route.fetch();
    const json = await response.json();
    json.featureFlag = true;
    await route.fulfill({ response, json });
  });

  // Block requests (e.g., third-party scripts)
  await page.route('**/*.{png,jpg,jpeg}', route => route.abort());
  await page.route('**/analytics/**', route => route.abort());

  // Wait for specific request
  const responsePromise = page.waitForResponse('**/api/submit');
  await page.getByRole('button', { name: 'Submit' }).click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);

  // Capture all requests
  const requests: string[] = [];
  page.on('request', req => requests.push(req.url()));
});
```

### Authentication and State

```typescript
// global-setup.ts — authenticate once, save state
import { chromium } from '@playwright/test';

async function globalSetup() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('http://localhost:3000/login');
  await page.getByLabel('Email').fill('admin@example.com');
  await page.getByLabel('Password').fill('password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/dashboard');
  await page.context().storageState({ path: '.auth/admin.json' });
  await browser.close();
}
export default globalSetup;

// Use in tests
test.use({ storageState: '.auth/admin.json' });

test('authenticated test', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page.getByText('Welcome, Admin')).toBeVisible();
});
```

### Page Object Model

```typescript
// fixtures/pages/dashboard.page.ts
import { type Page, type Locator, expect } from '@playwright/test';

export class DashboardPage {
  readonly page: Page;
  readonly heading: Locator;
  readonly taskList: Locator;
  readonly createButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.heading = page.getByRole('heading', { name: 'Dashboard' });
    this.taskList = page.getByRole('list', { name: 'Tasks' });
    this.createButton = page.getByRole('button', { name: 'Create Task' });
  }

  async goto() {
    await this.page.goto('/dashboard');
    await expect(this.heading).toBeVisible();
  }

  async createTask(name: string) {
    await this.createButton.click();
    await this.page.getByLabel('Task name').fill(name);
    await this.page.getByRole('button', { name: 'Save' }).click();
  }

  async taskCount() {
    return this.taskList.getByRole('listitem').count();
  }
}

// Usage in tests
import { DashboardPage } from './fixtures/pages/dashboard.page';

test('create task', async ({ page }) => {
  const dashboard = new DashboardPage(page);
  await dashboard.goto();
  const before = await dashboard.taskCount();
  await dashboard.createTask('New feature');
  await expect(dashboard.taskList.getByRole('listitem')).toHaveCount(before + 1);
});
```

### Custom Fixtures

```typescript
// fixtures/base.ts
import { test as base } from '@playwright/test';
import { DashboardPage } from './pages/dashboard.page';

type Fixtures = {
  dashboardPage: DashboardPage;
  apiContext: APIRequestContext;
};

export const test = base.extend<Fixtures>({
  dashboardPage: async ({ page }, use) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await use(dashboard);
  },
  apiContext: async ({ playwright }, use) => {
    const ctx = await playwright.request.newContext({
      baseURL: 'http://localhost:3000',
      extraHTTPHeaders: { Authorization: 'Bearer test-token' },
    });
    await use(ctx);
    await ctx.dispose();
  },
});

export { expect } from '@playwright/test';
```

### Visual Regression Testing

```typescript
test('visual regression', async ({ page }) => {
  await page.goto('/dashboard');

  // Full page screenshot comparison
  await expect(page).toHaveScreenshot('dashboard-full.png', {
    fullPage: true,
    maxDiffPixelRatio: 0.01,
  });

  // Component screenshot
  await expect(page.locator('.sidebar')).toHaveScreenshot('sidebar.png');

  // With mask (hide dynamic content)
  await expect(page).toHaveScreenshot('page-masked.png', {
    mask: [
      page.locator('.timestamp'),
      page.locator('.avatar'),
    ],
  });

  // Update baselines: npx playwright test --update-snapshots
});
```

### API Testing

```typescript
import { test, expect } from '@playwright/test';

test('API test', async ({ request }) => {
  // GET
  const response = await request.get('/api/tasks');
  expect(response.ok()).toBeTruthy();
  const tasks = await response.json();
  expect(tasks).toHaveLength(5);

  // POST
  const created = await request.post('/api/tasks', {
    data: { description: 'New task', priority: 'high' },
  });
  expect(created.status()).toBe(201);
  const task = await created.json();
  expect(task.description).toBe('New task');

  // DELETE
  const deleted = await request.delete(`/api/tasks/${task.id}`);
  expect(deleted.ok()).toBeTruthy();
});
```

### Parallel and Serial Execution

```typescript
// Tests in a file run in parallel by default (fullyParallel: true)

// Force serial execution for tests that share state
test.describe.serial('checkout flow', () => {
  test('add to cart', async ({ page }) => { /* ... */ });
  test('enter shipping', async ({ page }) => { /* ... */ });
  test('complete payment', async ({ page }) => { /* ... */ });
});

// Configure workers
// CLI: npx playwright test --workers=4
// Config: workers: 4
```

## Running Tests

```bash
# Run all tests
npx playwright test

# Run specific test file
npx playwright test e2e/tests/auth.spec.ts

# Run tests with specific title
npx playwright test -g "login"

# Run in specific browser
npx playwright test --project=chromium

# Run in headed mode (see browser)
npx playwright test --headed

# Run in debug mode (step through)
npx playwright test --debug

# Run with UI mode (interactive)
npx playwright test --ui

# Update visual snapshots
npx playwright test --update-snapshots

# Show HTML report
npx playwright show-report

# Generate tests via codegen
npx playwright codegen http://localhost:3000
```

## Debugging

```typescript
test('debug example', async ({ page }) => {
  // Pause execution and open inspector
  await page.pause();

  // Slow down actions
  // In config: use: { launchOptions: { slowMo: 500 } }

  // Trace viewer (when trace: 'on')
  // npx playwright show-trace trace.zip

  // Console log from browser
  page.on('console', msg => console.log(`BROWSER: ${msg.text()}`));

  // Page errors
  page.on('pageerror', err => console.error(`PAGE ERROR: ${err.message}`));

  // Screenshot on specific step
  await page.screenshot({ path: 'debug-step.png' });
});
```

## CI Integration

```yaml
# GitHub Actions example
name: E2E Tests
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci
      - run: npx playwright install --with-deps
      - run: npx playwright test
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: playwright-report
          path: playwright-report/
          retention-days: 30
```

## Playwright MCP Integration

When using Playwright via MCP tools (available in this environment):

- `browser_navigate` — Navigate to URL
- `browser_snapshot` — Get accessibility tree snapshot (preferred over screenshots for element identification)
- `browser_click` — Click element by accessibility reference
- `browser_fill_form` — Fill form fields
- `browser_take_screenshot` — Capture visual state
- `browser_evaluate` — Execute JavaScript in page context
- `browser_network_requests` — Monitor network activity
- `browser_console_messages` — Read console output
- `browser_wait_for` — Wait for conditions
- `browser_file_upload` — Upload files to inputs
- `browser_press_key` — Simulate keyboard input

**MCP workflow pattern:**
1. `browser_navigate` to the target URL
2. `browser_snapshot` to get the accessibility tree
3. Use accessibility refs from snapshot for `browser_click`, `browser_fill_form`
4. `browser_snapshot` again to verify state changes
5. `browser_take_screenshot` for visual verification when needed

## Best Practices

1. **Prefer role-based locators** (`getByRole`, `getByLabel`, `getByText`) over CSS selectors — they're more resilient and test accessibility
2. **Use `data-testid`** only when semantic locators aren't sufficient
3. **Don't use hard waits** (`page.waitForTimeout`) — use auto-waiting locators or explicit wait conditions
4. **Keep tests independent** — each test should set up its own state, not depend on other tests
5. **Use Page Object Model** for complex pages to reduce duplication
6. **Mock external services** — don't let flaky third-party APIs break your tests
7. **Run in CI with retries** — `retries: 2` catches flaky infrastructure issues
8. **Use trace on retry** — `trace: 'on-first-retry'` captures debugging info only when needed
9. **Parallelize** — Playwright runs files in parallel by default; keep tests isolated to benefit
10. **Visual regression sparingly** — only for critical UI components; too many screenshots slow CI and create noise
