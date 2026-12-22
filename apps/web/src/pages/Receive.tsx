/**
 * 收信：用開信連結進來（/r/:token）。收下 → 打開信封（就看得到信和附件，開信即簽收）→ 自動收進抽屜（沒有「收進抽屜」按鈕）。
 * 想收藏的話，可以按住郵票或火漆把它撬下來。
 * D-076：開信刀／手撕／易撕帶、倒出來、攤開、毛邊、紙纖維、撕毀與拼回都拿掉了。
 */
import type { ReceiveDTO } from '@manxin/shared';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, isApiError, type ReportReason, recvAttachmentUrl } from '../api/client.ts';
import { Empty, SheetThumb } from '../components/common.tsx';
import { FlipCard } from '../components/DeskModals.tsx';
import { ENVS, envFrontHTML, mountCardFace, paintZones, sideOf, slowSkin, type ViewPkg } from '../lib/art.ts';
import { anim, INOUT, RM } from '../lib/motion.ts';
import { loadFont, mountSheet, viewSheet, type ViewSheet } from '../lib/paper.ts';
import { arriveLetter } from '../lib/scenes.ts';
import { rememberToken } from '../lib/prefs.ts';
import { $, hash, spaced } from '../lib/util.ts';
import { A, M, SCENE_H, SCENE_W, useViewport } from '../newdesk/art.ts';
import { useApp } from '../state/app.tsx';
import { InboxList } from './Inbox.tsx';
import { T, TT } from '../newdesk/i18n.ts';

/** 換到收信頁之前先把這封信取好（App.tsx 換頁時呼叫），進去就看得到信封，不用先看「讀取中…」。只用一次、半分鐘內有效 */
const recvPre = new Map<string, { at: number; d: Promise<ReceiveDTO> }>();
export function prefetchRecv(token: string): Promise<unknown> {
  const d = api.recv(token);
  recvPre.set(token, { at: Date.now(), d });
  d.catch(() => recvPre.delete(token)); // 失敗就不留，進頁面後自己再取一次、顯示該有的錯誤
  return d.catch(() => undefined);
}
const takeRecv = async (token: string): Promise<ReceiveDTO | null> => {
  const p = recvPre.get(token);
  recvPre.delete(token);
  if (!p || Date.now() - p.at > 30000) return null;
  return p.d.catch(() => null);
};

export function recvPkg(dto: ReceiveDTO, token: string): ViewPkg {
  const p = dto.pkg;
  const f = (id: string | null) => (id ? recvAttachmentUrl(token, id) : null);
  return {
    env: p.env,
    stamp: p.stamp,
    stampSrc: f(p.stampAttachmentId),
    pm: p.pm,
    pmSrc: f(p.pmAttachmentId),
    skin: f(p.skinAttachmentId),
    stampPos: p.stampPos,
    pmPos: p.pmPos,
    pmAt: p.pmAt,
    etxt: p.etxt,
    // D-028：信封上的字跟信紙同一個字型；自訂字型用開信連結載入（舊資料沒有 efont 就用文楷）
    efont: loadFont(p.efont || 'kai', p.efontUrl),
    cardSide: sideOf(p),
  };
}

/** 她的信紙圖（横纸／格纸／竖纸-正）原尺寸 1698 × 2264 的寬高比 */
const PAPER_AR = 1698 / 2264;
export const recvSheet = (dto: ReceiveDTO, token: string): ViewSheet | null => (dto.letter ? viewSheet(dto.letter.sheet, (id) => recvAttachmentUrl(token, id)) : null);

/** 從信封拿出來的信。手繪版疊上組員畫的折痕底圖當裝飾（直的信紙、橫的信紙各一張） */
export function mountLetter(host: HTMLElement, sheet: ViewSheet, W: number, env?: { toName?: string; toEmail?: string; toAddr?: string }): void {
  mountSheet(host, sheet, W, env);
  if (slowSkin()) host.insertAdjacentHTML('beforeend', `<i class="crease-art${host.offsetWidth > host.offsetHeight ? ' wide' : ''}"></i>`);
}

export function ReceivePage() {
  const { token = '' } = useParams();
  return (
    <div className="track-grid">
      <InboxList current={token} />
      <div className="detail" id="rvDetail">
        <ReceiveView token={token} key={token} />
      </div>
    </div>
  );
}

/**
 * 收信的畫面。scene＝手繪版（newdesk/Receive.tsx 把它放進鋪滿整個畫面的場景裡）：
 * 信封、信紙的大小跟著畫面縮放（以 2717 × 1698 的原始畫面為準），不靠捲動、也沒有舊頁首。
 */
export function ReceiveView({ token, scene = false }: { token: string; scene?: boolean }) {
  const app = useApp();
  const vp = useViewport();
  const nav = useNavigate();
  const { toast, prefs, openModal } = app;
  const [dto, setDto] = useState<ReceiveDTO | null>(null);
  const [err, setErr] = useState<{ code: string; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [avail, setAvail] = useState(600);
  const wrapRef = useRef<HTMLDivElement>(null);
  const envRef = useRef<HTMLDivElement>(null);
  const outRef = useRef<HTMLDivElement>(null);
  const arrived = useRef(false);

  const fail = useCallback(
    (e: unknown) => {
      if (isApiError(e, 'INVALID_TOKEN')) setErr({ code: 'INVALID_TOKEN', msg: T('連結失效了，寄件人可能改了收件信箱。') });
      else if (isApiError(e, 'GONE')) setErr({ code: 'GONE', msg: T('信已退回寄件人。') });
      else toast((e as Error).message);
    },
    [toast],
  );

  // D-030：打開連結本身不算數，要使用者按一下「收下」才算點開（明信片按下去就是簽收）。
  // 郵件安全掃描器會自動打開信裡的連結，不能讓它替收件人簽收。
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const d = (await takeRecv(token)) ?? (await api.recv(token));
        rememberToken(d.no, token);
        if (alive) setDto(d);
      } catch (e) {
        if (alive) fail(e);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useLayoutEffect(() => {
    const host = wrapRef.current?.closest('.detail') as HTMLElement | null;
    if (!host || scene) return;
    const ro = new ResizeObserver(() => setAvail((host.clientWidth || 620) - 44));
    ro.observe(host);
    setAvail((host.clientWidth || 620) - 44);
    return () => ro.disconnect();
  }, [dto ? 1 : 0]);

  const pk = dto ? recvPkg(dto, token) : null;
  const E = pk ? ENVS[pk.env] || ENVS.kraft : ENVS.kraft;
  const pc = pk?.env === 'card';
  const r = dto?.recv;
  const sheet = dto ? recvSheet(dto, token) : null;
  // 手繪版：每樣東西照 assets.json 的原始座標放（2717 × 1698 的畫面等比縮放，u＝一個原始像素有幾個螢幕像素）。
  //   信封：半透明信封＝信封-透，牛皮紙＝信封-牛，正反面同一個位置；信紙：高度跟「收信折痕」的框一樣，寬度照她紙圖的原比例（3:4，圖與字都不拉伸）；
  //   明信片組員沒畫收信位置，放正中間，大小用書桌上的明信片（明信片-中）；art 模式只有牛皮紙、半透明信封兩種，其他種類（只有舊皮膚才有）一律當牛皮紙放。
  const u = Math.min(vp.w / SCENE_W, vp.h / SCENE_H);
  const envBox = pc ? { x: (SCENE_W - M['明信片-中']!.w) / 2, y: (SCENE_H - M['明信片-中']!.w / E.ar) / 2, w: M['明信片-中']!.w } : pk?.env === 'wax' ? M['信封-透']! : M['信封-牛']!;
  const paperBox = M['收信折痕正片叠底']!;
  // 【隨手做的，不算數】直的畫面（手機）：不用原始座標，改用畫面寬度、一欄往下排（receive.css 末段的 media 與這裡的 tall 是一組）。
  // 組員只要網頁版全螢幕；先放著不刪，之後要刪就把 tall 全部拿掉。
  const tall = scene && vp.w / vp.h <= 1.1;
  const W = tall ? Math.round(vp.w * 0.9) : scene ? Math.round(envBox.w * u) : Math.min(pc ? 460 : E.ar < 1 ? 210 : 440, avail);
  // 信紙：高度對齊「收信折痕」的框，寬度照她的紙圖原比例（3:4）算，圖與字都不變形（折痕圖跟著紙一起縮到同一塊，見 receive.css 的 .rv-out）
  const letterW = tall ? Math.round(Math.max(300, Math.min(vp.w * 0.92, vp.h * 0.6))) : scene ? Math.round(paperBox.h * PAPER_AR * u) : Math.min(520, avail);
  /** 原始座標 → 跟畫面一起縮放的 CSS 長度 */
  const nu = (n: number): string => `calc(var(--nd-u) * ${n})`;
  const front = dto?.letter?.frontAttachmentId ? recvAttachmentUrl(token, dto.letter.frontAttachmentId) : null;

  /* ---------- 信封（正面或背面） ---------- */
  const envKey = dto ? JSON.stringify([dto.recv, W, prefs.era, !!sheet]) : '';
  useLayoutEffect(() => {
    const host = envRef.current;
    if (!host || !dto || !pk || !r) return;
    // 明信片收下之前不畫（卡片上就是信的內容；D-030：收下才算數）
    if (pc && !r.entered) return;
    // 收到的信不能翻面（不留這個設定）：背面組員沒畫，也不用代碼畫。硫酸紙信封的火漆壓在正面中央（她畫的 火漆1），按住撬下來
    host.innerHTML = envFrontHTML({ ...pk, sealed: !r.waxTaken, inserted: !r.opened }, { office: dto.office, t: dto.sentAt, stampTaken: r.stampTaken });
    if (pc && sheet) {
      const card = $('.envf > .ev-card', host);
      if (card) mountCardFace(card, sheet, W, pk.cardSide === 'back');
    }
    paintZones(host, pk);
    const st = $('.ev-stamp', host);
    if (st && pk.env !== 'wax' && !r.stampTaken && r.entered) holdToPry(st, 950, () => void pryStamp(st));
    const sl = $('.ev-waxseal', host);
    if (sl && !r.waxTaken && !r.opened && r.entered) holdToPry(sl, 1000, () => void pryWax(sl));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envKey]);

  /* 第一次看到這封信（還沒拆）：信輕輕落到桌上。只是表現，不擋任何操作 */
  useEffect(() => {
    // 收下（entered）之後信封才出現在桌上
    if (!dto || !dto.recv.entered || arrived.current) return;
    arrived.current = true;
    if (dto.recv.opened) return;
    const h = envRef.current;
    if (h) void arriveLetter(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dto ? (dto.recv.entered ? 2 : 1) : 0]);

  /* ---------- 打開之後：信和附件 ---------- */
  const outKey = dto ? JSON.stringify([r?.opened, dto.attachments?.length, !!sheet, letterW]) : '';
  useLayoutEffect(() => {
    const out = outRef.current;
    if (!out || !dto || !r || pc) return;
    if (!r.opened || !sheet) {
      out.innerHTML = '';
      return;
    }
    // 附件：別在信紙右上角（用她畫的回形針），寬度比信紙的一半多一點；點一下取下來收藏
    const atts = (dto.attachments ?? [])
      .map(
        (a, i) =>
          `<button type="button" class="att" data-att="${a.id}" style="--r:${(hash(a.id) % 7) - 3}deg;--i:${i}" aria-label="${T('附件')}"><img src="/api${a.url}" alt="${T('附件')}" draggable="false"><img class="att-clip" src="${A('附件')}" alt="" draggable="false"></button>`,
      )
      .join('');
    out.innerHTML = `<div class="rv-sheet" style="width:${letterW}px"><div class="rv-letter" id="rvLetter"></div>${atts}</div>`;
    mountLetter($('#rvLetter', out)!, sheet, letterW);
    out.querySelectorAll<HTMLElement>('.att').forEach((b) => {
      b.onclick = () => void pryAttachment(b, b.dataset.att!);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outKey]);

  /** 按住慢慢撬：郵票、火漆 */
  function holdToPry(elm: HTMLElement, ms: number, onDone: () => void) {
    let t: ReturnType<typeof setTimeout> | null = null,
      a: Animation | null = null;
    elm.onpointerdown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      elm.setPointerCapture?.(e.pointerId);
      a = elm.animate?.([{ translate: '0 0', rotate: '0deg' }, { translate: '3px -5px', rotate: '-7deg' }], { duration: RM ? 1 : ms, fill: 'forwards', easing: 'ease-in' }) ?? null;
      t = setTimeout(() => {
        t = null;
        onDone();
      }, ms);
    };
    const cancel = () => {
      if (t) {
        clearTimeout(t);
        t = null;
        a?.reverse();
      }
    };
    elm.onpointerup = cancel;
    elm.onpointercancel = cancel;
  }

  async function pryStamp(st: HTMLElement) {
    try {
      const d = await api.recvPryStamp(token);
      await anim(st, [{ opacity: 1, translate: '3px -5px' }, { opacity: 0, translate: '30px -70px', rotate: '25deg' }], { d: 750, e: 'ease-in' });
      setDto(d);
      void app.refreshCounts();
      toast(T('郵票已收進抽屜。'));
    } catch (e) {
      fail(e);
    }
  }
  async function pryWax(wx: HTMLElement) {
    try {
      const d = await api.recvPryWax(token);
      await anim(wx, [{ opacity: 1 }, { opacity: 0, translate: '0 -60px', rotate: '40deg', scale: '1.1' }], { d: 700, e: 'ease-in' });
      setDto(d);
      void app.refreshCounts();
      toast(T('火漆已收進抽屜。'));
    } catch (e) {
      fail(e);
    }
  }

  async function pryAttachment(el: HTMLElement, id: string) {
    try {
      const d = await api.recvPryAttachment(token, id);
      await anim(el, [{ opacity: 1 }, { opacity: 0, translate: '14px -46px', rotate: '10deg' }], { d: 600, e: 'ease-in' });
      setDto(d);
      void app.refreshCounts();
      toast(T('附件已收進抽屜。'));
    } catch (e) {
      fail(e);
    }
  }

  /** 打開信封：送到後端（開信即簽收），封口掀開，信紙慢慢出現 */
  const open = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const d = await api.recvOpen(token);
      setDto(d);
      void app.refreshCounts();
      requestAnimationFrame(() => {
        const t = $('#rvLetter');
        if (t && !RM) void anim(t, [{ opacity: 0, translate: '0 -24px' }, { opacity: 1, translate: '0 0' }], { d: 1200, e: INOUT });
      });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const collect = async () => {
    try {
      const d = await api.recvCollect(token);
      setDto(d);
      void app.refreshCounts();
    } catch (e) {
      fail(e);
    }
  };

  // 收信就是放在抽屜上：信一打開就算收好，不另外按「收進抽屜」（背景默默收，失敗也不打擾）
  const kept = useRef(false);
  useEffect(() => {
    if (!dto?.recv.opened || dto.recv.collected || kept.current) return;
    kept.current = true;
    api
      .recvCollect(token)
      .then((d) => (setDto(d), void app.refreshCounts()))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dto?.recv.opened, dto?.recv.collected]);

  if (err)
    return (
      <div ref={wrapRef} className={scene ? 'nd-rv-msg' : undefined}>
        <Empty title={err.code === 'GONE' ? T('信已退回') : T('連結打不開')}>
          <p>{err.msg}</p>
          <button type="button" className="btn" onClick={() => nav('/')}>
            {T('回封面')}
          </button>
        </Empty>
      </div>
    );
  if (!dto || !pk || !r) return <p className={'hint' + (scene ? ' nd-rv-msg' : '')} ref={wrapRef as never}>{T('讀取中…')}</p>;

  if (!r.entered) {
    const take = async () => {
      try {
        const d = await api.recvEnter(token);
        setDto(d);
        if (d.recv.opened) void app.refreshCounts();
      } catch (e) {
        fail(e);
      }
    };
    if (scene)
      return (
        <div className="rv-table nd-rv-table" ref={wrapRef}>
          <div className="rv-head">
            <span className="h2">
              {TT(pc ? '{x}寄來的明信片' : '{x}寄來的信', { x: dto.fromName || T('有個人') })}
            </span>
            <span className="hint">{spaced(dto.no)}</span>
          </div>
          {/* 收下之前信封先躺在原位（不能撬、不能開）；明信片收下前不露出內容，只有按鈕 */}
          {!pc && (
            <div className="rv-envwrap" style={tall ? { width: W } : { left: nu(envBox.x), top: nu(envBox.y), width: nu(envBox.w) }}>
              <div id="rvEnv" ref={envRef}></div>
            </div>
          )}
          <div className="rv-tools">
            <span className="hint">
              {TT('{x}送到了。', { x: T(pc ? '明信片' : '信') })}
            </span>
            <button type="button" className="btn primary" id="rvTake" onClick={() => void take()}>
              {T('收下')}
            </button>
          </div>
        </div>
      );
    return (
      <div className="rv-table" ref={wrapRef}>
        <div className="rv-head">
          <span className="h2" style={{ fontSize: 20 }}>
            {TT(pc ? '{x}寄來的明信片' : '{x}寄來的信', { x: dto.fromName || T('有個人') })}
          </span>
          <span className="hint">{spaced(dto.no)}</span>
        </div>
        <div className="empty">
          <p>{TT('{x}送到了。', { x: T(pc ? '明信片' : '信') })}</p>
          <button type="button" className="btn primary" id="rvTake" onClick={() => void take()}>
            {T('收下')}
          </button>
        </div>
      </div>
    );
  }

  const tools: React.ReactNode[] = [];
  // 打開信封之後信封在信紙下面，郵票被信紙蓋住撬不到（跟火漆一樣要在打開之前），所以打開後不再提示（明信片沒有信封，不受影響）
  // 硫酸紙信封沒有郵票（只有火漆），不提示撬郵票
  const stampHint = pk.env !== 'wax' && pk.stampPos && !r.stampTaken && (pc || !r.opened) && (
    <span key="h" className="hint">
      {T('按住郵票，撬下來收藏。')}
    </span>
  );
  if (pc)
    tools.push(
      <button key="card" type="button" className="btn" id="rvCard" onClick={() => sheet && openModal({ content: <FlipCard front={front} sheet={sheet} env={{}} startOnSheet={pk.cardSide === 'back'} cardSide={pk.cardSide ?? null} /> })}>
        {T('翻面')}
      </button>,
    );
  else {
    if (!r.opened)
      tools.push(
        <button key="o" type="button" className="btn primary" id="rvOpen" disabled={busy} onClick={() => void open()}>
          {T('打開信封')}
        </button>,
      );
    if (E.cl === 'wax' && !r.waxTaken && !r.opened)
      tools.push(
        <span key="w" className="hint">
          {T('打開信封前，按住火漆，撬下來收藏。')}
        </span>,
      );
  }
  if (stampHint) tools.push(stampHint);
  if (!pc && r.opened && (dto.attachments ?? []).length)
    tools.push(
      <span key="a" className="hint">
        {T('點一下附件，取下來收藏。')}
      </span>,
    );

  const envStyle = scene && !tall ? { left: nu(envBox.x), top: nu(envBox.y), width: nu(envBox.w) } : { width: W };
  return (
    <div className={'rv-table' + (scene ? ' nd-rv-table' + (r.opened ? ' opened' : '') + (pc ? ' pc' : '') + (E.cl === 'wax' ? ' wax' : '') : '')} ref={wrapRef}>
      <div className="rv-head">
        <span className="h2" style={scene ? undefined : { fontSize: 20 }}>
          {TT(pc ? '{x}寄來的明信片' : '{x}寄來的信', { x: dto.fromName || T('有個人') })}
        </span>
        <span className="hint">{spaced(dto.no)}</span>
      </div>
      <div className="rv-envwrap" style={envStyle}>
        <div id="rvEnv" ref={envRef}></div>
      </div>
      <div className="rv-out" id="rvOut" ref={outRef}></div>
      {/* 手繪版：按鈕和「這封信讓你不舒服？」放在同一欄往下排（視窗小的時候按鈕會換行，分開各自定位會互相壓住） */}
      {scene ? (
        <div className="rv-side">
          <div className="rv-tools">{tools}</div>
          <TroubleBox token={token} fromName={dto.fromName} />
        </div>
      ) : (
        <>
          <div className="rv-tools">{tools}</div>
          <TroubleBox token={token} fromName={dto.fromName} />
        </>
      )}
    </div>
  );
}

const REASONS: [ReportReason, string][] = [
  ['harass', '騷擾、糾纏'],
  ['threat', '威脅、恐嚇'],
  ['spam', '廣告、詐騙'],
  ['other', '其他'],
];

/** 這封信有問題：不再收這個人的信、檢舉（收件人本人才能做，見 D-029） */
function TroubleBox({ token, fromName }: { token: string; fromName: string }) {
  const app = useApp();
  const [mode, setMode] = useState<'idle' | 'report' | 'done'>('idle');
  const [reason, setReason] = useState<ReportReason>('harass');
  const [note, setNote] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [busy, setBusy] = useState(false);
  const who = fromName || T('這個人');

  const block = async () => {
    if (!confirm(TT('不再收{x}的信？之後他的信不會送來，對方不會知道。可到帳號頁解除。', { x: who }))) return;
    setBusy(true);
    try {
      await api.recvBlock(token);
      app.toast(TT('已不再收{x}的信。', { x: who }));
      setMode('done');
    } catch (e) {
      app.toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const report = async () => {
    setBusy(true);
    try {
      await api.recvReport(token, reason, note.trim(), alsoBlock);
      app.toast(T('已送出檢舉。管理員看不到信的內容，只看得到你填的原因。'));
      setMode('done');
    } catch (e) {
      app.toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'done') return <p className="hint rv-trouble">{T('已處理。')}</p>;
  return (
    <details className="rv-trouble">
      <summary>{T('這封信讓你不舒服？')}</summary>
      {mode === 'idle' ? (
        <div className="row">
          <button type="button" className="btn small" id="rvBlock" disabled={busy} onClick={() => void block()}>
            {TT('不再收{x}的信', { x: who })}
          </button>
          <button type="button" className="btn small ghost" id="rvReport" onClick={() => setMode('report')}>
            {T('檢舉')}
          </button>
        </div>
      ) : (
        <div className="rv-report">
          <label className="field">
            <span>{T('原因')}</span>
            <select value={reason} onChange={(e) => setReason(e.target.value as ReportReason)}>
              {REASONS.map(([k, l]) => (
                <option key={k} value={k}>
                  {T(l)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{T('補充說明（選填）')}</span>
            <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <label>
            <input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} /> {TT('同時不再收{x}的信', { x: who })}
          </label>
          <div className="row">
            <button type="button" className="btn small primary" disabled={busy} onClick={() => void report()}>
              {T('送出')}
            </button>
            <button type="button" className="btn small ghost" onClick={() => setMode('idle')}>
              {T('取消')}
            </button>
          </div>
        </div>
      )}
    </details>
  );
}

export { SheetThumb };
