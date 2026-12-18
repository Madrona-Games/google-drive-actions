import { vi } from 'vitest';

// Runs before every test file.

// The functions below print workflow commands, which a real runner acts on. Faking them keeps the code under test
// from setting outputs, state or annotations on the CI run the tests are part of, and lets tests check what was set.
// Inputs are still read from INPUT_* environment variables.
vi.mock(import('@actions/core'), async (importOriginal) => ({
  ...(await importOriginal()),
  debug: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
  setOutput: vi.fn(),
  setFailed: vi.fn(),
  saveState: vi.fn(),
  getState: vi.fn(() => ''),
}));

// No unit test may reach the real Google Drive. Tests script a stand-in with useFakeDrive().
vi.mock('../core/google-drive-service', () => ({ GoogleDriveService: vi.fn() }));
