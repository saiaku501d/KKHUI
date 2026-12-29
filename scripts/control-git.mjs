// Git for «Керування» (scripts/control.mjs): what is new on GitHub, taking it, sending one's own data. Only what is safe
// without looking: the data alone is committed (src/data/ and data/, what .gitignore lets in), after the data check;
// a merge with conflicts is undone; main is never written to; no history is rewritten, nothing is stashed.
// «What is new» is the branch's own commits on GitHub and main's: the scheduled check of the sources and the pull
// requests reach main first.
import { spawn } from 'node:child_process';

/** What the person is told instead of a trace. */
export class ControlProblem extends Error {}

export const dataPaths = ['src/data', 'data'];
export const dataMessage = 'Оновлення даних';
export const mainBranch = 'main';
const guarded = new Set(['main', 'master']);

/** Runs a program without a shell; `say` gets its output as it comes. */
export function execute(command, args, { cwd, env = {}, say } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const output = { stdout: '', stderr: '' };
    for (const name of ['stdout', 'stderr']) {
      child[name].setEncoding('utf8');
      child[name].on('data', text => { output[name] += text; say?.(text); });
    }
    child.on('error', reject);
    child.on('close', code => resolve({ code, ...output }));
  });
}

/** Paths of `git status --porcelain=v1 -z`; `withOld` adds the old names of renamed files (to commit the move whole). */
export function statusPaths(text, { withOld = false } = {}) {
  const parts = text.split('\0').filter(Boolean);
  const files = [];
  for (let i = 0; i < parts.length; i += 1) {
    files.push(parts[i].slice(3));
    if (/[RC]/.test(parts[i].slice(0, 2))) {
      i += 1;
      if (withOld && parts[i]) files.push(parts[i]);
    }
  }
  return files;
}

export const isData = file => dataPaths.some(path => file === path || file.startsWith(`${path}/`));

/** Git in one folder. It never waits for an answer in the terminal (a sign-in window of Git for Windows may open). */
export function repository(cwd, { say = () => {}, validate = async () => {} } = {}) {
  const git = async (...args) => {
    try {
      return await execute('git', args, { cwd, env: { GIT_TERMINAL_PROMPT: '0', GIT_MERGE_AUTOEDIT: 'no', LC_ALL: 'C' } });
    } catch (error) {
      throw error.code === 'ENOENT' ? new ControlProblem('Git не знайдено на цьому компʼютері.') : error;
    }
  };
  const must = async (problem, ...args) => {
    const result = await git(...args);
    if (result.code) throw new ControlProblem(`${problem}\n${(result.stderr || result.stdout).trim()}`);
    return result.stdout;
  };
  const line = async (...args) => { const { code, stdout } = await git(...args); return code ? null : stdout.trim(); };
  const count = async range => Number(await line('rev-list', '--count', range) ?? 0);
  const subjects = async range => (await line('log', '--no-merges', '-n', '15', '--format=%s', range) ?? '').split('\n').filter(Boolean);

  async function status() {
    const branch = await line('symbolic-ref', '--short', '-q', 'HEAD');
    const upstream = await line('rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}');
    const merging = Boolean(await line('rev-parse', '-q', '--verify', 'MERGE_HEAD'));
    const porcelain = await must('Не вдалося прочитати стан файлів.', 'status', '--porcelain=v1', '-z', '--untracked-files=all');
    const files = statusPaths(porcelain);
    const main = `origin/${mainBranch}`;
    const hasMain = branch !== mainBranch && Boolean(await line('rev-parse', '-q', '--verify', `refs/remotes/${main}`));
    const behind = upstream ? await count(`HEAD..@{upstream}`) : 0;
    const ahead = upstream ? await count(`@{upstream}..HEAD`) : 0;
    // What main has and this branch has not: merged pull requests, the scheduled check of the sources.
    const behindMain = hasMain ? await count(`HEAD..${main}`) : 0;
    const data = files.filter(isData);
    return {
      branch, upstream, merging, behind, ahead, behindMain,
      incoming: behind ? await subjects('HEAD..@{upstream}') : [],
      incomingMain: behindMain ? await subjects(`HEAD..${main}`) : [],
      data, other: files.filter(file => !isData(file)),
      // What a commit of the data takes: the changed files themselves (a folder with nothing for git would fail).
      dataFiles: statusPaths(porcelain, { withOld: true }).filter(isData),
    };
  }

  const fetchNews = () => must('Не вдалося звʼязатися з GitHub.', 'fetch', '--prune', 'origin');

  /** Ready to commit and merge: on a branch of one's own, with nothing left half-done. */
  async function ready() {
    const now = await status();
    if (!now.branch) throw new ControlProblem('Зараз не вибрано гілки. Перемкніться на робочу: git switch <гілка>.');
    if (now.merging) throw new ControlProblem('Попереднє злиття не завершено. Розвʼяжіть конфлікти й закомітьте або скасуйте його: git merge --abort.');
    return now;
  }

  /** Commits the data, only the data and only when it passes the data check. */
  async function saveData(now) {
    if (!now.data.length) return false;
    if (guarded.has(now.branch)) throw new ControlProblem(`Ви на гілці ${now.branch}, а дані комітимо в робочу гілку. Перейдіть на неї: git switch <гілка> — незбережені дані перейдуть разом із вами.`);
    await validate();
    await must('Не вдалося додати дані до коміту.', 'add', '-A', '--', ...now.dataFiles);
    // Only the ends of lines may differ: then there is nothing to commit.
    if (!(await git('diff', '--cached', '--quiet', '--', ...now.dataFiles)).code) return false;
    await must('Не вдалося закомітити дані.', 'commit', '-m', dataMessage, '--', ...now.dataFiles);
    say(`Закомічено «${dataMessage}»: ${now.data.length} файл(ів).\n`);
    return true;
  }

  /** Merges one ref; a conflict undoes the merge and is told, nothing is left half-done. */
  async function merge(ref, name) {
    const result = await git('merge', '--no-edit', ref);
    if (!result.code) return;
    const conflicts = (await line('diff', '--name-only', '--diff-filter=U'))?.split('\n').filter(Boolean) ?? [];
    if (await line('rev-parse', '-q', '--verify', 'MERGE_HEAD')) await must('Не вдалося скасувати злиття.', 'merge', '--abort');
    throw new ControlProblem(conflicts.length
      ? `Ваші зміни й ${name} суперечать одна одній: ${conflicts.join(', ')}. Злиття скасовано, ваші дані на місці. Попросіть Claude злити гілку або зробіть це вручну.`
      : `Git не зміг злити ${name}, нічого не змінено.\n${(result.stderr || result.stdout).trim()}`);
  }

  /** Takes what is new — the branch's own commits, then main's; one's own data is committed first, so nothing is lost. */
  async function take() {
    await fetchNews();
    const now = await ready();
    if (!now.behind && !now.behindMain) return { merged: false };
    if (guarded.has(now.branch) && now.data.length) throw new ControlProblem(`Ви на гілці ${now.branch} і маєте незбережені дані. Перейдіть на робочу гілку: git switch <гілка>.`);
    await saveData(now);
    const before = await line('rev-parse', 'HEAD');
    if (now.behind) await merge('@{upstream}', `зміни гілки ${now.branch} на GitHub`);
    if (now.behindMain) await merge(`origin/${mainBranch}`, `зміни ${mainBranch}`);
    const files = (await must('Не вдалося порівняти версії.', 'diff', '--name-only', before, 'HEAD')).split('\n');
    say(`Отримано: ${[now.behind && `з гілки — ${now.behind}`, now.behindMain && `з ${mainBranch} — ${now.behindMain}`].filter(Boolean).join(', ')} коміт(ів).\n`);
    return { merged: true, packages: files.includes('package-lock.json') };
  }

  /** Commits the data and sends the branch, with what is new taken first. Never main. */
  async function send() {
    await fetchNews();
    const now = await ready();
    if (guarded.has(now.branch)) throw new ControlProblem(`Ви на гілці ${now.branch}: у неї зміни потрапляють лише через pull request. Перейдіть на робочу гілку.`);
    await saveData(now);
    const taken = now.behind || now.behindMain ? await take() : { merged: false };
    if (taken.merged) await validate();
    const { ahead } = await status();
    if (now.upstream && !ahead) return { ...taken, sent: 0 };
    const [remote, ...name] = now.upstream?.split('/') ?? ['origin', now.branch];
    await must('Не вдалося надіслати на GitHub.', 'push', ...(now.upstream ? [] : ['-u']), remote, `HEAD:refs/heads/${name.join('/')}`);
    return { ...taken, sent: ahead || 1 };
  }

  return { status, fetchNews, take, send };
}
