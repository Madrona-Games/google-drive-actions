import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as core from '@actions/core';
import { saveImpl } from './save-impl';
import { saveCache } from './internal/cache';
import type { IStateProvider } from './state-provider';
import { setInputs } from '../test-support/inputs';

vi.mock('./internal/cache', () => ({ saveCache: vi.fn() }));

const stateProvider = {
  setState: vi.fn<IStateProvider['setState']>(),
  getState: vi.fn<IStateProvider['getState']>(),
  getCacheState: vi.fn<IStateProvider['getCacheState']>(),
};

beforeEach(() => {
  stateProvider.getState.mockReturnValue('');
  vi.mocked(saveCache).mockResolvedValue(0);
  setInputs({ key: 'Library-Linux-abc', path: 'Library\nLogs', 'google-drive-folder-id': 'id-cache-folder' });
});

describe('saveImpl', () => {
  it('saves the listed paths under the key and reports it', async () => {
    await saveImpl(stateProvider);

    expect(saveCache).toHaveBeenCalledExactlyOnceWith('id-cache-folder', ['Library', 'Logs'], 'Library-Linux-abc');
    expect(core.info).toHaveBeenCalledWith('Cache saved with key: Library-Linux-abc');
  });

  it('uses the key the restore step stored, in preference to the key input', async () => {
    stateProvider.getState.mockReturnValue('Library-Linux-from-restore');

    await saveImpl(stateProvider);

    expect(saveCache).toHaveBeenCalledExactlyOnceWith(
      'id-cache-folder',
      ['Library', 'Logs'],
      'Library-Linux-from-restore',
    );
  });

  it('does not save again when the restore step restored exactly this key', async () => {
    stateProvider.getCacheState.mockReturnValue('Library-Linux-abc');

    await saveImpl(stateProvider);

    expect(saveCache).not.toHaveBeenCalled();
  });

  it('saves when the restore step restored an older cache through a restore key', async () => {
    stateProvider.getCacheState.mockReturnValue('Library-Linux-old');

    await saveImpl(stateProvider);

    expect(saveCache).toHaveBeenCalledOnce();
  });

  it('saves when the restored key differs from this key only in letter case', async () => {
    stateProvider.getCacheState.mockReturnValue('library-linux-abc');

    await saveImpl(stateProvider);

    expect(saveCache).toHaveBeenCalledOnce();
  });

  it('warns and saves nothing when there is no key', async () => {
    setInputs({ key: '' });

    await saveImpl(stateProvider);

    expect(saveCache).not.toHaveBeenCalled();
    expect(core.info).toHaveBeenCalledWith('[warning]Key is not specified.');
  });

  it('turns a save error into a warning, because saving a cache must never fail a job', async () => {
    vi.mocked(saveCache).mockRejectedValue(new Error('Key Validation Error: Library,Linux cannot contain commas.'));

    expect(await saveImpl(stateProvider)).toBe(-1);
    expect(core.info).toHaveBeenCalledWith('[warning]Key Validation Error: Library,Linux cannot contain commas.');
    expect(core.setFailed).not.toHaveBeenCalled();
  });
});
