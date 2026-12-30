import './shims/globals.ts';
import './demo.css';

const root = document.getElementById('root')!;
const say = (html: string) => { root.innerHTML = `<div class="demo-boot"><h1>如今也慢</h1>${html}</div>`; };
const RESET = 'mx-demo-reset';

/** 資料庫檔案一次只能由一個分頁使用，兩個分頁同時寫會弄壞 */
const lock = () => new Promise<boolean>((ok) => {
  if (!navigator.locks) return ok(true);
  void navigator.locks.request('manxin-demo', { ifAvailable: true }, (l) => (ok(!!l), l ? new Promise(() => {}) : undefined));
});
const dropDb = (name: string) => new Promise<void>((ok) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => ok(); });

async function boot() {
  say('<p>第一次打開要下載資料庫和手繪圖，請等一下。</p><i></i>');
  // 換身分或重新整理時，上一頁可能還沒放開
  let mine = await lock();
  for (let i = 0; !mine && i < 10; i++) { await new Promise((r) => setTimeout(r, 200)); mine = await lock(); }
  if (!mine) { say('<p>慢信展示版已經在另一個分頁打開了。請回到那個分頁，或把它關掉再重新整理。</p>'); return; }

  if (localStorage.getItem(RESET)) {
    for (const d of (await indexedDB.databases?.()) ?? []) if (d.name?.includes('manxin-demo')) await dropDb(d.name);
    for (const k of Object.keys(localStorage)) if (/^(mx-|manxin|slow-|nd-)/.test(k)) localStorage.removeItem(k);
  }
  const { startBackend, PEOPLE } = await import('./backend.ts');
  const back = await startBackend();
  const AS = 'mx-demo-as', want = sessionStorage.getItem(AS);
  sessionStorage.removeItem(AS);
  if (want) await back.loginAs(want);
  else if (!localStorage.getItem('mx-demo-ver')) { await back.loginAs(PEOPLE[0]!.email); localStorage.setItem('mx-demo-ver', '1'); }

  const answer = (method: string, url: string, body?: unknown, headers?: Record<string, string>) => back.handle({ method, url, body, headers });
  const { setFetch } = await import('../../web/src/api/client.ts');
  setFetch(async (url, init) => {
    const b = init?.body, body = typeof b === 'string' ? (JSON.parse(b) as unknown) : b ?? undefined;
    const r = await answer(init?.method ?? 'GET', String(url), body, init?.headers as Record<string, string>);
    return new Response(r.body as BodyInit | null, { status: r.status, headers: r.headers });
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => {
      const url = (e.data as { demoApi?: string })?.demoApi;
      if (url) void answer('GET', url).then((r) => e.ports[0]!.postMessage(r));
    });
    await navigator.serviceWorker.register('./sw.js').then(() => Promise.race([
      navigator.serviceWorker.controller ? null : new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true })),
      new Promise((ok) => setTimeout(ok, 3000)),
    ])).catch((e) => console.warn('附件圖片可能無法顯示', e));
  }
  // 附件「在新分頁開啟」：新分頁裡沒有後端，先把檔案讀出來再開
  document.addEventListener('click', (e) => {
    const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[target="_blank"][href^="/api/"]');
    if (!a) return;
    e.preventDefault();
    void answer('GET', a.getAttribute('href')!).then((r) => window.open(URL.createObjectURL(new Blob([r.body as BlobPart], { type: r.headers['content-type'] })), '_blank'));
  }, true);
  root.innerHTML = '';
  await import('../../web/src/main.tsx');
  bar(PEOPLE, await back.me());
}

function bar(people: { email: string; name: string; role: string }[], me: string | null) {
  const el = document.createElement('aside'), who = people.find((p) => p.email === me);
  el.className = 'demo-bar';
  const go = (email: string) => { sessionStorage.setItem('mx-demo-as', email); location.hash = email === people[1]!.email ? '#/inbox' : '#/'; location.reload(); };
  el.innerHTML = `<button type="button" aria-expanded="false" aria-controls="demo-menu">展示版${who ? `・${who.name}` : ''}</button><div id="demo-menu" hidden><p>這是慢信的展示版。信不會真的寄出，資料只存在你的瀏覽器裡。</p><p>想看完整流程：以阿哲寄一封信給小雯，右下角的蛋糕可以快轉時間，再換成小雯拆信。</p></div>`;
  const btn = el.querySelector('button')!, menu = el.querySelector('div')!;
  const show = (on: boolean) => { menu.hidden = !on; btn.setAttribute('aria-expanded', String(on)); };
  const act = (t: string, f: () => void) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = f; menu.append(b); };
  for (const p of people) if (p.email !== me) act(`換成${p.name}（${p.role}）`, () => go(p.email));
  act('看信箱通知', () => { location.hash = '#/mailbox'; show(false); });
  act('重新開始', () => { if (confirm('要清掉你在展示版寫過的信，全部重新開始嗎？')) { localStorage.setItem(RESET, '1'); location.hash = '#/'; location.reload(); } });
  btn.onclick = () => show(menu.hidden);
  document.addEventListener('pointerdown', (e) => { if (!el.contains(e.target as Node)) show(false); });
  // 書桌、郵局、拆信的畫面鋪滿整頁，底部有鍵盤和工具，按鈕移到上面
  const turn = document.createElement('p'); turn.className = 'demo-turn'; turn.textContent = '把手機轉橫，信紙和鍵盤會大一點。';
  const root = document.documentElement;
  const place = () => {
    const h = location.hash, up = /^#\/(desk|post|r\/)/.test(h);
    root.classList.toggle('demo-up', up); root.classList.toggle('demo-cover', /^(#\/?)?$/.test(h)); root.classList.toggle('demo-desk', /^#\/desk/.test(h)); root.classList.toggle('demo-post', /^#\/post/.test(h));
    // 「回封面」的小房子會隨視窗大小移動，按鈕接在它右邊，不要蓋到
    const r = up ? document.querySelector('.nd-home, .nd-page-home')?.getBoundingClientRect() : undefined, near = r && r.width > 0 && r.top < 60;
    root.style.setProperty('--demo-x', `${near ? Math.round(r.right + 10) : 62}px`); root.style.setProperty('--demo-y', `${near ? Math.max(6, Math.round(r.top + r.height / 2 - 22)) : 6}px`);
    root.style.setProperty('--demo-w', `${el.offsetWidth}px`);
  };
  addEventListener('hashchange', place); addEventListener('resize', place); addEventListener('popstate', place); setInterval(place, 500); place();
  document.body.append(el, turn); place();
}

boot().catch((e: Error) => { console.error(e); say('<p>展示版沒辦法在這個瀏覽器啟動。請換最新版的 Chrome、Edge、Firefox 或 Safari，並關掉無痕模式再試。</p>'); });
