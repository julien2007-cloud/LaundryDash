// Writes the website's Privacy and Terms pages from the app's own, so both always say the same: npm run website
import { readFileSync, writeFileSync } from 'node:fs';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const safe = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const index = readFileSync(new URL('website/index.html', root), 'utf8');
const marks = index.slice(index.indexOf('<svg width="0"'), index.indexOf('</body>'));
const footer = index.slice(index.indexOf('<footer'), index.indexOf('</footer>') + 9);

for (const [page, title] of [['privacy', 'Privacy'], ['terms', 'Terms']]) {
  const source = readFileSync(new URL(`src/app/${page}.tsx`, root), 'utf8');
  const list = source.match(/const SECTIONS: Section\[\] = (\[[\s\S]*?\n\]);/);
  const sub = source.match(/sub="([^"]+)"/);
  if (!list || !sub) throw new Error(`src/app/${page}.tsx looks different now. Change scripts/website.mjs to match.`);
  const sections = new Function(ts.transpile(`return ${list[1]}`))();
  const text = sections.map(([heading, ...lines]) => `<h2>${safe(heading)}</h2>\n${lines.map((l) => `<p>${safe(l)}</p>`).join('\n')}`).join('\n');
  writeFileSync(new URL(`website/${page}.html`, root), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} - Laundry Express</title>
<meta name="theme-color" content="#FF5A1F">
<link rel="icon" href="icon.png">
<link rel="stylesheet" href="style.css">
</head>
<body>
<!-- Made by scripts/website.mjs from src/app/${page}.tsx. Change it there. -->
<div class="top"><header class="wrap"><a class="logo" href="index.html"><svg viewBox="-3 12 103 78" aria-hidden="true"><use href="#mark"/></svg>Laundry Express</a><nav aria-label="Main"><a href="index.html">Back to the first page</a></nav></header></div>
<main class="wrap text">
<h1>${title}</h1>
<p>${safe(sub[1])}</p>
${text}
</main>
${footer}
${marks}</body>
</html>
`);
  console.log(`website/${page}.html: ${sections.length} sections`);
}
