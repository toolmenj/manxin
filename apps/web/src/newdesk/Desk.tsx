/**
 * 新書桌（組員手繪）：鍵盤打字、手寫、劃線塗改、換信紙／明信片、謄寫與參考、附件、字型、墨色、全螢幕。
 *
 * 兩種模式：
 * - 落子無悔：每一筆立刻寫進後端（SheetWriter，只能追加）。點信紙＝把打字頭移到最近的格子（D-053）。
 * - 可編輯：內容只存在這個瀏覽器（draft.ts）；按「結束書寫」或改成落子無悔時才一次寫進後端（D-052）。
 *   後端的信紙一旦有內容，就不能再回到可編輯。
 *
 * 信紙裡面（字、文字塊、畫布）是命令式的 DOM：打字、畫線時不經過 React 重畫。
 */
import { charWidth, fitText, gridCursor, paperGrid, type Cell, type FontDTO, type LetterDTO, type SheetDTO, type Stroke } from '@manxin/shared';
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { api, attachmentUrl, paperTemplateUrl } from '../api/client.ts';
import { WinFrame } from '../components/common.tsx';
import { readImg, toJpeg } from '../lib/image.ts';
import { letterHas, loadCurrentLetter } from '../lib/letters.ts';
import { guardNoRegret } from '../lib/noRegret.ts';
import { fontCSS, hasContent, inHandArea, registerFont } from '../lib/paper.ts';
import { contentOf, paperOfSheet, SheetWriter, type WriterStatus } from '../lib/sheetWriter.ts';
import { uid } from '../lib/util.ts';
import { useApp } from '../state/app.tsx';
import { A, boxStyle, M, SCENE_H, SCENE_W, useViewport } from './art.ts';
import { VolumeRows } from './Cover.tsx';
import { displayIndex, editedLogical, logicalIndex, unwrap, wrapText } from './blockText.ts';
import { emptyDraft, eraseStrokes, hasDraft, loadDraft, loadHeld, loadUi, saveDraft, saveHeld, saveUi, type Block, type DeskUi, type Draft, type Mode, type Strike, type Tool } from './draft.ts';
import { LANGS, setLang, useLang } from './i18n.ts';
import { caretRect, cellAt, cellRect, DOC_W, docH, drawStrokes, freeCell, layoutOf, mountReadonly, placed, renderChars, type Rect, rowDrop } from './ndPaper.ts';
import { sfx } from './audio.ts';
import { Bubble, Scene, Sprite } from './Scene.tsx';
import './desk.css';

/** 信紙傾斜的角度（組員的圖是斜放的） */
const TILT = -3.9;
/** 信紙內容區在各種擺法下的寬度（原始座標）÷ 1200 ＝縮放倍率 */
/** 明信片的信紙佔卡片寬的比例：整張卡片都能寫，信紙（寬 1200、高 756）剛好鋪滿卡片（樣式在 desk.css 的 .nd-postcard .nd-paper-content） */
const CARD_DOC = 1;
const ZOOM = { paper: (1775 * 0.9) / DOC_W, postcard: (1368 * CARD_DOC) / DOC_W, paperFull: (2573 * 0.94) / DOC_W, postcardFull: (2436 * CARD_DOC) / DOC_W };
const ERASER_R = 19;
const COLORS = ['#303b66', '#242424', '#8f3443', '#597a61', '#655487', '#9e6d3b', '#385b8a', '#6e6e72', '#be856c', '#91a8bb'];
/** 新書桌的三種字型 → 後端的字型代號 */
const FONT_CHOICES: [string, string][] = [
  ['song', 'ming'],
  ['hei', 'hei'],
  ['kai', 'kai'],
];

type Popup =
  | { kind: 'language' | 'settings' | 'more' | 'font' | 'color' | 'attach' | 'transcribe' | 'finish'; anchor: HTMLElement | null }
  | { kind: 'msg'; key: string; anchor: null };

const sameCell = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1];
const pct = (v: number) => v * 100 + '%';
/** 鍵盤上的一顆鍵：位置相對於整張鍵盤圖 */
const keyStyle = (name: string): CSSProperties => {
  const m = M[name]!,
    p = M['键盘']!;
  return { left: pct((m.x - p.x) / p.w), top: pct((m.y - p.y) / p.h), width: pct(m.w / p.w), height: pct(m.h / p.h), zIndex: 12 };
};
const within = (name: string, base: string): CSSProperties => {
  const m = M[name]!,
    b = M[base]!;
  return { position: 'absolute', left: pct((m.x - b.x) / b.w), top: pct((m.y - b.y) / b.h), width: pct(m.w / b.w), height: pct(m.h / b.h) };
};
const hitBoxes = (boxes: { i: number; r: Rect }[], s: Strike): number[] => {
  const x0 = Math.min(s.x0, s.x1),
    x1 = Math.max(s.x0, s.x1),
    y0 = Math.min(s.y0, s.y1),
    y1 = Math.max(s.y0, s.y1);
  return boxes.filter(({ r }) => !(x1 < r.x || x0 > r.x + r.w || y1 < r.y || y0 > r.y + r.h)).map((b) => b.i);
};

export function NewDeskPage() {
  const app = useApp();
  const nav = useNavigate();
  const { lang, t } = useLang();
  const vp = useViewport();
  const { nag, prefs } = app;
  const [L, setL] = useState<LetterDTO | null>(null);
  const [sheet, setSheet] = useState<SheetDTO | null>(null);
  const [status, setStatus] = useState<WriterStatus>('idle');
  const [loadErr, setLoadErr] = useState(false);
  const [ui, setUiState] = useState<DeskUi>(loadUi);
  const [strike, setStrike] = useState(false);
  const [eraser, setEraser] = useState(false);
  /** 筆蓋蓋回筆上了（按筆蓋結束書寫，人還留在書桌）；再拿筆就打開 */
  const [full, setFull] = useState(false);
  const [refOpen, setRefOpen] = useState(true);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [langOpen, setLangOpen] = useState(false);
  /** 選了鍵盤、還沒點「！」選輸入模式：「！」一直跳；過一會兒（或他想打字、點信紙）還沒選，就多一句引導 */
  const [modeNudge, setModeNudge] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tick, repaint] = useReducer((n: number) => n + 1, 0);
  const writer = useRef<SheetWriter | null>(null);
  const draft = useRef<Draft>(emptyDraft());
  const draftFor = useRef<string | null>(null);
  const committing = useRef(false);
  const tRef = useRef(t);
  tRef.current = t;

  const setUi = useCallback((p: Partial<DeskUi>) => {
    setUiState((old) => {
      const n = { ...old, ...p };
      saveUi(n);
      return n;
    });
  }, []);
  const closePopup = useCallback(() => {
    setPopup(null);
    setLangOpen(false);
  }, []);
  const msg = useCallback((key: string) => setPopup({ kind: 'msg', key, anchor: null }), []);

  /* ---------- 登入、讀信、寫入佇列（跟原本的書桌同一套） ---------- */
  // 不用先登入（D-056）：沒登入就向後端要一個暫時帳號，信照常存在後端；按「結束書寫」要去郵局時才登入
  const me = app.user ?? app.guest;
  const [guestErr, setGuestErr] = useState(false);
  const { startGuest } = app;
  useEffect(() => {
    if (app.userLoading || me || guestErr) return;
    let alive = true;
    startGuest().catch(() => alive && setGuestErr(true));
    return () => {
      alive = false;
    };
  }, [app.userLoading, me, guestErr, startGuest]);
  /** 去郵局：暫時帳號要先登入，登入後直接到郵局 */
  const toPost = useCallback(() => nav(app.user ? '/post' : '/login?next=' + encodeURIComponent('/post')), [app.user, nav]);

  const setLetterRef = useRef<(l: LetterDTO) => void>(() => undefined);
  /**
   * 這張信紙在後端還是空白、也還沒帶去郵局：寫的東西先留在瀏覽器不送（D-073），所以隨時可以切回可編輯。
   * 後端已經有內容（完成書寫過、帶回家的信）就照常一筆一筆送，只能落子無悔。
   */
  const syncHold = (letter: LetterDTO) => {
    const w = writer.current;
    if (!w || w.sheetId !== letter.sheet.id) return;
    if (!letter.trip && !hasContent(letter.sheet)) {
      if (w.isHeld) return;
      w.hold('all');
      const kept = loadHeld(letter.sheet.id);
      if (kept.length && !w.pending) w.restore(kept);
    } else if (w.isHeld && !w.pending) w.hold(false);
  };
  const attach = useCallback(
    (letter: LetterDTO) => {
      void writer.current?.retire();
      const id = letter.id;
      writer.current = new SheetWriter(letter.sheet, {
        send: (op, m) =>
          op.kind === 'chars'
            ? api.appendChars(id, op.text, m, true)
            : op.kind === 'mark'
              ? api.appendMark(id, op.at, op.tool, m, true)
              : op.kind === 'move'
                ? api.appendMove(id, op.at, m, true)
                : api.appendStroke(id, op.stroke, m, true),
        reload: async () => (await api.getLetter(id)).sheet,
        // 不能走 inMetaChain：那邊會等這個佇列送完，兩邊會互相等
        setMode: (m) => api.patchSheet(id, { mode: m }),
        onChange: (d, st) => {
          setSheet(d);
          setStatus(st);
          // 落子無悔寫的也先留在這個瀏覽器（D-073）：每次有變動就存一次
          const w = writer.current;
          if (w?.isHeld === 'all' && w.sheetId === d.id && !saveHeld(d.id, w.heldItems())) nag(tRef.current('saveError'));
        },
        onError: (m) => app.toast(m),
        onSheetChanged: () =>
          void api
            .getLetter(id)
            .then((nl) => setLetterRef.current(nl))
            .catch(() => undefined),
      });
      setL(letter);
      setSheet(letter.sheet);
      syncHold(letter);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const setLetter = useCallback((letter: LetterDTO) => {
    setL(letter);
    const w = writer.current;
    if (w && (w.sheetId !== letter.sheet.id || !w.pending)) w.reset(letter.sheet);
    else setSheet((s) => s ?? letter.sheet);
    syncHold(letter);
  }, []);
  setLetterRef.current = setLetter;

  const uidNow = me?.id ?? null;
  const reload = useCallback(async () => {
    try {
      await writer.current?.flush();
      let cur = await loadCurrentLetter(prefs.era);
      // 從櫃台回書桌，就是回書桌：信還掛在櫃台的話直接帶回來（櫃台做過的事都留著），不另外擋一道
      if (cur?.trip) {
        try {
          await api.goHome(cur.id);
          cur = await loadCurrentLetter(prefs.era);
        } catch {
          /* 已經不在櫃台了就照常往下 */
        }
      }
      if (cur) attach(cur);
      setLoadErr(false);
    } catch {
      setLoadErr(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attach]);
  useEffect(() => {
    if (uidNow) void reload();
  }, [uidNow, reload, app.timeVersion]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!writer.current?.hasUnsent) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      void writer.current?.retire();
    };
  }, []);

  // 自己上傳過的字型：先登記好，信紙用到時才畫得出來
  const [myFonts, setMyFonts] = useState<FontDTO[]>([]);
  useEffect(() => {
    if (!uidNow) return;
    let alive = true;
    api
      .fonts()
      .then((r) => {
        if (!alive) return;
        r.fonts.forEach(registerFont);
        setMyFonts(r.fonts);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [uidNow]);

  /* ---------- 目前的狀態 ---------- */
  const trip = L?.trip ?? null;
  /** 紙上有東西（含還留在瀏覽器的）：不能換信紙 */
  const locked = sheet ? hasContent(sheet) : false;
  const base = writer.current?.base;
  /** 後端已經有內容（完成書寫過）：只能落子無悔，切不回可編輯 */
  const serverLocked = !!sheet && !!base && base.id === sheet.id && hasContent(base);
  const tool = ui.tool;
  const mode: Mode | null = !tool || trip ? null : serverLocked ? 'permanent' : ui.mode;
  const postcard = sheet?.kind === 'postcard';
  const H = docH(postcard ? 'postcard' : 'letter');
  const zoom = postcard ? (full ? ZOOM.postcardFull : ZOOM.postcard) : full ? ZOOM.paperFull : ZOOM.paper;
  const vertical = sheet ? paperGrid(sheet).vertical : false;
  const inking = !!mode && (strike || tool === 'pen');
  const typing = mode === 'permanent' && tool === 'keyboard' && !strike;
  const editing = mode === 'editable' && tool === 'keyboard' && !strike;
  const needMode = tool === 'keyboard' && !mode && !trip;
  useEffect(() => {
    if (!needMode) {
      setModeNudge(false);
      return;
    }
    const id = window.setTimeout(() => setModeNudge(true), 5000);
    // 直接開始打字也算「還沒做對」，馬上說
    const key = (e: KeyboardEvent) => {
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) setModeNudge(true);
    };
    window.addEventListener('keydown', key);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('keydown', key);
    };
  }, [needMode]);

  // 換了一張信紙：把這張紙的草稿讀出來
  if (sheet && draftFor.current !== sheet.id) {
    draftFor.current = sheet.id;
    draft.current = loadDraft(sheet.id);
  }
  const persist = useCallback(() => {
    if (draftFor.current && !saveDraft(draftFor.current, draft.current)) nag(tRef.current('saveError'));
  }, [nag]);

  const st = useRef({ sheet, mode, tool, strike, eraser, color: ui.color, trip, full, postcard, H, vertical, busy });
  st.current = { sheet, mode, tool, strike, eraser, color: ui.color, trip, full, postcard, H, vertical, busy };

  /* ---------- 信紙裡面的 DOM ---------- */
  const docRef = useRef<HTMLDivElement>(null);
  const charsRef = useRef<HTMLDivElement>(null);
  const blocksRef = useRef<HTMLDivElement>(null);
  const cvRef = useRef<HTMLCanvasElement>(null);
  const imeRef = useRef<HTMLTextAreaElement>(null);
  const compRef = useRef<HTMLSpanElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const boxes = useRef<{ i: number; r: Rect }[]>([]);
  const activeBlock = useRef<string | null>(null);
  const live = useRef<{ type: 'pen' | 'erase' | 'strike'; id: number; pts: [number, number, number][] } | null>(null);

  /** 滑鼠／手指的位置 → 信紙上的座標（px，信紙寬 1200）。信紙是斜放的，要轉回來 */
  const point = useCallback((e: { clientX: number; clientY: number }): [number, number] => {
    const doc = docRef.current!;
    const s0 = st.current;
    const r = doc.getBoundingClientRect();
    const a = ((s0.full || s0.postcard ? 0 : TILT) * Math.PI) / 180,
      c = Math.cos(a),
      sn = Math.sin(a);
    const s = r.width / (DOC_W * c + s0.H * Math.abs(sn));
    const dx = (e.clientX - r.left) / s,
      dy = (e.clientY - r.top) / s - Math.abs(sn) * DOC_W;
    return [dx * c + dy * sn, -dx * sn + dy * c];
  }, []);

  const paintInk = useCallback(() => {
    const cv = cvRef.current,
      s = st.current;
    const ctx = cv?.getContext('2d');
    if (!ctx || !s.sheet) return;
    drawStrokes(ctx, s.sheet.strokes, s.H);
    drawStrokes(ctx, draft.current.strokes, s.H, false);
    ctx.strokeStyle = 'rgba(46,52,58,.9)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    const line = (k: Strike) => {
      ctx.beginPath();
      ctx.moveTo(k.x0, k.y0);
      ctx.lineTo(k.x1, k.y1);
      ctx.stroke();
    };
    draft.current.strikes.forEach(line);
    const l = live.current;
    if (l?.type === 'strike' && l.pts.length > 1) line({ x0: l.pts[0]![0], y0: l.pts[0]![1], x1: l.pts[1]![0], y1: l.pts[1]![1] });
    if (l?.type === 'erase') {
      ctx.strokeStyle = 'rgba(145,168,187,.35)';
      ctx.lineWidth = ERASER_R * 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      l.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (l.pts.length === 1) ctx.lineTo(l.pts[0]![0] + 0.1, l.pts[0]![1]);
      ctx.stroke();
    }
  }, []);

  /**
   * 可編輯的文字貼紙（textarea）：沒有框，只有字與游標。
   * - 位置對齊格子，寬度跟著字數長（字距就是字體本來的樣子），一行寫滿就自動換行：寫定之後字落在同一格、同一行。
   * - 點信紙空白處長出一塊；點框外結束，點字裡面接著寫；直接拖字就能移動（放開時對齊格子）。
   * - 點進字裡面，右邊會出現一個圈（她畫的「滑块」）：左右拖就是調這一塊的寬度，字在新的寬度裡重新排；沒拉過就跟著字數長。
   * - 自動換的行叫軟換行（blockText.ts）：拉寬、換紙的時候會接回去重排；使用者自己按的 Enter 不會。
   */
  const grips = useRef(new WeakMap<HTMLTextAreaElement, HTMLImageElement>());
  const makeBlock = useCallback(
    (b: Block): HTMLTextAreaElement => {
      const s = st.current;
      const sheet = s.sheet!;
      const Lo = layoutOf(sheet);
      const g = Lo.g;
      const v = s.vertical;
      const n = document.createElement('textarea');
      n.className = 'nd-type-block' + (v ? ' nd-vertical' : '');
      n.value = b.text;
      n.dataset.id = b.id;
      n.spellcheck = false;
      n.autocomplete = 'off';
      n.setAttribute('aria-label', tRef.current('write'));
      n.readOnly = !(s.mode === 'editable' && s.tool === 'keyboard' && !s.strike);
      // 文字框裡的字天生比格子裡的字低一點（截圖量到約 0.36 個字高），扣掉才會跟寫定後同高
      const drop = Math.max(0, rowDrop(sheet, Lo) - Lo.fs * 0.36);
      n.style.fontSize = Lo.fs + 'px';
      n.style.lineHeight = Lo.lh + 'px';
      const startCell = (): Cell => cellAt(sheet, Lo, v ? b.x - Lo.lh / 2 : b.x + 1, v ? b.y + 1 : b.y + Lo.lh / 2);
      const cw = (ch: string) => charWidth(ch, g);
      /** 這一塊一行最多幾個半格：到紙邊，或使用者拉的寬度 */
      const capOf = () => Math.max(2, Math.min(g.units - startCell()[1], b.w ?? Infinity));
      // 上一次整理好的樣子（拿來算使用者改了什麼）
      let last = { text: b.text, soft: [...(b.soft ?? [])] };
      // 拉寬的把手
      const grip = new Image();
      grip.src = A('滑块');
      grip.alt = '';
      grip.draggable = false;
      grip.className = 'nd-block-grip';
      grips.current.set(n, grip);
      /** 位置與大小：橫書寬度跟著字長（拉過就是拉的寬度）、高度＝行數；直書從這一欄一路到紙底 */
      const place = () => {
        const lines = n.value.split('\n').length;
        if (v) {
          n.style.cssText += `;left:0;top:${b.y}px;width:${b.x}px;height:${Math.max(Lo.fs * 2, Lo.y0 + g.units * Lo.uw - b.y)}px`;
          grip.hidden = true;
          return;
        }
        n.style.left = b.x + 'px';
        n.style.top = b.y + 'px';
        n.style.translate = `0 ${drop}px`;
        n.style.height = lines * Lo.lh + 'px';
        if (b.w) n.style.width = b.w * Lo.uw + 'px';
        else {
          n.style.width = '1px';
          n.style.width = Math.max(Lo.fs, n.scrollWidth + 2) + 'px';
        }
        const wpx = parseFloat(n.style.width);
        const gs = Math.max(22, Lo.fs * 0.8);
        grip.style.width = grip.style.height = gs + 'px';
        grip.style.left = b.x + wpx + 2 + 'px';
        grip.style.top = b.y + drop + (lines * Lo.lh - gs) / 2 + 'px';
      };
      /** 把原文照現在的寬度重新排，游標停在原文的第 caret 個字後面（null＝不動游標） */
      const apply = (logical: string, caret: number | null) => {
        const wr = wrapText(logical, capOf(), g.maxRows - startCell()[0], cw);
        n.value = wr.text;
        b.text = wr.text;
        b.soft = wr.soft.length ? wr.soft : undefined;
        last = { text: wr.text, soft: wr.soft };
        if (caret !== null) {
          const at = displayIndex(Math.min(caret, wr.logical.length), wr.softAt);
          n.setSelectionRange(at, at);
        }
        if (wr.cut) nag(tRef.current('sheetFull'));
        place();
        persist();
      };
      const settle = (inputType = '') => {
        const e = editedLogical(last, n.value, inputType);
        apply(e.logical, e.caret);
      };
      // 剛長出來、或換了紙：位置夾進這張紙，整塊照這張紙的格子重排
      {
        const [r0, u0] = startCell();
        const logical = unwrap(b.text, b.soft ?? []);
        const probe = wrapText(logical, capOf(), g.maxRows, cw);
        const lines = probe.text.split('\n').length;
        const row = Math.min(r0, Math.max(0, g.maxRows - lines));
        const rc = cellRect(Lo, row, Math.min(u0, Math.max(0, g.units - 2)), 2);
        b.x = v ? rc.x + rc.w : rc.x;
        b.y = rc.y;
        if (logical) {
          const wr = wrapText(logical, capOf(), g.maxRows - startCell()[0], cw);
          n.value = b.text = wr.text;
          b.soft = wr.soft.length ? wr.soft : undefined;
          last = { text: wr.text, soft: wr.soft };
        }
      }
      place();
      requestAnimationFrame(place);
      n.onfocus = () => {
        activeBlock.current = b.id;
        grip.classList.add('on');
      };
      n.oninput = (e) => {
        if ((e as InputEvent).isComposing) {
          b.text = n.value;
          place();
          return;
        }
        settle((e as InputEvent).inputType);
      };
      n.addEventListener('compositionend', () => settle());
      n.onblur = () => {
        // 點把手的時候字框會失去焦點，把手要留著
        if (!dragging) grip.classList.remove('on');
        if (b.text) return;
        draft.current.blocks = draft.current.blocks.filter((x) => x.id !== b.id);
        n.remove();
        grip.remove();
        persist();
      };
      // 拉把手：左右拖，調這一塊的寬度（半格為單位，最窄一格，最寬到紙邊），字在新寬度裡重排
      let dragging = false;
      grip.onmousedown = (e) => e.preventDefault();
      grip.onclick = (e) => e.stopPropagation();
      grip.onpointerdown = (e) => {
        if (n.readOnly || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        dragging = true;
        grip.setPointerCapture?.(e.pointerId);
        const move = (ev: PointerEvent) => {
          const [qx] = point(ev);
          const maxW = g.units - startCell()[1];
          const w = Math.min(maxW, Math.max(2, Math.round((qx - b.x) / Lo.uw)));
          if (w === b.w) return;
          b.w = w;
          const caret = logicalIndex(n.selectionStart ?? 0, last.soft);
          apply(unwrap(n.value, last.soft), caret);
        };
        const up = () => {
          dragging = false;
          grip.removeEventListener('pointermove', move);
          grip.removeEventListener('pointerup', up);
          grip.removeEventListener('pointercancel', up);
          n.focus({ preventScroll: true });
        };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', up);
        grip.addEventListener('pointercancel', up);
      };
      // 拖字：移動超過幾 px 才算拖（沒動就是點一下，游標照常落在字裡）
      n.onpointerdown = (e) => {
        if (n.readOnly || e.button !== 0) return;
        const sx = e.clientX,
          sy = e.clientY;
        const [px, py] = point(e);
        const ox = px - b.x,
          oy = py - b.y;
        let moved = false;
        const move = (ev: PointerEvent) => {
          if (!moved) {
            if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
            moved = true;
            n.classList.add('nd-dragging');
            n.setPointerCapture?.(e.pointerId);
          }
          ev.preventDefault();
          const [qx, qy] = point(ev);
          const rows = n.value.split('\n');
          const at = cellAt(sheet, Lo, v ? qx - ox - Lo.lh / 2 : qx - ox + 1, v ? qy - oy + 1 : qy - oy + Lo.lh / 2);
          // 不能拖到框放不下的地方（拖過去字會被重新換行，位置就對不上了）
          const longest = Math.max(b.w ?? 0, ...rows.map((ln) => [...ln].reduce((a, ch) => a + charWidth(ch, g), 0)));
          const maxU = Math.max(0, Math.floor((g.units - longest) / 2) * 2);
          const r = cellRect(Lo, Math.min(at[0], Math.max(0, g.maxRows - rows.length)), Math.min(at[1], maxU), 2);
          b.x = v ? r.x + r.w : r.x;
          b.y = r.y;
          place();
        };
        const up = () => {
          n.removeEventListener('pointermove', move);
          n.removeEventListener('pointerup', up);
          n.removeEventListener('pointercancel', up);
          if (!moved) return;
          n.classList.remove('nd-dragging');
          settle();
          n.focus({ preventScroll: true });
        };
        n.addEventListener('pointermove', move);
        n.addEventListener('pointerup', up);
        n.addEventListener('pointercancel', up);
      };
      return n;
    },
    [persist, point, nag],
  );
  /** 一塊貼紙要放進畫面的元素：字框＋它右邊的把手 */
  const blockEls = useCallback(
    (b: Block): HTMLElement[] => {
      const n = makeBlock(b);
      return [n, grips.current.get(n)!];
    },
    [makeBlock],
  );

  // 字、文字塊、筆畫：內容或模式變了就重畫
  const marksN = sheet ? sheet.chars.reduce((a, c) => a + c.m.length, 0) : 0;
  useLayoutEffect(() => {
    if (!sheet || !charsRef.current || !blocksRef.current) return;
    boxes.current = renderChars(charsRef.current, sheet, { caret: typing, color: ui.color });
    const ime = imeRef.current;
    if (ime) {
      const r = caretRect(sheet);
      ime.style.left = r.x + 'px';
      ime.style.top = r.y + 'px';
      if (compRef.current) {
        compRef.current.style.left = r.x + 'px';
        compRef.current.style.top = r.y + rowDrop(sheet) + 'px';
        compRef.current.style.fontSize = layoutOf(sheet).fs + 'px';
      }
    }
    const host = blocksRef.current;
    host.style.fontFamily = fontCSS(sheet.font);
    host.style.color = ui.color;
    host.replaceChildren(...draft.current.blocks.flatMap(blockEls));
    paintInk();
    // 只在內容或模式變了才重畫（不然打到一半的文字塊會失去游標）；草稿是 ref，改了之後靠 repaint() 觸發
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, marksN, typing, editing, ui.color, vertical, H, tick, blockEls, paintInk]);

  /* ---------- 落子無悔：打字 ---------- */
  const typeChars = useCallback(
    (str: string) => {
      const s = st.current,
        w = writer.current;
      if (!w || !s.sheet || s.mode !== 'permanent' || s.tool !== 'keyboard' || s.strike || committing.current) return;
      let text = str.replace(/\r\n?/g, '\n');
      if (!text) return;
      const n = fitText(contentOf(w.display()), paperOfSheet(s.sheet), text);
      if (n < [...text].length) {
        text = [...text].slice(0, n).join('');
        nag(tRef.current('sheetFull'));
        if (!text) return;
      }
      w.push({ kind: 'chars', text });
    },
    [nag],
  );

  const moveCaret = useCallback((want: Cell): boolean => {
    const w = writer.current;
    if (!w) return false;
    const d = w.display();
    const c = contentOf(d),
      p = paperOfSheet(d);
    const at = freeCell(c, p, want);
    if (!at) return false;
    if (!sameCell(at, gridCursor(c, p))) w.push({ kind: 'move', at });
    return true;
  }, []);

  /** 方向鍵：沿著方向找下一個空格 */
  const navCaret = useCallback(
    (key: string): boolean => {
      const s = st.current,
        w = writer.current;
      if (!w || !s.sheet || s.mode !== 'permanent' || s.tool !== 'keyboard') return false;
      if (!key.startsWith('Arrow')) return true;
      const d = w.display();
      const c = contentOf(d),
        p = paperOfSheet(d),
        g = paperGrid(p);
      const v = g.vertical;
      const [dr, du] = key === 'ArrowUp' ? (v ? [0, -2] : [-1, 0]) : key === 'ArrowDown' ? (v ? [0, 2] : [1, 0]) : key === 'ArrowLeft' ? (v ? [1, 0] : [0, -2]) : v ? [-1, 0] : [0, 2];
      let [r, u] = gridCursor(c, p);
      for (let i = 0; i < g.units * g.maxRows; i++) {
        r += dr;
        u += du;
        if (r < 0 || r >= g.maxRows || u < 0 || u >= g.units) break;
        const f = freeCell(c, p, [r, u]);
        if (f && sameCell(f, [r, u])) {
          moveCaret([r, u]);
          break;
        }
      }
      return true;
    },
    [moveCaret],
  );

  useEffect(() => {
    const ime = imeRef.current;
    if (!ime) return;
    return guardNoRegret(ime, {
      onText: typeChars,
      nag,
      tabAsSpace: true,
      onNav: navCaret,
      onComposition: (txt) => {
        if (compRef.current) compRef.current.textContent = txt ?? '';
      },
      messages: { backspace: t('noDelete'), delete: t('noDelete'), undo: t('noDelete'), copy: t('noCopy'), paste: t('noPaste') },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeChars, navCaret, nag, lang, L?.id]);

  /*
   * 整張書桌都不能複製、剪下、貼上、拖放、叫出右鍵／長按選單（落子無悔；可編輯模式也一樣，只能自己打）。
   * 落子無悔的輸入框自己會擋並提示（guardNoRegret），這裡補上可編輯的文字塊與其他地方。
   */
  const composing = useRef(false);
  const noClip = (key: 'noCopy' | 'noPaste' | null) => (e: React.SyntheticEvent) => {
    const told = e.defaultPrevented;
    e.preventDefault();
    if (key && !told) app.toast(t(key));
  };
  /** 可編輯的文字塊不能選一段字（選了就能從系統選單剪下、拷貝）：選取範圍一出現就收回成游標 */
  useEffect(() => {
    const collapse = () => {
      const n = document.activeElement;
      if (composing.current || !(n instanceof HTMLTextAreaElement) || !n.classList.contains('nd-type-block') || n.selectionStart === n.selectionEnd) return;
      n.setSelectionRange(n.selectionEnd, n.selectionEnd);
    };
    document.addEventListener('selectionchange', collapse);
    return () => document.removeEventListener('selectionchange', collapse);
  }, []);

  /** 按下去的時候正在寫字：這一下只是「點框外，結束這一塊」，不另外開新的 */
  const endOnly = useRef(false);
  const onDocDown = (e: React.PointerEvent) => {
    const a = document.activeElement;
    endOnly.current = a instanceof HTMLTextAreaElement && a.classList.contains('nd-type-block') && !!a.value.trim() && !(e.target as HTMLElement).closest('textarea');
  };
  const onDocClick = (e: React.MouseEvent) => {
    const s = st.current;
    if (s.tool === 'keyboard' && !s.mode && !(e.target as HTMLElement).closest('textarea,canvas')) setModeNudge(true);
    if ((e.target as HTMLElement).closest('textarea,canvas') || !s.sheet || !s.mode || s.tool !== 'keyboard' || s.strike || busy) return;
    const [x, y] = point(e);
    if (x < 0 || y < 0 || x > DOC_W || y > s.H) return;
    const Lo = layoutOf(s.sheet);
    const at = cellAt(s.sheet, Lo, x, y);
    if (s.mode === 'permanent') {
      if (!moveCaret(at)) nag(t('lineFull'));
      imeRef.current?.focus({ preventScroll: true });
      return;
    }
    // 可編輯：點框外先結束上一塊；再點一下才在那一格長出新的文字
    if (endOnly.current) {
      endOnly.current = false;
      return;
    }
    const r = cellRect(Lo, at[0], at[1], 2);
    const b: Block = { id: uid(), x: s.vertical ? r.x + r.w : r.x, y: r.y, text: '' };
    draft.current.blocks.push(b);
    const [n, gr] = blockEls(b) as [HTMLTextAreaElement, HTMLElement];
    blocksRef.current?.append(n, gr);
    n.focus();
  };

  /* ---------- 畫布：手寫、橡皮擦、劃線 ---------- */
  useEffect(() => {
    const cv = cvRef.current;
    if (!cv) return;
    const touches = new Map<number, number>();
    let avg: number | null = null;
    let penSeenAt = 0;
    const norm = (p: [number, number, number]): [number, number, number] => [Math.round((p[0] / DOC_W) * 1e4) / 1e4, Math.round((p[1] / DOC_W) * 1e4) / 1e4, Math.min(1, Math.max(0, p[2]))];

    const down = (e: PointerEvent) => {
      const s = st.current;
      if (!s.mode || !s.sheet || s.busy) return;
      const type = s.strike ? 'strike' : s.tool === 'pen' ? (s.eraser && s.mode === 'editable' ? 'erase' : 'pen') : null;
      if (!type) return;
      if (e.pointerType === 'pen') penSeenAt = Date.now();
      if (e.pointerType === 'touch') {
        // 手掌誤觸：剛用過觸控筆，或接觸面很大
        if (Date.now() - penSeenAt < 900 || e.width > 35 || e.height > 35) return;
        touches.set(e.pointerId, e.clientY);
        if (touches.size > 1) {
          // 兩指：捲動信紙，不是寫字
          live.current = null;
          avg = [...touches.values()].reduce((a, b) => a + b, 0) / touches.size;
          paintInk();
          return;
        }
      }
      if (live.current) return;
      e.preventDefault();
      cv.setPointerCapture?.(e.pointerId);
      const [x, y] = point(e);
      if (type === 'pen' && !inHandArea(s.sheet, x / DOC_W, y / DOC_W)) {
        nag(tRef.current('postcardRight'));
        return;
      }
      live.current = { type, id: e.pointerId, pts: [[x, y, e.pressure || 0.5]] };
      paintInk();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'pen') penSeenAt = Date.now();
      if (touches.has(e.pointerId)) {
        touches.set(e.pointerId, e.clientY);
        if (touches.size > 1) {
          const a = [...touches.values()].reduce((x, y) => x + y, 0) / touches.size;
          if (avg !== null && scrollRef.current) scrollRef.current.scrollTop += avg - a;
          avg = a;
          return;
        }
      }
      const l = live.current,
        s = st.current;
      if (!l || e.pointerId !== l.id || !s.sheet) return;
      e.preventDefault();
      const evs = e.getCoalescedEvents?.() ?? [];
      const ctx = cv.getContext('2d');
      for (const ev of evs.length ? evs : [e]) {
        const [x, y] = point(ev);
        const p: [number, number, number] = [x, y, ev.pressure || 0.5];
        if (l.type === 'strike') {
          // 劃線是直的：橫書橫著劃，直書直著劃
          const a = l.pts[0]!;
          l.pts = [a, s.vertical ? [a[0], y, 0.5] : [x, a[1], 0.5]];
        } else {
          l.pts.push(p);
          if (l.type === 'pen') sfx('write');
          // 手寫：只補畫最後一段，不整張重畫
          if (l.type === 'pen' && ctx) drawStrokes(ctx, [{ pen: 'fountain', color: s.color, pts: l.pts.slice(-2).map(norm) }], s.H, false);
        }
      }
      if (l.type !== 'pen') paintInk();
    };
    const up = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (touches.size < 2) avg = null;
      const l = live.current,
        s = st.current;
      if (!l || e.pointerId !== l.id) return;
      live.current = null;
      const w = writer.current;
      if (!s.sheet || !s.mode) return paintInk();
      if (l.type === 'pen') {
        // 明信片右半邊不能寫：筆尖滑出去那一段不算，一筆可能斷成幾筆
        const segs: [number, number, number][][] = [[]];
        for (const p of l.pts.map(norm)) {
          if (inHandArea(s.sheet, p[0], p[1])) segs[segs.length - 1]!.push(p);
          else if (segs[segs.length - 1]!.length) segs.push([]);
        }
        for (const pts of segs) {
          if (!pts.length) continue;
          for (let i = 0; i < pts.length; i += 4999) {
            const stroke: Stroke = { pen: 'fountain', color: s.color, pts: pts.slice(Math.max(0, i - 1), i + 4999) };
            if (s.mode === 'permanent') w?.push({ kind: 'stroke', stroke });
            else draft.current.strokes.push(stroke);
          }
        }
        if (s.mode === 'editable') persist();
      } else if (l.type === 'erase') {
        draft.current.strokes = eraseStrokes(
          draft.current.strokes,
          l.pts.map((p) => [p[0] / DOC_W, p[1] / DOC_W]),
          ERASER_R / DOC_W,
        );
        persist();
      } else if (l.pts.length > 1) {
        const k: Strike = { x0: l.pts[0]![0], y0: l.pts[0]![1], x1: l.pts[1]![0], y1: l.pts[1]![1] };
        if (Math.abs(k.x1 - k.x0) + Math.abs(k.y1 - k.y0) > 8) {
          if (s.mode === 'permanent') {
            const at = hitBoxes(boxes.current, k);
            if (at.length) w?.push({ kind: 'mark', at, tool: 's1' });
          } else {
            draft.current.strikes.push(k);
            persist();
          }
        }
      }
      paintInk();
    };
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    return () => {
      cv.removeEventListener('pointerdown', down);
      cv.removeEventListener('pointermove', move);
      cv.removeEventListener('pointerup', up);
      cv.removeEventListener('pointercancel', up);
    };
    // 畫布跟著「有沒有信」一起出現
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!sheet, nag, paintInk, persist, point]);

  /* ---------- 後端的書寫方式（打字／手寫）跟著工具走 ---------- */
  /** 改信紙設定的請求一個接一個送。上一個還沒回來時，瀏覽器記得的書寫方式是舊的，不能拿來判斷要不要切 */
  const metaChain = useRef<Promise<unknown>>(Promise.resolve());
  const inMetaChain = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const run = metaChain.current.then(fn);
    metaChain.current = run.catch(() => undefined);
    return run;
  }, []);
  const ensureMode = useCallback(
    (want: 'type' | 'hand') =>
      inMetaChain(async () => {
        const w = writer.current,
          id = w ? L0.current?.id : null;
        if (!w || !id) return;
        await w.flush();
        if (w.display().mode === want) return;
        w.setMeta(await api.patchSheet(id, { mode: want }));
      }),
    [inMetaChain],
  );
  const L0 = useRef(L);
  L0.current = L;
  useEffect(() => {
    if (!sheet || mode !== 'permanent' || !tool || committing.current) return;
    const want = tool === 'pen' ? 'hand' : 'type';
    if (sheet.mode !== want) void ensureMode(want).catch((e) => app.toast((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet?.id, sheet?.mode, mode, tool, ensureMode]);

  /**
   * 把可編輯的草稿一次寫進後端（之後就不能改了）。
   * 文字塊：每一行先把打字頭移到那一格，再打字；劃線：劃到哪些字就記成「單橫線」；筆畫：照原樣追加。
   */
  const commitDraft = useCallback(
    async (afterTool: Tool | null): Promise<boolean> => {
      const w = writer.current,
        d = draft.current,
        sid = draftFor.current;
      if (!w || !sid) return false;
      if (!hasDraft(d)) return true;
      committing.current = true;
      setBusy(true);
      try {
        let fullNag = false;
        const blocks = d.blocks.filter((b) => b.text.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
        if (blocks.length || d.strikes.length) {
          await ensureMode('type');
          const p = paperOfSheet(w.display());
          const Lo = layoutOf(p);
          outer: for (const b of blocks) {
            const at0 = cellAt(p, Lo, Lo.g.vertical ? b.x - Lo.lh / 2 : b.x + 1, Lo.g.vertical ? b.y + 1 : b.y + Lo.lh / 2);
            const lines = b.text.replace(/\r\n?/g, '\n').split('\n');
            for (let i = 0; i < lines.length; i++) {
              if (at0[0] + i < Lo.g.maxRows) {
                const c = contentOf(w.display());
                const at = freeCell(c, p, [at0[0] + i, at0[1]]);
                if (at && !sameCell(at, gridCursor(c, p))) w.push({ kind: 'move', at });
              }
              const line = lines[i]!;
              if (!line) continue;
              const n = fitText(contentOf(w.display()), p, line);
              const text = [...line].slice(0, n).join('');
              if (text) w.push({ kind: 'chars', text });
              if (n < [...line].length) {
                fullNag = true;
                break outer;
              }
            }
          }
          if (d.strikes.length) {
            const disp = w.display();
            const all = placed(disp).chars.flatMap((o, i) => (o.p && o.c !== '\n' ? [{ i, r: cellRect(Lo, o.p[0], o.p[1], 2) }] : []));
            for (const k of d.strikes) {
              const at = hitBoxes(all, k);
              if (at.length) w.push({ kind: 'mark', at, tool: 's1' });
            }
          }
          if (!(await w.flush(30000))) throw new Error(tRef.current('retrying'));
        }
        if (d.strokes.length) {
          await ensureMode('hand');
          for (const s of d.strokes) w.push({ kind: 'stroke', stroke: s });
          if (!(await w.flush(30000))) throw new Error(tRef.current('retrying'));
        }
        draft.current = emptyDraft();
        saveDraft(sid, draft.current);
        if (afterTool) await ensureMode(afterTool === 'pen' ? 'hand' : 'type');
        if (fullNag) nag(tRef.current('sheetFull'));
        return true;
      } catch (e) {
        app.toast((e as Error).message);
        return false;
      } finally {
        committing.current = false;
        setBusy(false);
        repaint();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ensureMode, nag],
  );

  /**
   * 切回可編輯（D-073）：落子無悔寫的、還留在瀏覽器的東西全部變回草稿——
   * 字照格子的位置變成一行一塊的文字塊，劃線變回劃線，筆畫變回可以擦的筆畫。
   */
  const uncommit = useCallback(() => {
    const w = writer.current,
      sid = draftFor.current;
    if (!w || !sid || w.isHeld !== 'all' || !w.pending || w.sheetId !== sid) return;
    const d = w.display();
    const Lo = layoutOf(d),
      v = Lo.g.vertical;
    const rows = new Map<number, { u: number; n: number; c: string; s: boolean }[]>();
    for (const o of placed(d).chars) {
      if (!o.p || o.c === '\n') continue;
      const row = rows.get(o.p[0]) ?? [];
      row.push({ u: o.p[1], n: charWidth(o.c, Lo.g), c: o.c, s: o.m.length > 0 });
      rows.set(o.p[0], row);
    }
    const blocks: Block[] = [],
      strikes: Strike[] = [];
    for (const [r, cells] of [...rows].sort((a, b) => a[0] - b[0])) {
      cells.sort((a, b) => a.u - b.u);
      let cur: { u0: number; end: number; text: string } | null = null;
      const flush = () => {
        if (!cur || !cur.text.trim()) return;
        const b = cellRect(Lo, r, cur.u0, 2);
        blocks.push({ id: uid(), x: v ? b.x + b.w : b.x, y: b.y, text: cur.text });
      };
      for (const c of cells) {
        if (!cur || c.u !== cur.end) {
          flush();
          cur = { u0: c.u, end: c.u, text: '' };
        }
        cur.text += c.c;
        cur.end = c.u + c.n;
        if (c.s) {
          const k = cellRect(Lo, r, c.u, c.n);
          strikes.push(v ? { x0: k.x + k.w / 2, y0: k.y + 1, x1: k.x + k.w / 2, y1: k.y + k.h - 1 } : { x0: k.x + 1, y0: k.y + k.h / 2, x1: k.x + k.w - 1, y1: k.y + k.h / 2 });
        }
      }
      flush();
    }
    draft.current = { blocks: [...draft.current.blocks, ...blocks], strokes: [...draft.current.strokes, ...d.strokes], strikes: [...draft.current.strikes, ...strikes] };
    w.restore([]);
    persist();
    repaint();
  }, [persist]);

  /** 完成書寫、謄寫之前：把留在瀏覽器的東西送進後端（先送字，再切成手寫送筆畫）。送完之後這張紙就不能再改 */
  const releaseHeld = useCallback(async (): Promise<boolean> => {
    const w = writer.current;
    if (!w || !w.isHeld) return true;
    const sid = w.sheetId,
      items = w.heldItems();
    committing.current = true;
    try {
      if (items.some((it) => it.op.kind !== 'stroke')) {
        await ensureMode('type');
        w.hold('ink');
        if (!(await w.flush(30000))) return false;
      }
      if (items.some((it) => it.op.kind === 'stroke')) await ensureMode('hand');
      w.hold(false);
      if (!(await w.flush(30000))) return false;
      saveHeld(sid, []);
      return true;
    } catch (e) {
      app.toast((e as Error).message);
      return false;
    } finally {
      committing.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ensureMode]);

  /* ---------- 動作 ---------- */
  /** 換模式正在存草稿（這時候按「完成」先記下來，存好了自動接著做，不用再按一次） */
  const switching = useRef(false);
  const finishAfter = useRef<HTMLElement | null>(null);
  const choose = async (nt: Tool, nm: Mode | null) => {
    if (trip || busy) return;
    if (serverLocked && nm === 'editable') return msg('modeLocked');
    if (serverLocked && !nm) nm = 'permanent';
    setStrike(false);
    setEraser(false);
    // 改成落子無悔：草稿照格子落到紙上（還留在瀏覽器，沒送後端），這個模式下不能刪、不能擦
    if (nm === 'permanent' && hasDraft(draft.current)) {
      switching.current = true;
      const ok = await commitDraft(nt);
      switching.current = false;
      // 沒存成功已經跳提醒了，不要接著完成
      if (!ok) {
        finishAfter.current = null;
        return;
      }
    }
    // 改回可編輯：剛才落子無悔寫的全部變回可以改的草稿
    if (nm === 'editable') uncommit();
    setUi({ tool: nt, mode: nm });
  };

  const doFinish = async () => {
    const w = writer.current;
    if (!L || !w || busy) return;
    closePopup();
    if (!(await commitDraft(tool))) return;
    setBusy(true);
    const ok = (await releaseHeld()) && (await w.flush(30000));
    setBusy(false);
    if (!ok) return app.toast(t('retrying'));
    // 筆蓋跟右邊的勾一樣，都是「寫完了，下一步」：直接去郵局，沒有蓋筆蓋的動作
    toPost();
  };
  const finish = (el: HTMLElement) => {
    if (busy && switching.current) finishAfter.current = el;
    if (!L || !sheet || busy) return;
    if (trip) return toPost();
    // 看的是「現在這張」有沒有寫：謄寫之後新的一張還空白時，桌邊的舊信紙不算（後端也是這樣判斷，不擋的話到郵局才會被退回來）
    if (!hasContent(sheet) && !hasDraft(draft.current) && !L.attachments.length) return msg('emptySheet');
    if (hasDraft(draft.current)) setPopup({ kind: 'finish', anchor: el });
    else void doFinish();
  };
  useEffect(() => {
    const el = finishAfter.current;
    if (busy || switching.current || !el) return;
    finishAfter.current = null;
    finish(el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, tool, mode]);

  const patchSheet = async (p: Parameters<typeof api.patchSheet>[1]) => {
    if (!L || !writer.current) return;
    try {
      await inMetaChain(async () => {
        await writer.current?.flush();
        const meta = await api.patchSheet(L.id, p);
        writer.current?.setMeta(meta);
      });
    } catch (e) {
      app.toast((e as Error).message);
    }
  };

  const padOn = !!sheet && ui.pad.includes(sheet.id);
  /** 橫紙 → 豎紙 → 格紙 → 拍紙 → 空白 → 橫紙（後端：橫線、八行箋、稿紙、橫線、空白） */
  const cyclePaper = async () => {
    if (!sheet || trip) return;
    if (locked) return msg('paperLocked');
    const cur = sheet.style === 'bahang' ? 1 : sheet.style === 'grid' ? 2 : sheet.style === 'plain' ? 4 : sheet.style === 'lined' && padOn ? 3 : 0;
    const next = (cur + 1) % 5;
    setUi({ pad: next === 3 ? [...ui.pad.filter((x) => x !== sheet.id), sheet.id] : ui.pad.filter((x) => x !== sheet.id) });
    sfx('paper');
    await patchSheet({ style: (['lined', 'bahang', 'grid', 'lined', 'plain'] as const)[next], bgAttachmentId: null, bgTemplate: null });
    repaint();
  };
  const setKind = async (kind: 'letter' | 'postcard') => {
    if (!sheet || trip || sheet.kind === kind) return;
    if (locked) return msg('paperLocked');
    setFull(false);
    sfx('paper');
    await patchSheet(kind === 'postcard' && (sheet.style === 'grid' || sheet.style === 'bahang') ? { kind, style: 'lined' } : { kind });
    repaint();
  };

  const fileRef = useRef<HTMLInputElement>(null);
  const onPick = useRef<(fs: File[]) => void>(() => undefined);
  const pick = (accept: string, multiple: boolean, fn: (fs: File[]) => void) => {
    const i = fileRef.current;
    if (!i) return;
    i.value = '';
    i.accept = accept;
    i.multiple = multiple;
    onPick.current = fn;
    i.click();
  };
  const uploadImages = async (fs: File[], purpose: 'attachment' | 'bg', max: number) => {
    if (!L) return [];
    const out = [];
    for (const f of fs) {
      if (!f.type.startsWith('image/')) {
        app.toast(t('imageOnly'));
        continue;
      }
      try {
        out.push(await api.upload(L.id, await toJpeg(await readImg(f, max)), purpose, f.name.replace(/\.\w+$/, '') + '.jpg'));
      } catch (e) {
        app.toast((e as Error).message);
      }
    }
    return out;
  };
  const customPaper = () => {
    if (trip) return;
    if (locked) return msg('paperLocked');
    pick('image/*', false, async (fs) => {
      const [a] = await uploadImages(fs.slice(0, 1), 'bg', 1400);
      if (a) await patchSheet({ bgAttachmentId: a.id, style: 'custom' });
      closePopup();
    });
  };
  const addAttachments = () =>
    pick('image/*', true, async (fs) => {
      const got = await uploadImages(fs, 'attachment', 1000);
      if (got.length && L) setL(await api.getLetter(L.id));
    });
  const uploadFont = () =>
    pick('.ttf,.otf,.woff,.woff2', false, async ([f]) => {
      if (!f) return;
      try {
        await new FontFace('nd-probe-' + uid(), await f.arrayBuffer()).load();
      } catch {
        return msg('fontError');
      }
      try {
        const font = await api.uploadFont(f, f.name);
        registerFont(font);
        setMyFonts((x) => [...x.filter((y) => y.id !== font.id), font]);
        await patchSheet({ font: font.font });
        closePopup();
      } catch (e) {
        app.toast((e as Error).message);
      }
    });

  const doTranscribe = async () => {
    const w = writer.current;
    if (!L || !w || busy) return;
    closePopup();
    if (!(await commitDraft(tool))) return;
    await w.flush();
    if (!hasContent(w.display())) return msg('emptySheet');
    setBusy(true);
    const sent = await releaseHeld();
    setBusy(false);
    if (!sent) return app.toast(t('retrying'));
    try {
      setLetter(await api.transcribe(L.id));
      sfx('paper');
      setRefOpen(true);
      // 新的一張是空白的，又可以選可編輯
      setStrike(false);
      setEraser(false);
    } catch (e) {
      app.toast((e as Error).message);
    }
  };

  /** 螢幕鍵盤上的 Delete：只有可編輯模式能刪 */
  const deleteText = () => {
    if (!editing) return;
    const b = draft.current.blocks.find((x) => x.id === activeBlock.current) ?? draft.current.blocks.at(-1);
    const n = b && blocksRef.current?.querySelector<HTMLTextAreaElement>(`[data-id="${b.id}"]`);
    if (!b || !n) return;
    let start = n.selectionStart;
    const end = n.selectionEnd;
    if (start === end && start > 0) start -= Array.from(n.value.slice(0, start)).at(-1)!.length;
    n.setRangeText('', start, end, 'end');
    n.focus();
    n.dispatchEvent(new Event('input', { bubbles: true }));
  };

  /* ---------- 畫面 ---------- */
  const scale = Math.min(vp.w / SCENE_W, vp.h / SCENE_H);
  const rootLeft = (vp.w - SCENE_W * scale) / 2,
    rootTop = (vp.h - SCENE_H * scale) / 2;
  const rootStyle = { left: rootLeft, top: rootTop, ['--scene-scale' as string]: scale } as CSSProperties;

  if (!me || !L || !sheet)
    return (
      <Scene className="nd-desk-scene">
        {(loadErr || guestErr) && (
          <div className="nd-lock win" role="alertdialog">
            <WinFrame>
              <p className="win-text">{t('deskError')}</p>
              <button type="button" className="nd-text-choice nd-link" onClick={() => (guestErr ? setGuestErr(false) : void reload())}>
                {t('retry')}
              </button>
            </WinFrame>
          </div>
        )}
      </Scene>
    );

  const bg = sheet.style === 'custom' ? (sheet.bgAttachmentId ? attachmentUrl(sheet.bgAttachmentId) : sheet.bgTemplate ? paperTemplateUrl(sheet.bgTemplate) : null) : null;
  const pattern = bg ? null : sheet.style === 'bahang' ? '竖纸-正' : sheet.style === 'grid' ? '格纸-正' : sheet.style === 'plain' || sheet.style === 'custom' ? null : padOn ? '拍纸-正' : '横纸-正';
  const modeName = mode === 'editable' ? '键盘-可编辑' : mode === 'permanent' ? '键盘-落子无悔' : '键盘未选择';
  const modeGuide = t(mode === 'editable' ? 'keyEdit' : mode === 'permanent' ? 'keyLock' : 'chooseMode');
  const toggleMode = () => void choose('keyboard', mode === 'permanent' ? 'editable' : 'permanent');
  const moreOutside = !postcard && !full;
  /** 「更多」氣泡裡放幾個鍵：換紙（信紙才有）、上傳、全螢幕（全螢幕裡沒有） */
  const moreCount = (postcard ? 0 : 1) + 1 + (full ? 0 : 1);
  // 信紙下半截被鍵盤的圖蓋住：往下多留一段跟鍵盤一樣高的空位，滾到底時最後幾行才露得出來（明信片整張在鍵盤上面，不用；全螢幕、拿筆時沒有鍵盤）
  const kbTail = !postcard && !full && tool !== 'pen' ? M['键盘']!.h + 10 : 0;
  const lastRef = L.refs.at(-1);
  /** 參考的「×」：把前一張信紙收進抽屜（後端 discardRef），桌邊就不再留著。只是想讓開的話按旁邊的「收起」 */
  const discardReference = async () => {
    if (!lastRef || busy) return;
    try {
      setL(await api.discardRef(L.id, lastRef.id));
      void app.refreshCounts();
      app.toast(t('discardedRef'));
    } catch (e) {
      app.toast((e as Error).message);
    }
  };
  const refBody = M['参考']!.w * 0.86;
  const open = (kind: Exclude<Popup['kind'], 'msg'>) => (el: HTMLElement) => setPopup({ kind, anchor: el });
  const moreBtn = <Sprite name="更多" label={t('more')} onClick={open('more')} className={'nd-more' + (moreOutside ? '' : ' nd-more-in')} style={moreOutside ? boxStyle('更多') : undefined} />;

  // 還沒選過鍵盤或筆（第一次進書桌）：鍵盤和兩支筆慢慢晃、發一點藍光，並說一句要先選哪個；選了就停
  const pickFirst = !tool && !trip;

  return (
    <Scene className="nd-desk-scene">
      <div
        className={'nd-desk' + (full ? ' nd-full' : '') + (busy ? ' nd-busy' : '') + (pickFirst ? ' nd-pick-first' : '')}
        style={rootStyle}
        data-tool={tool ?? ''}
        data-mode={mode ?? ''}
        onCopy={noClip('noCopy')}
        onCut={noClip('noCopy')}
        onPaste={noClip('noPaste')}
        onDrop={noClip(null)}
        onDragStart={noClip(null)}
        onContextMenu={noClip(null)}
        onInput={() => sfx('type')}
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={() => (composing.current = false)}
      >
        <Sprite name="2+-回到封面" label={t('back')} onClick={() => nav('/')} className="nd-home" style={boxStyle('2+-回到封面')} />
        {/* 右下角只留「钩」（往下放，離底邊 54，跟原來的「設定」同一條邊距）；「設定」挪到右上角，跟左上角的小房子左右對稱
            （離右邊 49、跟小房子垂直置中）；「語言」收進「設定」裡 */}
        <nav className="nd-side-controls">
          <Sprite name="钩" label={t('finish')} onClick={finish} style={{ ...boxStyle('钩'), top: SCENE_H - 54 - M['钩']!.h }} className="nd-finish" />
          <Sprite
            name="2+-设置"
            label={t('settings')}
            onClick={open('settings')}
            style={{ left: SCENE_W - 49 - M['2+-设置']!.w, top: M['2+-回到封面']!.y + (M['2+-回到封面']!.h - M['2+-设置']!.h) / 2, width: M['2+-设置']!.w, height: M['2+-设置']!.h }}
          />
        </nav>

        {!postcard ? (
          <button type="button" className="nd-postcard-back" aria-label={t('postcard')} style={boxStyle('明信片垫底')} onClick={() => void setKind('postcard')}>
            <img src={A('明信片垫底')} alt="" draggable={false} />
            <div>
              {['明信片always', '明信片重叠', '明信片-预设'].map((n) => (
                <img key={n} src={A(n)} alt="" draggable={false} style={within(n, '明信片垫底')} />
              ))}
            </div>
            <img className="nd-card-blue" src={A('明信片-蓝')} alt="" draggable={false} />
          </button>
        ) : (
          <Sprite name="信纸" label={t('paper')} onClick={() => void setKind('letter')} className="nd-paper-return" />
        )}

        <div className={'nd-paper-stack' + (postcard ? ' nd-postcard' : '')}>
          {!postcard && !full && (
            <div className="nd-sheet-behind">
              <img src={A('信纸垫底2')} alt="" draggable={false} />
              <img className="nd-add-paper" src={A('加纸')} alt="" draggable={false} />
              <img className="nd-add-blue" src={A('加纸-蓝')} alt="" draggable={false} />
            </div>
          )}
          {/* 加紙（謄寫）的點擊區放在信紙上緣之上：原本大半被信紙蓋住，只剩幾個像素點得到 */}
          {!postcard && !full && <button type="button" aria-label={t('transcribe')} data-guide={t('transcribeGuide')} className="nd-add" onClick={(e) => setPopup({ kind: 'transcribe', anchor: e.currentTarget })} />}
          <section className="nd-paper" aria-label={t(postcard ? 'postcard' : 'paper')}>
            <div className="nd-paper-white" />
            <img className="nd-paper-frame" src={A(postcard ? (full ? '明信片-全屏' : '明信片-中') : full ? '信纸-全屏' : '信纸')} alt="" draggable={false} />
            <div className="nd-paper-content">
              <div className="nd-document-scroll" ref={scrollRef}>
                <div className="nd-doc-spacer" style={{ height: zoom * H + kbTail }}>
                  <div
                    className={'nd-document' + (inking ? ' nd-inking' : '') + (vertical ? ' nd-vdoc' : '')}
                    ref={docRef}
                    style={{ height: H, transform: `scale(${zoom})` }}
                    onClick={onDocClick}
                    onPointerDownCapture={onDocDown}
                    data-style={sheet.style}
                    data-kind={sheet.kind}
                  >
                    {bg && <img className={postcard ? 'nd-postcard-custom' : 'nd-paper-pattern nd-paper-bg'} src={bg} alt="" draggable={false} />}
                    {!postcard && pattern && <img className={pattern === '拍纸-正' ? 'nd-paper-pattern nd-paper-pad' : 'nd-paper-pattern'} src={A(pattern)} alt="" draggable={false} />}
                    <div className="nd-chars" ref={charsRef} />
                    <div className="nd-blocks" ref={blocksRef} />
                    <canvas className="nd-ink" ref={cvRef} width={DOC_W} height={H} />
                    <span className="nd-comp" ref={compRef} aria-hidden="true" />
                    <textarea ref={imeRef} className="nd-ime" aria-label={t('write')} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} readOnly={!typing} tabIndex={typing ? 0 : -1} />
                  </div>
                </div>
              </div>
            </div>
            {!moreOutside && moreBtn}
            {/* 全螢幕：退出（右）和更多（左）並排放在紙內右上角，離外框線一點距離 */}
            {full && <Sprite name="退出全屏" label={t('exitFullscreen')} onClick={() => setFull(false)} className="nd-exit-full" />}
          </section>
        </div>
        {moreOutside && moreBtn}

        {tool !== 'keyboard' && (
          <>
            <Sprite name="手写-可编辑" label={t('editable')} guide={t('penEdit')} onClick={() => void choose('pen', 'editable')} className="nd-pen-edit" style={boxStyle('手写-可编辑')} selected={tool === 'pen' && mode === 'editable' && !eraser} />
            <Sprite name="手写-落子无悔" label={t('permanent')} guide={t('penLock')} onClick={() => void choose('pen', 'permanent')} className="nd-pen-lock" style={boxStyle('手写-落子无悔')} selected={tool === 'pen' && mode === 'permanent'} />
            {tool === 'pen' && mode === 'editable' && <Sprite name="橡皮" label={t('erase')} onClick={() => setEraser((v) => !v)} className="nd-eraser" style={boxStyle('橡皮')} selected={eraser} />}
            {tool === 'pen' && <Sprite name="笔盖" label={t('finish')} onClick={(el) => finish(el)} className="nd-pen-cap" style={boxStyle('笔盖')} />}
          </>
        )}
        {pickFirst && (
          <p className="nd-first-hint" role="status">
            {t('pickTool')}
          </p>
        )}
        <Sprite name="附件" label={t('attach')} onClick={open('attach')} className="nd-attachment" style={boxStyle('附件')}>
          {L.attachments.length > 0 && <span className="nd-count">{L.attachments.length}</span>}
        </Sprite>

        {tool === 'pen' ? (
          <Sprite name="切换键盘垫底" label={t('keyboard')} onClick={() => void choose('keyboard', null)} className="nd-switch-keyboard" style={boxStyle('切换键盘垫底')}>
            <img className="nd-switch-symbol" src={A('切换键盘')} alt="" draggable={false} />
            <img className="nd-switch-symbol nd-switch-symbol-blue" src={A('切换键盘-蓝')} alt="" draggable={false} />
          </Sprite>
        ) : (
          <div className="nd-keyboard-wrap" style={boxStyle('键盘')}>
            <img className="nd-keyboard-bg" src={A('键盘')} alt="" draggable={false} />
            <button type="button" className="nd-keyboard-choice" aria-label={t('keyboard')} onClick={() => tool !== 'keyboard' && void choose('keyboard', null)} />
            {tool === 'keyboard' && (
              <>
                {/* 模式圓點：灰（未選）→ 第一下紅（落子無悔）→ 再點綠（可編輯）→ 之後紅綠互換 */}
                <Sprite name={modeName} label={t('chooseMode')} guide={modeGuide} onClick={toggleMode} className="nd-keyboard-mode" style={keyStyle(modeName)} />
                {/* 圓點的圖很小，另外放一塊透明的點擊區（按鍵左半邊），不跟右半邊的 Delete 重疊 */}
                <button type="button" className="nd-keyboard-mode-hit" aria-label={t('chooseMode')} data-guide={modeGuide} onPointerDown={(e) => e.preventDefault()} onClick={toggleMode} />
                <button type="button" className="nd-keyboard-delete" aria-label="Delete" onPointerDown={(e) => e.preventDefault()} onClick={deleteText} />
                <Sprite name="切换手写-蓝" label={t('handwriting')} onClick={() => void choose('pen', mode ?? 'editable')} className="nd-hover-only" style={keyStyle('切换手写-蓝')} />
                <Sprite name="字体" label={t('font')} onClick={open('font')} style={keyStyle('字体')} />
                <Sprite name="字色" label={t('color')} onClick={open('color')} style={keyStyle('字色')} />
                <Sprite name="划线" label={t('strike')} onClick={() => mode && setStrike((v) => !v)} style={keyStyle('划线')} selected={strike} className="nd-strike" />
                <div className="nd-keyboard-color" style={{ ['--ink' as string]: ui.color }} />
              </>
            )}
          </div>
        )}

        {needMode && modeNudge && (
          <div className="nd-nudge" role="status">
            <img src={A('鼠标气泡-始')} alt="" />
            <span>{modeGuide}</span>
            <img src={A('鼠标气泡-终')} alt="" />
          </div>
        )}

        {lastRef && !full && (
          <section className={'nd-reference-layer' + (refOpen ? '' : ' nd-minimized')} style={boxStyle('参考')} aria-label={t('reference')}>
            {/* 收起時整張紙（連字、黑邊、按鈕）一起往下沉，畫面底邊以下的看不見；外層只負責裁掉畫面外的部分 */}
            <div className="nd-reference-sheet">
              <img className="nd-reference-art" src={A('参考')} alt="" draggable={false} />
              <div className="nd-reference-body">
                <RefView sheet={lastRef} width={refBody} color={ui.color} />
              </div>
              <button type="button" className="nd-reference-open" aria-label={t('reference')} onClick={() => setRefOpen(true)}>
                {t('reference')}
              </button>
              {/* 「收起」「×」是她畫的（補充／最小化 叉.PNG），位置照圖：畫在參考紙右上角 */}
              <Sprite name="参考-最小化" label={t('minimize')} onClick={() => setRefOpen(false)} className="nd-reference-min" style={within('参考-最小化', '参考')} />
              <Sprite name="参考-叉" label={t('discardRef')} onClick={() => void discardReference()} className="nd-reference-close" style={within('参考-叉', '参考')} />
            </div>
          </section>
        )}
      </div>

      {(busy || status === 'retrying') && <p className="nd-status">{status === 'retrying' && !busy ? t('retrying') : t('working')}</p>}
      <input ref={fileRef} type="file" hidden onChange={(e) => onPick.current([...(e.target.files ?? [])])} />

      {popup?.kind === 'msg' && (
        <Bubble anchor={null} title={t(popup.key)} onClose={closePopup}>
          <p>{t(popup.key)}</p>
        </Bubble>
      )}
      {popup?.kind === 'settings' && (
        <Bubble anchor={popup.anchor} title={t('settings')} onClose={closePopup}>
          {langOpen ? (
            LANGS.map(([v, label]) => (
              <button key={v} type="button" className="nd-language-choice" aria-pressed={lang === v} onClick={() => setLang(v)}>
                {label}
              </button>
            ))
          ) : (
            <VolumeRows />
          )}
          {/* 「語言」在設定裡的左下角：點一下換成語言清單，再點回音量 */}
          <Sprite name="2+-语言" label={t('language')} onClick={() => setLangOpen((v) => !v)} className="nd-settings-language" />
        </Bubble>
      )}
      {popup?.kind === 'more' && (
        <Bubble
          anchor={popup.anchor}
          title={t('more')}
          onClose={closePopup}
          className={'nd-more-bubble nd-more-n' + moreCount}
          scale={scale}
          fixed={moreOutside ? { left: rootLeft + 1850 * scale, top: rootTop + 40 * scale, transform: `scale(${scale})`, transformOrigin: 'top left' } : undefined}
        >
          {/* 換紙（信紙才有）、上傳；全螢幕裡已經是全螢幕，不再放全螢幕的圖 */}
          <div className="nd-more-choices">
            {!postcard && <Sprite name="更多-切换信纸_明信片" label={t('paperChoice')} onClick={() => void cyclePaper()} className="nd-mc-switch" />}
            <Sprite name="更多-自定义信纸_明信片" label={t('customPaper')} onClick={customPaper} className="nd-mc-upload" />
            {!full && (
              <Sprite
                name="更多-全屏"
                label={t('fullscreen')}
                className="nd-mc-full"
                onClick={() => {
                  setFull(true);
                  closePopup();
                }}
              />
            )}
          </div>
        </Bubble>
      )}
      {popup?.kind === 'font' && (
        <Bubble anchor={popup.anchor} title={t('font')} onClose={closePopup}>
          <div className="nd-choices">
            {FONT_CHOICES.map(([k, id]) => (
              <button key={k} type="button" className="nd-text-choice" aria-pressed={sheet.font === id} style={{ fontFamily: fontCSS(id) }} onClick={() => void patchSheet({ font: id })}>
                {t(k)}
              </button>
            ))}
            {myFonts.map((f) => (
              <button key={f.id} type="button" className="nd-text-choice" aria-pressed={sheet.font === f.font} style={{ fontFamily: fontCSS(f.font) }} onClick={() => void patchSheet({ font: f.font })}>
                {f.name.replace(/\.\w+$/, '')}
              </button>
            ))}
          </div>
          <button type="button" className="nd-text-choice nd-link" onClick={uploadFont}>
            {t('upload')}
          </button>
        </Bubble>
      )}
      {popup?.kind === 'color' && (
        <Bubble anchor={popup.anchor} title={t('color')} onClose={closePopup}>
          <div className="nd-swatches">
            {COLORS.map((c) => (
              <button key={c} type="button" className="nd-swatch" aria-label={c} aria-pressed={ui.color === c} style={{ ['--color' as string]: c }} onClick={() => setUi({ color: c })} />
            ))}
          </div>
          <input type="color" className="nd-color-picker" value={ui.color} aria-label={t('color')} onChange={(e) => setUi({ color: e.target.value })} />
        </Bubble>
      )}
      {popup?.kind === 'attach' && (
        <Bubble anchor={popup.anchor} title={t('attach')} onClose={closePopup} scale={scale}>
          <div className="nd-attachment-list">
            {L.attachments.map((a) => (
              <div key={a.id} className="nd-att">
                <a href={attachmentUrl(a.id)} target="_blank" rel="noreferrer">
                  <img src={attachmentUrl(a.id)} alt={a.name} />
                </a>
                {!trip && (
                  <button
                    type="button"
                    className="nd-text-choice"
                    data-out={a.id}
                    onClick={async () => {
                      try {
                        setL(await api.takeOut(L.id, a.id));
                      } catch (e) {
                        app.toast((e as Error).message);
                      }
                    }}
                  >
                    {t('takeOut')}
                  </button>
                )}
              </div>
            ))}
          </div>
          {!trip && <Sprite name="更多-自定义信纸_明信片" label={t('upload')} onClick={addAttachments} className="nd-attachment-upload" />}
        </Bubble>
      )}
      {(popup?.kind === 'transcribe' || popup?.kind === 'finish') && (
        <Bubble anchor={popup.anchor} title={t(popup.kind === 'finish' ? 'finish' : 'transcribe')} onClose={closePopup}>
          <p>{t(popup.kind === 'finish' ? 'finishConfirm' : 'replaceConfirm')}</p>
          <div className="nd-action-row">
            <Sprite name="钩" label={t('confirm')} onClick={() => void (popup.kind === 'finish' ? doFinish() : doTranscribe())} className="nd-confirm" />
          </div>
        </Bubble>
      )}
    </Scene>
  );
}

/** 桌邊的「參考」：前一張信紙，唯讀 */
function RefView({ sheet, width, color }: { sheet: SheetDTO; width: number; color: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const h = docH(sheet.kind);
  const s = width / DOC_W;
  useLayoutEffect(() => {
    if (ref.current) mountReadonly(ref.current, sheet, color);
  }, [sheet, color]);
  return (
    <div className="nd-ref-view" style={{ width, height: h * s }}>
      <div ref={ref} className="nd-ref-doc" style={{ transform: `scale(${s})` }} />
    </div>
  );
}
