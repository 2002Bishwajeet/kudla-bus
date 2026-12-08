import { readdirSync } from 'node:fs';
import { join } from 'node:path';

export const srcDir = new URL('../../src', import.meta.url).pathname;

/** Every file under `dir`, at any depth, whose name matches `ext`. */
export function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name), ext) : ext.test(e.name) ? [join(dir, e.name)] : [],
  );
}
