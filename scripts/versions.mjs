// 版本歷史。每個版本是一個標籤：stable-1、stable-2…（穩定版）和 beta-1、beta-2…（測試版）。
// 用法：node scripts/versions.mjs tag            main 或 beta 的畫面程式有變動時，加上新的版本標籤
//       node scripts/versions.mjs build <site>   把舊版本建置到 <site>/v/編號/ 和 <site>/beta/v/編號/，並寫出 versions.json
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const KEEP = 10; // 每種版本在網站上保留最近幾個，更早的仍留在標籤裡
const APP = ['src', 'public', 'index.html', 'package-lock.json'];
// 開始記錄版本之前就有的版本，第一次執行時補上標籤
const EARLY = [
  ['stable-1', '3729c5f', '新版網站上線'],
  ['beta-1', '3729c5f', '新版網站上線'],
  ['beta-2', '02bb86d', '重複的對手和隊友盡量隔一小時以上'],
  ['beta-3', '6395d6a', 'Claude 權杖快到期時提醒管理者'],
];
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const lines = (text) => text.split('\n').filter(Boolean);
const run = (cwd, cmd, ...args) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });

const tags = (channel) =>
  lines(git('tag', '-l', `${channel}-*`, '--format=%(refname:short)%09%(taggerdate:iso-strict)%09%(contents:subject)'))
    .map((line) => {
      const [name, date, note] = line.split('\t');
      return { name, channel, n: Number(name.slice(channel.length + 1)), date, note };
    })
    .filter((v) => Number.isInteger(v.n))
    .sort((a, b) => b.n - a.n);

function push(name, note, ref) {
  git('tag', '-a', name, '-m', note, ref);
  git('push', 'origin', `refs/tags/${name}`);
  console.log(`新增 ${name}：${note}`);
}

function tag(channel, ref) {
  const [last] = tags(channel);
  if (last && !git('diff', '--name-only', last.name, ref, '--', ...APP)) return;
  const changes = last ? lines(git('log', '--no-merges', '--format=%s', `${last.name}..${ref}`, '--', ...APP)) : [];
  let note = (changes.length ? changes : [git('log', '-1', '--format=%s', ref)]).map((s) => s.replace(/^測試版：/, '')).join('；');
  if (channel === 'stable') {
    // 穩定版的說明，列出這次一起升上來的測試版修改
    const merged = lines(git('tag', '-l', 'beta-*', '--merged', ref, ...(last ? ['--no-merged', last.name] : []), '--format=%(contents:subject)'));
    if (merged.length) note = merged.join('；');
  }
  push(`${channel}-${(last?.n || 0) + 1}`, note.slice(0, 300), ref);
}

function build(site) {
  const work = mkdtempSync(join(tmpdir(), 'versions-'));
  const list = [];
  for (const [channel, base] of [['stable', ''], ['beta', 'beta/']]) {
    tags(channel).slice(0, KEEP).forEach(({ name, ...version }, i) => {
      if (i > 0) {
        try {
          const dir = join(work, name);
          git('worktree', 'add', '--detach', dir, name);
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
if (command === 'tag') {
  if (!git('tag', '-l', 'stable-*', 'beta-*')) for (const [name, ref, note] of EARLY) push(name, note, ref);
  tag('beta', 'origin/beta');
  tag('stable', 'origin/main');
} else if (command === 'build' && site) {
  build(resolve(site));
} else {
  throw new Error('用法：tag 或 build <site>');
}
