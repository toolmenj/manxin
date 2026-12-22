/**
 * 收信：收件人的信箱（D-024）。
 * 用收到信的那個信箱登入，就看得到所有寄給你、已經送達的信（GET /inbox），換瀏覽器也找得到。
 * 另外補上這個瀏覽器開過、但不是寄給目前登入信箱的開信連結。
 */
import type { InboxItemDTO } from '@manxin/shared';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { T, TT } from '../newdesk/i18n.ts';
import { api } from '../api/client.ts';
import { Empty } from '../components/common.tsx';
import { knownTokens } from '../lib/prefs.ts';
import { fmt } from '../lib/time.ts';
import { useApp } from '../state/app.tsx';

interface Item {
  token: string;
  no: string;
  opened: boolean;
  fromName: string;
  postcard: boolean;
  office: string;
  sentAt: number;
  /** true：寄給目前登入的信箱；false：這個瀏覽器開過的別的連結 */
  mine: boolean;
}

const tokenOf = (link: string) => link.replace(/^\/r\//, '');

/** 把信箱的清單全部取回來（含這個瀏覽器開過的別的連結）。 */
async function loadInbox(signedIn: boolean): Promise<Item[]> {
  const box: InboxItemDTO[] = signedIn ? await api.inbox().then((r) => r.letters).catch(() => []) : [];
  const out: Item[] = box.map((l) => ({
    token: tokenOf(l.link),
    no: l.no,
    opened: l.opened,
    fromName: l.fromName,
    postcard: l.postcard,
    office: '',
    sentAt: l.sentAt,
    mine: true,
  }));
  const seen = new Set(out.map((x) => x.no));
  await Promise.all(
    Object.entries(knownTokens())
      .filter(([no]) => !seen.has(no))
      .map(async ([no, token]) => {
        try {
          const r = await api.recv(token);
          out.push({ token, no, opened: r.recv.opened, fromName: r.fromName, postcard: r.pkg.env === 'card', office: r.office, sentAt: r.sentAt, mine: false });
        } catch {
          /* 連結失效（改寄、退回）就不列 */
        }
      }),
  );
  out.sort((a, b) => b.sentAt - a.sentAt);
  return out;
}

/** 換到收信頁之前先取好清單（App.tsx 換頁時呼叫），進去就是完整的，不用看「打開信箱…」等半天。只用一次、半分鐘內有效 */
let pre: { signedIn: boolean; at: number; items: Promise<Item[]> } | null = null;
export function prefetchInbox(signedIn: boolean): Promise<unknown> {
  const items = loadInbox(signedIn);
  pre = { signedIn, at: Date.now(), items };
  return items;
}
const takeInbox = (signedIn: boolean): Promise<Item[]> | null => {
  const p = pre;
  pre = null;
  return p && p.signedIn === signedIn && Date.now() - p.at < 30000 ? p.items : null;
};

function useInbox(): Item[] | null {
  const app = useApp();
  const [items, setItems] = useState<Item[] | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const out = await (takeInbox(!!app.user) ?? loadInbox(!!app.user));
      if (alive) setItems(out);
    })();
    return () => {
      alive = false;
    };
  }, [app.user, app.timeVersion]);
  return items;
}

function Row({ x, pressed, onClick }: { x: Item; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" className="ship" data-rv={x.no} aria-pressed={pressed} onClick={onClick}>
      <span className="row">
        <b>{TT('{x}寄來的{y}', { x: x.fromName || T('有人'), y: T(x.postcard ? '明信片' : '信') })}</b>
      </span>
      <span className="row">
        <span>{x.mine ? T('寄到你的信箱') : T('這個瀏覽器開過的連結')}</span>
        <span className={'chip ' + (x.opened ? 'ok' : 'warn')}>{x.opened ? T('已打開') : T('未打開')}</span>
      </span>
      <span className="row">
        <span>{TT('{x} 寄出', { x: fmt(x.sentAt, { time: false }) })}</span>
      </span>
    </button>
  );
}

export function InboxList({ current }: { current?: string }) {
  const nav = useNavigate();
  const items = useInbox();
  if (!items || !items.length) return <div className="col" />;
  return (
    <div className="col">
      <span className="label">{T('你的信箱')}</span>
      <div className="ships">
        {items.map((x) => (
          <Row key={x.token} x={x} pressed={x.token === current} onClick={() => nav('/r/' + x.token)} />
        ))}
      </div>
    </div>
  );
}

export function InboxPage() {
  const app = useApp();
  const nav = useNavigate();
  const items = useInbox();
  const [sel, setSel] = useState<string | null>(null);
  if (!items) return <p className="hint">{T('打開信箱…')}</p>;
  if (!items.length)
    return (
      <Empty title={T('還沒有來信')}>
        <p>
          {TT('寄給 {x} 的信送到後會顯示在這裡，也會寄通知給你。', { x: app.user?.email ?? T('你') })}
          {app.devOffset !== null && T(' 開發時可以用右上角的「快轉」讓時間往前走。')}
        </p>
      </Empty>
    );
  const s = items.find((x) => x.token === sel) ?? items[0]!;
  return (
    <div className="track-grid">
      <div className="col">
        <span className="label">{T('你的信箱')}</span>
        <div className="ships">
          {items.map((x) => (
            <Row key={x.token} x={x} pressed={x.token === s.token} onClick={() => setSel(x.token)} />
          ))}
        </div>
      </div>
      <div className="detail" id="rvDetail">
        <div className="mailbody panel">
          <h3>{TT('你有一封{x}', { x: T(s.postcard ? '明信片' : '信') })}</h3>
          <p>
            {TT('{x}寄來的{y}，{z}{w}寄出，現在送到了。', { x: s.fromName || T('有個人'), y: T(s.postcard ? '明信片' : '信'), z: fmt(s.sentAt, { time: false }), w: s.office ? TT('從{x}', { x: T(s.office) }) : '' })}
          </p>
          <p>{T('信要自己打開。點下面的按鈕。')}</p>
          <div>
            <button type="button" className="btn primary" id="rvEnter" onClick={() => nav('/r/' + s.token)}>
              {T('去打開')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
