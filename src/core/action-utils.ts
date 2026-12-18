import * as core from '@actions/core';

export function isGhes(): boolean {
  const ghUrl = new URL(process.env['GITHUB_SERVER_URL'] ?? 'https://github.com');

  return ghUrl.hostname.toUpperCase() !== 'GITHUB.COM';
}

export function logWarning(message: string): void {
  const warningPrefix = '[warning]';
  core.info(`${warningPrefix}${message}`);
}

export function getInputAsArray(name: string, options?: core.InputOptions): string[] {
  return core
    .getInput(name, options)
    .split('\n')
    .map((s) => s.replace(/^!\s+/, '!').trim())
    .filter((x) => x !== '');
}

export function getInputAsInt(name: string, options?: core.InputOptions): number | undefined {
  const raw = core.getInput(name, options);

  // Only whole numbers, 0 or more. Number.parseInt alone would read "0.5" as 0 and "7days" as 7.
  if (!/^\d+$/.test(raw)) {
    return undefined;
  }

  return Number.parseInt(raw, 10);
}

export function getInputAsBool(name: string, options?: core.InputOptions): boolean {
  const result = core.getInput(name, options);

  return result.toLowerCase() === 'true';
}

export function getInputAsString(name: string, options?: core.InputOptions): string {
  return core.getInput(name, options);
}
