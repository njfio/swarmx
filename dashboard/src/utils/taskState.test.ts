import { describe, expect, it } from 'vitest';
import { parseTaskState } from './taskState';

describe('parseTaskState', () => {
  it('parses plain string states', () => {
    expect(parseTaskState('arbiter_hold')).toEqual({
      raw: 'arbiter_hold',
      normalized: 'arbiter_hold',
    });
  });

  it('parses legacy status objects', () => {
    expect(parseTaskState('{"status":"ArbiterHold"}')).toEqual({
      raw: 'ArbiterHold',
      normalized: 'arbiterhold',
    });
  });

  it('extracts embedded reason from keyed state objects', () => {
    expect(parseTaskState('{"blocked":{"reason":"waiting on dependency"}}')).toEqual({
      raw: 'blocked',
      normalized: 'blocked',
      embeddedReason: 'waiting on dependency',
    });
  });
});
