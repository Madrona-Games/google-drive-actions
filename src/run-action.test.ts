import { describe, expect, it, vi } from 'vitest';
import * as core from '@actions/core';
import { runAction } from './run-action';
import { downloadImpl } from './download/download-impl';
import { uploadImpl } from './upload/upload-impl';
import { findImpl } from './find/find-impl';
import { deleteImpl } from './delete/delete-impl';
import { createFolderImpl } from './create-folder/create-folder-impl';
import { saveRun, saveOnlyRun } from './cache/save-impl';
import { restoreRun, restoreOnlyRun } from './cache/restore-impl';
import { clean } from './cache/clean-impl';

vi.mock('./download/download-impl', () => ({ downloadImpl: vi.fn() }));
vi.mock('./upload/upload-impl', () => ({ uploadImpl: vi.fn() }));
vi.mock('./find/find-impl', () => ({ findImpl: vi.fn() }));
vi.mock('./delete/delete-impl', () => ({ deleteImpl: vi.fn() }));
vi.mock('./create-folder/create-folder-impl', () => ({ createFolderImpl: vi.fn() }));
vi.mock('./cache/save-impl', () => ({ saveRun: vi.fn(), saveOnlyRun: vi.fn() }));
vi.mock('./cache/restore-impl', () => ({ restoreRun: vi.fn(), restoreOnlyRun: vi.fn() }));
vi.mock('./cache/clean-impl', () => ({ clean: vi.fn() }));

const implementations = [
  downloadImpl,
  uploadImpl,
  findImpl,
  deleteImpl,
  createFolderImpl,
  saveRun,
  saveOnlyRun,
  restoreRun,
  restoreOnlyRun,
  clean,
];

describe('runAction', () => {
  it.each([
    { name: 'download', implementation: downloadImpl, withArguments: [] },
    { name: 'upload', implementation: uploadImpl, withArguments: [] },
    { name: 'find', implementation: findImpl, withArguments: [] },
    { name: 'delete', implementation: deleteImpl, withArguments: [] },
    { name: 'create-folder', implementation: createFolderImpl, withArguments: [] },
    { name: 'cache-clean', implementation: clean, withArguments: [] },
    { name: 'cache-save', implementation: saveRun, withArguments: [true] },
    { name: 'cache-save-only', implementation: saveOnlyRun, withArguments: [true] },
    { name: 'cache-restore', implementation: restoreRun, withArguments: [true] },
    { name: 'cache-restore-only', implementation: restoreOnlyRun, withArguments: [true] },
  ])('runs only the $name action', async ({ name, implementation, withArguments }) => {
    await runAction(name);

    expect(implementation).toHaveBeenCalledExactlyOnceWith(...withArguments);
    for (const other of implementations.filter((candidate) => candidate !== implementation)) {
      expect(other).not.toHaveBeenCalled();
    }
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it.each([undefined, '', 'rename'])('fails the step for the action name %j', async (name) => {
    await runAction(name);

    expect(core.setFailed).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Unknown or missing action'));
    for (const implementation of implementations) {
      expect(implementation).not.toHaveBeenCalled();
    }
  });

  it('fails the step with the error message when the action throws', async () => {
    vi.mocked(uploadImpl).mockRejectedValue(new Error('file ID or drive path and root folder id is required'));

    await runAction('upload');

    expect(core.setFailed).toHaveBeenCalledExactlyOnceWith('file ID or drive path and root folder id is required');
  });
});
