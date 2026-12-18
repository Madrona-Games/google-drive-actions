import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// These tests run the built bundle in dist/, which is the code consumers run. They check the last build,
// so run `npm run build` first after changing anything in src/.

/**
 * Runs one action from dist/ in its own process, the way a runner does, with only the given inputs set.
 */
function runAction(action: string, inputs: Record<string, string> = {}): { status: number | null; output: string } {
  // Only what a process needs to start, so that the action cannot write to this run's own outputs or state.
  // Windows also needs SystemRoot to start Node.
  const env: NodeJS.ProcessEnv = {};
  for (const name of ['PATH', 'SystemRoot', 'TEMP', 'TMP']) {
    if (process.env[name] !== undefined) {
      env[name] = process.env[name];
    }
  }

  for (const [name, value] of Object.entries(inputs)) {
    env[`INPUT_${name.toUpperCase()}`] = value;
  }

  const result = spawnSync(process.execPath, [path.resolve('dist', action, 'index.js')], { env, encoding: 'utf8' });

  return { status: result.status, output: result.stdout + result.stderr };
}

describe('an action run without its required inputs', () => {
  it.each(['upload', 'download', 'find', 'delete', 'create-folder', 'cache/clean'])('%s fails the step', (action) => {
    const { status, output } = runAction(action);

    expect(output).toContain('::error::Input required and not supplied: google-service-account-credentials-json');
    expect(status).toBe(1);
  });

  it.each(['cache/restore', 'cache/restore-only'])('%s fails the step', (action) => {
    const { status, output } = runAction(action);

    expect(output).toContain('::error::Input required and not supplied: key');
    expect(status).toBe(1);
  });

  it.each(['cache/save', 'cache/save-only'])(
    '%s only warns, because saving a cache must never fail a job',
    (action) => {
      const { status, output } = runAction(action);

      expect(output).toContain('[warning]Key is not specified.');
      expect(status).toBe(0);
    },
  );
});

describe('cache/restore-only with fail-on-cache-miss', () => {
  it('fails the step when no cache is restored', () => {
    const { status, output } = runAction('cache/restore-only', {
      key: 'no-such-cache',
      path: 'Library',
      'google-drive-folder-id': 'id-cache-folder',
      'fail-on-cache-miss': 'true',
    });

    expect(output).toContain('::error::Failed to restore cache entry. Exiting as fail-on-cache-miss is set.');
    expect(status).toBe(1);
  });
});
