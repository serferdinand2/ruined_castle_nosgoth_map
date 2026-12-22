// Opens the preview in a Chrome without a window, for tools/game_scene.js.
//
//   page(url, async (run) => { const answer = await run(function_in_the_page, ...json); await run.picture('file.png'); })
'use strict';
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const MAC = process.platform === 'darwin';
// Set CHROME to its address if Chrome is somewhere else.
const CHROME = process.env.CHROME || (MAC ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');

async function page(url, work) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'castle-chrome-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--window-size=1400,900', '--no-first-run',
    '--allow-file-access-from-files', ...(MAC ? ['--use-angle=metal'] : []), '--js-flags=--max-old-space-size=6000', 'about:blank'], { stdio: 'ignore' });
  try {
    const file = path.join(dir, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(file); i++) await new Promise((r) => setTimeout(r, 100));
    const port = fs.readFileSync(file, 'utf8').split('\n')[0];
    const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
    const ws = new WebSocket(tab.webSocketDebuggerUrl), open = {};
    let last = 0;
    await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (open[d.id]) { open[d.id](d); delete open[d.id]; } };
    const ask = (method, params) => new Promise((r) => { open[++last] = r; ws.send(JSON.stringify({ id: last, method, params })); });
    const run = async (fn, ...args) => {
      const d = await ask('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
      if (d.error || d.result.exceptionDetails) throw new Error(JSON.stringify(d.error || d.result.exceptionDetails).slice(0, 900));
      return d.result.result.value;
    };
    run.picture = async (file) => fs.writeFileSync(file, Buffer.from((await ask('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
    for (let i = 0; i < 600; i++) {
      if (await run(() => !!(window.CastlePreview && window.CastlePreview.ready))) break;
      if (i === 599) throw new Error('the preview is not ready after two minutes');
      await new Promise((r) => setTimeout(r, 200));
    }
    const out = await work(run);
    ws.close();
    return out;
  } finally { chrome.kill(); }
}
module.exports = { page };
