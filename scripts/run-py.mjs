import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const env = { ...process.env };
if (process.platform === 'win32' && !env.UV_PROJECT_ENVIRONMENT) {
  const localAppData = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  env.UV_PROJECT_ENVIRONMENT = path.join(localAppData, 'youtube-recap-venv');
}

const result = spawnSync('uv', ['run', '--directory', 'pipeline', ...args], {
  stdio: 'inherit',
  env,
});

process.exit(result.status ?? 1);
