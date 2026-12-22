/**
 * 字紙冢（抽屜）：未寄出的信（先放著，每 30 天問一次）與舊信紙（都保持完好，D-076）。
 */
import type { LetterDTO, TombDTO, TombItemDTO } from '@manxin/shared';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { api, attachmentUrl } from '../api/client.ts';
import { SheetThumb } from '../components/common.tsx';
import { letterHas, loadCurrentLetter } from '../lib/letters.ts';
import { A } from '../newdesk/art.ts';
import { DrawerStage, SHEET_H, SHEET_W, type DrawerItem } from '../newdesk/Drawer.tsx';
import { RM } from '../lib/motion.ts';
import { mountSheet, textOf, viewSheet } from '../lib/paper.ts';
import { DESKS } from '../lib/prefs.ts';
import { D, fmt } from '../lib/time.ts';
import { el, hash } from '../lib/util.ts';
import { paperObj, unfoldFrom, type TombView } from '../lib/wastepaper.ts';
import { useApp } from '../state/app.tsx';
import { T, TT } from '../newdesk/i18n.ts';

/** 舊信紙一律是完好的（以前揉過、摺過的舊資料也照完好顯示） */
const LAB = '舊信紙';

/** 讀字紙冢（未寄出的信、舊信紙）；「拿出來」把信放回書桌。舊頁面與手繪抽屜（pages/Drawer.tsx）共用 */
export function useTombData() {
  const app = useApp();
  const nav = useNavigate();
  const { prefs, toast } = app;
  const [data, setData] = useState<TombDTO | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.tomb());
    } catch (e) {
      toast((e as Error).message);
    }
  }, [toast]);
  useEffect(() => {
    void load();
  }, [load, app.timeVersion]);

  const takeOut = async (u: LetterDTO) => {
    try {
      const cur = await loadCurrentLetter(prefs.era, false);
      if (cur?.trip) {
        toast(T('書桌上的信還在櫃台。先帶回書桌。'));
        return;
      }
      if (cur && letterHas(cur)) await api.shelve(cur.id);
      await api.unshelve(u.id);
      void app.refreshCounts();
      nav('/desk');
      toast(T('信放回書桌了。'));
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return { data, takeOut };
}

/** 舊畫面的字紙冢（手繪版沒有獨立的字紙冢，併進同一個抽屜，見 pages/Drawer.tsx） */
export function TombPage() {
  const app = useApp();
  const { prefs, openModal } = app;
  const { data, takeOut } = useTombData();
  if (!data) return <p className="hint">{TT('讀取中…', { x: T(DESKS[prefs.desk].tomb) })}</p>;
  const now = app.now();
  return (
    <>
      <div className="tomb-head">
        <h2 className="h2">{TT('字紙冢・{x}', { x: T(DESKS[prefs.desk].tomb) })}</h2>
        <p className="hint">{T('寫過字的紙都放在這裡。')}</p>
      </div>
      <div className="section">
        <span className="label">{TT('未寄出的信・{x} 封', { x: data.unsent.length })}</span>
        <div className="unsent" id="uList">
          {!data.unsent.length && <p className="hint">{T('還沒有信。')}</p>}
          {data.unsent.map((u) => {
            const at = u.shelvedAt ?? u.createdAt;
            const d = Math.floor((now - at) / D);
            const vs = viewSheet(u.sheet, attachmentUrl);
            return (
              <div key={u.id} className="uenv">
                <span className="to">{TT('給 {x}', { x: u.env.toName || T('（還沒寫收件人）') })}</span>
                <span className="ex">{textOf(u.sheet).replace(/\n+/g, ' ').slice(0, 60) || T('（手寫或紙本）')}</span>
                <span className="m">
                  {TT('{x} 放進來・{y} 天', { x: fmt(at, { time: false }), y: d })}
                  {u.askDue ? T('・該決定了') : TT('・{x} 天後提醒', { x: Math.max(1, Math.ceil(((u.askAt ?? now) - now) / D)) })}
                </span>
                <span className="row">
                  <button
                    type="button"
                    className="btn small"
                    onClick={() =>
                      openModal({
                        content: (
                          <>
                            <div className="mhead">
                              <b>{T('未寄出的信')}</b>
                              <button type="button" className="btn small" data-close>
                                {T('放回去')}
                              </button>
                            </div>
                            <div className="mcenter">
                              <SheetThumb sheet={vs} width={Math.min(560, innerWidth - 80)} env={u.env} />
                            </div>
                          </>
                        ),
                      })
                    }
                  >
                    {T('看看')}
                  </button>
                  <button type="button" className="btn small" onClick={() => void takeOut(u)}>
                    {T('拿出來')}
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="section" style={{ marginTop: 28 }}>
        <span className="label">{TT('舊信紙・{x} 張', { x: data.sheets.length })}</span>
        <div className="tomb-grid" id="tList">
          <span className="plaque">{T('敬惜字紙')}</span>
          {!data.sheets.length && <p className="hint tray-empty">{T('還沒有舊信紙。')}</p>}
          {data.sheets.map((it) => (
            <TombItem key={it.sheet.id} it={it} />
          ))}
        </div>
      </div>
    </>
  );
}

/** 抽屜裡未寄出的信用組員畫的兩種信封輪流（原尺寸；newdesk/Drawer.tsx 照她畫的位置疊著放） */
const ENV_ART = [
  { art: '抽屉-信封例1', env: 1 as const, w: 692, h: 309 },
  { art: '抽屉-信封例2', env: 2 as const, w: 836, h: 404 },
];

/**
 * 手繪版的抽屜裡屬於字紙冢的那一半：未寄出的信（信封）和舊信紙都躺在裡面，點了就能看、能拿出來。
 * 只回傳要擺進抽屜的東西；抽屜本身（DrawerStage）由 pages/Drawer.tsx 把收藏併進來一起畫。
 */
export function useTombParts(data: TombDTO, now: number, takeOut: (u: LetterDTO) => Promise<void>): { unsent: DrawerItem[]; sheets: DrawerItem[] } {
  const { openModal } = useApp();
  const when = (u: LetterDTO) => u.shelvedAt ?? u.createdAt;
  const title = (u: LetterDTO) => TT('{x}　給 {y}', { x: fmt(when(u), { time: false, wk: false }), y: u.env.toName || T('（還沒寫收件人）') });

  const openUnsent = (u: LetterDTO) => {
    const d = Math.floor((now - when(u)) / D);
    openModal({
      content: (
        <>
          <div className="mhead">
            <b>{TT('未寄出的信・給 {x}', { x: u.env.toName || T('（還沒寫收件人）') })}</b>
            <span className="row">
              <button type="button" className="btn small" data-close data-act="take-out" onClick={() => void takeOut(u)}>
                {T('拿出來')}
              </button>
              <button type="button" className="btn small" data-close>
                {T('放回去')}
              </button>
            </span>
          </div>
          <p className="hint">
            {TT('{x} 放進來・{y} 天', { x: fmt(when(u), { time: false }), y: d })}
            {u.askDue ? T('・該決定了') : TT('・{x} 天後提醒', { x: Math.max(1, Math.ceil(((u.askAt ?? now) - now) / D)) })}
          </p>
          <div className="mcenter">
            <SheetThumb sheet={viewSheet(u.sheet, attachmentUrl)} width={Math.min(560, innerWidth - 80)} env={u.env} />
          </div>
        </>
      ),
    });
  };
  const openSheet = (it: TombItemDTO, from: HTMLElement) =>
    openModal({ content: <TombOpen tv={{ sheet: viewSheet(it.sheet, attachmentUrl) }} r0={from.getBoundingClientRect()} /> });

  const envItem = (u: LetterDTO, i: number): DrawerItem => {
    const e = ENV_ART[i % 2]!;
    return {
      key: u.id,
      w: e.w,
      h: e.h,
      env: e.env,
      node: (
        <button type="button" className="nd-drawer-env" aria-label={title(u)} data-drawer-env={u.id} onClick={() => openUnsent(u)}>
          <img src={A(e.art)} alt="" draggable={false} />
        </button>
      ),
    };
  };
  const unsent = data.unsent.map(envItem);
  const sheets = data.sheets.map((it): DrawerItem => ({ key: it.sheet.id, w: SHEET_W, h: SHEET_H, zoom: SHEET_W / 1830, node: <TombItem it={it} /> }));

  return { unsent, sheets };
}

function TombItem({ it }: { it: TombItemDTO }) {
  const { openModal } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const objRef = useRef<HTMLElement | null>(null);
  const tv: TombView = { sheet: viewSheet(it.sheet, attachmentUrl) };
  const tilt = (hash(it.sheet.id + 't') % 11) - 5;
  useLayoutEffect(() => {
    const w = ref.current;
    if (!w) return;
    w.replaceChildren();
    const obj = paperObj(tv, w);
    objRef.current = obj;
    const lab = T(LAB);
    w.append(el('span', 'tag', `<i class="hole"></i><b>${lab}</b><span>${fmt(it.discardedAt, { time: false, wk: false })}</span>`));
    obj.setAttribute('role', 'button');
    obj.tabIndex = 0;
    obj.setAttribute('aria-label', TT('{x}，點開來看', { x: lab }));
    const open = () => {
      const r0 = obj.getBoundingClientRect();
      openModal({ content: <TombOpen tv={tv} r0={r0} /> });
    };
    obj.onclick = open;
    obj.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [it.sheet.id]);
  return <div className="titem" ref={ref} style={{ ['--tilt' as string]: tilt + 'deg' }} />;
}

/** 拿起來看 */
function TombOpen({ tv, r0 }: { tv: TombView; r0: DOMRect }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    const b = host.closest<HTMLElement>('.mbox')!;
    b.classList.remove('settle');
    const W = Math.min(560, innerWidth - 80);
    mountSheet(host, tv.sheet, W);
    if (RM) return;
    host.style.visibility = 'hidden';
    b.style.opacity = '0';
    requestAnimationFrame(() => void unfoldFrom(tv, r0, host, b, W).then(() => (b.style.opacity = '')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <div className="mhead">
        <b>{T('舊信紙')}</b>
        <button type="button" className="btn small" data-close>
          {T('放回去')}
        </button>
      </div>
      <div className="mcenter">
        <div ref={ref} />
      </div>
    </>
  );
}
