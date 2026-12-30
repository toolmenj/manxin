/**
 * 櫃台，三個步驟（使用者決定，2026-11-25）：1 確認地址 → 2 裝進信封 → 3 拖進郵筒。
 * - 信封、郵票、郵戳章：點一下換下一種；也可以上傳自己的圖（小按鈕）。
 * - 「裝進信封」一次做完：把信放進去、封口（D-076：不用自己摺，也沒有塞不進去）。
 * - 郵票、郵戳可以自己拖到信封上想要的位置；沒貼郵票就投，會先幫忙貼在右上角。
 * - 信封上寫字是選填。
 * 每個動作都先送到後端，伺服器說了算；動畫只是表現。
 */
import type { CounterDTO, EnvAddress, EnvBox, EnvelopeKind, LetterDTO, MailboxColor, PostmarkId, StampId, Stroke, TripDTO } from '@manxin/shared';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { api, attachmentUrl, isApiError, type CardSide } from '../api/client.ts';
import { WinFrame } from '../components/common.tsx';
import { Confirm } from '../components/DeskModals.tsx';
import { ART_ENVS, ART_STAMPS, boxMovable, ENVS, envBackHTML, envBoxOf, envFrontHTML, mountCardFace, paintZones, PMS, rubberSVG, sideOf, slowSkin, STAMPS, stampArt, zDraw, zoneBox, type ViewPkg } from '../lib/art.ts';
import { dragPiece } from '../lib/drag.ts';
import { readImg, toJpeg } from '../lib/image.ts';
import { ownSheet } from '../lib/letters.ts';
import { abortScenes, anim, INOUT, wait } from '../lib/motion.ts';
import { joinList, T, TT } from '../newdesk/i18n.ts';
import { ENVELOPE_MESSAGES, guardNoRegret } from '../lib/noRegret.ts';
import { fontCSS, loadFont, mountSheet } from '../lib/paper.ts';
import { artPostboxHTML, postboxHTML, slideIntoSlot } from '../lib/postbox.ts';
import { A, M, SCENE_H } from '../newdesk/art.ts';
import { effect, sfx } from '../newdesk/audio.ts';
import { ReadPaper } from '../newdesk/ReadPaper.tsx';
import { Bubble, Scene, Sprite } from '../newdesk/Scene.tsx';
import '../newdesk/page.css';
import { postScene } from '../lib/scenes.ts';
import { $, $$, el, jit, okMail } from '../lib/util.ts';
import { useApp } from '../state/app.tsx';
import { clack } from '../lib/typewriter.ts';

/**
 * 手繪桌面背景（桌面-收纳，2717 × 1698）上可以點的東西：種類、代號、說明、x、y、寬、高（原始座標，從圖上量的）。
 * 收納架上層左邊是信紙、右邊是郵票紙（五張郵票），下層是牛皮紙信封和半透明信封。
 */
const STAGE_PICKS: ['env' | 'stamp', string, string, number, number, number, number][] = [
  // 信紙那一疊是畫在背景上的撕拉條文件袋（郵局的大信封，之後才會有），不能點
  ['env', 'kraft', '牛皮紙信封', 278, 642, 570, 198],
  ['env', 'wax', '硫酸紙信封', 950, 642, 560, 198],
  ['stamp', 's5', '郵票：五分', 958, 314, 90, 126],
  ['stamp', 's6', '郵票：六分', 1077, 342, 86, 112],
  ['stamp', 's2', '郵票：二分', 1195, 327, 86, 112],
  ['stamp', 's10', '郵票：十分', 1319, 321, 88, 112],
  ['stamp', 's7', '郵票：七分', 1452, 328, 94, 118],
];

/** 手繪郵筒的投信口是斜的（黑色那一條左高右低）：信封投進去時跟著轉這個角度 */
const SLOT_TILT = 10;
/** 組員的圖在 2717 × 1698 畫面上的位置（newdesk/assets.json）→ 櫃台桌面裡的百分比 */
const pct = (name: string): React.CSSProperties => {
  const m = M[name]!;
  return { left: (m.x / 27.17).toFixed(2) + '%', top: (m.y / 16.98).toFixed(2) + '%', width: (m.w / 27.17).toFixed(2) + '%', height: (m.h / 16.98).toFixed(2) + '%' };
};

const MISSING_LABEL: Record<string, string> = { ADDRESS: '確認地址', INSERT: '裝進信封', SEAL: '封口', STAMP: '貼郵票' };

export function counterPkg(c: CounterDTO): ViewPkg {
  return {
    env: c.env,
    stamp: c.stamp,
    stampSrc: c.stampAttachmentId ? attachmentUrl(c.stampAttachmentId) : null,
    pm: c.pm,
    pmSrc: c.pmAttachmentId ? attachmentUrl(c.pmAttachmentId) : null,
    skin: c.skinAttachmentId ? attachmentUrl(c.skinAttachmentId) : null,
    stampPos: c.stampPos,
    pmPos: c.pmPos,
    pmAt: c.pmAt,
    etxt: c.etxt,
    cardSide: sideOf(c),
    inserted: c.inserted,
    sealed: c.sealed,
  };
}

const ADDR_FIELDS: [keyof EnvAddress, string, string][] = [
  ['fromName', '名字（選填）', 'text'],
  ['fromEmail', '信箱（退信會寄到這裡）', 'email'],
  ['fromAddr', '地址（選填）', 'text'],
  ['toName', '名字（選填）', 'text'],
  ['toEmail', '信箱', 'email'],
  ['toAddr', '地址（選填）', 'text'],
];

export function Counter({ letter, trip: trip0, onLetter, reload }: { letter: LetterDTO; trip: TripDTO; onLetter: (l: LetterDTO) => void; reload: () => Promise<void> }) {
  const app = useApp();
  const nav = useNavigate();
  const { toast, nag, openModal, closeModal, prefs } = app;
  const L = letter;
  const [c, setC] = useState<CounterDTO | null>(null);
  /** 郵筒顏色（綠色普通、紅色限時）可以在櫃台換 */
  const [trip, setTrip] = useState(trip0);
  const [env, setEnv] = useState<EnvAddress>(L.env);
  const [zone, setZone] = useState<'from' | 'to' | null>(null);
  /** 手繪版：桌上只有圖，沒有旁邊那一欄文字。點信封才打開「填寄件人、收件人」的視窗；沒確認地址之前，後面的步驟都不能做 */
  const art = slowSkin();
  const [dlg, setDlg] = useState(false);
  /** 手繪版還沒裝進信封的時候，在「選信封」和「看信」之間換（裝好之後看後端的狀態） */
  const [phase, setPhase] = useState<'choose' | 'read'>('choose');
  /** 還沒選信封就按對鉤：提示條跳一下 */
  const [bump, setBump] = useState(0);
  /** 明信片：問地址寫在哪一面的氣泡。go＝是按「確認地址」問出來的，選完接著確認 */
  const [sideAsk, setSideAsk] = useState<{ anchor: HTMLElement | null; go: boolean } | null>(null);
  /** 信封上打的字：沒改過的那一邊跟著填寫視窗的名字、地址走，改過就用改過的；寄出前才一次寫給後端 */
  const [typed, setTyped] = useState<{ from: string | null; to: string | null }>({ from: null, to: null });
  /** 正在信封上直接改字的那一塊 */
  const [editing, setEditing] = useState<'from' | 'to' | null>(null);
  /** 信封上打字的那兩塊被移動、調過寬度之後的位置（牛皮紙、硫酸紙）。沒動過就是 null＝信封預設的位置；寄出前才一起寫給後端 */
  const [boxes, setBoxes] = useState<{ from: EnvBox | null; to: EnvBox | null }>({ from: null, to: null });
  const boxesRef = useRef(boxes);
  boxesRef.current = boxes;
  /** 正在拖框的邊：拖的時候字框不能因為失去焦點就收掉 */
  const boxDrag = useRef(false);
  // 換了信封，上一種信封上的位置就不算了
  const envNow = c?.env;
  useEffect(() => {
    setBoxes({ from: null, to: null });
  }, [envNow]);
  const etextRef = useRef<HTMLTextAreaElement>(null);
  const posting = useRef(false);
  const envDown = useRef<{ x: number; y: number } | null>(null);
  const envRef = useRef<HTMLDivElement>(null);
  const foldRef = useRef<HTMLDivElement>(null);
  const eimeRef = useRef<HTMLTextAreaElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const cRef = useRef(c);
  const confirmRef = useRef<() => void>(undefined);
  cRef.current = c;
  const zoneRef = useRef(zone);
  zoneRef.current = zone;
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const envSave = useRef<{ t: ReturnType<typeof setTimeout> | null; p: Promise<unknown> }>({ t: null, p: Promise.resolve() });
  /** 還在櫃台（換頁後寄出的過場要收掉，也不再自動跳到追蹤頁） */
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      abortScenes();
    };
  }, []);

  const id = L.id;
  const pc = c?.env === 'card';

  useEffect(() => {
    api
      .counter(id)
      .then(setC)
      .catch((e) => {
        toast((e as Error).message);
        void reload();
      });
  }, [id, toast, reload, app.timeVersion]);

  /** 依序送出（信封上的字要照順序） */
  const run = useCallback(
    <T,>(f: () => Promise<T>): Promise<T | undefined> => {
      const p = queue.current.then(f).catch((e) => {
        toast((e as Error).message);
        return undefined;
      });
      queue.current = p;
      return p as Promise<T | undefined>;
    },
    [toast],
  );

  /** 手繪版：還沒確認地址就想做後面的步驟 → 打開填寫視窗，回傳 true（這一步不做） */
  const needAddr = () => {
    const cc = cRef.current;
    if (!art || !cc || cc.addrOk) return false;
    setDlg(true);
    return true;
  };
  const needAddrRef = useRef(needAddr);
  needAddrRef.current = needAddr;

  /* ---------- 信封正面 ---------- */
  // D-028：信封上的字跟信紙同一個字型（自訂字型用 sheet.fontUrl 載入）
  const efont = loadFont(L.sheet.font, L.sheet.fontUrl);
  const pk = c ? { ...counterPkg(c), efont } : null;
  /** 信封上現在要顯示的字：後端已經有的照後端；打字機模式沒有的，用填寫視窗的名字、地址（或信封上改過的）；手寫模式不放預設的字 */
  // 明信片的寄件人只有第三條線一行，名字與地址接在同一行；其他信封分兩行
  const defaultText = (k: 'from' | 'to') => (k === 'from' ? [env.fromName, env.fromAddr] : [env.toName, env.toAddr]).map((v) => v.trim()).filter(Boolean).join(k === 'from' && c?.env === 'card' ? ' ' : '\n');
  const textOf = (k: 'from' | 'to') => typed[k] ?? defaultText(k);
  const textOfRef = useRef(textOf);
  textOfRef.current = textOf;
  const shownEtxt = (() => {
    if (!c) return null;
    if (!art) return c.etxt;
    const one = (k: 'from' | 'to') => {
      const d0 = c.etxt[k];
      // 被移動、調過寬度的位置：沒寄出前用畫面上的，寄出後用後端記的
      const d = boxMovable(c.env) && boxes[k] ? { ...d0, b: boxes[k]! } : d0;
      // 打字：確認過地址、離開填寫視窗之後，才把名字、地址放到信封上（什麼都還沒填、還沒確認之前，信封上是空的）。
      // 明信片還要等選好寫在哪一面才放（放在信的這一面會跟信的字重在一起）。名字、地址可以只留在系統裡：信封上的字清空就不印
      if (c.emode !== 'type' || d.c.length || !c.addrOk || (c.env === 'card' && !sideOf(c))) return d;
      return { ...d, c: editing === k ? [] : Array.from(textOf(k)) };
    };
    return { from: one('from'), to: one('to') };
  })();
  if (pk && shownEtxt) pk.etxt = shownEtxt;
  const shownRef = useRef(shownEtxt);
  shownRef.current = shownEtxt;
  const pkKey = c ? JSON.stringify([c, shownEtxt, art ? editing : zone, prefs.era, efont]) : '';
  useLayoutEffect(() => {
    const ce = envRef.current;
    if (!ce || !c || !pk) return;
    ce.innerHTML = envFrontHTML(pk, { live: true, active: art ? editing : zone, office: trip.placeName, t: app.now() });
    if (c.env === 'card') {
      const card = $('.envf > .ev-card', ce);
      if (card) mountCardFace(card, ownSheet(L), ce.clientWidth, sideOf(c) === 'back');
    }
    paintZones(ce, pk);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkKey]);

  useEffect(() => {
    if (zone && c?.emode === 'type') setTimeout(() => eimeRef.current?.focus({ preventScroll: true }), 50);
  }, [zone, c?.emode]);

  /* 信封上打字：跟信紙一樣不能擦 */
  useEffect(() => {
    const t = eimeRef.current;
    if (!t) return;
    return guardNoRegret(t, {
      messages: ENVELOPE_MESSAGES,
      nag,
      onText: (v) => {
        const cc = cRef.current,
          z = zoneRef.current;
        if (!cc || !z || cc.emode !== 'type' || !v) return;
        // 先畫上去，再送出
        const local = { ...cc, etxt: { ...cc.etxt, [z]: { ...cc.etxt[z], c: [...cc.etxt[z].c, ...v] } } };
        setC(local);
        if (art) sfx('type');
        else clack(prefs.sound !== false);
        void run(() => api.envelopeText(id, z, v.slice(0, 200))).then((r) => r && setC(r));
      },
    });
    // 櫃台資料到了，輸入框才掛上去
  }, [id, nag, run, prefs.sound, c ? 1 : 0]);

  const onEnvPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const cc = cRef.current;
    if (!cc) return;
    envDown.current = { x: e.clientX, y: e.clientY };
    const z = (e.target as HTMLElement).closest<HTMLElement>('.ez');
    if (art) {
      // 手寫：地址確認之後，信封上哪裡都能寫（不限收件人、寄件人那兩塊）。
      // 筆畫記在離起筆處最近的那一塊上（後端只認 from／to），座標照那一塊量，超出那一塊的範圍也沒關係。
      // 寄出照舊：點對鉤，或在打字模式下拖信封進郵筒。
      const envEl = (e.target as HTMLElement).closest<HTMLElement>('.envf');
      if (envEl && cc.emode === 'hand' && cc.addrOk) {
        const zs = $$<HTMLElement>('.ez', envEl);
        const near = zs.reduce<{ el: HTMLElement; d: number } | null>((best, el) => {
          const r = el.getBoundingClientRect();
          const d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
          return !best || d < best.d ? { el, d } : best;
        }, null);
        if (near) {
          e.preventDefault();
          e.stopPropagation();
          handStroke(near.el, e.nativeEvent);
          return;
        }
      }
      if (e.button > 0 || editing) return;
      // 地址還沒確認：點一下是打開填寫視窗（onClick）；確認了才拖得動
      if (cc.missing.some((m) => m !== 'STAMP')) {
        // 信還沒裝好、封好的時候信封拖不動，但打字模式下點信封上的字，照樣是改那一塊（改字、移動、調寬度）
        const tz = z?.dataset.z as 'from' | 'to' | undefined;
        if (tz && cc.emode === 'type' && cc.addrOk) {
          const sx = e.clientX,
            sy = e.clientY;
          const up = (ev: PointerEvent) => {
            window.removeEventListener('pointerup', up);
            if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) onEnvTap(tz);
          };
          window.addEventListener('pointerup', up);
        }
        return;
      }
      dragEnvelope(e, z?.dataset.z as 'from' | 'to' | undefined);
      return;
    }
    if (z && zone && z.dataset.z === zone) {
      e.preventDefault();
      e.stopPropagation();
      if (cc.emode === 'type') {
        eimeRef.current?.focus({ preventScroll: true });
        return;
      }
      handStroke(z, e.nativeEvent);
      return;
    }
    if (zone || e.button > 0) return;
    // 只差郵票：照樣可以拖去投，放開的時候會先幫忙貼在右上角
    const todo = cc.missing.filter((m) => m !== 'STAMP');
    if (todo.length) {
      // 信還沒裝進去：點信封是換下一種（onClick 的 nextEnv）；已經不能換了才提醒還差什麼
      if (cc.envLocked) toast(TT('還差：{x}。', { x: joinList(todo.map((m) => T(MISSING_LABEL[m]!))) }));
      return;
    }
    dragEnvelope(e);
  };

  /** 信封上寫了、後端還沒回覆的筆畫 */
  const unsentInk = useRef<{ k: 'from' | 'to'; s: Stroke }[]>([]);
  const handStroke = (z: HTMLElement, e: PointerEvent) => {
    const k = z.dataset.z as 'from' | 'to';
    const r = z.getBoundingClientRect(),
      w = r.width;
    // 信封隨時可能重畫（上一筆的回覆到了、換掉裡面的元素），所以畫布每次現找，放開筆也聽整個視窗，不聽這一塊
    const canvas = () => $<HTMLCanvasElement>(`.ez[data-z="${k}"] .ez-c`, envRef.current ?? document);
    const s: Stroke = { pen: prefs.pen.pen, color: prefs.pen.color, pts: [[(e.clientX - r.left) / w, (e.clientY - r.top) / w, e.pressure || 0.5]] };
    let last = canvas(),
      seen = last?.dataset.n;
    const mv = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      s.pts.push([(ev.clientX - r.left) / w, (ev.clientY - r.top) / w, ev.pressure || 0.5]);
      const cv = canvas(),
        ctx = cv?.getContext('2d');
      if (cv && ctx) {
        // 信封重畫過：這一筆已經寫的部分被清掉了，整筆補畫回來
        const redrawn = cv !== last || cv.dataset.n !== seen;
        last = cv;
        seen = cv.dataset.n;
        zDraw(ctx, redrawn ? s : { ...s, pts: s.pts.slice(-2) }, w);
      }
      if (art) sfx('write');
    };
    const upf = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', upf);
      window.removeEventListener('pointercancel', upf);
      s.pts = s.pts.slice(0, 5000).map((q) => q.map((v) => Math.round(v * 1e4) / 1e4) as [number, number, number]);
      unsentInk.current = [...unsentInk.current, { k, s }];
      const cc = cRef.current;
      if (cc) setC({ ...cc, etxt: { ...cc.etxt, [k]: { ...cc.etxt[k], s: [...cc.etxt[k].s, s] } } });
      void run(() => api.envelopeStroke(id, k, s)).then((r2) => {
        unsentInk.current = unsentInk.current.filter((x) => x.s !== s);
        // 回覆裡沒有後面還在排隊的筆畫：補上去，不然畫面會閃掉
        const base = r2 ?? cRef.current;
        if (!base) return;
        const etxt = { ...base.etxt };
        if (r2) for (const x of unsentInk.current) etxt[x.k] = { ...etxt[x.k], s: [...etxt[x.k].s, x.s] };
        else etxt[k] = { ...etxt[k], s: etxt[k].s.filter((x) => x !== s) }; // 沒寫進去（已經跳提醒）：畫面上也拿掉
        setC({ ...base, etxt });
      });
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', upf);
    window.addEventListener('pointercancel', upf);
  };

  /* ---------- 點一下換下一種 ---------- */
  const nextEnv = () => {
    const cc = cRef.current;
    if (!cc || cc.env === 'card' || cc.envLocked) return;
    // 手繪版只有組員畫的兩種信封（牛皮紙、半透明）；自己上傳的照舊
    const list: EnvelopeKind[] = [...(slowSkin() ? ART_ENVS : (['post', 'kraft', 'chinese', 'wax'] as EnvelopeKind[])), ...(cc.skinAttachmentId ? (['custom'] as EnvelopeKind[]) : [])];
    void patchCounter({ env: list[(list.indexOf(cc.env) + 1) % list.length]! });
  };
  const nextStamp = () => {
    const cc = cRef.current;
    if (!cc || cc.stampPos) return;
    const list = slowSkin() ? ART_STAMPS : (Object.keys(STAMPS) as StampId[]);
    // 正在用自己上傳的郵票：點一下回到第一張內建的
    void patchCounter({ stamp: cc.stampAttachmentId ? list[0]! : list[(list.indexOf(cc.stamp) + 1) % list.length]! });
  };
  const nextPm = () => {
    const cc = cRef.current;
    if (!cc || cc.pmPos) return;
    const list = Object.keys(PMS) as PostmarkId[];
    const next = cc.pmAttachmentId ? list[0]! : list[(list.indexOf(cc.pm) + 1) % list.length]!;
    void patchCounter({ pm: next });
  };
  /** 按下去到放開，手指（滑鼠）幾乎沒動：算「點一下」，不算拖 */
  const isTap = (e: { clientX: number; clientY: number }, px: number, py: number) => Math.hypot(px - e.clientX, py - e.clientY) < 6;

  /* ---------- 第 2 步：裝進信封（放進去、封口，一次做完） ---------- */
  const [packing, setPacking] = useState(false);
  const packingRef = useRef(false);
  packingRef.current = packing;
  /**
   * 裝信、封口的動畫要播好幾秒，播完才更新畫面。這段時間如果又貼了郵票、蓋了郵戳，
   * 動畫前拿到的那份資料就是舊的（會把剛貼的郵票蓋掉，畫面上看起來沒貼，再貼又被後端拒絕）。
   * 所以動畫播完重新跟後端要一次最新的；要不到才用舊的。
   */
  const fresh = (old: CounterDTO): Promise<CounterDTO> => api.counter(id).catch(() => old);
  /** 信封正在裝信、封口（翻到背面了）：先不能貼郵票、蓋郵戳 */
  const busyPacking = () => {
    if (!packingRef.current) return false;
    if (!art) toast('等信封封好，再貼郵票、蓋郵戳。');
    return true;
  };
  const packUp = async () => {
    const cc = cRef.current;
    if (!cc || cc.env === 'card' || packing || (cc.inserted && cc.sealed)) return;
    setPacking(true);
    try {
      if (!cc.inserted) {
        await insertLetter();
        // insertLetter 用 setC 更新，等畫面跟上再封口
        await wait(120);
        if (!cRef.current?.inserted) return;
      }
      // 硫酸紙信封（手繪版）：裝好信就停在這裡，火漆留到最後那一步（原本貼郵票、蓋郵戳的時間）才壓
      if (art && cc.env === 'wax') return;
      await sealEnv();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      if (alive.current) setPacking(false);
    }
  };
  /** 硫酸紙信封：壓火漆（印章壓在信封中央），壓好信封才能投進郵筒 */
  const sealWax = async () => {
    const cc = cRef.current;
    if (!cc || cc.env !== 'wax' || !cc.inserted || cc.sealed || packingRef.current || posting.current) return;
    setPacking(true);
    try {
      await sealEnv();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      if (alive.current) setPacking(false);
    }
  };

  // 手繪版：上次裝了信卻還沒封口（中途離開），回來就接著封
  useEffect(() => {
    if (art && c?.inserted && !c.sealed && c.env !== 'wax' && !packingRef.current) void packUp();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c?.inserted, c?.sealed]);

  /* ---------- 拖進郵筒 ---------- */
  /** 點一下信封（手繪版）：打字機模式點在字上＝直接在信封上改；其他地方＝打開填寫視窗 */
  const onEnvTap = (z?: 'from' | 'to') => {
    if (z && cRef.current?.emode === 'type') setEditing(z);
    else setDlg(true);
  };

  /**
   * 投進郵筒：沒貼郵票就先貼在右上角 → 信封上打的字寫給後端 → 寄出 → 信封滑進投信口。
   * g 是拖著的那一份（按對鉤的時候，是從桌上的信封複製出來的）。回 false＝沒投成，信封回到桌上。
   */
  const dropInBox = async (g: HTMLElement): Promise<boolean> => {
    const pbx = $('#ctBox .pbx');
    if (!pbx || !$('#ctBox .slit')) return false;
    // 信封上剛寫的筆畫可能還在路上：等送完再寄，不然會漏掉
    await queue.current;
    // 硫酸紙信封：火漆沒壓好不能投；不貼郵票（舊版後端還要求有郵票時，才在畫面上看不到的地方補一張，免得寄不出去）
    const c0 = cRef.current;
    if (c0?.env === 'wax' && !c0.sealed) {
      setBump((n) => n + 1);
      return false;
    }
    if (!c0?.stampPos && (c0?.env !== 'wax' || c0.missing.includes('STAMP'))) {
      try {
        const n = await api.stamp(id, { x: 0.87, y: 0.24, r: +jit(4).toFixed(1) });
        cRef.current = n;
        setC(n);
      } catch (err) {
        toast((err as Error).message);
        return false;
      }
    }
    // 打字機模式：信封上的字（預設是填寫視窗的名字、地址）只在這時候寫給後端，後端只能追加
    const cc = cRef.current;
    if (art && cc?.emode === 'type') {
      for (const k of ['to', 'from'] as const) {
        if (!cc.etxt[k].c.length) {
          const txt = Array.from(textOfRef.current(k)).slice(0, 200).join('');
          if (!txt.trim()) continue;
          try {
            await api.envelopeText(id, k, txt);
          } catch (err) {
            toast((err as Error).message);
            return false;
          }
        }
        // 這一塊被移動、調過寬度：位置也寫給後端（只認最後一筆）
        const bx = boxesRef.current[k];
        const old = cc.etxt[k].b;
        if (bx && boxMovable(cc.env) && !(old && old.x === bx.x && old.y === bx.y && old.w === bx.w)) {
          try {
            await api.envelopeBox(id, k, bx);
          } catch (err) {
            toast((err as Error).message);
            return false;
          }
        }
      }
    }
    // 先送出，動畫同時播（動畫只是表現，不等它）
    const sending = api.postLetter(id).then(
      (s) => ({ ok: true as const, s }),
      (err: unknown) => ({ ok: false as const, err }),
    );
    // 對準投信口 → 滑進去 → 郵筒晃一下
    if (art) sfx('paper');
    // 手繪郵筒：信封順著黑色投信口的斜度滑進去；郵筒是貼著畫面邊緣的大圖，不晃
    const back = await slideIntoSlot(g, pbx, prefs.era, art ? { tilt: SLOT_TILT, shake: false } : {});
    const r = await sending;
    if (!r.ok) {
      // 寄不出去：信從投信口抽回來，回到桌上
      await back();
      const er = r.err;
      toast(isApiError(er) ? er.message : '沒寄出去。再試一次。');
      return false;
    }
    void app.refreshCounts();
    if (!alive.current) return true;
    // 郵差來收信 → 單號（可略過）。手繪版不播這一段（那是程式畫的幾何郵筒，組員說不要了），直接去追蹤頁看單號
    if (!art) await postScene({ no: r.s.no, box: trip.box, era: prefs.era });
    if (alive.current) nav('/track/' + r.s.no);
    return true;
  };

  const dragEnvelope = (e: React.PointerEvent<HTMLDivElement>, tapZone?: 'from' | 'to') => {
    const ev = envRef.current!;
    const down = { clientX: e.clientX, clientY: e.clientY };
    dragPiece(
      ev,
      e,
      ev.innerHTML,
      async (cx, cy, g, px, py) => {
        // 按下去到放開幾乎沒動：是點一下，不是拖
        if (art && isTap(down, px, py)) {
          onEnvTap(tapZone);
          return false;
        }
        const pbx = $('#ctBox .pbx');
        if (!pbx) return false;
        // 信封很大：手指（滑鼠）放在郵筒上，或信封中心落在郵筒上，都算投進去（郵筒外圍再寬 40px）。
        // 直拿的手機郵筒就在信封正下方，不放寬：不然抓著信封下緣動一下就寄出去了
        const b = pbx.getBoundingClientRect(),
          M = window.innerWidth < 560 ? 0 : 40;
        const onBox = (x: number, y: number) => x >= b.left - M && x <= b.right + M && y >= b.top - M && y <= b.bottom + M;
        if (!onBox(px, py) && !onBox(cx, cy)) return false;
        if (posting.current) return false;
        posting.current = true;
        try {
          return await dropInBox(g);
        } finally {
          posting.current = false;
        }
      },
      (g) => {
        if (cRef.current && $('.ez', g)) paintZones(g, { etxt: shownRef.current ?? counterPkg(cRef.current).etxt });
      },
    );
  };

  /** 按對鉤：沒有自己拖的話，幫忙把信封放進郵筒 */
  const dropByButton = async () => {
    const ev = envRef.current;
    if (!ev || posting.current || !cRef.current) return;
    posting.current = true;
    const r = ev.getBoundingClientRect();
    const g = el('div', 'dragghost', ev.innerHTML);
    g.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;z-index:95;pointer-events:none`;
    document.body.append(g);
    paintZones(g, { etxt: shownRef.current ?? counterPkg(cRef.current).etxt });
    ev.style.visibility = 'hidden';
    let ok = false;
    try {
      ok = await dropInBox(g);
    } catch {
      ok = false;
    } finally {
      if (!ok && ev.isConnected) ev.style.visibility = '';
      g.remove();
      posting.current = false;
    }
  };

  /* ---------- 郵票、郵戳 ---------- */
  /** pick：手繪版直接從收納架上拖那一張郵票（沒給就是拖盤子裡目前選的那張） */
  const dragStamp = (e: React.PointerEvent<HTMLElement>, pick?: StampId) => {
    const cc = cRef.current;
    if (!cc || cc.stampPos || cc.env === 'wax' || needAddr() || busyPacking()) return;
    const p = counterPkg(cc);
    const down = { clientX: e.clientX, clientY: e.clientY };
    dragPiece(
      e.currentTarget,
      e,
      pick ? stampArt(pick, null) : stampArt(p.stamp, p.stampSrc),
      async (cx, cy, _g, px, py) => {
        if (isTap(down, px, py)) {
          // 點一下：收納架上的是「選這一張」（沒貼就投的話會貼它），盤子裡的是換下一張
          if (pick) void patchCounter({ stamp: pick, stampAttachmentId: null });
          else nextStamp();
          return false;
        }
        const b = $('#ctEnv .envf')!.getBoundingClientRect();
        if (cx < b.left || cx > b.right || cy < b.top || cy > b.bottom) return false;
        try {
          const now = cRef.current;
          if (pick && now && (now.stamp !== pick || now.stampAttachmentId)) await api.patchCounter(id, { stamp: pick, stampAttachmentId: null });
          const n = await api.stamp(id, { x: (cx - b.left) / b.width, y: (cy - b.top) / b.height, r: +jit(6).toFixed(1) });
          if (art) effect();
          setC(n);
          requestAnimationFrame(() => {
            const st = $('#ctEnv .ev-stamp');
            if (st) void anim(st, [{ scale: '1.12' }, { scale: '.97', offset: 0.6 }, { scale: '1' }], { d: 380 });
          });
          return true;
        } catch (err) {
          toast((err as Error).message);
          return false;
        }
      },
      (g) => {
        // 拿起來的郵票跟貼到信封上的一樣大（信封寬的 11.8%，同 skin-slow.css 的 .ev-stamp）
        const env = $('#ctEnv .envf');
        if (pick && env) g.style.width = env.clientWidth * 0.118 + 'px';
      },
    );
  };

  const dragPm = (e: React.PointerEvent<HTMLElement>) => {
    const wax = cRef.current?.env === 'wax';
    // 硫酸紙信封：這支印章拿來壓火漆（不蓋郵戳）
    if ((wax ? cRef.current?.sealed || !cRef.current?.inserted : cRef.current?.pmPos) || needAddr() || busyPacking()) return;
    const down = { clientX: e.clientX, clientY: e.clientY };
    const src = e.currentTarget;
    const stage = src.closest<HTMLElement>('.ct-stage');
    // 手繪版：印章平常收在櫃子裡（下半截被櫃子擋住的那張圖），拿起來換成組員畫的完整「使用中」那張
    const held = art ? `<img class="rubber-art" src="${A('印章-使用')}" alt="" draggable="false">` : rubberSVG();
    dragPiece(
      src,
      e,
      held,
      async (cx, _cy, g, px, ppy) => {
        if (isTap(down, px, ppy)) {
          if (!wax && !art) nextPm(); // 手繪版的郵戳固定（日期），點一下不換
          return false;
        }
        if (wax) {
          // 放到信封上就壓火漆（壓在信封中央）：手上這支先收掉，由壓火漆的動畫自己把印章放下來
          const eb = $('#ctEnv .envf')!.getBoundingClientRect();
          if (cx < eb.left || cx > eb.right || ppy < eb.top || ppy > eb.bottom) return false;
          g.style.visibility = 'hidden';
          await sealWax();
          if (src.isConnected) src.style.visibility = '';
          return true;
        }
        const b = $('#ctEnv .envf')!.getBoundingClientRect(),
          gr = g.getBoundingClientRect(),
          // 郵戳蓋在印章底下：照組員的圖，郵戳的中心在印章高度的 90.6%（印章 1394,1033 138×298；郵戳 1399,1239 129×128）
          py = art ? gr.top + gr.height * 0.906 : gr.bottom - 6;
        if (cx < b.left || cx > b.right || py < b.top || py > b.bottom) return false;
        const req = api.postmark(id, { x: (cx - b.left) / b.width, y: (py - b.top) / b.height, r: +jit(14).toFixed(1) }).then(
          (n) => n,
          (err: unknown) => err as Error,
        );
        if (art) setTimeout(() => sfx('stamp'), 170);
        await anim(g, [{ translate: '0 0' }, { translate: '0 10px', scale: '.95' }, { translate: '0 -6px' }], { d: 420, e: 'ease-in-out' });
        const n = await req;
        if (n instanceof Error) {
          toast(n.message);
          return false;
        }
        setC(n);
        // 蓋完，印章回到櫃子裡
        if (src.isConnected) src.style.visibility = '';
        return true;
      },
      (g) => {
        if (art && stage && src.id === 'shelfPm') g.style.width = (stage.clientWidth * 138) / 2717 + 'px';
      },
    );
  };

  /* ---------- 桌上的信紙（非手繪版）：一張完整的信紙，裝信時從這裡滑進信封 ---------- */
  const sheetKey = c ? JSON.stringify([c.inserted, c.env === 'card']) : '';
  useLayoutEffect(() => {
    const box = foldRef.current,
      cc = cRef.current;
    if (!box || !cc || cc.env === 'card') return;
    box.innerHTML = '';
    if (cc.inserted) {
      box.innerHTML = '<p class="hint" style="padding:12px">信已經在信封裡了。</p>';
      return;
    }
    const aw = box.clientWidth || 300,
      ah = box.clientHeight || 400,
      sc = Math.min(240, aw * 0.62, (ah - 40) / 1.414),
      w = sc,
      h = 1.414 * sc;
    const pkEl = el('div', 'pk');
    pkEl.style.cssText = `width:${w}px;height:${h}px;left:${aw / 2 - w / 2}px;top:${ah / 2 - h / 2}px`;
    const face = el('div', 'pk-face'),
      th = el('div', 'pk-th');
    face.append(th);
    pkEl.append(face);
    box.append(pkEl);
    mountSheet(th, ownSheet(L), sc, {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetKey]);

  /* ---------- 裝信、封口 ---------- */
  const insertLetter = async () => {
    const cc = cRef.current;
    if (!cc || cc.inserted) return;
    // 信紙從哪裡出發：非手繪版是桌上那張信紙；手繪版是收納架上畫的那疊信紙
    const pkEl = $('#ctFold .pk') ?? $('.ct-hit[data-pick="paper"]'),
      ev = $('#ctEnv .envf');
    let n: CounterDTO;
    try {
      n = await api.insert(id);
    } catch (e) {
      toast((e as Error).message);
      return;
    }
    if (slowSkin()) sfx('paper');
    if (slowSkin() && pkEl && ev) {
      // 手繪版：信紙變成組員畫的「摺好的信」，移到信封上方再滑進去（位置照原圖：信封寬的 93.6%、左邊留 3.9%）
      // 信放進去之後停的位置，各照她畫的信封：牛皮紙 519,1077 1075×540；硫酸紙 535,1070 1073×554；信 561,1124 1006×442
      const wax = cc.env === 'wax';
      const a = pkEl.getBoundingClientRect(),
        b = ev.getBoundingClientRect(),
        tw = b.width * (wax ? 0.93756 : 0.936),
        th = (tw * 442) / 1006,
        tl = b.left + b.width * (wax ? 0.02423 : 0.039),
        tt = b.top + b.height * (wax ? 0.09747 : 0.087);
      const g = el('img', wax ? 'ev-fold' : 'fold-art');
      (g as HTMLImageElement).src = A('已折叠信纸');
      if (wax) {
        // 硫酸紙信封：信放在信封「裡面」（信封圖層的下面），所以滑進去的時候下半截就被半透明的信封蓋住；位置跟裝好之後的 .ev-fold 一樣
        ev.append(g);
      } else {
        g.style.cssText = `position:fixed;left:${tl}px;top:${tt}px;width:${tw}px;height:${th}px;z-index:94;pointer-events:none`;
        document.body.append(g);
      }
      if (pkEl.classList.contains('pk')) pkEl.style.opacity = '0';
      const from = `translate(${a.left + a.width / 2 - (tl + tw / 2)}px,${a.top + a.height / 2 - (tt + th / 2)}px) scale(${Math.max(0.2, a.width / tw).toFixed(3)})`;
      await anim(
        g,
        [
          { transform: from, opacity: 0 },
          { transform: from, opacity: 1, offset: 0.15 },
          { transform: 'translate(0,-22px)', opacity: 1, offset: 0.68 },
          { transform: 'none', opacity: 1, offset: 0.86 },
          { transform: 'none', opacity: wax ? 1 : 0 },
        ],
        // 手繪版只留組員畫的「摺好的信」滑進信封，不演別的（3.0 沒有摺信、裝信的互動）
        { d: 900, e: INOUT },
      );
      // 硫酸紙：信已經停在信封底下的位置，換成重畫後的那一張（位置一樣，看不出來）
      if (wax) setC(await fresh(n));
      g.remove();
    } else if (pkEl && ev) {
      const a = pkEl.getBoundingClientRect(),
        b = ev.getBoundingClientRect(),
        dx = b.left + b.width / 2 - (a.left + a.width / 2),
        dy = b.top + b.height / 2 - (a.top + a.height / 2);
      await anim(
        pkEl,
        [
          { translate: '0 0', scale: '1', opacity: 1 },
          { translate: `${dx}px ${dy - 30}px`, scale: '.75', opacity: 1, offset: 0.7 },
          { translate: `${dx}px ${dy}px`, scale: '.6', opacity: 0 },
        ],
        { d: 1150, e: INOUT },
      );
    }
    for (const a of $$('#ctAtts .catt')) {
      if (!ev) break;
      const r1 = a.getBoundingClientRect(),
        b = ev.getBoundingClientRect();
      await anim(
        a,
        [
          { translate: '0 0', opacity: 1 },
          { translate: `${b.left + b.width / 2 - (r1.left + r1.width / 2)}px ${b.top + b.height / 2 - (r1.top + r1.height / 2)}px`, scale: '.4', opacity: 0 },
        ],
        { d: 700, e: INOUT },
      );
    }
    if (ev) void anim(ev, [{ scale: '1' }, { scale: '1.02' }, { scale: '1' }], { d: 300 });
    setC(await fresh(n));
    if (!art) toast('裝進去了。');
  };

  const sealEnv = async () => {
    const cc = cRef.current;
    if (!cc) return;
    if (!cc.inserted) {
      toast('信還沒裝進信封。');
      return;
    }
    if (cc.sealed) return;
    let n: CounterDTO;
    try {
      n = await api.seal(id);
    } catch (e) {
      toast((e as Error).message);
      return;
    }
    const host = envRef.current!;
    // 手繪版：信封翻面、封舌蓋上、撕條淡入這些是程式畫的動畫，組員不要。
    // 只留她畫的圖——火漆被印章壓一下。
    const art = slowSkin();
    // 硫酸紙信封（手繪版）：不翻面，火漆直接壓在正面中央（她的圖正面、背面是同一張，火漆在封舌尖端）
    const waxFront = art && cc.env === 'wax';
    let flap: HTMLElement | null = null,
      strip: HTMLElement | null = null,
      wx: HTMLElement | null = null;
    if (waxFront) {
      const face = $('.envf', host);
      if (face) {
        wx = el('span', 'ev-waxseal pre');
        face.append(wx);
      }
    } else if (!art) {
      // 手繪版的牛皮紙不翻面：背面是程式畫的，組員不要；而且封口途中確認地址的話，畫面會停在背面換不回來
      await anim(host, [{ transform: 'none' }, { transform: 'translateY(-10px) scaleX(0)' }], { d: 380, e: 'cubic-bezier(.5,0,.9,.5)' });
      host.innerHTML = envBackHTML(counterPkg(cc), {}, prefs.era);
      flap = $('.eb-flap', host);
      strip = $('.eb-strip', host);
      wx = $('.eb-wax', host);
      if (wx) wx.style.opacity = '0';
      await anim(host, [{ transform: 'translateY(-10px) scaleX(0)' }, { transform: 'none' }], { d: 440, e: 'cubic-bezier(.1,.5,.3,1)' });
    }
    if (!art && flap) await anim(flap, [{ transform: 'scaleY(-1)', opacity: 0.4 }, { transform: 'scaleY(1.03)', opacity: 1, offset: 0.8 }, { transform: 'none', opacity: 1 }], { d: 900, e: INOUT });
    if (!art && strip) await anim(strip, [{ opacity: 0.3, translate: '0 -6px' }, { opacity: 1, translate: '0 0' }], { d: 600 });
    // 火漆先滴上去（還沒壓的樣子），印章壓一下才出現紋路
    if (wx) {
      wx.classList.add('pre');
      if (art) wx.style.opacity = '';
      else {
        await anim(wx, [{ transform: 'scale(1.9)', opacity: 0 }, { transform: 'scale(.9)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { d: 750, e: 'cubic-bezier(.3,1.4,.5,1)' });
        await wait(350);
      }
      // 手繪版：組員畫的印章從上面壓下來、停一下、再拿開
      let tool: HTMLElement | null = null;
      // 印章是從櫃子裡拿出來用的：用的時候櫃子裡那一顆先不見
      const shelf = $('#shelfPm');
      if (slowSkin()) {
        if (shelf) shelf.style.visibility = 'hidden';
        const r = wx.getBoundingClientRect(),
          w = r.width * 1.12,
          h = (w * 298) / 138;
        tool = el('img', 'seal-tool');
        (tool as HTMLImageElement).src = A('印章-使用');
        tool.style.cssText = `position:fixed;left:${r.left + r.width / 2 - w / 2}px;top:${r.top + r.height / 2 - h * 0.906}px;width:${w}px;height:${h}px;z-index:94;pointer-events:none`;
        document.body.append(tool);
        await anim(tool, [{ transform: 'translateY(-70px)', opacity: 0 }, { transform: 'translateY(-40px)', opacity: 1, offset: 0.35 }, { transform: 'none', opacity: 1 }], { d: 520, e: INOUT });
        sfx('stamp');
        await wait(250);
      }
      wx.classList.remove('pre');
      if (tool) {
        await anim(tool, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-60px)', opacity: 0 }], { d: 380, e: INOUT });
        tool.remove();
      }
      if (shelf) shelf.style.visibility = '';
      if (!art) await anim(wx, [{ transform: 'scale(.9)' }, { transform: 'none' }], { d: 320 });
    }
    if (art) {
      // 手繪版一直是正面（火漆已經是壓好的樣子），換成正式的畫面就好，不淡出淡入
      setC(await fresh(n));
    } else {
      await wait(500);
      await anim(host, [{ transform: 'none' }, { transform: 'translateY(-10px) scaleX(0)' }], { d: 380, e: 'cubic-bezier(.5,0,.9,.5)' });
      setC(await fresh(n));
      requestAnimationFrame(() => void anim(envRef.current, [{ transform: 'translateY(-10px) scaleX(0)' }, { transform: 'none' }], { d: 440, e: 'cubic-bezier(.1,.5,.3,1)' }));
    }
    if (!art) toast(n.env === 'wax' ? '火漆壓好了。' : '封好了。');
  };

  /* ---------- 地址 ---------- */
  const saveEnv = (k: keyof EnvAddress, v: string) => {
    const next = { ...env, [k]: v };
    setEnv(next);
    if (/Email/.test(k) && c) setC({ ...c, addrOk: false, missing: c.missing.includes('ADDRESS') ? c.missing : ['ADDRESS', ...c.missing] });
    if (envSave.current.t) clearTimeout(envSave.current.t);
    envSave.current.t = setTimeout(() => {
      envSave.current.t = null;
      envSave.current.p = api
        .patchLetter(id, { env: Object.fromEntries(Object.entries(next).map(([a, b]) => [a, b.trim()])) })
        .then((nl) => {
          onLetter({ ...nl, trip: L.trip });
          return api.counter(id).then(setC);
        })
        .catch((e) => toast((e as Error).message));
    }, 400);
  };
  const flushEnv = async () => {
    if (envSave.current.t) {
      clearTimeout(envSave.current.t);
      envSave.current.t = null;
      envSave.current.p = api.patchLetter(id, { env: Object.fromEntries(Object.entries(env).map(([a, b]) => [a, b.trim()])) });
    }
    await envSave.current.p.catch(() => undefined);
  };

  const confirmAddr = () => {
    const e = env;
    // 明信片：先選地址寫在哪一面（氣泡），選完接著確認
    if (art && cRef.current?.env === 'card' && !sideOf(cRef.current)) {
      setDlg(true);
      setSideAsk({ anchor: document.getElementById('addrBtn'), go: true });
      return;
    }
    if (!okMail(e.fromEmail.trim()) || !okMail(e.toEmail.trim())) {
      // 手繪版：打開填寫視窗，讓她看到缺哪一格（不跳系統提示）
      if (art) setDlg(true);
      else toast('兩邊的信箱都要填，像 name@example.com 這樣。');
      return;
    }
    openModal({
      win: true,
      content: (
        <>
          <h2 className="win-title">{T('地址對嗎？')}</h2>
          <p className="win-text">{T('信箱寫錯，退信要等很久。')}</p>
          <div className="calc">
            <ol style={{ listStyle: 'none', padding: 0 }}>
              <li>
                {T('收件人信箱：')}<b>{e.toEmail}</b>
              </li>
              <li>{T('收件人地址：')}{e.toAddr || T('（沒填）')}</li>
              <li>
                {T('寄件人信箱：')}<b>{e.fromEmail}</b>
              </li>
              <li>{T('寄件人地址：')}{e.fromAddr || T('（沒填）')}</li>
            </ol>
          </div>
          <AddrFoot
            onYes={async () => {
              await flushEnv();
              try {
                setC(await api.confirmAddress(id));
                closeModal();
                setDlg(false);
                if (!art) toast('地址確認了。');
              } catch (err) {
                toast((err as Error).message);
              }
            }}
          />
        </>
      ),
    });
  };

  /* ---------- 上傳信封、郵票、郵戳 ---------- */
  const envFileRef = useRef<HTMLInputElement>(null);
  const uploadAnd = async (f: File | undefined, purpose: 'skin' | 'stamp' | 'postmark', patch: (attId: string) => Parameters<typeof api.patchCounter>[1]) => {
    if (!f) return;
    try {
      const cv = await readImg(f, 900);
      const a = await api.upload(id, await toJpeg(cv), purpose, purpose + '.jpg');
      setC(await api.patchCounter(id, patch(a.id)));
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const patchCounter = async (p: Parameters<typeof api.patchCounter>[1]) => {
    try {
      setC(await api.patchCounter(id, p));
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const pickBox = async (box: MailboxColor) => {
    if (box === trip.box) return;
    try {
      const t2 = await api.setBox(id, box);
      setTrip(t2);
      onLetter({ ...L, trip: t2 });
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const goHome = async () => {
    try {
      await flushEnv();
      await api.goHome(id);
      nav('/desk');
      if (!art) toast('信帶回書桌了。櫃台做過的事都還留著。');
    } catch (e) {
      toast((e as Error).message);
    }
  };

  // 填寫視窗：Esc 關掉；打開時，收件人信箱還空著就把游標放在那裡
  useEffect(() => {
    if (!art || !dlg) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.getElementById('modal')) setDlg(false);
    };
    document.addEventListener('keydown', key);
    const t = setTimeout(() => {
      const ins = Array.from(document.querySelectorAll<HTMLInputElement>('.ct-dlg input:not([readonly])'));
      // 收件人信箱是必填：還空著就把游標放在那裡；都填好了就不動（不畫焦點框）
      ins.find((i) => i.dataset.k === 'toEmail' && !i.value)?.focus({ preventScroll: true });
    }, 80);
    return () => {
      document.removeEventListener('keydown', key);
      clearTimeout(t);
    };
  }, [art, dlg]);
  // 在信封上改字：游標放到最後
  useEffect(() => {
    const t = etextRef.current;
    if (!editing || !t) return;
    t.focus({ preventScroll: true });
    t.setSelectionRange(t.value.length, t.value.length);
  }, [editing]);

  // 打字那一塊的高度跟著字的行數走（框剛好包住字，寬度改了、字重新排也一樣）
  useLayoutEffect(() => {
    const ta = etextRef.current;
    if (!ta || !editing || !c || !boxMovable(c.env)) return;
    ta.style.height = 'auto';
    ta.style.height = ta.scrollHeight + 'px';
  });
  if (!c || !pk) return <p className="hint">櫃台的人正在找信封…</p>;
  const lk = c.envLocked;
  // 三個步驟。明信片不用信封，中間那一步是貼郵票
  const steps: [string, boolean][] = [
    ['確認地址', c.addrOk],
    pc ? ['貼郵票', !!c.stampPos] : ['裝進信封', c.inserted && c.sealed],
    ['拖進郵筒', false],
  ];
  const stampName = c.stampAttachmentId ? '自己上傳的' : STAMPS[c.stamp];
  const pmName = c.pmAttachmentId ? '自己上傳的' : PMS[c.pm];
  const stepsEl = (
        <ol className="steps steps3" id="steps">
          {steps.map(([t, ok], i) => (
            <li key={t} className={ok ? 'ok' : ''}>
              <span className="sn">{ok ? '✓' : i + 1}</span> {t}
            </li>
          ))}
        </ol>
  );
  const packBtnNarrow = (
    <button type="button" className="btn primary" disabled={packing || (c.inserted && c.sealed)} onClick={() => (setDlg(false), void packUp())}>
      {c.inserted && c.sealed ? '裝好、封好了' : c.inserted ? '封口' : '裝進信封'}
    </button>
  );
  const packBtn = (
            <button type="button" className={'btn' + (c.addrOk && !(c.inserted && c.sealed) ? ' primary' : '')} id="packBtn" disabled={packing || (c.inserted && c.sealed)} onClick={() => void packUp()}>
              {c.inserted && c.sealed ? '裝好、封好了' : packing ? '裝信中…' : c.inserted ? '封口' : '裝進信封'}
            </button>
  );

  const main = (
    <>
      <div className="ct-table">
        <div className="ct-head">
          <h2 className="h2">{trip.placeName}・櫃台</h2>
          <span className="hint">東西都攤在桌上。信封、郵票、郵戳章點一下可以換；貼上去、蓋下去就不能重來。</span>
        </div>
        <div className="ct-stage">
        <div className="ct-main">
          <div className={'ct-envwrap' + (c.env === 'chinese' ? ' v' : '')}>
            <div
              id="ctEnv"
              className={'ct-env' + (art ? (!zone ? ' ct-tap' : '') + (c.addrOk ? '' : ' ct-need') : !pc && !lk && !zone ? ' ct-tap' : '')}
              ref={envRef}
              onPointerDown={onEnvPointerDown}
              onClick={(e) => {
                if (zone) return;
                // 手繪版：點信封是打開填寫視窗（換信封改點收納架上的）；拖去投郵筒不算點
                if (!art) nextEnv();
                else if (!envDown.current || Math.hypot(e.clientX - envDown.current.x, e.clientY - envDown.current.y) < 6) setDlg(true);
              }}
              title={!art && !pc && !lk ? '點一下換信封' : undefined}
            />
            {!pc && (
              <span className="hint ct-envname" id="envName">
                {(ENVS[c.env] || ENVS.kraft).label}・{(ENVS[c.env] || ENVS.kraft).sub}
                {!lk && !art && '（點信封換一種）'}
              </span>
            )}
            <textarea ref={eimeRef} id="eime" className="ime" aria-label="在信封上打字" autoComplete="off" spellCheck={false} />
          </div>
          <div className="ct-box" id="ctBox" ref={boxRef}>
            <div className="pbx-host" dangerouslySetInnerHTML={{ __html: slowSkin() ? artPostboxHTML(trip.box, A('邮筒')) : postboxHTML(trip.box, prefs.era) }} />
            <span className="hint">都準備好了，把信封拖進郵筒。</span>
          </div>
        </div>
        <div className="ct-low">
          {!pc && (
            <div className="ct-foldwrap">
              <span className="label">信紙</span>
              <div id="ctFold" className="ct-fold" ref={foldRef}></div>
              <span className="hint" id="foldInfo">{c.inserted ? '' : '按「裝進信封」，信就會摺好放進去。'}</span>
            </div>
          )}
          <div className="ct-tray">
            <span className="label">郵票與郵戳</span>
            <div className="tray-row">
              {c.stampPos ? (
                <span className="hint">郵票貼好了。</span>
              ) : (
                <div className={'tray-stamp ct-tap' + (c.stampAttachmentId ? ' custom' : '')} id="trayStamp" title={T('郵票')} onPointerDown={dragStamp} dangerouslySetInnerHTML={{ __html: stampArt(pk.stamp, pk.stampSrc) }} />
              )}
              {c.pmPos ? (
                <span className="hint">郵戳蓋好了。</span>
              ) : (
                <div className="tray-pm ct-tap" id="trayPm" title={T('郵戳')} onPointerDown={dragPm} dangerouslySetInnerHTML={{ __html: rubberSVG() }} />
              )}
            </div>
            <span className="hint" id="trayInfo">
              {c.stampPos ? '' : TT('郵票：{x}。', { x: stampName })}
              {c.pmPos ? '' : TT('郵戳：{x}。', { x: pmName })}
              {(!c.stampPos || !c.pmPos) && T('點一下換，拖到信封上。')}
            </span>
            {L.attachments.length > 0 && !pc && (
              <>
                <span className="label">附件</span>
                <div className="ct-atts" id="ctAtts">
                  {c.inserted ? <span className="hint">附件跟著信裝進去了。</span> : L.attachments.map((a) => <img key={a.id} className="catt" src={attachmentUrl(a.id)} alt="附件" />)}
                </div>
              </>
            )}
          </div>
        </div>
        </div>
      </div>
      {art && (
        <div className="ct-sr">
          {/* 手繪版桌上不放說明文字；進度與「裝進信封」留給螢幕報讀與鍵盤 */}
          {stepsEl}
          {!pc && packBtn}
        </div>
      )}
    </>
  );
  const zoneDone = art && zone && (
    <button type="button" className="btn small ct-zone-done" data-zone="" onClick={() => setZone(null)}>
      {T('寫完')}
    </button>
  );
  const side = (!art || dlg) && (
      <div className={art ? 'ct-dlg-wrap' : 'ct-side-wrap'} onPointerDown={(e) => art && e.target === e.currentTarget && setDlg(false)}>
      <aside className={art ? 'ct-dlg' : 'panel ct-side'} role={art ? 'dialog' : undefined} aria-label={art ? '寄件人與收件人' : undefined}>
        {art && (
          <button type="button" className="ct-dlg-x" aria-label="關閉" onClick={() => setDlg(false)}>
            <img src={A('叉')} alt="" draggable={false} />
          </button>
        )}
        {!art && stepsEl}

        <div className="tgroup" style={{ width: '100%' }}>
          <span className="label">{art ? '寄件人與收件人' : '1　確認地址'}</span>
          <div className="envform">
            {[0, 1].map((g) => (
              <div className="grp" key={g}>
                <span className="hint">{g ? T('收件人') : T('寄件人')}</span>
                {ADDR_FIELDS.slice(g * 3, g * 3 + 3).map(([k, ph, type]) =>
                  // 寄件人信箱一律是登入的帳號信箱（伺服器寄出時也會用它），不能改
                  k === 'fromEmail' ? (
                    <input key={k} data-k={k} type={type} value={app.user?.email ?? env[k]} readOnly />
                  ) : (
                    <input key={k} data-k={k} type={type} value={env[k]} placeholder={T(ph)} autoComplete="off" onChange={(e) => saveEnv(k, e.target.value)} />
                  ),
                )}
              </div>
            ))}
          </div>
          <button type="button" className={'btn' + (c.addrOk ? '' : ' primary')} id="addrBtn" onClick={confirmAddr}>
            {c.addrOk ? '再看一次地址' : '確認地址'}
          </button>
        </div>

        {art ? (
          c.addrOk && !pc && <div className="tgroup ct-narrow-only">{packBtnNarrow}</div>
        ) : pc ? (
          <div className="tgroup">
            <span className="label">2　貼郵票</span>
            <p className="hint">明信片不用信封，地址和郵票直接在背面。把郵票拖上去，或直接投，會幫你貼在右上角。</p>
          </div>
        ) : (
          <div className="tgroup">
            <span className="label">2　裝進信封</span>
            {packBtn}
            <p className="hint">把信摺好、放進去、封口。裝進去之後信封就不能換了。</p>
          </div>
        )}

        {!art && (
        <div className="tgroup">
          <span className="label">3　拖進郵筒</span>
          <p className="hint">把信封拖到郵筒上放開。投進去就寄出了，拿不回來。</p>
        </div>
        )}

        {(!art || c.addrOk) && (<>
        <div className="tgroup">
          <span className="label">郵筒</span>
          <div className="seg" id="bxSeg">
            {(
              [
                ['green', '綠色郵筒・普通'],
                ['red', '紅色郵筒・限時'],
              ] as [MailboxColor, string][]
            ).map(([v, l]) => (
              <button key={v} type="button" data-v={v} aria-pressed={trip.box === v} onClick={() => void pickBox(v)}>
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="tgroup">
          <span className="label">信封上的字（選填）</span>
          <div className="seg" id="emSeg">
            {(
              [
                ['type', '打字機'],
                ['hand', '手寫'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} type="button" data-v={v} aria-pressed={c.emode === v} onClick={() => void patchCounter({ emode: v })}>
                {l}
              </button>
            ))}
          </div>
          <div className="row2">
            <button type="button" className="btn small" data-zone="to" aria-pressed={zone === 'to'} onClick={() => (setZone('to'), setDlg(false))}>
              寫收件人
            </button>
            <button type="button" className="btn small" data-zone="from" aria-pressed={zone === 'from'} onClick={() => (setZone('from'), setDlg(false))}>
              寫寄件人
            </button>
            {zone && (
              <button type="button" className="btn small" data-zone="" onClick={() => setZone(null)}>
                寫好了
              </button>
            )}
          </div>
          <p className="hint">跟寫信一樣，寫上去就擦不掉。</p>
        </div>

        <div className="tgroup">
          <span className="label">用自己的圖（選填）</span>
          <div className="row2 ct-uploads">
            {!pc && (
              <label className={'btn small ghost' + (lk ? ' dis' : '')}>
                信封
                <input
                  ref={envFileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  disabled={lk}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    void uploadAnd(f, 'skin', (a) => ({ skinAttachmentId: a, env: 'custom' }));
                  }}
                />
              </label>
            )}
            <label className={'btn small ghost' + (c.stampPos ? ' dis' : '')}>
              郵票
              <input
                type="file"
                accept="image/*"
                hidden
                disabled={!!c.stampPos}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void uploadAnd(f, 'stamp', (a) => ({ stampAttachmentId: a }));
                }}
              />
            </label>
            <label className={'btn small ghost' + (c.pmPos ? ' dis' : '')}>
              郵戳
              <input
                type="file"
                accept="image/*"
                hidden
                disabled={!!c.pmPos}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void uploadAnd(f, 'postmark', (a) => ({ pmAttachmentId: a }));
                }}
              />
            </label>
          </div>
        </div>
        </>)}

        <div>
          <button type="button" className="btn small ghost" id="goHome" onClick={() => void goHome()}>
            先把信帶回書桌
          </button>
        </div>
      </aside>
      </div>
  );
  /* ---------- 手繪版（組員畫的桌面）：選信封 → 看信 → 裝進信封 → 填地址 → 投郵筒 ---------- */
  const onTable = pc || c.inserted;
  // 順序：桌上沒信封 → 選信封 → 看信（翻到底）→ 裝進信封，桌上才有信封 → 填地址 → 拖進郵筒
  const step: 'choose' | 'read' | 'addr' | 'post' = !onTable ? (phase === 'read' ? 'read' : 'choose') : c.addrOk ? 'post' : 'addr';
  // 郵票和郵戳都上了才能投進郵筒：沒貼沒蓋的話，對鉤先幫忙貼、蓋，再按一次才投
  // 硫酸紙信封不貼郵票、不蓋郵戳，改成壓火漆（時間點跟貼郵票、蓋郵戳同一步）
  const isWax = c.env === 'wax';
  const marksOk = isWax ? c.sealed : !!c.stampPos && !!c.pmPos;
  /** 收納架上的印章還能不能用：郵戳蓋好了、火漆壓好了就不能再拿 */
  const stampDone = isWax ? c.sealed : !!c.pmPos;
  const GUIDE: Record<typeof step, string> = pc
    ? { choose: '', read: '', addr: T('點明信片，填地址'), post: marksOk ? T('拖進郵筒') : T('貼郵票、蓋郵戳') }
    : { choose: T('選信封'), read: '', addr: T('點信封，填地址'), post: marksOk ? T('拖進郵筒') : isWax ? T('壓火漆') : T('貼郵票、蓋郵戳') };
  const OK_LABEL: Record<typeof step, string> = { choose: T('選好了'), read: T('裝進信封'), addr: T('確認地址'), post: marksOk ? T('投進郵筒') : isWax ? T('壓火漆') : T('貼郵票、蓋郵戳') };
  /** 郵票、郵戳還沒上的就補上：郵票貼右上角，郵戳蓋在郵票的左下 */
  const fillMarks = async () => {
    if (posting.current || cRef.current?.env === 'wax') return;
    posting.current = true;
    try {
      if (!cRef.current?.stampPos) {
        const n = await api.stamp(id, { x: 0.87, y: 0.24, r: +jit(4).toFixed(1) });
        cRef.current = n;
        setC(n);
        if (art) effect();
        await wait(380);
      }
      if (!cRef.current?.pmPos) {
        const n = await api.postmark(id, { x: 0.76, y: 0.34, r: +jit(14).toFixed(1) });
        cRef.current = n;
        setC(n);
        if (art) sfx('stamp');
      }
    } catch (err) {
      toast((err as Error).message);
    } finally {
      posting.current = false;
    }
  };
  const next = () => {
    const cc = cRef.current;
    if (!cc || packing || posting.current) return;
    if (step === 'choose') {
      // 信封一定要自己選（一共兩種）：還沒選就按對鉤，提示條跳一下
      if (!ART_ENVS.includes(cc.env)) setBump((n) => n + 1);
      else setPhase('read');
    } else if (step === 'read') void packUp();
    else if (step === 'addr') confirmAddr();
    else if (!marksOk) void (cc.env === 'wax' ? sealWax() : fillMarks());
    else void dropByButton();
  };
  const pickMode = (m: 'type' | 'hand', anchor: HTMLElement | null = null) => {
    void patchCounter({ emode: m });
    // 明信片：選了打字或手寫，就問地址寫在哪一面（信沒有這個問題，窗口跟信的一樣）
    if (art && cRef.current?.env === 'card' && !sideOf(cRef.current)) setSideAsk({ anchor, go: false });
    // 地址確認過了：回到信封上直接打字（或寫）；還沒確認就留在視窗裡
    if (cRef.current?.addrOk) {
      setDlg(false);
      if (m === 'type') setTimeout(() => setEditing('to'), 60);
    }
  };
  /** 組員畫的切換鍵（鍵盤＝打字，筆＝手寫）：底是「切换键盘垫底」，記號疊在上面，位置照 assets.json */
  const modeSym = (name: string): React.CSSProperties => {
    const b = M['切换键盘垫底']!,
      m = M[name]!;
    return { left: (((m.x - b.x) / b.w) * 100).toFixed(2) + '%', top: (((m.y - b.y) / b.h) * 100).toFixed(2) + '%', width: ((m.w / b.w) * 100).toFixed(2) + '%', height: ((m.h / b.h) * 100).toFixed(2) + '%' };
  };
  const modeBtn = (m: 'type' | 'hand', label: string, black: string, blue: string) => (
    <button type="button" className="ct-mode" aria-pressed={c.emode === m} aria-label={label} onClick={(e) => pickMode(m, e.currentTarget)}>
      <img className="ct-mode-base" src={A('切换键盘垫底')} alt="" draggable={false} />
      <img className="ct-mode-sym ct-mode-black" src={A(black)} alt="" draggable={false} style={modeSym(black)} />
      <img className="ct-mode-sym ct-mode-blue" src={A(blue)} alt="" draggable={false} style={modeSym(blue)} />
    </button>
  );
  const zoneStyle = (e: EnvelopeKind, k: 'from' | 'to'): React.CSSProperties => {
    const [x, y, w, h] = zoneBox(e, k);
    return { left: x + '%', top: y + '%', width: w + '%', height: h + '%' };
  };
  /** 打字那一塊現在的位置：動過的、後端記的、信封預設的，依序 */
  const boxNow = (k: 'from' | 'to'): EnvBox => envBoxOf(c!.env, k, boxes[k] ?? c!.etxt[k].b);
  /** 拖框：mode＝move（四個角與上下邊，整塊移動）、l／r（左右邊，調寬度）。位置夾在信封裡面，寬度最窄 12% */
  const dragBox = (e: React.PointerEvent<HTMLElement>, k: 'from' | 'to', mode: 'move' | 'l' | 'r') => {
    if (e.button > 0) return;
    e.preventDefault();
    e.stopPropagation();
    const envEl = envRef.current,
      ta = etextRef.current;
    if (!envEl) return;
    const rect = envEl.getBoundingClientRect();
    const b0 = boxNow(k);
    const hPct = ta ? (ta.offsetHeight / rect.height) * 100 : 20;
    const MINW = 12,
      EDGE_X = 3,
      EDGE_Y = 4;
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const sx = e.clientX,
      sy = e.clientY,
      h = e.currentTarget;
    boxDrag.current = true;
    h.setPointerCapture?.(e.pointerId);
    const move = (ev: PointerEvent) => {
      const dx = ((ev.clientX - sx) / rect.width) * 100,
        dy = ((ev.clientY - sy) / rect.height) * 100;
      let n: EnvBox;
      // 不拖出信封的紙邊：左右留 3%、上下留 4%（她畫的外框在那裡）
      if (mode === 'move') n = { x: clamp(b0.x + dx, EDGE_X, 100 - EDGE_X - b0.w), y: clamp(b0.y + dy, EDGE_Y, Math.max(EDGE_Y, 100 - EDGE_Y - hPct)), w: b0.w };
      else if (mode === 'r') n = { x: b0.x, y: b0.y, w: clamp(b0.w + dx, MINW, 100 - EDGE_X - b0.x) };
      else {
        const x = clamp(b0.x + dx, EDGE_X, b0.x + b0.w - MINW);
        n = { x, y: b0.y, w: b0.x + b0.w - x };
      }
      n = { x: Math.round(n.x * 100) / 100, y: Math.round(n.y * 100) / 100, w: Math.round(n.w * 100) / 100 };
      setBoxes((o) => ({ ...o, [k]: n }));
    };
    const up = () => {
      h.removeEventListener('pointermove', move);
      h.removeEventListener('pointerup', up);
      h.removeEventListener('pointercancel', up);
      boxDrag.current = false;
      etextRef.current?.focus({ preventScroll: true });
    };
    h.addEventListener('pointermove', move);
    h.addEventListener('pointerup', up);
    h.addEventListener('pointercancel', up);
  };
  const okBox = M['钩']!;
  const btnTop = (((SCENE_H - 54 - okBox.h) / 16.98).toFixed(3)) + '%';
  const okLeft = (okBox.x / 27.17).toFixed(3) + '%';
  const btnSize = { width: (okBox.w / 27.17).toFixed(3) + '%', height: (okBox.h / 16.98).toFixed(3) + '%', top: btnTop };
  // 右下角「叉」在「钩」正上方（上下排，不是左右排）：中心對齊、用她畫的原尺寸
  const xBox = M['叉']!;
  const backStyle = {
    width: (xBox.w / 27.17).toFixed(3) + '%',
    height: (xBox.h / 16.98).toFixed(3) + '%',
    left: ((okBox.x + okBox.w / 2 - xBox.w / 2) / 27.17).toFixed(3) + '%',
    top: (((SCENE_H - 54 - okBox.h - 40 - xBox.h) / 16.98)).toFixed(3) + '%',
  };

  const artStage = (
    <div className="ct-table">
      <div className="ct-stage" data-step={step}>
        {STAGE_PICKS.map(([kind, v, label, x, y, w, h]) => {
          // 選信封只在還沒裝信的時候；郵票要有信封在桌上才拿得到
          if (kind === 'env' ? step !== 'choose' : !onTable || isWax) return null;
          const on = kind === 'env' ? c.env === v : !c.stampAttachmentId && c.stamp === v;
          return (
            <button
              key={kind + v}
              type="button"
              className="ct-hit"
              data-pick={kind + ':' + v}
              aria-label={T(label)}
              aria-pressed={on}
              disabled={kind === 'stamp' && !!c.stampPos}
              style={{ left: (x / 27.17).toFixed(2) + '%', top: (y / 16.98).toFixed(2) + '%', width: (w / 27.17).toFixed(2) + '%', height: (h / 16.98).toFixed(2) + '%' }}
              onPointerDown={kind === 'stamp' ? (e) => dragStamp(e, v as StampId) : undefined}
              onClick={(e) => {
                if (kind === 'stamp') {
                  // 滑鼠、手指的點和拖都在 dragStamp 裡處理；這裡只管鍵盤按下去（detail 是 0）
                  if (e.detail === 0 && !needAddr()) void patchCounter({ stamp: v as StampId, stampAttachmentId: null });
                  return;
                }
                sfx('paper');
                void patchCounter({ env: v as EnvelopeKind });
                setPhase('read');
              }}
            />
          );
        })}
        {onTable && (
          // 郵戳章收在收納架左邊的櫃子裡（組員畫的「印章-收納」，下半截被櫃子擋住）；拖出來就換成完整的那一張
          <div
            id="shelfPm"
            className={'ct-pm-shelf' + (stampDone ? '' : ' ct-tap')}
            role="button"
            aria-label={T(isWax ? '火漆章' : '郵戳章')}
            style={pct('印章-收纳')}
            onPointerDown={stampDone ? undefined : dragPm}
          >
            <img src={A('印章-收纳')} alt="" draggable={false} />
          </div>
        )}
        <div className="ct-main">
          {onTable && (
            <div className={'ct-envwrap ct-env-in' + (c.env === 'chinese' ? ' v' : '')}>
              <div
                id="ctEnv"
                className={'ct-env' + (step === 'addr' ? ' ct-need' : '')}
                ref={envRef}
                onPointerDown={onEnvPointerDown}
                onClick={(e) => {
                  // 還不能拖的時候（地址沒確認），點一下就是打開填寫視窗；確認了以後點或拖由 dragEnvelope 判斷
                  if (editing || c.addrOk) return;
                  if (!envDown.current || Math.hypot(e.clientX - envDown.current.x, e.clientY - envDown.current.y) < 6) setDlg(true);
                }}
              />
              {editing && c.emode === 'type' && boxMovable(c.env) && (
                <div className={'ct-ebox ct-ebox-' + editing} style={{ left: boxNow(editing).x + '%', top: boxNow(editing).y + '%', width: boxNow(editing).w + '%' }}>
                  <textarea
                    ref={etextRef}
                    className={'ct-etext ct-etext-' + editing}
                    aria-label={editing === 'to' ? T('收件人') : T('寄件人')}
                    spellCheck={false}
                    style={{ fontFamily: fontCSS(efont) }}
                    value={textOf(editing)}
                    onChange={(ev) => {
                      const v = ev.target.value.slice(0, 200);
                      setTyped((t) => ({ ...t, [editing]: v }));
                    }}
                    onBlur={() => {
                      if (!boxDrag.current) setEditing(null);
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Escape') etextRef.current?.blur();
                    }}
                  />
                  {/* 框的四條邊：上下邊與四個角拖動就是移動，左右邊拖動就是調寬度 */}
                  {(
                    [
                      ['t', 'move'],
                      ['b', 'move'],
                      ['tl', 'move'],
                      ['tr', 'move'],
                      ['bl', 'move'],
                      ['br', 'move'],
                      ['l', 'l'],
                      ['r', 'r'],
                    ] as const
                  ).map(([pos, mode]) => (
                    <i key={pos} className={'ct-eh ct-eh-' + pos} data-handle={mode} onMouseDown={(ev) => ev.preventDefault()} onPointerDown={(ev) => dragBox(ev, editing, mode)} />
                  ))}
                </div>
              )}
              {editing && c.emode === 'type' && !boxMovable(c.env) && (
                <textarea
                  ref={etextRef}
                  className={'ct-etext ct-etext-' + editing}
                  aria-label={editing === 'to' ? T('收件人') : T('寄件人')}
                  spellCheck={false}
                  style={{ ...zoneStyle(c.env, editing), fontFamily: fontCSS(efont) }}
                  value={textOf(editing)}
                  onChange={(ev) => {
                    const v = ev.target.value.slice(0, 200);
                    setTyped((t) => ({ ...t, [editing]: v }));
                  }}
                  onBlur={() => setEditing(null)}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Escape') etextRef.current?.blur();
                  }}
                />
              )}
            </div>
          )}
          <div className="ct-box" id="ctBox" ref={boxRef}>
            <div className="pbx-host" dangerouslySetInnerHTML={{ __html: artPostboxHTML(trip.box, A('邮筒')) }} />
          </div>
        </div>
        {step === 'read' && (
          <ReadPaper sheet={L.sheet} label={T('信紙')} />
        )}
        {GUIDE[step] && !dlg && (
          <p className={'ct-guide' + (bump ? ' ct-bump' : '')} role="status" key={step + ':' + bump + ':' + marksOk}>
            {GUIDE[step]}
          </p>
        )}
        <Sprite name="叉" label={T('回書桌')} onClick={() => void goHome()} className="ct-back" style={backStyle} />
        <Sprite name="钩" label={OK_LABEL[step]} onClick={next} className="ct-ok" style={{ ...btnSize, left: okLeft }} />
      </div>
    </div>
  );
  const artDialog = dlg && (
    <div className="ct-dlg-wrap" onPointerDown={(e) => e.target === e.currentTarget && setDlg(false)}>
      <aside className="ct-dlg win" role="dialog" aria-label={T('寄件人和收件人')}>
       <WinFrame>
        <div className="ct-dlg-modes">
          {modeBtn('type', T('打字'), '切换键盘', '切换键盘-蓝')}
          {modeBtn('hand', T('手寫'), '切换手写', '切换手写-蓝')}
        </div>
        <div className="ct-dlg-body">
        <div className="tgroup" style={{ width: '100%' }}>
          <span className="label">{T('寄件人和收件人')}</span>
          <div className="envform">
            {[0, 1].map((g) => (
              <div className="grp" key={g}>
                <span className="hint">{g ? T('收件人') : T('寄件人')}</span>
                {ADDR_FIELDS.slice(g * 3, g * 3 + 3).map(([k, ph, type]) =>
                  // 寄件人信箱一律是登入的帳號信箱（伺服器寄出時也會用它），不能改
                  k === 'fromEmail' ? (
                    <input key={k} data-k={k} type={type} value={app.user?.email ?? env[k]} readOnly />
                  ) : (
                    <input key={k} data-k={k} type={type} value={env[k]} placeholder={T(ph)} autoComplete="off" onChange={(e) => saveEnv(k, e.target.value)} />
                  ),
                )}
              </div>
            ))}
          </div>
          <button type="button" className={'btn' + (c.addrOk ? '' : ' primary')} id="addrBtn" onClick={confirmAddr}>
            {c.addrOk ? T('再看一次地址') : T('確認地址')}
          </button>
        </div>
        </div>
       </WinFrame>
      </aside>
    </div>
  );
  confirmRef.current = confirmAddr;
  const chooseSide = async (side: CardSide) => {
    const go = sideAsk?.go;
    setSideAsk(null);
    await patchCounter({ cardSide: side });
    if (go) setTimeout(() => confirmRef.current?.(), 60);
  };
  const sideBubble = sideAsk && (
    <Bubble anchor={sideAsk.anchor} title={T('地址寫在哪一面')} onClose={() => setSideAsk(null)} className="ct-side-bubble">
      <p>{T('地址寫在哪一面')}</p>
      {(['front', 'back'] as const).map((s) => (
        <button key={s} type="button" className="nd-language-choice" aria-pressed={sideOf(c) === s} onClick={() => void chooseSide(s)}>
          {T(s === 'front' ? '這面' : '另一面')}
        </button>
      ))}
    </Bubble>
  );
  if (!art)
    return (
      <div className="counter">
        {main}
        {side}
      </div>
    );
  // 手繪版：櫃台鋪滿整個畫面（組員的圖都是照整個畫面的位置畫的），沒有頁首；左上角回封面。
  // 掛在 #root 底下（跟抽屜一樣）：蓋住頁首，確認地址的彈窗還是在它上面。填資料的視窗放在外面，不吃新畫面的按鈕樣式
  return createPortal(
    <>
      <Scene className="nd-counter">
        <div className="counter ct-full">
          <Sprite name="2+-回到封面" label={T('回封面')} onClick={() => nav('/')} className="nd-page-home" />
          {artStage}
        </div>
      </Scene>
      {artDialog}
      {sideBubble}
    </>,
    document.getElementById('root') ?? document.body,
  );
}

function AddrFoot({ onYes }: { onYes: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="mfoot">
      <button type="button" className="btn" data-close>
        {T('再看一次')}
      </button>
      <button
        type="button"
        className="btn primary"
        id="addrYes"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await onYes();
          setBusy(false);
        }}
      >
        {T('地址沒錯')}
      </button>
    </div>
  );
}

export { Confirm };
