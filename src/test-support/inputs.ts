import { vi } from 'vitest';

/**
 * Sets action inputs the way the runner does: as INPUT_* environment variables.
 * They are removed again after each test.
 */
export function setInputs(inputs: Record<string, string>): void {
  for (const [name, value] of Object.entries(inputs)) {
    vi.stubEnv(`INPUT_${name.replaceAll(' ', '_').toUpperCase()}`, value);
  }
}
