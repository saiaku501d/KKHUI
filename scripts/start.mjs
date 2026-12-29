// npm start (on Windows — a double click on start.cmd): «Керування» with the site and the editorial panel, all at once.
// This file only keeps scripts/control.mjs running: after an update it is started anew, with the new code (code 75).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const restartCode = 75;
const control = fileURLToPath(new URL('./control.mjs', import.meta.url));

let running = null;
function run(env) {
  return new Promise(resolve => {
    let notice = '';
    const child = spawn(process.execPath, [control, ...process.argv.slice(2)], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...process.env, ...env } });
    child.on('message', message => { notice = String(message?.notice ?? ''); });
    child.on('exit', code => { running = null; resolve({ code: code ?? 0, notice }); });
    running = child;
  });
}

// Ctrl+C reaches the child too: it stops what it has started, then this process ends after it.
process.on('SIGINT', () => {});
for (const signal of ['SIGTERM', 'SIGHUP']) process.on(signal, () => running?.kill('SIGTERM'));

let result = await run({});
while (result.code === restartCode) result = await run({ KKHUI_RESTARTED: '1', KKHUI_NOTICE: result.notice });
// Through a call, not `process.exitCode = …`: the type check reads an assignment at the top of a script as a declaration of `process`.
process.exit(result.code);
