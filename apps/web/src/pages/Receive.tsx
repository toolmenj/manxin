/**
 * 收信：用開信連結進來（/r/:token）。收下 → 打開信封（就看得到信和附件，開信即簽收）→ 收進抽屜。
 * 想收藏的話，可以按住郵票或火漆把它撬下來。
 * D-076：開信刀／手撕／易撕帶、倒出來、攤開、毛邊、紙纖維、撕毀與拼回都拿掉了。
 */
import type { ReceiveDTO } from '@manxin/shared';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, isApiError, type ReportReason, recvAttachmentUrl } from '../api/client.ts';
import { Empty, SheetThumb } from '../components/common.tsx';
import { FlipCard } from '../components/DeskModals.tsx';
import { ENVS, envBackHTML, envFrontHTML, paintZones, slowSkin, type ViewPkg } from '../lib/art.ts';
import { anim, INOUT, RM } from '../lib/motion.ts';
import { loadFont, mountSheet, viewSheet, type ViewSheet } from '../lib/paper.ts';
import { arriveLetter, openMouth } from '../lib/scenes.ts';
import { rememberToken } from '../lib/prefs.ts';
import { $, hash, spaced } from '../lib/util.ts';
import { useApp } from '../state/app.tsx';
import { InboxList } from './Inbox.tsx';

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
  };
}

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

function ReceiveView({ token }: { token: string }) {
  const app = useApp();
  const nav = useNavigate();
  const { toast, prefs, openModal } = app;
  const [dto, setDto] = useState<ReceiveDTO | null>(null);
  const [err, setErr] = useState<{ code: string; msg: string } | null>(null);
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [busy, setBusy] = useState(false);
  const [avail, setAvail] = useState(600);
  const wrapRef = useRef<HTMLDivElement>(null);
  const envRef = useRef<HTMLDivElement>(null);
  const outRef = useRef<HTMLDivElement>(null);
  const arrived = useRef(false);

  const fail = useCallback(
    (e: unknown) => {
      if (isApiError(e, 'INVALID_TOKEN')) setErr({ code: 'INVALID_TOKEN', msg: '這個開信連結不存在或已失效（寄件人可能改了收件信箱）。' });
      else if (isApiError(e, 'GONE')) setErr({ code: 'GONE', msg: '這封信已經退回寄件人了。' });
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
        const d = await api.recv(token);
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
    if (!host) return;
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
  const W = Math.min(pc ? 460 : E.ar < 1 ? 210 : 440, avail);
  const front = dto?.letter?.frontAttachmentId ? recvAttachmentUrl(token, dto.letter.frontAttachmentId) : null;

  /* ---------- 信封（正面或背面） ---------- */
  const envKey = dto ? JSON.stringify([dto.recv, side, W, prefs.era, !!sheet]) : '';
  useLayoutEffect(() => {
    const host = envRef.current;
    if (!host || !dto || !pk || !r) return;
    if (pc || side === 'front') {
      host.innerHTML = envFrontHTML(pk, { office: dto.office, t: dto.sentAt, stampTaken: r.stampTaken });
      if (pc && sheet) {
        const card = $('.ev-card', host);
        if (card) mountSheet(card, sheet, W, {});
      }
      paintZones(host, pk);
      const st = $('.ev-stamp', host);
      if (st && !r.stampTaken) holdToPry(st, 950, () => void pryStamp(st));
    } else {
      host.innerHTML = envBackHTML(pk, r, prefs.era);
      const wx = $('.eb-wax', host);
      if (wx && !r.waxTaken && !r.opened) holdToPry(wx, 1000, () => void pryWax(wx));
    }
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
  const outKey = dto ? JSON.stringify([r?.opened, dto.attachments?.length, !!sheet, avail]) : '';
  useLayoutEffect(() => {
    const out = outRef.current;
    if (!out || !dto || !r || pc) return;
    if (!r.opened || !sheet) {
      out.innerHTML = '';
      return;
    }
    out.innerHTML =
      '<div class="rv-letter" id="rvLetter"></div>' +
      ((dto.attachments ?? []).length
        ? `<div class="atts">${dto.attachments!.map((a) => `<div class="att" style="--r:${(hash(a.id) % 9) - 4}deg"><span class="clip"></span><img src="/api${a.url}" alt="附件照片"></div>`).join('')}</div>`
        : '');
    mountLetter($('#rvLetter', out)!, sheet, Math.min(520, avail));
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
      toast('郵票撬下來了，收進抽屜了。');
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
      toast('火漆撬下來了，收進抽屜了。');
    } catch (e) {
      fail(e);
    }
  }

  const flip = async () => {
    const h = envRef.current;
    if (h) await anim(h, [{ transform: 'none' }, { transform: 'translateY(-10px) scaleX(0)' }], { d: 380, e: 'cubic-bezier(.5,0,.9,.5)' });
    setSide((s) => (s === 'front' ? 'back' : 'front'));
    requestAnimationFrame(() => void anim(envRef.current, [{ transform: 'translateY(-10px) scaleX(0)' }, { transform: 'none' }], { d: 460, e: 'cubic-bezier(.1,.5,.3,1)' }));
  };

  /** 打開信封：送到後端（開信即簽收），封口掀開，信紙慢慢出現 */
  const open = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const d = await api.recvOpen(token);
      const back = $('.envb', envRef.current ?? undefined);
      if (back) await openMouth(back);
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
      toast('收進抽屜了。');
    } catch (e) {
      fail(e);
    }
  };

  if (err)
    return (
      <div ref={wrapRef}>
        <Empty title={err.code === 'GONE' ? '信已經退回了' : '打不開這個連結'}>
          <p>{err.msg}</p>
          <button type="button" className="btn" onClick={() => nav('/')}>
            回首頁
          </button>
        </Empty>
      </div>
    );
  if (!dto || !pk || !r) return <p className="hint" ref={wrapRef as never}>打開信箱…</p>;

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
    return (
      <div className="rv-table" ref={wrapRef}>
        <div className="rv-head">
          <span className="h2" style={{ fontSize: 20 }}>
            {dto.fromName || '有個人'}寄來的{pc ? '明信片' : '信'}
          </span>
          <span className="hint">{spaced(dto.no)}</span>
        </div>
        <div className="empty">
          <p>郵差把{pc ? '明信片' : '信'}放進你的信箱了。</p>
          {pc && <p className="hint">明信片沒有信封，收下就算簽收。</p>}
          <button type="button" className="btn primary" id="rvTake" onClick={() => void take()}>
            收下{pc ? '明信片' : '這封信'}
          </button>
        </div>
      </div>
    );
  }

  const T: React.ReactNode[] = [];
  const stampHint = pk.stampPos && !r.stampTaken && (pc || side === 'front') && (
    <span key="h" className="hint">
      想收藏郵票：按住郵票不放，慢慢撬起來。
    </span>
  );
  if (pc)
    T.push(
      <button key="card" type="button" className="btn" id="rvCard" onClick={() => sheet && openModal({ content: <FlipCard front={front} sheet={sheet} env={{}} /> })}>
        翻過來看正面
      </button>,
    );
  else {
    if (!r.opened)
      T.push(
        <button key="o" type="button" className="btn primary" id="rvOpen" disabled={busy} onClick={() => void open()}>
          打開信封
        </button>,
      );
    T.push(
      <button key="f" type="button" className="btn" id="rvFlip" onClick={() => void flip()}>
        {side === 'front' ? '翻到背面' : '翻到正面'}
      </button>,
    );
    if (side === 'back' && E.cl === 'wax' && !r.waxTaken && !r.opened)
      T.push(
        <span key="w" className="hint">
          火漆可以不管它；想收藏，就按住火漆不放把它撬下來（要在打開信封之前）。
        </span>,
      );
  }
  if (stampHint) T.push(stampHint);
  if (r.opened && !r.collected)
    T.push(
      <button key="k" type="button" className="btn primary" id="rvKeep" onClick={() => void collect()}>
        收進抽屜
      </button>,
    );
  else if (r.collected)
    T.push(
      <span key="c" className="hint">
        收好了，放在抽屜裡。
      </span>,
    );

  return (
    <div className="rv-table" ref={wrapRef}>
      <div className="rv-head">
        <span className="h2" style={{ fontSize: 20 }}>
          {dto.fromName || '有個人'}寄來的{pc ? '明信片' : '信'}
        </span>
        <span className="hint">{spaced(dto.no)}</span>
      </div>
      <div className="rv-envwrap" style={{ width: W }}>
        <div id="rvEnv" ref={envRef}></div>
      </div>
      <div className="rv-out" id="rvOut" ref={outRef}></div>
      <div className="rv-tools">{T}</div>
      <TroubleBox token={token} fromName={dto.fromName} />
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
  const who = fromName || '這個人';

  const block = async () => {
    if (!confirm(`不再收${who}寄來的信？之後${who}寄的信都不會送到你這裡，對方不會知道。可以到「帳號設定」解除。`)) return;
    setBusy(true);
    try {
      await api.recvBlock(token);
      app.toast(`封鎖了。之後不會再收到${who}寄來的信。`);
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
      app.toast('收到你的檢舉了，我們會處理。管理員看不到信的內容，只看得到你選的原因與說明。');
      setMode('done');
    } catch (e) {
      app.toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'done') return <p className="hint rv-trouble">已經處理了。</p>;
  return (
    <details className="rv-trouble">
      <summary>這封信讓你不舒服？</summary>
      {mode === 'idle' ? (
        <div className="row">
          <button type="button" className="btn small" id="rvBlock" disabled={busy} onClick={() => void block()}>
            不再收{who}的信
          </button>
          <button type="button" className="btn small ghost" id="rvReport" onClick={() => setMode('report')}>
            檢舉
          </button>
        </div>
      ) : (
        <div className="rv-report">
          <label className="field">
            <span>原因</span>
            <select value={reason} onChange={(e) => setReason(e.target.value as ReportReason)}>
              {REASONS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>補充說明（選填，管理員看得到這段，看不到信的內容）</span>
            <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <label>
            <input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} /> 同時不再收{who}的信
          </label>
          <div className="row">
            <button type="button" className="btn small primary" disabled={busy} onClick={() => void report()}>
              送出檢舉
            </button>
            <button type="button" className="btn small ghost" onClick={() => setMode('idle')}>
              取消
            </button>
          </div>
        </div>
      )}
    </details>
  );
}

export { SheetThumb };
