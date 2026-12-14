import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS as BASE } from './settings.js';

export const DEFAULT_SETTINGS = BASE;

export function defaultOutputDir() {
  return path.join(os.tmpdir(), 'dense-explain');
}
