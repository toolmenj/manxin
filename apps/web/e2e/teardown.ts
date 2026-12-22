/**
 * 端到端測試跑完：清掉開發伺服器的頻率限制計數。
 * 測試會登入很多次，而本機所有請求的 IP 都是 127.0.0.1；不清的話，測試完自己手動試就會被「太頻繁了」擋住。
 */
export default async function teardown() {
  await fetch('http://127.0.0.1:3000/dev/rate-limits/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => undefined);
}
