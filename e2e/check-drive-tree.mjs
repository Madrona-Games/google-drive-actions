// Checks the exact folder tree below a folder in Google Drive. The end-to-end workflow runs it.
//
// It talks to the Drive API directly and uses none of this repository's own code, so it cannot share a bug with the
// actions it checks.
//
// Usage: node e2e/check-drive-tree.mjs <folder path below the root folder> <expected path>...
// Expected paths are relative to that folder, and folder paths end in "/".
// It reads GOOGLE_SERVICE_ACCOUNT_CREDENTIALS_JSON and GOOGLE_DRIVE_FOLDER_ID (the root folder) from the environment.

import { auth, drive as createDriveClient } from '@googleapis/drive';
import { pathToFileURL } from 'node:url';

const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

/**
 * Walks from the root folder to `folderPath`, then returns the sorted paths of everything below it.
 * Fails if a step of the path matches anything other than exactly one folder.
 *
 * @param {(folderId: string) => Promise<Array<{ id: string, name: string, mimeType: string }>>} listChildren
 * @param {string} rootFolderId
 * @param {string} folderPath
 * @returns {Promise<string[]>}
 */
export async function listTree(listChildren, rootFolderId, folderPath) {
  let folderId = rootFolderId;
  for (const name of folderPath.split('/').filter((segment) => segment !== '')) {
    const matches = (await listChildren(folderId)).filter((item) => item.name === name);
    if (matches.length !== 1 || matches[0].mimeType !== FOLDER_MIME_TYPE) {
      const found = matches.length === 1 ? 'a file' : `${matches.length} items`;
      throw new Error(`Expected one folder named "${name}" on the way to ${folderPath}, found ${found}`);
    }
    folderId = matches[0].id;
  }

  const paths = [];
  const visit = async (id, prefix) => {
    for (const item of await listChildren(id)) {
      const isFolder = item.mimeType === FOLDER_MIME_TYPE;
      const itemPath = `${prefix}${item.name}${isFolder ? '/' : ''}`;
      paths.push(itemPath);
      if (isFolder) {
        await visit(item.id, itemPath);
      }
    }
  };
  await visit(folderId, '');

  return paths.toSorted();
}

function driveChildrenLister(credentials) {
  const client = createDriveClient({
    version: 'v3',
    auth: new auth.JWT({
      email: credentials.client_email,
      key: credentials.private_key,
      scopes: ['https://www.googleapis.com/auth/drive'],
    }),
  });

  return async (folderId) => {
    const items = [];
    let pageToken;
    do {
      const { data } = await client.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields: 'nextPageToken, files(id, name, mimeType)',
        pageSize: 1000,
        pageToken,
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: 'allDrives',
      });
      items.push(...(data.files ?? []));
      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);

    return items;
  };
}

const indent = (paths) => paths.map((itemPath) => `  ${itemPath}`).join('\n') || '  (nothing)';

async function main() {
  const [folderPath, ...expected] = process.argv.slice(2);
  if (!folderPath) {
    throw new Error('Usage: node e2e/check-drive-tree.mjs <folder path> <expected path>...');
  }

  const listChildren = driveChildrenLister(JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_CREDENTIALS_JSON ?? ''));
  const actual = await listTree(listChildren, process.env.GOOGLE_DRIVE_FOLDER_ID ?? '', folderPath);
  const wanted = expected.toSorted();

  console.log(`Found below ${folderPath}:\n${indent(actual)}`);
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
    console.log(`::error::The folder tree below ${folderPath} is not as expected.`);
    console.log(`Expected:\n${indent(wanted)}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
