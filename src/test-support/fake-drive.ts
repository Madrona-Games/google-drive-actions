import { vi, type Mock, type Mocked } from 'vitest';
import { GoogleDriveService } from '../core/google-drive-service';

export type FakeDrive = Mocked<GoogleDriveService>;

/**
 * A stand-in for Google Drive. Every method resolves to undefined until a test scripts an answer,
 * for example `drive.findFileIDByName.mockResolvedValue('some-id')`.
 */
export function createFakeDrive(): FakeDrive {
  // Listing every method here means a method added to the real class fails to compile until it is faked too.
  const methods: { [Method in keyof GoogleDriveService]: Mock<GoogleDriveService[Method]> } = {
    authenticate: vi.fn(),
    uploadFile: vi.fn(),
    downloadFile: vi.fn(),
    getFilesInFolder: vi.fn(),
    findFileIDByName: vi.fn(),
    getNameFromID: vi.fn(),
    deleteFile: vi.fn(),
    updateDescription: vi.fn(),
    createFolder: vi.fn(),
  };

  return methods as unknown as FakeDrive;
}

/**
 * Makes every `new GoogleDriveService()` in the code under test return the same fake, and returns that fake.
 */
export function useFakeDrive(): FakeDrive {
  const drive = createFakeDrive();
  vi.mocked(GoogleDriveService).mockImplementation(function () {
    return drive;
  });

  return drive;
}
