import { clock, roundList } from '../lib/session.js';
import { Icon } from './common.jsx';
import Court from './Court.jsx';

const STATE = { done: '打完', live: '正在打', plan: '' };

/** 整份賽程，一輪一輪列出來。打完的留在原位變淡。球友看的畫面也用這個。 */
export default function Rounds({ view, name, started, classOf = () => '', pick, grip, card, groupId }) {
  return roundList(view).map((round, i) => (
    <section key={i} className="round">
      <h3>
        第 {i + 1} 輪 <small>{round.some((x) => x.state !== 'plan') ? '' : '約 '}{clock(Math.min(...round.map((x) => x.at)))}</small>
      </h3>
      <ol className="plan">
        {round.map((x) => {
          const next = started && x.index === 0;
          return (
            <li key={x.match.id ?? `${x.state}${x.index ?? x.match.court}`} data-group={groupId?.(x)} {...card?.(x)} className={`is-${x.state} ${next ? 'next' : ''} ${classOf(x)}`}>
              <div className="when">
                <b>場地 {x.match.court}</b>
                {(next || STATE[x.state]) && <span>{next ? '下一組' : STATE[x.state]}</span>}
                {x.match.pinned && <span title="手動調整過"><Icon name="pin" /></span>}
                {x.state === 'plan' && grip?.(x)}
              </div>
              <Court small match={x.match} name={name} onPick={x.state === 'plan' ? pick?.(x) : undefined} />
            </li>
          );
        })}
      </ol>
    </section>
  ));
}
