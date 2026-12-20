// Works from any of the ZIP's launch folders, even before npm install.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
process.chdir(path.join(__dirname, '..'));
const mode = process.argv[2] || 'dev';
const portIndex = process.argv.indexOf('--port');
const port = Number(portIndex >= 0 ? process.argv[portIndex + 1] : process.env.PORT || 8765);
const host = '127.0.0.1';

function packaged() {
  const file = path.resolve('dist/index.html');
  if (!fs.existsSync(file)) throw Error('Missing dist/index.html. Run npm ci and npm run build, or extract the full ZIP.');
  const server = http.createServer((req, res) => {
    if (!['/', '/index.html'].includes(req.url.split('?')[0])) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  server.on('error', error => {
    if (error.code === 'EADDRINUSE') server.listen(0, host);
    else throw error;
  });
  server.listen(port, host);
  server.on('listening', () => console.log('Open http://' + host + ':' + server.address().port + '/'));
}

async function run() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  const supported = major > 22 || (major === 22 && minor >= 12) || (major === 20 && minor >= 19);
  let vite;
  if (supported && mode !== 'start') {
    try { vite = await import('vite'); }
    catch (error) {
      if (mode === 'build') throw error;
      console.log('Using the packaged app. Run npm ci for editable source mode.');
    }
  }
  if (!vite) {
    if (mode === 'build') throw Error('Use Node 22.12 or newer and run npm ci before building.');
    if (!supported) console.log('Using packaged mode. Source editing requires Node 22.12+ or 20.19+.');
    return packaged();
  }
  if (mode === 'build') {
    await vite.build();
    // Inline both assets so file:// works without a local server or internet.
    const file = 'dist/index.html';
    let html = fs.readFileSync(file, 'utf8');
    const script = html.match(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
    const style = html.match(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/);
    if (!script || !style) throw Error('Could not locate production assets.');
    const js = fs.readFileSync(path.join('dist',script[1]), 'utf8');
    const css = fs.readFileSync(path.join('dist',style[1]), 'utf8');
    if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw Error('Unsafe tag in bundled source.');
    html = html.replace(script[0], '').replace(style[0], () => '<style>' + css + '</style>');
    html = html.replace('</body>', () => '<script>\n(function(){"use strict";\n' + js + '\n})();\n</script>\n</body>');
    fs.writeFileSync(file, html);
    return;
  }
  const server = await vite.createServer({ server: { host, port, strictPort: false } });
  await server.listen();
  server.printUrls();
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
