import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clean } from './clean-impl';
import { useFakeDrive, type FakeDrive } from '../test-support/fake-drive';
import { setInputs } from '../test-support/inputs';

const required = {
  'google-service-account-credentials-json': '{"client_email":"tests@example.com"}',
  'google-drive-folder-id': 'id-cache-folder',
};

let drive: FakeDrive;

beforeEach(() => {
  drive = useFakeDrive();
  drive.getFilesInFolder.mockResolvedValue([]);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-01-15T00:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the cache clean action', () => {
  it('trashes every file last modified more than max-cache-age days ago', async () => {
    setInputs({ ...required, 'max-cache-age': '7' });
    drive.getFilesInFolder.mockResolvedValue([
      { id: 'id-old-1', name: 'Library-Linux-a.tzst' },
      { id: 'id-old-2', name: 'Library-Linux-b.tzst' },
    ]);

    await clean();

    expect(drive.getFilesInFolder).toHaveBeenCalledExactlyOnceWith('id-cache-folder', new Date('2026-01-08T00:00:00Z'));
    expect(drive.deleteFile).toHaveBeenCalledTimes(2);
    expect(drive.deleteFile).toHaveBeenCalledWith('id-old-1');
    expect(drive.deleteFile).toHaveBeenCalledWith('id-old-2');
  });

  it('trashes nothing when no file is old enough', async () => {
    setInputs({ ...required, 'max-cache-age': '7' });

    await clean();

    expect(drive.deleteFile).not.toHaveBeenCalled();
  });

  it('treats a max-cache-age of 0 as "everything up to now"', async () => {
    setInputs({ ...required, 'max-cache-age': '0' });

    await clean();

    expect(drive.getFilesInFolder).toHaveBeenCalledExactlyOnceWith('id-cache-folder', new Date('2026-01-15T00:00:00Z'));
  });

  it.each(['seven', '-1', '0.5', '7days'])('rejects a max-cache-age of %j without touching Drive', async (age) => {
    setInputs({ ...required, 'max-cache-age': age });

    await expect(clean()).rejects.toThrow('max-cache-age must be a whole number of days, 0 or more');
    expect(drive.getFilesInFolder).not.toHaveBeenCalled();
    expect(drive.deleteFile).not.toHaveBeenCalled();
  });
});
