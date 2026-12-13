import { cpSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';

const url = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
const publishableKey = (process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
const recordStorage = process.env.SUPABASE_RECORD_STORAGE === 'true';
if (recordStorage && !url) throw new Error('Record storage requires a separate configured Supabase project');
if (Boolean(url) !== Boolean(publishableKey)) throw new Error('Supply both SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY');
if (process.env.VERCEL_ENV === 'production' && !url) throw new Error('Production requires Supabase client configuration');
if (url && (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey))) {
  throw new Error('Use a Supabase project URL and sb_publishable_ key only');
}
if (!existsSync('public/index.html')) throw new Error('Missing public/index.html');
rmSync('dist', { recursive: true, force: true });
cpSync('public', 'dist', { recursive: true, filter: src => !/(?:^|[\\/])index_old\.html$/i.test(src) });
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const html = readFileSync('dist/index.html', 'utf8');
writeFileSync('dist/index.html', html.replaceAll('__SUANJAI_VERSION__', version));
writeFileSync('dist/cloud-config.js', 'window.SUANJAI_CONFIG = ' + JSON.stringify({ url, publishableKey, recordStorage }) + ';\n');
console.log(url ? 'Cloud client configured' : 'Local preview (no Cloud)');
