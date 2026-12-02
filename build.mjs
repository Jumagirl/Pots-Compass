// Build: bündelt die App nach ./docs (wird von GitHub Pages ausgeliefert).
// Aufruf: node build.mjs   (benötigt esbuild, react, react-dom, marked – siehe package.json)
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';

const require = createRequire(import.meta.url);
const tryReq = (m, alt) => { try { return require(m); } catch { return require(alt); } };
const esbuild = tryReq('esbuild', '/opt/npm-tools/node_modules/esbuild');
const globalNM = process.env.GLOBAL_NODE_MODULES || '';

const out = 'docs';
const V = Date.now().toString(36);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out + '/icons', { recursive: true });

await esbuild.build({
  entryPoints: ['src/main.tsx'], bundle: true, minify: true, sourcemap: false, target: ['es2020', 'chrome90'],
  outfile: out + '/app.js', loader: { '.md': 'text' }, define: { 'process.env.NODE_ENV': '"production"' },
  nodePaths: globalNM ? [globalNM] : [], jsx: 'automatic', logLevel: 'warning',
});
for (const f of ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js']) {
  fs.writeFileSync(path.join(out, f), fs.readFileSync(path.join('public', f), 'utf8').replaceAll('__V__', V));
}
for (const f of fs.readdirSync('public/icons')) fs.copyFileSync(path.join('public/icons', f), path.join(out, 'icons', f));
fs.writeFileSync(out + '/.nojekyll', '');
fs.copyFileSync('MODELL.md', out + '/MODELL.md');
const kb = (fs.statSync(out + '/app.js').size / 1024).toFixed(0);
console.log(`Build ${V} fertig: docs/app.js ${kb} KB`);
