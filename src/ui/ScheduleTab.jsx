import { useState } from 'react';
import * as S from '../lib/session.js';
import { Icon, Sheet, useNow } from './common.jsx';
import Court from './Court.jsx';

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
              .map(({ player }) => (
                <button key={player.id} onClick={() => onPick(player.id)}>
                  {player.name}
                  <small>共 {counts.get(player.id).total} 場</small>
                </button>
              ))}
          </div>
        </section>
      ))}
      {!options.length && <p className="muted">沒有可以換的人。</p>}
    </Sheet>
  );
}

export default function ScheduleTab({ session, act, go, onShare, onLine, ask }) {
  const now = useNow();
  const [swap, setSwap] = useState(null);
  const name = (id) => S.findPlayer(session, id)?.name || '（已移除）';
  const live = S.liveMatches(session);
  const idle = S.idleCourts(session);
  const counts = S.gameCounts(session);
  const waiting = S.bench(session)
    .map((p) => ({ ...p, wait: S.waitMinutes(session, p.id, now) }))
    .sort((x, y) => y.wait - x.wait);
  const lateOnes = session.players.filter((p) => p.status === 'late').sort((x, y) => (x.eta || 0) - (y.eta || 0));
  const done = session.matches.filter((m) => m.endedAt != null).sort((x, y) => y.endedAt - x.endedAt);
  const over = session.startedAt && now >= S.endOf(session);
  const alarm = S.longWait(session);
  const here = session.players.filter((p) => p.status === 'here').length;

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
              <button className="btn slim" onClick={() => act((s, t) => S.setStatus(s, p.id, { status: 'late', eta: Math.max(p.eta || t, t) + 600000 }, t), `${p.name}再晚 10 分鐘`)}>
                晚 10 分
              </button>
              <button className="btn slim primary" onClick={() => act((s, t) => S.setStatus(s, p.id, { status: 'here' }, t), `${p.name}到了`)}>
                到了
              </button>
            </div>
          ))}
        </section>
      )}

      {!session.startedAt ? (
        <section className="kickoff">
          <p>
            {S.clock(S.beginOf(session))} 開始，{session.settings.courts} 面場地，預排 {session.plan.length} 場。點名字可以先換人。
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
                <section key={m.id} className="live">
                  <header>
                    <h2>場地 {m.court}</h2>
                    <span className={used >= session.settings.dur ? 'time up' : 'time'}>已打 {used} 分</span>
                  </header>
                  <Court match={m} name={name} onPick={pick({ kind: 'live', matchId: m.id })} />
                  <button className="btn primary big" onClick={() => act((s, t) => S.finishMatches(s, [m.id], t), `場地 ${m.court} 打完了`)}>
                    {over || m.court > session.settings.courts ? '打完，結束這面' : '打完，換下一組'}
                  </button>
                </section>
              );
            })}
            {idle.map((c) => (
              <section key={c} className="live idle">
                <header><h2>場地 {c}</h2><span className="time">空著</span></header>
                <p>{waiting.length >= 4 ? (over ? '活動時間到了，還想打可以再開一場。' : '可以上場了。') : `等候的人不到 4 位，目前 ${waiting.length} 位。`}</p>
                <button className="btn big" disabled={waiting.length < 4} onClick={() => act((s, t) => S.startCourt(s, c, t), `場地 ${c} 開打`)}>
                  排一組上場
                </button>
              </section>
            ))}
          </div>
          {live.length > 1 && (
            <button className="btn wide" onClick={() => act((s, t) => S.finishMatches(s, live.map((m) => m.id), t), '所有場地都換場了')}>
              所有場地同時換場
            </button>
          )}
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

      {session.plan.length > 0 && (
        <section>
          <h2>{session.startedAt ? '接下來' : '預排'} <small>時間為預估，會依實際打完的順序調整</small></h2>
          <ol className="plan">
            {session.plan.map((m, i) => (
              <li key={i} className={i === 0 && session.startedAt ? 'next' : ''}>
                <div className="when">
                  <b>{i === 0 && session.startedAt ? '下一組' : S.clock(m.at)}</b>
                  <span>{i === 0 && session.startedAt ? `約 ${S.clock(m.at)}` : `場地 ${m.court}`}</span>
                  {m.pinned && <span title="手動調整過"><Icon name="pin" /></span>}
                </div>
                <Court small match={m} name={name} onPick={pick({ kind: 'plan', index: i })} />
              </li>
            ))}
          </ol>
        </section>
      )}

      {done.length > 0 && (
        <details>
          <summary>已打完 {done.length} 場</summary>
          <ol className="plan done">
            {done.map((m) => (
              <li key={m.id}>
                <div className="when"><b>{S.clock(m.startedAt)}</b><span>場地 {m.court}・{minutes(m.endedAt - m.startedAt)} 分</span></div>
                <Court small match={m} name={name} />
              </li>
            ))}
          </ol>
        </details>
      )}
      {swap && <SwapSheet session={session} {...swap} onPick={doSwap} onClose={() => setSwap(null)} />}
    </div>
  );
}
