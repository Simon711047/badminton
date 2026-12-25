// 版本歷史，記在 versions 分支的 versions.json。穩定版和測試版各自從第 1 版開始編號。
// 用法：node scripts/versions.mjs record         main 或 beta 的畫面程式有變動時，記下新的版本
//       node scripts/versions.mjs build <site>   把舊版本建置到 <site>/v/編號/ 和 <site>/beta/v/編號/，並寫出 versions.json
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const KEEP = 10; // 每種版本在網站上保留最近幾個，更早的仍留在紀錄裡
const APP = ['src', 'public', 'index.html', 'package-lock.json'];
// 開始記錄之前就有的版本
const EARLY = [
  { channel: 'stable', n: 1, sha: '3729c5f', date: '2026-12-25T10:42:24Z', note: '新版網站上線' },
  { channel: 'beta', n: 1, sha: '3729c5f', date: '2026-12-25T10:42:24Z', note: '新版網站上線' },
  { channel: 'beta', n: 2, sha: '02bb86d', date: '2026-12-25T10:58:11Z', note: '重複的對手和隊友盡量隔一小時以上' },
  { channel: 'beta', n: 3, sha: '6395d6a', date: '2026-12-25T11:18:03Z', note: 'Claude 權杖快到期時提醒管理者' },
];
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const lines = (text) => text.split('\n').filter(Boolean);
const run = (cwd, cmd, ...args) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });

const BRANCH = 'versions';
const started = () => git('branch', '-r', '--list', `origin/${BRANCH}`) !== '';
const load = () => (started() ? JSON.parse(git('show', `origin/${BRANCH}:versions.json`)) : EARLY);
const of = (all, channel) => all.filter((v) => v.channel === channel).sort((a, b) => b.n - a.n);
const isIn = (sha, ref) => {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', sha, ref]);
    return true;
  } catch {
    return false;
  }
};

function next(all, channel, ref) {
  const [last] = of(all, channel);
  if (last && !git('diff', '--name-only', last.sha, ref, '--', ...APP)) return [];
  const changes = last ? lines(git('log', '--no-merges', '--format=%s', `${last.sha}..${ref}`, '--', ...APP)) : [];
  let notes = (changes.length ? changes : [git('log', '-1', '--format=%s', ref)]).map((s) => s.replace(/^測試版：/, ''));
  if (channel === 'stable') {
    // 穩定版的說明，列出這次一起升上來的測試版修改
    const merged = of(all, 'beta').filter((v) => isIn(v.sha, ref) && !(last && isIn(v.sha, last.sha)));
    if (merged.length) notes = merged.map((v) => v.note);
  }
  return [{ channel, n: (last?.n || 0) + 1, sha: git('rev-parse', ref), date: new Date().toISOString(), note: notes.join('；').slice(0, 300) }];
}

function record() {
  const before = load();
  const all = [...before];
  all.push(...next(all, 'beta', 'origin/beta'));
  all.push(...next(all, 'stable', 'origin/main'));
  if (started() && all.length === before.length) return console.log('沒有新的版本');
  const input = (args, text) => execFileSync('git', args, { encoding: 'utf8', input: text }).trim();
  const blob = input(['hash-object', '-w', '--stdin'], `${JSON.stringify(all, null, 2)}\n`);
  const tree = input(['mktree'], `100644 blob ${blob}\tversions.json\n`);
  const commit = git('commit-tree', tree, ...(started() ? ['-p', `origin/${BRANCH}`] : []), '-m', '更新版本紀錄');
  git('push', 'origin', `${commit}:refs/heads/${BRANCH}`);
  all.slice(before.length).forEach((v) => console.log(`新增 ${v.channel} 第 ${v.n} 版：${v.note}`));
}

function build(site) {
  const work = mkdtempSync(join(tmpdir(), 'versions-'));
  const list = [];
  const all = load();
  for (const [channel, base] of [['stable', ''], ['beta', 'beta/']]) {
    of(all, channel).slice(0, KEEP).forEach(({ sha, ...version }, i) => {
      const name = `${channel}-${version.n}`;
      if (i > 0) {
        try {
          const dir = join(work, name);
          git('worktree', 'add', '--detach', dir, sha);
          const deps = join(work, createHash('sha256').update(readFileSync(join(dir, 'package-lock.json'))).digest('hex').slice(0, 16));
          if (!existsSync(join(deps, 'node_modules'))) {
            mkdirSync(deps, { recursive: true });
            for (const file of ['package.json', 'package-lock.json']) cpSync(join(dir, file), join(deps, file));
            run(deps, 'npm', 'ci', '--no-audit', '--no-fund');
          }
          symlinkSync(join(deps, 'node_modules'), join(dir, 'node_modules'));
          run(dir, 'npm', 'run', 'build');
          cpSync(join(dir, 'dist'), join(site, `${base}v/${version.n}`), { recursive: true });
        } catch (err) {
          console.log(`::warning::${name} 建置失敗，這次不放上網站：${err.message}`);
          return;
        }
      }
      list.push({ ...version, latest: i === 0 });
    });
  }
  // 最早的幾個版本只會切換到 ../ 或 ./beta/，在舊版本的網址下要轉到正確位置。
  const redirect = (path, to) => {
    mkdirSync(join(site, path), { recursive: true });
    writeFileSync(join(site, path, 'index.html'), `<!doctype html><meta charset="utf-8"><title>羽球分隊</title><meta http-equiv="refresh" content="0;url=${to}">`);
  };
  redirect('beta/v', '../../');
  for (const v of list) if (v.channel === 'stable' && !v.latest) redirect(`v/${v.n}/beta`, '../../../beta/');
  writeFileSync(join(site, 'versions.json'), JSON.stringify(list));
  console.log(list.map((v) => `${v.channel}-${v.n}${v.latest ? '（最新）' : ''}`).join('、'));
}

const [command, site] = process.argv.slice(2);
if (command === 'record') {
  record();
} else if (command === 'build' && site) {
  build(resolve(site));
} else {
  throw new Error('用法：record 或 build <site>');
}
