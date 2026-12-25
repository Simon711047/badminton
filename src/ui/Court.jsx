// 一面場地。onPick 有給時，點名字可以換人。
export default function Court({ match, name, onPick, small }) {
  const team = (ids, side) => (
    <div className={`team ${side}`}>
      {ids.map((id) =>
        onPick ? (
          <button key={id} onClick={() => onPick(id)} aria-label={`更換 ${name(id)}`}>{name(id)}</button>
        ) : (
          <span key={id}>{name(id)}</span>
        ),
      )}
    </div>
  );
  return (
    <div className={`court ${small ? 'small' : ''}`}>
      {team(match.a, 'left')}
      <i aria-label="對" />
      {team(match.b, 'right')}
    </div>
  );
}
