import { useState } from 'react';
import { createPortal } from 'react-dom';
import * as S from '../lib/session.js';
import { Icon, Sheet, useNow } from './common.jsx';
import Court from './Court.jsx';
import Rounds from './Rounds.jsx';
import useDrag from './useDrag.js';

const minutes = (ms) => Math.max(0, Math.floor(ms / 60000));

function SwapSheet({ session, target, id, onPick, onClose }) {
  const counts = S.gameCounts(session);
  const options = S.swapOptions(session, target, id);
  const groups = [
    [target.kind === 'live' ? '正在等的人' : '其他人', options.filter((o) => !o.same && (target.kind === 'plan' || o.court == null))],
    ['另一面場地的人', target.kind === 'live' ? options.filter((o) => !o.same && o.court != null) : []],
    ['對面的人（交換隊友）', options.filter((o) => o.same)],
  ];
  return (
    <Sheet title={`把${S.findPlayer(session, id)?.name}換成誰？`} onClose={onClose}>
      {groups.filter(([, list]) => list.length).map(([title, list]) => (
        <section key={title}>
          <h3>{title}</h3>
          <div className="picks">
            {list
              .sort((x, y) => counts.get(x.player.id).total - counts.get(y.player.id).total)
              .map(({ player, warnings }) => (
                <button key={player.id} onClick={() => onPick(player.id)}>
                  {player.name}
                  <small>共 {counts.get(player.id).total} 場</small>
                  {warnings.map((w) => <small key={w} className="warn">{w.replace(player.name, '')}</small>)}
                </button>
              ))}
          </div>
        </section>
      ))}
      {!options.length && <p className="muted">沒有可以換的人。</p>}
    </Sheet>
  );
}

const line = (m, name) => `${m.a.map(name).join('、')} 對 ${m.b.map(name).join('、')}`;

// 不方便拖的時候，點把手也能從清單挑要對調的那一組。
function GroupSheet({ session, target, name, onPick, onClose }) {
  return (
    <Sheet title="和哪一組對調？" onClose={onClose}>
      <p className="muted">{line(session.plan[target.index], name)}</p>
      <div className="picks groups">
        {S.groupOptions(session, target, Date.now()).map((o) => (
          <button key={o.index} onClick={() => onPick(o)}>
            {line(o.match, name)}
            <small>{S.clock(o.match.at)}・場地 {o.match.court}</small>
            {o.warnings.map((w) => <small key={w} className="warn">{w}</small>)}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

const planTarget = (id) => ({ kind: 'plan', index: +id.slice(5) });

export default function ScheduleTab({ session, act, tell, toast, go, onShare, onLine, ask }) {
  const now = useNow();
  const [swap, setSwap] = useState(null);
  const [moving, setMoving] = useState(null);
  const name = (id) => S.findPlayer(session, id)?.name || '（已移除）';
  const live = S.liveMatches(session);
  const idle = S.idleCourts(session);
  const counts = S.gameCounts(session);
  const waiting = S.bench(session)
    .map((p) => ({ ...p, wait: S.waitMinutes(session, p.id, now) }))
    .sort((x, y) => y.wait - x.wait);
  const lateOnes = session.players.filter((p) => p.status === 'late').sort((x, y) => (x.eta || 0) - (y.eta || 0));
  const last = !session.plan.length;
  const spare = S.spareRounds(session, now);
  const addRound = () => act(S.addRound, `已加一輪，共 ${S.roundList(session).length + 1} 輪`);
  const over = session.startedAt && now >= S.endOf(session);
  const alarm = S.longWait(session);
  const here = session.players.filter((p) => p.status === 'here').length;

  // 整組對調：會連打或重複上場時先提醒，由使用者決定。
  const exchange = (target, option, sure = false) => {
    setMoving(null);
    if (!option) return;
    if (option.blocked) return void toast(option.blocked);
    const run = () => act((s, t) => S.swapGroups(s, target, option.index, t), '兩組已對調，其他場次不變');
    if (target.kind === 'plan' && (sure || !option.warnings.length)) return void run();
    ask({
      title: target.kind === 'live' ? '換掉正在打的這一組？' : '確定要對調嗎？',
      body: [...option.warnings.map((w) => `${w}。`), target.kind === 'live' ? '這面場地會重新計時，原本的人改到對調的那一場。' : ''].join(''),
      action: '對調',
      onYes: run,
    });
  };
  const { drag, ghost, card } = useDrag({
    onDrop: (from, to) => {
      const toLive = to.startsWith('live-');
      const target = toLive ? { kind: 'live', matchId: to.slice(5) } : planTarget(to);
      exchange(target, S.groupOptions(session, target, Date.now()).find((o) => o.index === planTarget(from).index));
    },
  });
  const dragClass = (id) => (drag?.from === id ? 'dragging' : drag?.over === id ? 'over' : '');
  const swapped = (text) => (before, after) => (S.stoodIn(before, after) ? `${text}。原本排的人還在打，先由等候的人上場` : text);
  const finish = (ids, text, stop) => act((s, t) => S.finishMatches(s, ids, t, stop), swapped(text));

  if (session.players.length < 4) {
    return (
      <div className="empty">
        <h2>還差 {4 - session.players.length} 人才能排</h2>
        <p>先把今天會來的人加進名單，賽程會自動排好。</p>
        <button className="btn primary" onClick={() => go('roster')}>去加名單</button>
      </div>
    );
  }

  const pick = (target) => (id) => setSwap({ target, id });
  const doSwap = (y) => {
    const { target, id } = swap;
    setSwap(null);
    act(
      (s, t) => (target.kind === 'live' ? S.swapLive(s, id, y, t) : S.swapPlanned(s, target.index, id, y, t)),
      `${name(id)}換成${name(y)}`,
    );
  };

  return (
    <div className="schedule">
      <div className="toolbar">
        <button className="btn" onClick={onShare}><Icon name="share" />分享連結</button>
        <button className="btn" onClick={onLine}>複製到 LINE</button>
        <button
          className="btn"
          onClick={() =>
            ask({
              title: '重新排接下來的場次？',
              body: '打完和正在打的場次不會變，繳費紀錄也不受影響。手動換過的預排會重來。',
              action: '重新排',
              onYes: () => act(S.reshuffle, '已重新排接下來的場次'),
            })
          }
        >
          重新排
        </button>
      </div>

      {lateOnes.length > 0 && (
        <section className="late" aria-label="還沒到的人">
          {lateOnes.map((p) => (
            <div key={p.id} className={p.eta && now > p.eta && session.startedAt ? 'overdue' : ''}>
              <span>
                <b>{p.name}</b>
                {p.eta ? `預計 ${S.clock(p.eta)} 到` : '會晚到，時間未定'}
              </span>
              <button className="btn slim" onClick={() => tell((s, t) => S.setStatus(s, p.id, { status: 'late', eta: Math.max(p.eta || t, t) + 600000 }, t), `${p.name}再晚 10 分鐘`)}>
                晚 10 分
              </button>
              <button className="btn slim primary" onClick={() => tell((s, t) => S.setStatus(s, p.id, { status: 'here' }, t), `${p.name}到了`)}>
                到了
              </button>
            </div>
          ))}
        </section>
      )}

      {!session.startedAt ? (
        <section className="kickoff">
          <p>
            {S.clock(S.beginOf(session))} 開始，{session.settings.courts} 面場地，共 {S.roundList(session).length} 輪、{session.plan.length} 場。點名字可以換人，按住一組拖到另一組上可以對調。
          </p>
          <button className="btn primary big" disabled={here < 4} onClick={() => act(S.startSession, '開始打球')}>
            開始打球
          </button>
          {here < 4 && <p className="muted">到場的人不到 4 位，還不能開始。</p>}
        </section>
      ) : (
        <>
          <div className="courts">
            {live.map((m) => {
              const used = minutes(now - m.startedAt);
              return (
                <section key={m.id} data-group={`live-${m.id}`} className={`live ${dragClass(`live-${m.id}`)}`}>
                  <header>
                    <h2>場地 {m.court}</h2>
                    <span className={used >= session.settings.dur ? 'time up' : 'time'}>已打 {used} 分</span>
                  </header>
                  <Court match={m} name={name} onPick={pick({ kind: 'live', matchId: m.id })} />
                  <button className="btn primary big" onClick={() => finish([m.id], `場地 ${m.court} 打完了`)}>
                    {last || m.court > session.settings.courts ? '打完，結束這面' : '打完，換下一組'}
                  </button>
                  {over && !last && m.court <= session.settings.courts && (
                    <button className="btn" onClick={() => finish([m.id], `場地 ${m.court} 結束了`, true)}>時間到了，結束這面</button>
                  )}
                </section>
              );
            })}
            {idle.map((c) => (
              <section key={c} className="live idle">
                <header><h2>場地 {c}</h2><span className="time">空著</span></header>
                <p>{waiting.length < 4 ? `等候的人不到 4 位，目前 ${waiting.length} 位。` : last ? '排好的場次都打完了，還想打可以再加一場。' : '可以上場了。'}</p>
                <button className="btn big" disabled={waiting.length < 4} onClick={() => act((s, t) => S.startCourt(s, c, t), swapped(`場地 ${c} 開打`))}>
                  {last ? '加打一場' : '換下一組上場'}
                </button>
              </section>
            ))}
          </div>
          {live.length > 1 && (
            <button className="btn wide" onClick={() => finish(live.map((m) => m.id), last ? '所有場地都打完了' : '所有場地都換場了')}>
              {last ? '所有場地都打完了' : '所有場地同時換場'}
            </button>
          )}
          {spare > 0 && session.plan.length <= session.settings.courts && (
            <div className="notice">
              <p>進度比預計快，剩下的時間還可以再打 {spare} 輪。</p>
              <button className="btn wide" onClick={addRound}>＋ 加一輪</button>
            </div>
          )}
          {!last && <p className="up-next"><b>下一組</b>{line(session.plan[0], name)}</p>}
          <section>
            <h2>等候中 <small>{waiting.length} 人</small></h2>
            <div className="chips">
              {waiting.map((p) => (
                <span key={p.id} className={p.wait >= alarm ? 'chip long' : 'chip'}>
                  {p.name}
                  <small>等 {p.wait} 分・打了 {counts.get(p.id).done} 場</small>
                </span>
              ))}
              {!waiting.length && <p className="muted">沒有人在等。</p>}
            </div>
          </section>
        </>
      )}

      {session.plan.length + session.matches.length > 0 && (
        <section>
          <h2>全部賽程 <small>還沒打的時間為預估</small></h2>
          <Rounds
            view={session}
            name={name}
            started={!!session.startedAt}
            pick={(x) => pick({ kind: 'plan', index: x.index })}
            groupId={(x) => (x.state === 'plan' ? `plan-${x.index}` : undefined)}
            classOf={(x) => (x.state === 'plan' ? dragClass(`plan-${x.index}`) : '')}
            card={(x) => (x.state === 'plan' ? card(`plan-${x.index}`, line(x.match, name)) : undefined)}
            grip={(x) => (
              <button
                className="grip"
                aria-label={`場地 ${x.match.court} 這組和別組對調`}
                onClick={() => setMoving({ kind: 'plan', index: x.index })}
              >
                <Icon name="grip" />
              </button>
            )}
          />
          {session.startedAt && <button className="btn wide add-round" onClick={addRound}>＋ 最後面加一輪</button>}
        </section>
      )}
      {drag && createPortal(<div className="ghost" ref={ghost}><span>{drag.label}</span></div>, document.body)}
      {moving && <GroupSheet session={session} target={moving} name={name} onPick={(o) => exchange(moving, o, true)} onClose={() => setMoving(null)} />}
      {swap && <SwapSheet session={session} {...swap} onPick={doSwap} onClose={() => setSwap(null)} />}
    </div>
  );
}
