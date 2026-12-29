// What differs between systems for «Керування» (scripts/control.mjs): starting a program so that it can be ended with
// everything it started, ending it, opening a page, running npm. Only Node: no packages, no data of the catalog.
import { spawn } from 'node:child_process';
import { connect } from 'node:net';

/**
 * Starts a program without a shell. Outside Windows it gets a process group of its own, so that ending it ends what
 * it started too (sync-auto runs every step as a program of its own); on Windows taskkill /T does that.
 */
export function startProgram(command, args, { cwd, env = {}, platform = process.platform } = {}) {
  return spawn(command, args, {
    cwd, env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], detached: platform !== 'win32',
  });
}

/** How to end a program with those it started: `taskkill` on Windows; elsewhere a signal to its process group. */
export const endCommand = (pid, platform = process.platform) => (platform === 'win32' ? ['taskkill', ['/pid', String(pid), '/T', '/F']] : null);

/** Ends the program and what it started, and waits until it has: its port must be free before the next start. */
export async function endProgram(child, { platform = process.platform, grace = 5000 } = {}) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const ended = new Promise(resolve => { child.once('exit', resolve); });
  const signal = name => {
    try { process.kill(-child.pid, name); } catch { try { child.kill(name); } catch { /* already gone */ } }
  };
  const command = endCommand(child.pid, platform);
  if (command) spawn(...command, { stdio: 'ignore', windowsHide: true }).on('error', () => child.kill());
  else signal('SIGTERM');
  const hard = setTimeout(() => (command ? child.kill() : signal('SIGKILL')), grace);
  await ended;
  clearTimeout(hard);
}

export const openCommand = (url, platform = process.platform) => ({
  win32: ['rundll32', ['url.dll,FileProtocolHandler', url]], darwin: ['open', [url]],
}[platform] ?? ['xdg-open', [url]]);

export function openPage(url) {
  const [command, args] = openCommand(url);
  spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => {}).unref();
}

/** npm without a shell: under npm start its own script, which Node runs; otherwise npm as the system finds it. */
export const npmCommand = (args, { script = process.env.npm_execpath, platform = process.platform } = {}) => {
  if (script && /\.c?js$/.test(script)) return [process.execPath, [script, ...args]];
  return platform === 'win32' ? ['cmd.exe', ['/d', '/s', '/c', `npm ${args.join(' ')}`]] : ['npm', args];
};

/** Whether something already answers on the port of this computer. */
export const isBusy = port => new Promise(resolve => {
  const socket = connect({ port, host: '127.0.0.1' });
  const end = answer => { socket.destroy(); resolve(answer); };
  socket.setTimeout(1000, () => end(false));
  socket.once('connect', () => end(true)).once('error', () => end(false));
});
