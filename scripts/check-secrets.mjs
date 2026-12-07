import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const envPath = path.join(root, '.env');

if (!fs.existsSync(distDir)) {
  console.error('ERROR: dist/ does not exist. Run `pnpm build` first.');
  process.exit(1);
}

const envSecrets = [];
if (fs.existsSync(envPath)) {
  const envText = fs.readFileSync(envPath, 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if ((key.includes('KEY') || key.includes('API') || key.includes('SECRET')) && val.length >= 12) {
        envSecrets.push(val);
      }
    }
  }
}

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const hits = [];
for (const file of walk(distDir)) {
  const ext = path.extname(file).toLowerCase();
  if (!['.js', '.mjs', '.css', '.html', '.json'].includes(ext)) continue;
  const rel = path.relative(distDir, file).replace(/\\/g, '/');
  const content = fs.readFileSync(file, 'utf8');

  // Check exact env secrets and standard Google API key prefix (AIzaSy) across ALL files including dist/data/.
  for (const secret of envSecrets) {
    if (content.includes(secret)) hits.push({ rel, pattern: 'ENV_SECRET' });
  }
  if (content.includes('AIzaSy')) {
    hits.push({ rel, pattern: 'AIzaSy*' });
  }
  // Check broader `AIza` across code/HTML/CSS assets (dist/data/ contains random 11-char YouTube video IDs such as 51EAhAIza80).
  if (!rel.startsWith('data/') && content.includes('AIza')) {
    hits.push({ rel, pattern: 'AIza*' });
  }
}

if (hits.length > 0) {
  console.error('SECURITY FAILURE: Secret pattern detected in dist/:', hits);
  process.exit(1);
}

console.log(`Secret check passed: scanned dist/ (${walk(distDir).length} files), 0 secret leaks.`);
