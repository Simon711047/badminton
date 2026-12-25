import * as S from '../lib/session.js';
import { copyText, TypeTag } from './common.jsx';

export default function PayTab({ session, act, toast, go }) {
  const people = [...session.players].sort((x, y) => x.paid - y.paid);
  const unpaid = people.filter((p) => !p.paid);
  if (!people.length) {
    return (
      <div className="empty">
        <h2>今天還沒有名單</h2>
        <button className="btn primary" onClick={() => go('roster')}>去加名單</button>
      </div>
    );
  }
  return (
    <div className="pay">
      <div className="heading">
        <h2>{unpaid.length ? `還有 ${unpaid.length} 人未繳` : '全部繳清了'} <small>共 {people.length} 人</small></h2>
        {unpaid.length > 0 && (
          <button className="btn slim" onClick={async () => toast((await copyText(`尚未繳費：${unpaid.map((p) => p.name).join('、')}`)) ? '已複製未繳名單' : '複製失敗')}>
            複製名單
          </button>
        )}
      </div>
      <ul className="list">
        {people.map((p) => (
          <li key={p.id}>
            <button aria-pressed={p.paid} onClick={() => act((s, t) => S.updatePlayer(s, p.id, { paid: !p.paid }, t), `${p.name}：${p.paid ? '未繳' : '已繳'}`)}>
              <b>{p.name}</b>
              <TypeTag type={p.type} />
              <span className={`paid ${p.paid ? 'yes' : ''}`}>{p.paid ? '已繳' : '未繳'}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="muted">長租加入時預設已繳，臨打預設未繳。繳費狀態不會出現在分享的賽程裡。</p>
    </div>
  );
}
