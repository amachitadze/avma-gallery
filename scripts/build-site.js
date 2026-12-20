// Builds the website folder _site/ :
//   gallery.avma.ge/       -> landing page (from landing/)
//   gallery.avma.ge/web/   -> the online app (index.html, sw.js, manifest, assets)
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, '_site');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.cpSync(path.join(root, 'landing'), out, { recursive: true });
const web = path.join(out, 'web');
fs.mkdirSync(web, { recursive: true });
for (const f of ['index.html', 'sw.js', 'manifest.webmanifest']) fs.copyFileSync(path.join(root, f), path.join(web, f));
fs.cpSync(path.join(root, 'assets'), path.join(web, 'assets'), { recursive: true });
fs.copyFileSync(path.join(root, 'install.ps1'), path.join(out, 'install.ps1'));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log('site built in', out);
