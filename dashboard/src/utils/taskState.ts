export interface ParsedTaskState {
  raw: string;
  normalized: string;
  embeddedReason?: string;
}

export function parseTaskState(state: string): ParsedTaskState {
  try {
    const parsed = JSON.parse(state);

    if (typeof parsed === 'string') {
      return {
        raw: parsed,
        normalized: parsed.toLowerCase(),
      };
    }

    if (typeof parsed === 'object' && parsed !== null) {
      if ('status' in parsed && typeof parsed.status === 'string') {
        return {
          raw: parsed.status,
          normalized: parsed.status.toLowerCase(),
        };
      }

      const [firstKey] = Object.keys(parsed);
      if (firstKey) {
        const maybeReason =
          typeof parsed[firstKey as keyof typeof parsed] === 'object' &&
          parsed[firstKey as keyof typeof parsed] !== null &&
          'reason' in (parsed[firstKey as keyof typeof parsed] as Record<string, unknown>) &&
          typeof (parsed[firstKey as keyof typeof parsed] as Record<string, unknown>).reason === 'string'
            ? ((parsed[firstKey as keyof typeof parsed] as Record<string, unknown>).reason as string)
            : undefined;

        return {
          raw: firstKey,
          normalized: firstKey.toLowerCase(),
          embeddedReason: maybeReason,
        };
      }
    }
  } catch {
    // already a plain state label
  }

  return {
    raw: state,
    normalized: state.toLowerCase(),
  };
}
