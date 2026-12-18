import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exec } from '@actions/exec';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createTemporaryDirectory,
  getCacheFileName,
  getCompressionMethod,
  isExactKeyMatch,
  resolvePaths,
} from './cache-utils';
import { CompressionMethod } from '../constants';

vi.mock('@actions/exec', () => ({ exec: vi.fn() }));

let scratch: string;

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-utils-test-'));
});

afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
});

describe('getCacheFileName', () => {
  it.each([
    [CompressionMethod.Gzip, 'Library-Linux.tgz'],
    [CompressionMethod.Zstd, 'Library-Linux.tzst'],
    [CompressionMethod.ZstdWithoutLong, 'Library-Linux.tzst'],
  ])('names a %s archive %s', (method, expected) => {
    expect(getCacheFileName('Library-Linux', method)).toBe(expected);
  });
});

describe('isExactKeyMatch', () => {
  it.each([
    ['Library-Linux', 'Library-Linux', true],
    ['Library-Linux', 'library-linux', false],
    ['Library-Linux', 'Library-', false],
    ['Library-Linux', undefined, false],
  ])('compares %j with %j as %j', (key, restoredKey, expected) => {
    expect(isExactKeyMatch(key, restoredKey)).toBe(expected);
  });
});

// These run the real @actions/glob, which logs its search. That is where the ::debug:: lines in the test output
// come from. A runner hides them.
describe('resolvePaths', () => {
  beforeEach(() => {
    vi.stubEnv('GITHUB_WORKSPACE', scratch);
    fs.mkdirSync(path.join(scratch, 'Library'));
    fs.writeFileSync(path.join(scratch, 'Library', 'asset.bin'), '');
    fs.mkdirSync(path.join(scratch, 'out'));
    fs.writeFileSync(path.join(scratch, 'out', 'build.zip'), '');
    fs.writeFileSync(path.join(scratch, 'out', 'build.log'), '');
  });

  it('returns matches relative to the workspace, without descending into matched folders', async () => {
    const paths = await resolvePaths([path.join(scratch, 'Library'), path.join(scratch, 'out', '*.zip')]);

    expect(paths.toSorted()).toEqual(['Library', 'out/build.zip']);
  });

  it('returns "." when the workspace itself is matched', async () => {
    expect(await resolvePaths([scratch])).toEqual(['.']);
  });

  it('returns nothing when no path matches', async () => {
    expect(await resolvePaths([path.join(scratch, 'missing')])).toEqual([]);
  });
});

describe('createTemporaryDirectory', () => {
  it('creates a new folder under RUNNER_TEMP on every call', async () => {
    vi.stubEnv('RUNNER_TEMP', scratch);

    const first = await createTemporaryDirectory();
    const second = await createTemporaryDirectory();

    expect(path.dirname(first)).toBe(scratch);
    expect(fs.statSync(first).isDirectory()).toBe(true);
    expect(second).not.toBe(first);
  });
});

describe('getCompressionMethod', () => {
  it('uses zstd when it is installed', async () => {
    vi.mocked(exec).mockImplementation(async (_command, _arguments, options) => {
      options?.listeners?.stdout?.(Buffer.from('1.5.5\n'));

      return 0;
    });

    expect(await getCompressionMethod()).toBe(CompressionMethod.ZstdWithoutLong);
    expect(exec).toHaveBeenCalledWith('zstd', ['--quiet', '--version'], expect.anything());
  });

  it('falls back to gzip when zstd cannot be run', async () => {
    vi.mocked(exec).mockRejectedValue(new Error('Unable to locate executable file: zstd'));

    expect(await getCompressionMethod()).toBe(CompressionMethod.Gzip);
  });
});
