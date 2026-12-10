import { execSync } from 'node:child_process';
import { version } from '../package.json';

/** package.json version plus the commit it was built from, so every deploy reads as new. */
export const appVersion = (): string =>
  `${version}+${(process.env.GITHUB_SHA ?? execSync('git rev-parse HEAD', { encoding: 'utf8' })).slice(0, 7)}`;
