// npm run admin        opens the admin website on this computer only, at http://localhost:4000
// npm run admin:build  puts the finished website in dist/admin, ready for a web host
import { Buffer } from 'node:buffer';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const env = { ...process.env };
const file = join(root, '.env.local');
if (existsSync(file)) {
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const [, name, value] = line.match(/^\s*([A-Z_]+)\s*=\s*"?(.*?)"?\s*$/) ?? [];
    if (name) env[name] ??= value;
  }
}
const stop = (why) => { console.error(why); process.exit(1); };
const url = env.EXPO_PUBLIC_SUPABASE_URL;
const key = env.EXPO_PUBLIC_SUPABASE_KEY;
if (!url || !key) stop('Fill in .env.local first. See step 3 in README.md.');
// Everyone who opens the website can read this key, so it must be the publishable one.
let role = '';
try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role; } catch { /* a new kind of key, not a token */ }
if (key.startsWith('sb_secret_') || role === 'service_role') stop('.env.local has the SECRET key. Use the publishable key: the website shows it to everyone.');

const supabase = new URL(url).origin;
const modules = join(root, 'node_modules');
const font = (name) => join(modules, '@expo-google-fonts', 'figtree', name, `Figtree_${name}.ttf`);
const files = {
  '/index.html': ['text/html; charset=utf-8', join(here, 'index.html')],
  '/style.css': ['text/css; charset=utf-8', join(here, 'style.css')],
  '/app.js': ['text/javascript; charset=utf-8', join(here, 'app.js')],
  '/supabase.js': ['text/javascript; charset=utf-8', join(modules, '@supabase', 'supabase-js', 'dist', 'umd', 'supabase.js')],
  '/icon.png': ['image/png', join(root, 'assets', 'images', 'app-icon.png')],
  '/400.ttf': ['font/ttf', font('400Regular')], '/500.ttf': ['font/ttf', font('500Medium')],
  '/600.ttf': ['font/ttf', font('600SemiBold')], '/700.ttf': ['font/ttf', font('700Bold')],
};
const config = `window.LAUNDRY_DASH = ${JSON.stringify({ url: supabase, key })};\n`;
const headers = {
  'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' ${supabase}; connect-src ${supabase}; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
};

if (process.argv.includes('--build')) {
  const out = join(root, 'dist', 'admin');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const [name, [, from]] of Object.entries(files)) cpSync(from, join(out, name));
  writeFileSync(join(out, 'config.js'), config);
  // Netlify and Cloudflare Pages read this file.
  writeFileSync(join(out, '_headers'), `/*\n${Object.entries(headers).map(([k, v]) => `  ${k}: ${v}`).join('\n')}\n`);
  console.log(`The admin website is in ${out}`);
} else {
  const port = Number(env.ADMIN_PORT) || 4000;
  createServer((req, res) => {
    const path = req.url.split('?')[0];
    const found = files[path === '/' ? '/index.html' : path];
    if (path === '/config.js') res.writeHead(200, { ...headers, 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }).end(config);
    else if (found) res.writeHead(200, { ...headers, 'Content-Type': found[0], 'Cache-Control': 'no-cache' }).end(readFileSync(found[1]));
    else res.writeHead(404, headers).end('Not found');
  }).on('error', (e) => stop(e.code === 'EADDRINUSE' ? `Port ${port} is busy. The admin website may already be open at http://localhost:${port}` : e.message))
    .listen(port, 'localhost', () => console.log(`Admin website: http://localhost:${port}\nLeave this window open. Press Ctrl+C to stop.`));
}
