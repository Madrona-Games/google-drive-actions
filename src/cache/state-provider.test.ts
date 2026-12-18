import { describe, expect, it, vi } from 'vitest';
import * as core from '@actions/core';
import { NullStateProvider, StateProvider } from './state-provider';
import { State } from './constants';

describe('NullStateProvider, used by the standalone restore and save actions', () => {
  it('publishes the keys as step outputs', () => {
    const provider = new NullStateProvider();

    provider.setState(State.CachePrimaryKey, 'Library-Linux-abc');
    provider.setState(State.CacheMatchedKey, 'Library-Linux-');

    expect(core.setOutput).toHaveBeenCalledWith('cache-primary-key', 'Library-Linux-abc');
    expect(core.setOutput).toHaveBeenCalledWith('cache-matched-key', 'Library-Linux-');
    expect(core.saveState).not.toHaveBeenCalled();
  });

  it('never reports a restored key, so a save always goes ahead', () => {
    vi.mocked(core.getState).mockReturnValue('Library-Linux-abc');

    expect(new NullStateProvider().getCacheState()).toBeUndefined();
  });
});

describe('StateProvider, used by the combined cache action', () => {
  it('saves the keys as state for the post-job step', () => {
    new StateProvider().setState(State.CachePrimaryKey, 'Library-Linux-abc');

    expect(core.saveState).toHaveBeenCalledWith('CACHE_KEY', 'Library-Linux-abc');
    expect(core.setOutput).not.toHaveBeenCalled();
  });

  it('reports the key that the restore step matched', () => {
    vi.mocked(core.getState).mockReturnValue('Library-Linux-');

    expect(new StateProvider().getCacheState()).toBe('Library-Linux-');
    expect(core.getState).toHaveBeenCalledWith('CACHE_RESULT');
  });

  it('reports nothing when the restore step found no cache', () => {
    expect(new StateProvider().getCacheState()).toBeUndefined();
  });
});
