---
name: test-failure-analysis
description: Analyze test failures to identify root cause, distinguish between test bugs and implementation bugs. Triggers when test commands exit non-zero.
owner: any
trigger: test_failure
version: 1
---

# Test Failure Analysis

When tests fail, analyze the output to determine root cause before attempting fixes.

## Workflow

1. Read the full test output to identify which tests failed
2. For each failing test, determine:
   - Is the test correct and the implementation wrong?
   - Is the test wrong (outdated assertion, wrong expectation)?
   - Is it a flaky test (timing, external dependency)?
3. Prioritize implementation fixes over test changes
4. Report findings with specific file:line references
