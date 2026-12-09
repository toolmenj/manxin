/**
 * 郵局櫃台，三個步驟（使用者決定，2026-11-25）：1 確認地址 → 2 裝進信封 → 3 拖進郵筒。
 * - 信封、郵票、郵戳章：點一下換下一種；也可以上傳自己的圖（小按鈕）。
 * - 「裝進信封」一次做完：把信放進去、封口（D-076：不用自己摺，也沒有塞不進去）。
 * - 郵票、郵戳可以自己拖到信封上想要的位置；沒貼郵票就投，會先幫忙貼在右上角。
 * - 信封上寫字是選填。
 * 每個動作都先送到後端，伺服器說了算；動畫只是表現。
 */
import type { CounterDTO, EnvAddress, EnvelopeKind, LetterDTO, MailboxColor, PostmarkId, StampId, Stroke, TripDTO } from '@manxin/shared';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { api, attachmentUrl, isApiError } from '../api/client.ts';
import { Confirm } from '../components/DeskModals.tsx';
import { ART_ENVS, ART_STAMPS, ENVS, envBackHTML, envFrontHTML, paintZones, PMS, rubberSVG, slowSkin, STAMPS, stampArt, zDraw, type ViewPkg } from '../lib/art.ts';
import { dragPiece } from '../lib/drag.ts';
import { readImg, toJpeg } from '../lib/image.ts';
import { ownSheet } from '../lib/letters.ts';
import { abortScenes, anim, INOUT, wait } from '../lib/motion.ts';
import { ENVELOPE_MESSAGES, guardNoRegret } from '../lib/noRegret.ts';
import { loadFont, mountSheet } from '../lib/paper.ts';
import { artPostboxHTML, postboxHTML, slideIntoSlot } from '../lib/postbox.ts';
import { A, M } from '../newdesk/art.ts';
import { effect, sfx } from '../newdesk/audio.ts';
import { Scene, Sprite } from '../newdesk/Scene.tsx';
import '../newdesk/page.css';
import { postScene } from '../lib/scenes.ts';
import { $, $$, el, jit, okMail } from '../lib/util.ts';
import { useApp } from '../state/app.tsx';
import { clack } from '../lib/typewriter.ts';

/**
 * 手繪桌面背景（桌面-收纳，2717 × 1698）上可以點的東西：種類、代號、說明、x、y、寬、高（原始座標，從圖上量的）。
 * 收納架上層左邊是信紙、右邊是郵票紙（五張郵票），下層是牛皮紙信封和半透明信封。
 */
const STAGE_PICKS: ['env' | 'stamp' | 'paper', string, string, number, number, number, number][] = [
  ['paper', '', '信紙：裝進信封、封口', 0, 202, 762, 302],
  ['env', 'kraft', '牛皮紙信封', 278, 642, 570, 198],
  ['env', 'wax', '半透明信封（火漆封口）', 950, 642, 560, 198],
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

const MISSING_LABEL: Record<string, string> = { ADDRESS: '確認地址', INSERT: '把信放進信封', SEAL: '封口', STAMP: '貼郵票' };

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
  };
}

const ADDR_FIELDS: [keyof EnvAddress, string, string][] = [
  ['fromName', '名字（選填）', 'text'],
  ['fromEmail', '電子信箱（就是你登入的信箱；提醒和退信會寄到這裡）', 'email'],
  ['fromAddr', '實體地址（選填，大概就好）', 'text'],
  ['toName', '名字（選填）', 'text'],
  ['toEmail', '電子信箱', 'email'],
  ['toAddr', '實體地址（選填，大概就好）', 'text'],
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
  const envDown = useRef<{ x: number; y: number } | null>(null);
  const envRef = useRef<HTMLDivElement>(null);
  const foldRef = useRef<HTMLDivElement>(null);
  const eimeRef = useRef<HTMLTextAreaElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const cRef = useRef(c);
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
    toast('先填好寄件人和收件人的資料，才能做後面的步驟。');
    return true;
  };
  const needAddrRef = useRef(needAddr);
  needAddrRef.current = needAddr;

  /* ---------- 信封正面 ---------- */
  // D-028：信封上的字跟信紙同一個字型（自訂字型用 sheet.fontUrl 載入）
  const efont = loadFont(L.sheet.font, L.sheet.fontUrl);
  const pk = c ? { ...counterPkg(c), efont } : null;
  const pkKey = c ? JSON.stringify([c, zone, prefs.era, efont]) : '';
  useLayoutEffect(() => {
    const ce = envRef.current;
    if (!ce || !c || !pk) return;
    ce.innerHTML = envFrontHTML(pk, { live: true, active: zone, office: trip.placeName, t: app.now() });
    if (c.env === 'card') {
      const card = $('.ev-card', ce);
      if (card) mountSheet(card, ownSheet(L), ce.clientWidth, {});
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
      if (cc.envLocked) toast('還不能寄：' + todo.map((m) => MISSING_LABEL[m]).join('、') + '。');
      return;
    }
    dragEnvelope(e);
  };

  const handStroke = (z: HTMLElement, e: PointerEvent) => {
    const k = z.dataset.z as 'from' | 'to';
    const cv = $<HTMLCanvasElement>('.ez-c', z),
      r = z.getBoundingClientRect(),
      w = r.width,
      ctx = cv?.getContext('2d');
    z.setPointerCapture?.(e.pointerId);
    const s: Stroke = { pen: prefs.pen.pen, color: prefs.pen.color, pts: [[(e.clientX - r.left) / w, (e.clientY - r.top) / w, e.pressure || 0.5]] };
    const mv = (ev: PointerEvent) => {
      s.pts.push([(ev.clientX - r.left) / w, (ev.clientY - r.top) / w, ev.pressure || 0.5]);
      if (ctx) zDraw(ctx, { ...s, pts: s.pts.slice(-2) }, w);
      if (art) sfx('write');
    };
    const upf = () => {
      z.removeEventListener('pointermove', mv);
      z.removeEventListener('pointerup', upf);
      s.pts = s.pts.slice(0, 5000).map((q) => q.map((v) => Math.round(v * 1e4) / 1e4) as [number, number, number]);
      const cc = cRef.current;
      if (cc) setC({ ...cc, etxt: { ...cc.etxt, [k]: { ...cc.etxt[k], s: [...cc.etxt[k].s, s] } } });
      void run(() => api.envelopeStroke(id, k, s)).then((r2) => r2 && setC(r2));
    };
    z.addEventListener('pointermove', mv);
    z.addEventListener('pointerup', upf);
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
    // 手繪版桌上沒有說明文字：換了哪一種郵戳，用一句話說
    if (art) toast('郵戳換成：' + PMS[next] + '。');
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
    toast('等信封封好，再貼郵票、蓋郵戳。');
    return true;
  };
  const packUp = async () => {
    const cc = cRef.current;
    if (!cc || cc.env === 'card' || packing || (cc.inserted && cc.sealed)) return;
    if (needAddr()) return;
    setPacking(true);
    try {
      if (!cc.inserted) {
        await insertLetter();
        // insertLetter 用 setC 更新，等畫面跟上再封口
        await wait(120);
        if (!cRef.current?.inserted) return;
      }
      await sealEnv();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      if (alive.current) setPacking(false);
    }
  };

  /* ---------- 拖進郵筒 ---------- */
  const dragEnvelope = (e: React.PointerEvent<HTMLDivElement>) => {
    const ev = envRef.current!;
    dragPiece(
      ev,
      e,
      ev.innerHTML,
      async (cx, cy, g, px, py) => {
        const pbx = $('#ctBox .pbx'),
          slit = $('#ctBox .slit');
        if (!pbx || !slit) return false;
        // 信封很大：手指（滑鼠）放在郵筒上，或信封中心落在郵筒上，都算投進去（郵筒外圍再寬 40px）
        const b = pbx.getBoundingClientRect(),
          M = 40;
        const onBox = (x: number, y: number) => x >= b.left - M && x <= b.right + M && y >= b.top - M && y <= b.bottom + M;
        if (!onBox(px, py) && !onBox(cx, cy)) return false;
        // 沒貼郵票：先幫忙貼在右上角（明信片的郵票格也在右上）
        if (!cRef.current?.stampPos) {
          try {
            const n = await api.stamp(id, { x: 0.87, y: 0.24, r: +jit(4).toFixed(1) });
            cRef.current = n;
            setC(n);
          } catch (err) {
            toast((err as Error).message);
            return false;
          }
        }
        // 先送出，動畫同時播（動畫只是表現，不等它）
        const posting = api.postLetter(id).then(
          (s) => ({ ok: true as const, s }),
          (err: unknown) => ({ ok: false as const, err }),
        );
        // 對準投信口 → 滑進去 → 郵筒晃一下
        if (art) sfx('paper');
        // 手繪郵筒：信封順著黑色投信口的斜度滑進去；郵筒是貼著畫面邊緣的大圖，不晃
        const back = await slideIntoSlot(g, pbx, prefs.era, art ? { tilt: SLOT_TILT, shake: false } : {});
        const r = await posting;
        if (!r.ok) {
          // 寄不出去：信從投信口抽回來，回到桌上
          await back();
          const er = r.err;
          toast(isApiError(er) ? er.message : '寄不出去，請再試一次。');
          return false;
        }
        void app.refreshCounts();
        if (!alive.current) return true;
        // 郵差來收信 → 單號（可略過）。手繪版不播這一段（那是程式畫的幾何郵筒，組員說不要了），直接去追蹤頁看單號
        if (art) toast('寄出了。單號 ' + r.s.no);
        else await postScene({ no: r.s.no, box: trip.box, era: prefs.era });
        if (alive.current) nav('/track/' + r.s.no);
        return true;
      },
      (g) => {
        if (cRef.current && $('.ez', g)) paintZones(g, counterPkg(cRef.current));
      },
    );
  };

  /* ---------- 郵票、郵戳 ---------- */
  /** pick：手繪版直接從收納架上拖那一張郵票（沒給就是拖盤子裡目前選的那張） */
  const dragStamp = (e: React.PointerEvent<HTMLElement>, pick?: StampId) => {
    const cc = cRef.current;
    if (!cc || cc.stampPos || needAddr() || busyPacking()) return;
    const p = counterPkg(cc);
    const down = { clientX: e.clientX, clientY: e.clientY };
    const stage = e.currentTarget.closest<HTMLElement>('.ct-stage');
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
        // 拿起來的郵票跟貼到信封上的一樣大（127 / 2717 的畫面寬）
        if (pick && stage) g.style.width = (stage.clientWidth * 127) / 2717 + 'px';
      },
    );
  };

  const dragPm = (e: React.PointerEvent<HTMLElement>) => {
    if (cRef.current?.pmPos || needAddr() || busyPacking()) return;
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
          nextPm();
          return false;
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
      const a = pkEl.getBoundingClientRect(),
        b = ev.getBoundingClientRect(),
        tw = b.width * 0.936,
        th = (tw * 442) / 1006,
        tl = b.left + b.width * 0.039,
        tt = b.top + b.height * 0.087;
      const g = el('img', 'fold-art');
      (g as HTMLImageElement).src = A('已折叠信纸');
      g.style.cssText = `position:fixed;left:${tl}px;top:${tt}px;width:${tw}px;height:${th}px;z-index:94;pointer-events:none`;
      document.body.append(g);
      if (pkEl.classList.contains('pk')) pkEl.style.opacity = '0';
      const from = `translate(${a.left + a.width / 2 - (tl + tw / 2)}px,${a.top + a.height / 2 - (tt + th / 2)}px) scale(${Math.max(0.2, a.width / tw).toFixed(3)})`;
      await anim(
        g,
        [
          { transform: from, opacity: 0 },
          { transform: from, opacity: 1, offset: 0.15 },
          { transform: 'translate(0,-22px)', opacity: 1, offset: 0.68 },
          { transform: 'none', opacity: 1, offset: 0.86 },
          { transform: 'none', opacity: 0 },
        ],
        { d: 1900, e: INOUT },
      );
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
    toast('放進去了。');
  };

  const sealEnv = async () => {
    const cc = cRef.current;
    if (!cc) return;
    if (!cc.inserted) {
      toast('信還沒放進信封。');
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
    await anim(host, [{ transform: 'none' }, { transform: 'translateY(-10px) scaleX(0)' }], { d: 380, e: 'cubic-bezier(.5,0,.9,.5)' });
    host.innerHTML = envBackHTML(counterPkg(cc), {}, prefs.era);
    const flap = $('.eb-flap', host),
      strip = $('.eb-strip', host),
      wx = $('.eb-wax', host);
    if (wx) wx.style.opacity = '0';
    await anim(host, [{ transform: 'translateY(-10px) scaleX(0)' }, { transform: 'none' }], { d: 440, e: 'cubic-bezier(.1,.5,.3,1)' });
    if (flap) await anim(flap, [{ transform: 'scaleY(-1)', opacity: 0.4 }, { transform: 'scaleY(1.03)', opacity: 1, offset: 0.8 }, { transform: 'none', opacity: 1 }], { d: 900, e: INOUT });
    if (strip) await anim(strip, [{ opacity: 0.3, translate: '0 -6px' }, { opacity: 1, translate: '0 0' }], { d: 600 });
    // 火漆先滴上去（還沒壓的樣子），印章壓一下才出現紋路
    if (wx) {
      wx.classList.add('pre');
      await anim(wx, [{ transform: 'scale(1.9)', opacity: 0 }, { transform: 'scale(.9)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { d: 750, e: 'cubic-bezier(.3,1.4,.5,1)' });
      await wait(350);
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
        await anim(tool, [{ transform: 'translateY(-70px)', opacity: 0 }, { transform: 'translateY(-40px)', opacity: 1, offset: 0.35 }, { transform: 'none', opacity: 1 }], { d: 900, e: INOUT });
        sfx('stamp');
        await wait(450);
      }
      wx.classList.remove('pre');
      if (tool) {
        await anim(tool, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-60px)', opacity: 0 }], { d: 700, e: INOUT });
        tool.remove();
      }
      if (shelf) shelf.style.visibility = '';
      await anim(wx, [{ transform: 'scale(.9)' }, { transform: 'none' }], { d: 320 });
    }
    await wait(500);
    await anim(host, [{ transform: 'none' }, { transform: 'translateY(-10px) scaleX(0)' }], { d: 380, e: 'cubic-bezier(.5,0,.9,.5)' });
    setC(await fresh(n));
    requestAnimationFrame(() => void anim(envRef.current, [{ transform: 'translateY(-10px) scaleX(0)' }, { transform: 'none' }], { d: 440, e: 'cubic-bezier(.1,.5,.3,1)' }));
    toast(n.env === 'wax' ? '蠟封好了。' : '封好了。');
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
    if (!okMail(e.fromEmail.trim()) || !okMail(e.toEmail.trim())) {
      toast('寄件人和收件人的電子信箱都要填，格式像 name@example.com。');
      return;
    }
    openModal({
      content: (
        <>
          <div className="mhead">
            <b>請確認地址</b>
          </div>
          <p style={{ margin: 0 }}>如無法收信，退回所需時間很長。</p>
          <div className="calc">
            <ol style={{ listStyle: 'none', padding: 0 }}>
              <li>
                收件人信箱：<b>{e.toEmail}</b>
              </li>
              <li>收件人地址：{e.toAddr || '（沒填）'}</li>
              <li>
                寄件人信箱：<b>{e.fromEmail}</b>
              </li>
              <li>寄件人地址：{e.fromAddr || '（沒填）'}</li>
            </ol>
          </div>
          <AddrFoot
            onYes={async () => {
              await flushEnv();
              try {
                setC(await api.confirmAddress(id));
                closeModal();
                setDlg(false);
                toast('地址確認了。');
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
      toast('信帶回書桌了。櫃台做過的事都還留著。');
    } catch (e) {
      toast((e as Error).message);
    }
  };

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
        {slowSkin() &&
          STAGE_PICKS.map(([kind, v, label, x, y, w, h]) => {
            // 桌面背景上畫的東西可以直接點：信封、郵票是挑那一種，信紙是把信裝進信封
            const on = kind === 'env' ? c.env === v : kind === 'stamp' ? !c.stampAttachmentId && c.stamp === v : false;
            const off = kind === 'env' ? lk || pc : kind === 'stamp' ? !!c.stampPos : pc || packing || (c.inserted && c.sealed);
            return (
              <button
                key={kind + v}
                type="button"
                className="ct-hit"
                data-pick={kind + (v ? ':' + v : '')}
                aria-label={label}
                title={label}
                aria-pressed={kind === 'paper' ? undefined : on}
                disabled={off}
                style={{ left: (x / 27.17).toFixed(2) + '%', top: (y / 16.98).toFixed(2) + '%', width: (w / 27.17).toFixed(2) + '%', height: (h / 16.98).toFixed(2) + '%' }}
                onPointerDown={kind === 'stamp' ? (e) => dragStamp(e, v as StampId) : undefined}
                onClick={(e) => {
                  if (kind === 'stamp') {
                    // 滑鼠、手指的點和拖都在 dragStamp 裡處理；這裡只管鍵盤按下去（detail 是 0）
                    if (e.detail === 0 && !needAddr()) void patchCounter({ stamp: v as StampId, stampAttachmentId: null });
                    return;
                  }
                  if (needAddr()) return;
                  if (kind === 'env') {
                    sfx('paper');
                    void patchCounter({ env: v as EnvelopeKind });
                  } else void packUp();
                }}
              />
            );
          })}
        {art && (
          // 郵戳章收在收納架左邊的櫃子裡（組員畫的「印章-收納」，下半截被櫃子擋住）；拖出來就換成完整的那一張
          <div
            id="shelfPm"
            className={'ct-pm-shelf' + (c.pmPos ? '' : ' ct-tap')}
            role="button"
            aria-label="郵戳章"
            data-guide={c.pmPos ? '郵戳蓋好了' : `郵戳章（${pmName}）：拖到信封上蓋，點一下換一種`}
            style={pct('印章-收纳')}
            onPointerDown={c.pmPos ? undefined : dragPm}
          >
            <img src={A('印章-收纳')} alt="" draggable={false} />
          </div>
        )}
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
              title={art ? '點一下填寄件人、收件人' : !pc && !lk ? '點一下換信封' : undefined}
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
            <span className="hint">都準備好了，把信封拖進投遞口。</span>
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
                <div className={'tray-stamp ct-tap' + (c.stampAttachmentId ? ' custom' : '')} id="trayStamp" title="點一下換一張，拖到信封上貼" onPointerDown={dragStamp} dangerouslySetInnerHTML={{ __html: stampArt(pk.stamp, pk.stampSrc) }} />
              )}
              {c.pmPos ? (
                <span className="hint">郵戳蓋好了。</span>
              ) : (
                <div className="tray-pm ct-tap" id="trayPm" title="點一下換一種，拖到信封上蓋" onPointerDown={dragPm} dangerouslySetInnerHTML={{ __html: rubberSVG() }} />
              )}
            </div>
            <span className="hint" id="trayInfo">
              {c.stampPos ? '' : `郵票：${stampName}。`}
              {c.pmPos ? '' : `郵戳：${pmName}。`}
              {(!c.stampPos || !c.pmPos) && '點一下換，拖到信封上就貼（蓋）上去。郵票沒貼的話，投遞時會幫你貼在右上角；郵戳可以不蓋。'}
            </span>
            {L.attachments.length > 0 && !pc && (
              <>
                <span className="label">附件</span>
                <div className="ct-atts" id="ctAtts">
                  {c.inserted ? <span className="hint">附件跟著信放進去了。</span> : L.attachments.map((a) => <img key={a.id} className="catt" src={attachmentUrl(a.id)} alt="附件照片" />)}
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
      寫好了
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
                <span className="hint">{g ? '收件人' : '寄件人'}</span>
                {ADDR_FIELDS.slice(g * 3, g * 3 + 3).map(([k, ph, type]) =>
                  // 寄件人信箱一律是登入的帳號信箱（伺服器寄出時也會用它），不能改
                  k === 'fromEmail' ? (
                    <input key={k} data-k={k} type={type} value={app.user?.email ?? env[k]} readOnly title="寄件人信箱就是你登入的信箱" />
                  ) : (
                    <input key={k} data-k={k} type={type} value={env[k]} placeholder={ph} autoComplete="off" onChange={(e) => saveEnv(k, e.target.value)} />
                  ),
                )}
              </div>
            ))}
          </div>
          <button type="button" className={'btn' + (c.addrOk ? '' : ' primary')} id="addrBtn" onClick={confirmAddr}>
            {c.addrOk ? '地址確認過了・再看一次' : '確認地址'}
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
          <Sprite name="2+-回到封面" label="回封面" onClick={() => nav('/')} className="nd-page-home" />
          {main}
        </div>
      </Scene>
      {zoneDone}
      {side}
    </>,
    document.getElementById('root') ?? document.body,
  );
}

function AddrFoot({ onYes }: { onYes: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="mfoot">
      <button type="button" className="btn" data-close>
        再看一次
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
        地址沒錯
      </button>
    </div>
  );
}

export { Confirm };
