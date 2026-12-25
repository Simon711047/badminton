// 網址規則：最新穩定版 /、最新測試版 /beta/、舊版本 /v/編號/ 和 /beta/v/編號/。
export function placeOf(pathname) {
  const [, root, beta, n] = pathname.match(/^(.*?\/)(beta\/)?(?:v\/(\d+)\/)?(?:index\.html)?$/) || [null, '/'];
  return { root, channel: beta ? 'beta' : 'stable', n: n ? Number(n) : null };
}

export const versionUrl = (root, { channel, n, latest }) => `${root}${channel === 'beta' ? 'beta/' : ''}${latest ? '' : `v/${n}/`}`;

export const isCurrent = (place, v) => v.channel === place.channel && (place.n === null ? v.latest : v.n === place.n);
