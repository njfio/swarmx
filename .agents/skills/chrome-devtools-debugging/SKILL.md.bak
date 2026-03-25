---
name: chrome-devtools-debugging
description: Use Chrome DevTools to debug web applications — inspect DOM, analyze network requests, profile performance, debug JavaScript, audit accessibility, and diagnose rendering issues. Triggers when debugging frontend issues, investigating performance problems, or analyzing network behavior in browser-based applications.
owner: "@frontend"
triggers: []
---

# Chrome DevTools Debugging

## When to Use

- Debugging frontend rendering issues, layout problems, or visual regressions
- Investigating slow page loads, excessive re-renders, or memory leaks
- Analyzing network requests, API call failures, or CORS issues
- Profiling JavaScript execution, identifying bottlenecks
- Auditing accessibility, SEO, or best practices via Lighthouse
- Inspecting and modifying DOM/CSS in real time

## Prerequisites

- Chrome or Chromium-based browser available
- Application running and accessible at a URL
- For automated debugging, Playwright MCP or CDP connection available

## Panel Reference

### Elements Panel
Inspect and modify DOM structure and CSS in real time.

**Key operations:**
- Select element: Click the inspect icon (top-left) or `Ctrl+Shift+C`
- Edit HTML: Double-click element text or right-click → "Edit as HTML"
- Edit CSS: Click on property values in the Styles pane
- Force element state: Right-click element → "Force state" (`:hover`, `:focus`, `:active`)
- Check computed styles: Switch to "Computed" tab to see final resolved values
- Box model: Visualize margin/border/padding/content in the box model diagram
- DOM breakpoints: Right-click → "Break on" → subtree modifications, attribute modifications, node removal

**CSS debugging workflow:**
1. Select the problematic element
2. Check Styles pane for applied rules (strikethrough = overridden)
3. Look for specificity conflicts in the cascade
4. Use Computed tab to see the final resolved value
5. Toggle properties on/off with checkboxes to isolate the issue

### Console Panel
Execute JavaScript, view logs, errors, and warnings.

**Key operations:**
- Filter by level: Click the level icons (errors, warnings, info, verbose)
- Filter by text: Use the filter input box
- `$0` references the currently selected element in Elements panel
- `$_` references the last evaluated expression
- `$$('selector')` is shorthand for `document.querySelectorAll`
- `copy(obj)` copies an object to clipboard as JSON
- `monitor(fn)` logs every call to a function with arguments
- `monitorEvents(el, 'click')` logs events on an element
- `console.table(array)` displays data in table format
- `console.time('label')` / `console.timeEnd('label')` for timing
- `console.trace()` prints stack trace at current point

**Useful console commands for debugging:**
```javascript
// Find all event listeners on an element
getEventListeners($0)

// Monitor all XHR/fetch requests
monitorEvents(window, 'fetch')

// Check React component state (React DevTools)
$r  // selected React component

// Performance mark
performance.mark('start')
// ... do work ...
performance.mark('end')
performance.measure('operation', 'start', 'end')
```

### Network Panel
Monitor HTTP requests, responses, timing, and payload data.

**Key operations:**
- Filter by type: XHR, JS, CSS, Img, Media, Font, Doc, WS, Wasm, Manifest, Other
- Filter by text: URL, domain, status code, method
- Block request: Right-click → "Block request URL" or "Block request domain"
- Replay request: Right-click → "Replay XHR"
- Copy as cURL: Right-click → "Copy" → "Copy as cURL"
- Throttling: Use "No throttling" dropdown to simulate slow connections
- Preserve log: Check "Preserve log" to keep requests across navigations
- Disable cache: Check "Disable cache" (only while DevTools is open)

**Debugging workflow for API issues:**
1. Open Network panel before reproducing the issue
2. Filter to XHR/Fetch to see API calls
3. Click the failing request
4. Check Headers tab: verify URL, method, request headers, query params
5. Check Payload tab: verify request body
6. Check Response tab: read error response body
7. Check Timing tab: identify if slow DNS, TTFB, or content download
8. Look for CORS errors in Console (network requests may show as cancelled)

**Waterfall analysis:**
- Stalled/Blocking: Request queued (max 6 connections per domain in HTTP/1.1)
- DNS Lookup: Domain resolution (cache miss)
- Initial connection: TCP + TLS handshake
- TTFB (Time to First Byte): Server processing time
- Content Download: Response transfer time

### Sources Panel
Debug JavaScript with breakpoints, step through code, inspect variables.

**Key operations:**
- Set breakpoint: Click line number in source file
- Conditional breakpoint: Right-click line → "Add conditional breakpoint"
- Logpoint: Right-click line → "Add logpoint" (logs without pausing)
- XHR/fetch breakpoints: In the right sidebar, add URL pattern under "XHR/fetch Breakpoints"
- Event listener breakpoints: Expand "Event Listener Breakpoints" in sidebar
- Exception breakpoints: Click the pause-on-exceptions icon (top right of Sources)
- Step controls: F8 (resume), F10 (step over), F11 (step into), Shift+F11 (step out)
- Watch expressions: Add expressions to monitor in the Watch section
- Call stack: View and navigate the call stack when paused
- Scope: Inspect local, closure, and global variables when paused

**Source map debugging:**
- Ensure source maps are enabled in Settings → Preferences
- Authored code appears under `webpack://` or framework-specific paths
- Set breakpoints in original source files, not compiled output
- "Blackbox script" to skip library code during stepping (right-click in call stack)

### Performance Panel
Profile runtime performance, identify jank and bottlenecks.

**Key operations:**
1. Click Record (or `Ctrl+E`)
2. Perform the action you want to profile
3. Click Stop
4. Analyze the flame chart

**Key sections:**
- **Summary**: Pie chart of time spent (Scripting, Rendering, Painting, Idle)
- **Main**: Flame chart of main thread activity (inverted: top = root, bottom = leaf)
- **Network**: Request timeline correlated with main thread
- **Frames**: FPS chart — drops below 60fps indicate jank
- **Timings**: User Timing API marks and measures

**What to look for:**
- Long tasks (>50ms) in the Main section — these block the main thread
- Forced reflow: "Recalculate Style" followed immediately by "Layout" (read-then-write pattern)
- Excessive paint: Large purple "Paint" blocks, especially during scroll
- JavaScript bottlenecks: Wide yellow blocks in the flame chart
- GC pauses: "Minor GC" / "Major GC" blocks causing frame drops

**Performance best practices to verify:**
```
- requestAnimationFrame for visual updates (not setTimeout)
- Avoid layout thrashing (batch DOM reads, then writes)
- Use transform/opacity for animations (compositor-only properties)
- Debounce scroll/resize handlers
- Virtualize long lists
```

### Application Panel
Inspect storage, service workers, cache, and manifest.

**Key areas:**
- **Local Storage / Session Storage**: View, edit, delete key-value pairs
- **IndexedDB**: Browse object stores, inspect records
- **Cookies**: View, edit, filter by domain
- **Cache Storage**: Inspect service worker caches
- **Service Workers**: View registration, update, unregister
- **Manifest**: Validate PWA manifest

### Memory Panel
Diagnose memory leaks and excessive memory usage.

**Heap snapshot workflow:**
1. Take snapshot at baseline state
2. Perform the suspected leaking action
3. Undo/navigate back to baseline
4. Take another snapshot
5. Switch to "Comparison" view between snapshots
6. Look for objects with positive "# Delta" — these are retained (leaked)
7. Check "Retainers" panel to see what's holding references

**Allocation timeline:**
1. Click "Allocation instrumentation on timeline"
2. Perform actions
3. Blue bars = allocated and still alive, gray = collected
4. Select a time range to see what objects were allocated

**Common leak patterns:**
- Detached DOM nodes (removed from tree but referenced in JS)
- Event listeners not removed on component unmount
- Closures capturing large objects
- Intervals/timers not cleared
- Global variable accumulation

### Lighthouse Panel
Automated auditing for performance, accessibility, best practices, SEO, PWA.

**Usage:**
1. Select categories to audit
2. Choose device (Mobile/Desktop)
3. Click "Analyze page load"
4. Review scores and specific recommendations

**Key metrics:**
- FCP (First Contentful Paint): Time until first content renders
- LCP (Largest Contentful Paint): Time until largest element renders
- TBT (Total Blocking Time): Sum of long task time beyond 50ms
- CLS (Cumulative Layout Shift): Visual stability score
- SI (Speed Index): How quickly content is visually populated

## Keyboard Shortcuts

| Action | Shortcut |
|--------|----------|
| Open DevTools | `F12` or `Ctrl+Shift+I` |
| Open Console | `Ctrl+Shift+J` |
| Open Elements | `Ctrl+Shift+C` |
| Command Menu | `Ctrl+Shift+P` |
| Search all files | `Ctrl+P` |
| Search in source | `Ctrl+F` |
| Search across sources | `Ctrl+Shift+F` |
| Toggle device toolbar | `Ctrl+Shift+M` |
| Pause/Resume script | `F8` |
| Step over | `F10` |
| Step into | `F11` |
| Step out | `Shift+F11` |

## Integration with Playwright

When using DevTools concepts programmatically via Playwright:

```typescript
// Enable CDP session for DevTools Protocol access
const client = await page.context().newCDPSession(page);

// Performance metrics
await client.send('Performance.enable');
const metrics = await client.send('Performance.getMetrics');

// Network interception (equivalent to Network panel blocking)
await page.route('**/api/slow-endpoint', route => route.abort());

// Console monitoring
page.on('console', msg => console.log(`[${msg.type()}] ${msg.text()}`));

// Coverage (equivalent to Coverage panel)
await page.coverage.startJSCoverage();
// ... perform actions ...
const coverage = await page.coverage.stopJSCoverage();

// Accessibility snapshot (equivalent to Accessibility panel)
const snapshot = await page.accessibility.snapshot();
```

## Troubleshooting Checklist

When a frontend issue is reported:

1. **Reproduce**: Load the page, open DevTools, reproduce the issue
2. **Console**: Check for errors/warnings — often the root cause is logged
3. **Network**: Verify all API calls succeed (no red/cancelled requests)
4. **Elements**: Inspect the affected element — check styles, layout, visibility
5. **Sources**: Set breakpoints in relevant handlers if behavior is wrong
6. **Performance**: Profile if the issue is about speed/jank
7. **Memory**: Snapshot if the issue is about increasing resource usage
8. **Lighthouse**: Run audit if the issue is about overall page quality
