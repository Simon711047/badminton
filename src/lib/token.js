const DAY = 86400e3;

// 自動改版用的 Claude 權杖一年到期。到期前 30 天起回傳提醒文字，其他時候回傳空字串。
export function tokenNotice(expires, now = Date.now()) {
  const end = new Date(`${expires}T00:00:00`).getTime();
  if (!expires || Number.isNaN(end)) return '';
  const days = Math.ceil((end - now) / DAY);
  if (days > 30) return '';
  return days > 0 ? `Claude 權杖再 ${days} 天到期，到期後自動改版會停擺。` : 'Claude 權杖已到期，自動改版已停擺。';
}
