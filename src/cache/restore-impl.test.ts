import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as core from '@actions/core';
import { restoreImpl } from './restore-impl';
import { restoreCache } from './internal/cache';
import { State } from './constants';
import type { IStateProvider } from './state-provider';
import { setInputs } from '../test-support/inputs';

vi.mock('./internal/cache', () => ({ restoreCache: vi.fn() }));

const stateProvider = {
  setState: vi.fn<IStateProvider['setState']>(),
  getState: vi.fn<IStateProvider['getState']>(),
  getCacheState: vi.fn<IStateProvider['getCacheState']>(),
};

beforeEach(() => {
  setInputs({ key: 'Library-Linux-abc', path: 'Library', 'google-drive-folder-id': 'id-cache-folder' });
});

describe('restoreImpl', () => {
  it('passes the key, the restore keys in order and the folder to the cache', async () => {
    setInputs({ 'restore-keys': 'Library-Linux-\nLibrary-' });

    await restoreImpl(stateProvider);

    expect(restoreCache).toHaveBeenCalledExactlyOnceWith('id-cache-folder', 'Library-Linux-abc', false, [
      'Library-Linux-',
      'Library-',
    ]);
    expect(stateProvider.setState).toHaveBeenCalledWith(State.CachePrimaryKey, 'Library-Linux-abc');
  });

  it('sets cache-hit to true when the restored cache has exactly the requested key', async () => {
    vi.mocked(restoreCache).mockResolvedValue('Library-Linux-abc');

    expect(await restoreImpl(stateProvider)).toBe('Library-Linux-abc');
    expect(core.setOutput).toHaveBeenCalledWith('cache-hit', 'true');
    expect(stateProvider.setState).toHaveBeenCalledWith(State.CacheMatchedKey, 'Library-Linux-abc');
  });

  it('sets cache-hit to false when an older cache was restored through a restore key', async () => {
    vi.mocked(restoreCache).mockResolvedValue('Library-Linux-old');

    expect(await restoreImpl(stateProvider)).toBe('Library-Linux-old');
    expect(core.setOutput).toHaveBeenCalledWith('cache-hit', 'false');
    expect(stateProvider.setState).toHaveBeenCalledWith(State.CacheMatchedKey, 'Library-Linux-old');
  });

  it('sets cache-hit to false when the restored key differs from the requested key only in letter case', async () => {
    vi.mocked(restoreCache).mockResolvedValue('library-linux-abc');

    await restoreImpl(stateProvider);

    expect(core.setOutput).toHaveBeenCalledWith('cache-hit', 'false');
  });

  it('passes on a cache miss, leaving cache-hit unset', async () => {
    expect(await restoreImpl(stateProvider)).toBeUndefined();
    expect(core.setOutput).not.toHaveBeenCalled();
    expect(core.setFailed).not.toHaveBeenCalled();
    expect(stateProvider.setState).not.toHaveBeenCalledWith(State.CacheMatchedKey, expect.anything());
  });

  it('fails the step on a cache miss when fail-on-cache-miss is set', async () => {
    setInputs({ 'fail-on-cache-miss': 'true' });

    await restoreImpl(stateProvider);

    expect(core.setFailed).toHaveBeenCalledExactlyOnceWith(
      'Failed to restore cache entry. Exiting as fail-on-cache-miss is set. Input key: Library-Linux-abc',
    );
  });

  it('asks the cache for a lookup only when lookup-only is set', async () => {
    setInputs({ 'lookup-only': 'true' });

    await restoreImpl(stateProvider);

    expect(restoreCache).toHaveBeenCalledExactlyOnceWith('id-cache-folder', 'Library-Linux-abc', true, []);
  });
});
