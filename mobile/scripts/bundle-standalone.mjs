import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const outDir = path.join(root, 'dist-flat');
fs.mkdirSync(outDir, { recursive: true });

const assetsDir = path.join(dist, 'assets');
const cssFile = fs.readdirSync(assetsDir).find((f) => f.endsWith('.css'));
const jsFile = fs.readdirSync(assetsDir).find((f) => f.endsWith('.js'));
if (!cssFile || !jsFile) {
  throw new Error('Missing built CSS or JS in dist/assets');
}

const css = fs.readFileSync(path.join(assetsDir, cssFile), 'utf8');
let js = fs.readFileSync(path.join(assetsDir, jsFile), 'utf8');

const moods = ['hero', 'listening', 'thinking', 'speaking', 'tsundere', 'celebrate'];
for (const name of moods) {
  const imgPath = path.join(dist, 'media', `moss-stage-${name}.jpg`);
  const b64 = fs.readFileSync(imgPath).toString('base64');
  const uri = `data:image/jpeg;base64,${b64}`;
  js = js.split(`./media/moss-stage-${name}.jpg`).join(uri);
}

// Escape </script> if present anywhere in bundled JS
const safeJs = js.replace(/<\/script>/gi, '<\\/script>');

const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
  <meta name="theme-color" content="#090b10" />
  <title>Moss 手机应用 V1</title>
  <style>${css}</style>
</head>
<body>
  <div id="root"></div>
  <script type="module">${safeJs}</script>
</body>
</html>`;

const outFile = path.join(outDir, 'moss-v1-standalone.html');
fs.writeFileSync(outFile, html, 'utf8');
console.log(`Built ${outFile} (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB)`);
