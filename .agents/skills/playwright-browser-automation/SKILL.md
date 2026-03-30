---
name: playwright-browser-automation
description: Use Playwright for browser automation, end-to-end testing, visual regression testing, and web scraping. Covers page navigation, element interaction, network interception, screenshot comparison, and multi-browser testing. Triggers when writing E2E tests, automating browser workflows, or validating UI behavior programmatically.
owner: tester
trigger: null
version: 1
---

npm init playwright@latest
npx playwright install
```

## Configuration (`playwright.config.ts`)
```typescript
export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 5'] } },
  ],
});
```

## Locators (Priority Order)
1. **Role-based** — `getByRole`, `getByLabel`, `getByText`, `getByTitle`, `getByAltText` (most resilient, tests accessibility)
2. **Test ID** — `getByTestId` (when semantic locators insufficient)
3. **CSS/XPath** — last resort

```typescript
// Filtering and chaining
page.getByRole('listitem').filter({ hasText: 'Active' }).getByRole('button').click();
page.locator('article').filter({ has: page.getByRole('heading', { name: 'Featured' }) });
```

## Navigation & Waiting
```typescript
await page.goto('/');
await page.waitForURL('**/dashboard');
await page.waitForLoadState('networkidle');
await page.waitForResponse('**/api/data');
await page.waitForSelector('.content-loaded');
```

## Assertions
```typescript
expect(locator).toBeVisible() / .toBeHidden()
expect(locator).toHaveText('exact') / .toContainText('partial')
expect(locator).toHaveAttribute('href', '/home')
expect(locator).toBeEnabled() / .toBeDisabled()
expect(locator).toHaveCount(5)
expect(page).toHaveURL(/dashboard/) / .toHaveTitle('Title')
expect(page).toHaveScreenshot('name.png', { maxDiffPixelRatio: 0.01 })
expect.soft(locator).toHaveText('value') // doesn't stop test
```

## Forms & Input
```typescript
page.getByLabel('Name').fill('value');
page.getByLabel('Name').pressSequentially('text', { delay: 100 });
page.getByLabel('Country').selectOption('us');
page.getByLabel('Checkbox').check();
page.getByLabel('Upload').setInputFiles('path/file.pdf');
page.locator('#source').dragTo(page.locator('#target'));
page.getByRole('button', { name: 'Submit' }).click();
```

## Network Interception
```typescript
// Mock response
await page.route('**/api/users', async route => {
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 1 }]) });
});
// Modify response
await page.route('**/api/config', async route => {
  const json = await (await route.fetch()).json();
  json.featureFlag = true;
  await route.fulfill({ response: await route.fetch(), json });
});
// Block requests
await page.route('**/*.{png,jpg}', route => route.abort());
// Wait for request
const resp = await page.waitForResponse('**/api/submit');
```

## Authentication
```typescript
// global-setup.ts — authenticate once
async function globalSetup() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@example.com');
  await page.getByLabel('Password').fill('password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.context().storageState({ path: '.auth/admin.json' });
  await browser.close();
}
// In tests
test.use({ storageState: '.auth/admin.json' });
```

## Page Object Model
```typescript
export class DashboardPage {
  constructor(private page: Page) {}
  readonly heading = this.page.getByRole('heading', { name: 'Dashboard' });
  readonly createBtn = this.page.getByRole('button', { name: 'Create' });

  async goto() { await this.page.goto('/dashboard'); await expect(this.heading).toBeVisible(); }
  async createTask(name: string) {
    await this.createBtn.click();
    await this.page.getByLabel('Task name').fill(name);
    await this.page.getByRole('button', { name: 'Save' }).click();
  }
}
```

## API Testing
```typescript
const resp = await request.get('/api/tasks');
expect(resp.ok()).toBeTruthy();
const created = await request.post('/api/tasks', { data: { description: 'New' } });
expect(created.status()).toBe(201);
```

## Running Tests
```bash
npx playwright test                        # all tests
npx playwright test --project=chromium      # specific browser
npx playwright test --headed               # see browser
npx playwright test --ui                    # interactive mode
npx playwright test --debug                 # step through
npx playwright test --update-snapshots      # update baselines
npx playwright show-report                  # view HTML report
