---
name: chrome-devtools-debugging
description: Use Chrome DevTools Protocol through Playwright to capture richer browser diagnostics such as console errors, failed requests, coverage, and performance metrics when normal logs are insufficient.
owner: any
trigger: null
version: 2
---

# Chrome DevTools Debugging

Use this when browser issues need deeper diagnostics than standard Playwright assertions or console output.

## Good Uses

- runtime exceptions that are hard to reproduce from server logs
- failed network requests or suspicious slow responses
- memory or performance regressions
- JS coverage or dead-code investigation
- canvas, WebGL, or rendering issues in Chromium

## Core Patterns

### Console and page errors
```javascript
const client = await page.context().newCDPSession(page);

page.on('console', msg => {
  console.log(`[${msg.type()}] ${msg.text()}`);
});

page.on('pageerror', error => {
  console.log('[PAGE ERROR]', error.message);
  console.log(error.stack);
});
```

### Failed requests
```javascript
page.on('requestfailed', request => {
  console.log('[NETWORK FAIL]', request.url(), request.failure()?.errorText);
});
```

### Performance metrics
```javascript
await client.send('Performance.enable');
const { metrics } = await client.send('Performance.getMetrics');
```

### JS coverage
```javascript
await page.coverage.startJSCoverage();
// ... interact with the page ...
const coverage = await page.coverage.stopJSCoverage();
```

Start with the smallest useful capture and add more only when needed.
