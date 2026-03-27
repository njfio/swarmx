---
name: chrome-devtools-debugging
description: Use Chrome DevTools Protocol (CDP) via Playwright to capture console logs, network errors, performance metrics, and runtime exceptions. Triggers on web project Gate 3 failures.
owner: any
trigger: code_changed
---

# Chrome DevTools Debugging via CDP

Use Playwright's CDP session to get deep browser diagnostics beyond basic page errors.

## Console & Error Capture
```javascript
const client = await page.context().newCDPSession(page);

// Capture ALL console output including stack traces
page.on('console', msg => {
    const type = msg.type();
    const text = msg.text();
    const location = msg.location();
    console.log(`[${type}] ${text} (${location.url}:${location.lineNumber})`);
});

// Capture uncaught exceptions with full stack
page.on('pageerror', error => {
    console.log('[PAGE ERROR]', error.message);
    console.log(error.stack);
});
```

## Network Inspection
```javascript
// Monitor failed network requests
page.on('requestfailed', request => {
    console.log('[NETWORK FAIL]', request.url(), request.failure().errorText);
});

// Monitor slow responses
page.on('response', response => {
    const timing = response.timing();
    if (timing && timing.responseEnd > 2000) {
        console.log('[SLOW]', response.url(), timing.responseEnd + 'ms');
    }
});
```

## Performance Metrics
```javascript
const client = await page.context().newCDPSession(page);
await client.send('Performance.enable');
const { metrics } = await client.send('Performance.getMetrics');
const jsHeap = metrics.find(m => m.name === 'JSHeapUsedSize');
console.log('JS Heap:', (jsHeap.value / 1024 / 1024).toFixed(1) + 'MB');
```

## JS Coverage
```javascript
await page.coverage.startJSCoverage();
// ... interact with page ...
const coverage = await page.coverage.stopJSCoverage();
const unused = coverage.filter(entry => {
    const total = entry.text.length;
    const used = entry.ranges.reduce((sum, r) => sum + r.end - r.start, 0);
    return used / total < 0.5; // Less than 50% used
});
unused.forEach(f => console.log('[UNUSED JS]', f.url));
```

## When to Use
- WebGL/Canvas errors (CONTEXT_LOST, Framebuffer errors)
- Asset loading failures (404, CORS)
- Runtime exceptions that don't surface in basic console.error
- Performance profiling (slow renders, memory leaks)
- Dead code detection
