/**
 * 追蹤：單號查詢、時間軸、計算明細、改收件信箱、退件郵戳。
 * 狀態、事件、送達時間、可改次數全部用後端回傳的結果；前端不重算。
 * 沒登入（或不是自己寄的）時，用公開查詢 GET /track/:no，信箱會遮起來。
 */
import type { SheetDTO, ShipState, ShipmentDTO, TrackDTO } from '@manxin/shared';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, isApiError, type OutboxMail } from '../api/client.ts';
import { Empty, Html } from '../components/common.tsx';
import { TrackMap } from '../components/TrackMap.tsx';
import { returnPostmarkSVG } from '../lib/art.ts';
import { fmt, hrs } from '../lib/time.ts';
import { okMail, spaced } from '../lib/util.ts';
import { deliveryLinks, useApp } from '../state/app.tsx';
import { T, TE, TT } from '../newdesk/i18n.ts';
import { SentLetterView } from '../newdesk/SentLetterView.tsx';

export const STATE: Record<ShipState, [string, string]> = {
  transit: ['運送中', 'go'],
  rerouting: ['改寄中', 'go'],
  waiting: ['已送達・未簽收', 'warn'],
  signed: ['已簽收', 'ok'],
  returned: ['已退回', 'bad'],
};

export function TrackPage() {
  const app = useApp();
  const nav = useNavigate();
  const { no: paramNo } = useParams();
  const [ships, setShips] = useState<ShipmentDTO[] | null>(null);
  const [pub, setPub] = useState<TrackDTO | null>(null);
  const [q, setQ] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (app.user) {
      try {
        setShips((await api.shipments()).shipments);
      } catch (e) {
        setErr((e as Error).message);
      }
    } else setShips([]);
  }, [app.user]);

  useEffect(() => {
    void load();
    // 分頁在背景時不輪詢（review M14）
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 60_000);
    return () => clearInterval(t);
  }, [load, app.timeVersion]);

  // 網址上的單號不是自己寄的：用公開查詢
  useEffect(() => {
    if (!paramNo || !ships) return;
    const no = paramNo.toUpperCase();
    if (ships.some((s) => s.no === no)) {
      setPub(null);
      return;
    }
    api
      .track(no)
      .then(setPub)
      .catch((e) => {
        setPub(null);
        app.toast(isApiError(e, 'NOT_FOUND') ? T('找不到這個單號。') : (e as Error).message);
      });
  }, [paramNo, ships, app.timeVersion, app]);

  const search = () => {
    const v = q.replace(/\s/g, '').toUpperCase();
    if (!v) return;
    nav('/track/' + v);
  };

  if (err) return <Empty title={T('查不到')}>{err}</Empty>;
  if (!ships) return <p className="hint">{T('查詢中…')}</p>;
  if (!ships.length && !pub && !paramNo && app.user)
    return (
      <Empty title={T('還沒寄過信')}>
        <button type="button" className="btn primary" onClick={() => nav('/desk')}>
          {T('去書桌')}
        </button>
      </Empty>
    );

  const sel = (paramNo && ships.find((s) => s.no === paramNo.toUpperCase())) || (!pub ? ships[0] : undefined);

  return (
    <div className="track-grid">
      <div className="col">
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <input id="q" placeholder={T('輸入單號，例如 RR12345678 9SS')} aria-label={T('查詢單號')} value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="submit" className="btn" id="qBtn">
            {T('查詢')}
          </button>
        </form>
        <div className="ships">
          {ships.map((s) => {
            const [l, c] = STATE[s.state];
            return (
              <button key={s.no} type="button" className="ship" data-no={s.no} aria-pressed={sel?.no === s.no} onClick={() => nav('/track/' + s.no)}>
                <span className="row">
                  <span className="no">{spaced(s.no)}</span>
                </span>
                <span className="row">
                  <span>{TT('給 {x}', { x: s.env.toName || s.env.toEmail })}</span>
                  <span className={'chip ' + c}>{T(l)}</span>
                </span>
              </button>
            );
          })}
          {!app.user && <p className="hint">{T('登入後，這裡會列出寄過的信。沒登入也能用單號查，信箱會遮住。')}</p>}
        </div>
      </div>
      {sel ? <ShipDetail key={sel.no} ship={sel} onShip={(s) => setShips((x) => x?.map((y) => (y.no === s.no ? s : y)) ?? null)} /> : pub ? <PublicDetail t={pub} /> : <div className="detail" />}
    </div>
  );
}

/** 上面一張地圖畫路線與目前狀態（components/TrackMap.tsx） */
function Route({ stops, reached, state }: { stops: string[]; reached: number; state: ShipState }) {
  return <TrackMap stops={stops} reached={reached} state={state} label={T(STATE[state][0])} />;
}

/** 下面一條直的時間線，由新到舊：最新的一筆最醒目，每筆是「發生什麼事＋時間」，底下一行地點 */
function Timeline({ events }: { events: TrackDTO['events'] }) {
  return (
    <div className="section">
      <span className="label">{T('物流紀錄')}</span>
      <ul className="tl tl-v">
        {events.map((e, i) => (
          <li key={i} className={(e.k || '') + (i === 0 ? ' latest' : '')}>
            <div className="tl-head">
              <span className="tx">{TE(e.tx)}</span>
              <time>{fmt(e.t)}</time>
            </div>
            <div className="pl">{TE(e.pl)}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PublicDetail({ t }: { t: TrackDTO }) {
  const [lab, cls] = STATE[t.state];
  return (
    <div className="detail">
      <div className="dhead">
        <div>
          <span className="label">{T('虛擬快遞單號')}</span>
          <div className="bigno">{spaced(t.no)}</div>
        </div>
        <span className={'chip ' + cls}>{T(lab)}</span>
      </div>
      <p className="hint">{T('信箱已遮住。寄件人登入後能看完整資料、改收件信箱。')}</p>
      <Route stops={t.stops} reached={t.reached} state={t.state} />
      <Timeline events={t.events} />
    </div>
  );
}

function ShipDetail({ ship, onShip }: { ship: ShipmentDTO; onShip: (s: ShipmentDTO) => void }) {
  const app = useApp();
  const nav = useNavigate();
  const { toast } = app;
  const [viewing, setViewing] = useState<SheetDTO | null>(null);
  const [newMail, setNewMail] = useState(ship.curEmail);
  const [mails, setMails] = useState<OutboxMail[] | null>(null);
  const [recvLink, setRecvLink] = useState<string | null>(null);
  const st = ship.state;
  const [lab, cls] = STATE[st];

  // 開發環境：寄件人信箱裡跟這張單號有關的通知、收件人的開信連結
  useEffect(() => {
    api.dev
      .outbox(ship.env.fromEmail, 200)
      .then((r) => setMails(r.mails.filter((m) => m.meta?.no === ship.no && m.meta?.kind !== 'deliver')))
      .catch(() => setMails(null));
    if (st === 'waiting')
      deliveryLinks(ship.curEmail)
        .then((ls) => setRecvLink(ls.find((l) => l.no === ship.no)?.token ?? null))
        .catch(() => setRecvLink(null));
  }, [ship.no, ship.env.fromEmail, ship.curEmail, st, app.timeVersion]);

  const showLetter = async () => {
    try {
      const L = await api.getLetter(ship.letterId);
      setViewing(L.sheet);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const edit = async () => {
    const v = newMail.trim();
    if (!okMail(v)) {
      toast(T('信箱要寫成 name@example.com 這樣。'));
      return;
    }
    if (v === ship.curEmail) {
      toast(T('和原本的信箱一樣。'));
      return;
    }
    try {
      const s = await api.editRecipientEmail(ship.no, v);
      onShip(s);
      toast(TT('改好了，會重新投遞到 {x}', { x: v }));
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const remindLast = ship.reminded48;

  return (
    <div className="detail">
      {viewing && <SentLetterView sheet={viewing} onClose={() => setViewing(null)} />}
      <div className="dhead">
        <div>
          <span className="label">{T('虛擬快遞單號')}</span>
          <div className="bigno">{spaced(ship.no)}</div>
        </div>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span className={'chip ' + cls}>{T(lab)}</span>
          <button
            type="button"
            className="btn small"
            id="cpNo"
            onClick={() =>
              navigator.clipboard?.writeText(ship.no).then(
                () => toast(T('單號已複製。')),
                () => toast(TT('複製不了。手動選取：{x}', { x: ship.no })),
              ) ?? toast(TT('複製不了。手動選取：{x}', { x: ship.no }))
            }
          >
            {T('複製單號')}
          </button>
          <button type="button" className="btn small" id="viewL" onClick={() => void showLetter()}>
            {T('看信')}
          </button>
        </span>
      </div>
      <div className="kv">
        <div>
          <span className="label">{T('交寄')}</span>
          <b>{fmt(ship.sentAt)}</b>
        </div>
        <div>
          <span className="label">{ship.deliverAt ? T('送達') : T('預計送達')}</span>
          <b>{ship.deliverAt ? fmt(ship.deliverAt) : T('到了才知道')}</b>
        </div>
        <div>
          <span className="label">{T('寄件人')}</span>
          <span>
            {ship.env.fromName || ''} {ship.env.fromEmail}
          </span>
        </div>
        <div>
          <span className="label">{T('收件人')}</span>
          <span>
            {ship.env.toName || ''} {ship.curEmail}
          </span>
        </div>
      </div>
      <Route stops={ship.stops} reached={ship.reached} state={st} />
      {st === 'returned' && ship.returnPostmark && (
        <div className="returned">
          <div className="mini-env">
            <Html className="pm" html={returnPostmarkSVG(ship.returnPostmark, ship.no)} />
            <span style={{ fontSize: 12, opacity: 0.75 }}>{T('退回')}</span>
            <span>{TT('{x} 收', { x: ship.env.fromName || ship.env.fromEmail })}</span>
          </div>
          <p className="hint" style={{ maxWidth: '36ch' }}>
            {TT('郵戳地名是目的地「{x}」。', { x: ship.returnPostmark.place })}
          </p>
        </div>
      )}
      {(st === 'waiting' || st === 'rerouting') && (
        <div className="section">
          <div className="editbox">
            {st === 'waiting' ? (
              recvLink ? (
                <button type="button" className="btn" id="signBtn" onClick={() => nav('/r/' + recvLink)}>
                  {T('去收件人信箱')}
                </button>
              ) : (
                <span className="hint">{T('已投進收件人的信箱，等對方打開。')}</span>
              )
            ) : (
              <span className="hint">{TT('改寄中，{x} 重新投遞。', { x: fmt(ship.curDeliver) })}</span>
            )}
          </div>
          {ship.editsLeft > 0 && (
            <div className="editbox">
              <input id="newMail" type="email" placeholder={T('正確的收件信箱')} value={newMail} onChange={(e) => setNewMail(e.target.value)} />
              <button type="button" className="btn primary" id="editBtn" onClick={() => void edit()}>
                {T('改信箱並重寄')}
              </button>
              <span className="hint">
                {TT('剩 {x} 次', { x: ship.editsLeft })}
                {remindLast ? T('，這是最後一次') : ''}
              </span>
            </div>
          )}
        </div>
      )}
      <Timeline events={ship.events} />
      <div className="section">
        <span className="label">{T('寄件人信箱')}{mails ? T('（本機信箱，開發用）') : ''}</span>
        <div className="inbox">
          {mails && mails.length ? (
            mails.map((m) => (
              <div key={m.id} className="mail">
                <span className="m">
                  {TT('{x}・寄給 {y}', { x: fmt(m.createdAt), y: m.to })}
                </span>
                <span className="s">{m.subject}</span>
                <span>{m.text.split('\n')[0]}</span>
              </div>
            ))
          ) : (
            <p className="hint">{mails ? T('目前沒有通知。') : TT('提醒和退信會寄到 {x}。', { x: ship.env.fromEmail })}</p>
          )}
        </div>
      </div>
      <div className="calc">
        <b style={{ fontFamily: 'var(--ui)' }}>{T('送達時間怎麼算的')}</b>
        {ship.calc ? (
          <ol>
            <li>
              {T('交寄後最近的發車班次：')}<b>{fmt(ship.calc.start)}</b>{T('（每日 12:00／15:00／18:00，週末與假日不發車）')}
            </li>
            <li>
              {T('基礎時間：')}<b>{TT('{x} 天', { x: ship.calc.base })}</b>（{ship.calc.baseWhy.split('，').map((w, i) => T((i ? '，' : '') + w)).join('')}）
            </li>
            <li>
              {T('延遲：隨機 ')}<b>{hrs(ship.calc.randDelay)}</b>{T('，天氣 ')}<b>{hrs(ship.calc.wDelay)}</b>
            </li>
            <li>
              {T('原始到達 ')}<b>{fmt(ship.calc.raw)}</b>
              {ship.calc.raw !== ship.calc.deliver ? (
                <>
                  {T('，碰上下班或休假，順延到 ')}<b>{fmt(ship.calc.deliver)}</b>
                </>
              ) : (
                T('，在上班時間內')
              )}
            </li>
          </ol>
        ) : (
          <ol>
            <li>{T('從交寄後最近的一班車出發（每日 12:00／15:00／18:00，週末與假日不發車）。')}</li>
            <li>{T('基礎天數看兩地距離；再加上 48 小時內的隨機延遲和天氣。下班不送，順延到下一個工作天。')}</li>
          </ol>
        )}
        {ship.weatherBy === 'open-meteo' ? (
          <p className="hint">
            {T('天氣資料：')}<a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>{T('（CC BY 4.0）')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
