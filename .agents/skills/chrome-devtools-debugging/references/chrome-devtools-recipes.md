# Chrome DevTools Recipes

## Console and Page Errors

```javascript
const client = await page.context().newCDPSession(page);

page.on("console", (msg) => {
  console.log(`[${msg.type()}] ${msg.text()}`);
});

page.on("pageerror", (error) => {
  console.log("[PAGE ERROR]", error.message);
  console.log(error.stack);
});
```

## Failed Requests

```javascript
page.on("requestfailed", (request) => {
  console.log("[NETWORK FAIL]", request.url(), request.failure()?.errorText);
});
```

## Performance Metrics

```javascript
await client.send("Performance.enable");
const { metrics } = await client.send("Performance.getMetrics");
```

## JS Coverage

```javascript
await page.coverage.startJSCoverage();
// ... interact with the page ...
const coverage = await page.coverage.stopJSCoverage();
```
