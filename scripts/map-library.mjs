// npm run map   downloads the free map library again and writes src/lib/map-library.json.
// The app carries its own copy, so the map needs no key, card or account. MapLibre GL JS, 3-Clause BSD License.
// Stay on version 5: it still works on older phones.
import { writeFileSync } from 'node:fs';

const VERSION = '5.24.2';
const get = async (file) => {
  const r = await fetch(`https://unpkg.com/maplibre-gl@${VERSION}/dist/${file}`);
  if (!r.ok) throw new Error(`Could not download ${file}. Try again in a minute.`);
  const text = await r.text();
  if (/<\/(script|style)/i.test(text)) throw new Error(`${file} would break the map page. Choose another version.`);
  return text;
};
const [js, css] = await Promise.all([get('maplibre-gl.js'), get('maplibre-gl.css')]);
writeFileSync(new URL('../src/lib/map-library.json', import.meta.url), `${JSON.stringify({ version: VERSION, js, css })}\n`);
console.log(`Saved MapLibre ${VERSION}.`);
