import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

it('creates .env once and preserves the credentials on repeated setup', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'invoice-setup-'));
  const envFile = join(cwd, '.env');
  const setup = () => execFileSync(process.execPath, [resolve('scripts/setup.mjs')], { cwd });

  try {
    setup();
    const original = readFileSync(envFile);
    expect(original.length).toBeGreaterThan(0);
    setup();
    expect(readFileSync(envFile).equals(original)).toBe(true);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
