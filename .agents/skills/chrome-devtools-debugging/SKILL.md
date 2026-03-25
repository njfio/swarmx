---
name: chrome-devtools-debugging
description: Use Chrome DevTools to debug web applications — inspect DOM, analyze network requests, profile performance, debug JavaScript, audit accessibility, and diagnose rendering issues. Triggers when debugging frontend issues, investigating performance problems, or analyzing network behavior in browser-based applications.
owner: "@frontend"
triggers: []
---

---
name: chrome-devtools-debugging
version: 2.0.0
description: Debug frontend rendering, network, and performance issues using Chrome DevTools
triggers:
  - "frontend debugging"
  - "browser devtools"
  - "inspect element"
  - "network debugging"
---
```

## When to Use

- Rendering/layout issues, visual regressions
- Slow page loads, excessive re-renders, memory leaks
- Network request failures, CORS issues
- JavaScript performance bottlenecks
- Accessibility, SEO audits via Lighthouse

## Prerequisites

- Chrome or Chromium-based browser
- Application accessible at a URL
- Playwright MCP or CDP connection for automated debugging

## Panel Reference

### Elements Panel

**Inspect & modify DOM/CSS:**
- Select element: `Ctrl+Shift+C` or inspect icon
- Edit HTML: Double-click text or right-click → "Edit as HTML"
- Edit CSS: Click property values in Styles pane
- Force state: Right-click → "Force state" (`:hover`, `:focus`, `:active`)
- Check computed styles: Computed tab shows final resolved values
- DOM breakpoints: Right-click → "Break on" → subtree/attribute changes, node removal

**CSS debugging workflow:**
1. Select problematic element
2. Styles pane shows applied rules (strikethrough = overridden)
3. Check specificity conflicts
4. Computed tab shows final value
5. Toggle properties to isolate issue

### Console Panel

**Key operations:**
- Filter by level: Click level icons (errors, warnings, info, verbose)
- `$0` = selected element, `$_` = last evaluated expression
- `$$('selector')` = `document.querySelectorAll`
- `console.table(array)`, `console.time('x')`/`timeEnd('x')`, `console.trace()`

**Debugging helpers:**
```javascript
getEventListeners($0)           // Event listeners on element
monitorEvents(window, 'fetch') // Monitor XHR/fetch
$r                              // React component state
performance.mark('start')       // Performance marks
performance.measure('op', 'start', 'end')
```

### Network Panel

**Key operations:**
- Filter: type buttons (XHR, JS, CSS...) or text (URL, status, method)
- Replay: Right-click → "Replay XHR"
- Copy as cURL: Right-click → "Copy" → "Copy as cURL"
- Throttling: Dropdown to simulate slow connections
- Preserve log: Keep requests across navigations
- Disable cache: Only while DevTools is open

**API debugging workflow:**
1. Open Network panel before reproducing
2. Filter to XHR/Fetch
3. Click failing request → check Headers, Payload, Response, Timing tabs
4. Console shows CORS errors (cancelled requests)

**Waterfall breakdown:** Stalled (queued), DNS, Connection (TCP+TLS), TTFB (server time), Download

### Sources Panel

**Breakpoints:**
- Set: Click line number
- Conditional: Right-click → "Add conditional breakpoint"
- Logpoint: Right-click → "Add logpoint" (logs without pausing)
- XHR/fetch: Sidebar → "XHR/fetch Breakpoints"
- Events: "Event Listener Breakpoints"
- Exceptions: Pause-on-exceptions icon

**Controls:** F8 (resume), F10 (step over), F11 (step into), Shift+F11 (step out)

**Source maps:** Enable in Settings → Preferences; set breakpoints in original source files; use "Blackbox script" to skip libraries

### Performance Panel

**Workflow:** Record (`Ctrl+E`) → perform action → Stop → analyze flame chart

**Sections:** Summary (pie chart), Main (flame chart), Network, Frames (FPS drops <60fps), Timings

**What to look for:**
- Long tasks (>50ms) — block main thread
- Forced reflow: "Recalculate Style" → "Layout" (read-then-write pattern)
- GC pauses causing frame drops

**Best practices to verify:**
- `requestAnimationFrame` for visual updates
- Batch DOM reads, then writes (avoid layout thrashing)
- Use `transform`/`opacity` for animations
- Debounce scroll/resize handlers

### Memory Panel

**Heap snapshot workflow:**
1. Snapshot at baseline
2. Perform suspected leaking action
3. Return to baseline, snapshot again
4. Comparison view: positive "# Delta" = retained/leaked
5. Check "Retainers" panel

**Allocation timeline:** Blue bars = allocated and alive, gray = collected

**Common leaks:** Detached DOM nodes, uncleaned event listeners, closures capturing large objects, uncleared intervals/timers

### Lighthouse Panel

Audit performance, accessibility, best practices, SEO, PWA. Key metrics: FCP, LCP, TBT, CLS, Speed Index.

## Keyboard Shortcuts

| Action | Shortcut |
|--------|----------|
| Open DevTools | `F12` or `Ctrl+Shift+I` |
| Console | `Ctrl+Shift+J` |
| Elements | `Ctrl+Shift+C` |
| Command Menu | `Ctrl+Shift+P` |
| Search files | `Ctrl+P` |
| Search in source | `Ctrl+F` |
| Search across sources | `Ctrl+Shift+F` |
| Device toolbar | `Ctrl+Shift+M` |
| Pause/Resume | `F8` |
| Step over/into/out | F10/F11/Shift+F11 |

## Playwright Integration

```typescript
// CDP session for DevTools Protocol access
const client = await page.context().newCDPSession(page);
await client.send('Performance.enable');
const metrics = await client.send('Performance.getMetrics');

// Network interception
await page.route('**/api/slow-endpoint', route => route.abort());

// Console monitoring
page.on('console', msg => console.log(`[${msg.type()}] ${msg.text()}`));

// Coverage
await page.coverage.startJSCoverage();
const coverage = await page.coverage.stopJSCoverage();