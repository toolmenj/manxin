/**
 * 收藏：收到的信，還有撬下來的郵票和火漆，收在跟字紙冢同一種空間（依書桌：抽屜、金屬收納箱、桌斗）。
 * 收藏屬於收件信箱（GET /collection）。重看信的內容要用開信連結：這個瀏覽器開過的連結會記住。
 */
import type { CollectionDTO, ReceiveDTO } from '@manxin/shared';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { api, recvAttachmentUrl } from '../api/client.ts';
import { envFrontHTML, mountCardFace, paintZones, stampArt, type ViewPkg } from '../lib/art.ts';
import { A } from '../newdesk/art.ts';
import { CARD_DH, CARD_DW, type DrawerItem } from '../newdesk/Drawer.tsx';
import { DESKS, knownTokens } from '../lib/prefs.ts';
import { fmt } from '../lib/time.ts';
import { $, hash } from '../lib/util.ts';
import { useApp } from '../state/app.tsx';
import { mountLetter, recvPkg, recvSheet } from './Receive.tsx';
import { T, TT } from '../newdesk/i18n.ts';

export type LetterItem = CollectionDTO['letters'][number] & { dto: ReceiveDTO | null; token: string | null };

/** 沒有開信連結時的樣子（原型 defaultPkg） */
function plainPkg(fromName: string, at: number): ViewPkg {
  return {
    env: 'kraft',
    stamp: 'plum',
    stampSrc: null,
    pm: 'date',
    pmSrc: null,
    skin: null,
    stampPos: { x: 0.87, y: 0.24, r: 3 },
    pmPos: { x: 0.77, y: 0.3, r: -10 },
    pmAt: at,
    etxt: { from: { c: [...(fromName || '')], s: [] }, to: { c: [], s: [] } },
    efont: 'kai',
  };
}

/** 讀收藏（收到的信、撬下來的郵票與火漆）。舊頁面與手繪抽屜（pages/Drawer.tsx）共用 */
export function useCollectionData() {
  const app = useApp();
  const { toast } = app;
  const [C, setC] = useState<CollectionDTO | null>(null);
  const [letters, setLetters] = useState<LetterItem[]>([]);
  const tokens = knownTokens();

  useEffect(() => {
    let alive = true;
    api
      .collection()
      .then(async (c) => {
        if (!alive) return;
        setC(c);
        const ls = await Promise.all(
          c.letters.map(async (l) => {
            // D-025：換瀏覽器也看得到——這個瀏覽器沒記住連結，就向伺服器拿
            const token =
              knownTokens()[l.no] ??
              (await api
                .collectionLink(l.no)
                .then((r) => r.link.replace(/^\/r\//, ''))
                .catch(() => null));
            const dto = token ? await api.recv(token).catch(() => null) : null;
            return { ...l, token, dto };
          }),
        );
        if (alive) setLetters(ls);
      })
      .catch((e) => toast((e as Error).message));
    return () => {
      alive = false;
    };
  }, [toast, app.timeVersion]);

  return { C, letters, tokens };
}

/** 舊畫面的收藏（手繪版沒有獨立的收藏，併進同一個抽屜，見 pages/Drawer.tsx） */
export function CollectionPage() {
  const { prefs } = useApp();
  const { C, letters, tokens } = useCollectionData();
  if (!C) return <p className="hint">{TT('讀取中…', { x: T(DESKS[prefs.desk].coll) })}</p>;
  const name = T(DESKS[prefs.desk].coll);
  return (
    <>
      <div className="tomb-head">
        <h2 className="h2">{TT('收藏・{x}', { x: name })}</h2>
        <p className="hint">{T('收下的信、撬下來的郵票和火漆放在這裡。')}</p>
      </div>
      <div className="section">
        <span className="label">{TT('收到的信・{x} 封', { x: C.letters.length })}</span>
        <div className="tomb-grid" id="cLet">
          <span className="plaque">{T('來信')}</span>
          {!C.letters.length && <p className="hint tray-empty">{T('還沒有信。')}</p>}
          {letters.map((it) => (
            <CollLetter key={it.no} it={it} />
          ))}
        </div>
      </div>
      <div className="section" style={{ marginTop: 28 }}>
        <span className="label">
          {TT('郵票 {x} 枚・火漆 {y} 個', { x: C.stamps.length, y: C.waxes.length })}
        </span>
        <div className="tomb-grid" id="cSt">
          <span className="plaque">{T('小東西')}</span>
          {!C.stamps.length && !C.waxes.length && <p className="hint tray-empty">{T('還沒有郵票和火漆。')}</p>}
          {C.stamps.map((x) => (
            <StampItem key={'s' + x.no} x={x} tokens={tokens} />
          ))}
          {C.waxes.map((x) => (
            <WaxItem key={'w' + x.no} x={x} />
          ))}
        </div>
      </div>
    </>
  );
}

function StampItem({ x, tokens }: { x: CollectionDTO['stamps'][number]; tokens: Record<string, string> }) {
  const tk = tokens[x.no];
  const src = x.stampAttachmentId && tk ? recvAttachmentUrl(tk, x.stampAttachmentId) : null;
  return (
    <div className="titem" style={{ ['--tilt' as string]: (hash(x.at + 's') % 11) - 5 + 'deg' }}>
      <div className="cstamp" dangerouslySetInnerHTML={{ __html: stampArt(x.stamp, src) }} />
      <span className="tag">
        <i className="hole"></i>
        <b>{T('郵票')}</b>
        <span>{x.fromName || ''}</span>
      </span>
    </div>
  );
}

function WaxItem({ x }: { x: CollectionDTO['waxes'][number] }) {
  const { prefs } = useApp();
  return (
    <div className="titem">
      <div className="cwax">{prefs.era === 'minguo' ? '緘' : '慢'}</div>
      <span className="tag">
        <i className="hole"></i>
        <b>{T('火漆')}</b>
        <span>{x.fromName || ''}</span>
      </span>
    </div>
  );
}

/**
 * 手繪版的抽屜裡屬於收藏的那一半：收到的信、撬下來的郵票和火漆都躺在裡面。
 * 只回傳要擺進抽屜的東西；抽屜本身（DrawerStage）由 pages/Drawer.tsx 把字紙冢併進來一起畫。
 */
/** 從信上取下來收藏的附件（舊的後端沒有這個欄位，當成沒有） */
export type CollPhoto = { no: string; attachmentId: string; fromName: string; at: number };
export const photosOf = (C: CollectionDTO): CollPhoto[] => (C as CollectionDTO & { photos?: CollPhoto[] }).photos ?? [];

function PhotoItem({ x, tokens }: { x: CollPhoto; tokens: Record<string, string> }) {
  const tk = tokens[x.no];
  return (
    <div className="titem" style={{ ['--tilt' as string]: (hash(x.at + 'p') % 11) - 5 + 'deg' }}>
      {tk && <img className="cphoto" src={recvAttachmentUrl(tk, x.attachmentId)} alt={T('附件')} draggable={false} />}
      <span className="tag">
        <i className="hole"></i>
        <b>{T('附件')}</b>
        <span>{x.fromName || ''}</span>
      </span>
    </div>
  );
}

export function useCollParts(C: CollectionDTO, letters: LetterItem[], tokens: Record<string, string>): { letters: DrawerItem[]; stamps: DrawerItem[]; waxes: DrawerItem[]; photos: DrawerItem[] } {
  const open = useOpenLetter();
  return {
    letters: letters.map(
      (it): DrawerItem =>
        // 明信片沒有信封：用她畫的描邊明信片，像舊信紙一樣零散躺在抽屜裡
        isCard(it)
          ? { key: 'l' + it.no, w: CARD_DW, h: CARD_DH, zoom: CARD_DW / CARD_NATURAL, top: true, node: <ArtCollCard it={it} /> }
          : { key: 'l' + it.no, w: ART_W[envOf(it)], h: ART_H[envOf(it)], env: envOf(it), node: <ArtCollLetter it={it} /> },
    ),
    // 郵票、火漆：郵票原尺寸 127 × 159、火漆 121 × 113，放在抽屜裡照透視縮成 0.8 倍
    stamps: C.stamps.map((x): DrawerItem => ({ key: 's' + x.no, w: 102, h: 128, zoom: 0.8, top: true, node: <StampItem x={x} tokens={tokens} /> })),
    waxes: C.waxes.map((x): DrawerItem => ({ key: 'w' + x.no, w: 97, h: 91, zoom: 0.8, top: true, node: <WaxItem x={x} /> })),
    // 附件：照片最長邊 120，跟郵票火漆一樣躺在抽屜上面
    photos: photosOf(C).map((x): DrawerItem => ({ key: 'p' + x.attachmentId, w: 120, h: 120, zoom: 0.8, top: true, node: <PhotoItem x={x} tokens={tokens} /> })),
  };
}

/** 抽屜（手繪版）裡收到的信：用她畫的信封例子（白信封＝半透明信封，牛皮紙＝牛皮紙信封），點了拿出來看 */
const ART_W = { 1: 692, 2: 836 } as const;
const ART_H = { 1: 309, 2: 404 } as const;
const envOf = (it: LetterItem): 1 | 2 => (it.dto?.pkg.env === 'wax' ? 1 : 2);
const isCard = (it: LetterItem): boolean => it.dto?.pkg.env === 'card' && !!it.token;
/** 抽屜裡的明信片：大小照她畫的比例（Drawer.tsx 的 CARD_DW）；內容照 840 寬的版面做（跟收信頁同一套），再縮小 */
const CARD_NATURAL = 840;

function ArtCollCard({ it }: { it: LetterItem }) {
  const openLetter = useOpenLetter();
  const ref = useRef<HTMLDivElement>(null);
  const pk = recvPkg(it.dto!, it.token!);
  useLayoutEffect(() => {
    const o = ref.current;
    if (!o) return;
    o.innerHTML = envFrontHTML(pk, { office: it.dto?.office, t: it.dto?.sentAt ?? it.at, stampTaken: it.dto?.recv.stampTaken });
    const card = $('.envf > .ev-card', o);
    const sheet = recvSheet(it.dto!, it.token!);
    if (card && sheet) mountCardFace(card, sheet, CARD_NATURAL, pk.cardSide === 'back');
    requestAnimationFrame(() => paintZones(o, pk));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [it.dto, it.token]);
  return (
    <button
      type="button"
      className="nd-drawer-env"
      aria-label={`${it.fromName || T('某個人')}　${fmt(it.at, { time: false, wk: false })}`}
      data-drawer-letter={it.no}
      onClick={() => openLetter(it)}
    >
      <div ref={ref} className="nd-drawer-cardface" style={{ width: CARD_NATURAL }} />
    </button>
  );
}

function ArtCollLetter({ it }: { it: LetterItem }) {
  const openLetter = useOpenLetter();
  const n = envOf(it);
  return (
    <button
      type="button"
      className="nd-drawer-env"
      aria-label={`${it.fromName || T('某個人')}　${fmt(it.at, { time: false, wk: false })}`}
      data-drawer-letter={it.no}
      onClick={() => openLetter(it)}
    >
      <img src={A(n === 1 ? '抽屉-信封例1' : '抽屉-信封例2')} alt="" draggable={false} />
    </button>
  );
}

/** 把收藏的一封信拿出來看 */
function useOpenLetter() {
  const { openModal, prefs } = useApp();
  return (it: LetterItem) =>
    openModal({
      content: (
        <>
          <div className="mhead">
            <b>{TT('{x}寄來的信', { x: it.fromName || T('某個人') })}</b>
            <button type="button" className="btn small" data-close>
              {T('收回去')}
            </button>
          </div>
          <div className="mcenter">
            {it.dto && it.token ? <CollView dto={it.dto} token={it.token} /> : <p className="hint">{T('這封信在別的瀏覽器打開了。要再看，從信箱裡的連結打開。')}</p>}
          </div>
        </>
      ),
    });
}

function CollLetter({ it }: { it: LetterItem }) {
  const openLetter = useOpenLetter();
  const ref = useRef<HTMLDivElement>(null);
  const tilt = (hash(it.no) % 9) - 4;
  const pk = it.dto && it.token ? recvPkg(it.dto, it.token) : plainPkg(it.fromName, it.at);
  useLayoutEffect(() => {
    const o = ref.current;
    if (!o) return;
    o.innerHTML = envFrontHTML(pk, { office: it.dto?.office, t: it.dto?.sentAt ?? it.at, stampTaken: it.dto?.recv.stampTaken });
    const sheet = it.dto && it.token ? recvSheet(it.dto, it.token) : null;
    if (pk.env === 'card' && sheet) {
      const card = $('.envf > .ev-card', o);
      if (card) mountCardFace(card, sheet, 170, pk.cardSide === 'back');
    }
    requestAnimationFrame(() => paintZones(o, pk));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [it.dto, it.token]);

  const open = () => openLetter(it);

  return (
    <div className="titem" style={{ ['--tilt' as string]: tilt + 'deg' }}>
      <div
        className="cenv"
        role="button"
        tabIndex={0}
        ref={ref}
        onClick={open}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            open();
          }
        }}
      />
      <span className="tag">
        <i className="hole"></i>
        <b>{it.fromName || T('某個人')}</b>
        <span>
          {fmt(it.at, { time: false, wk: false })}
        </span>
      </span>
    </div>
  );
}

function CollView({ dto, token }: { dto: ReceiveDTO; token: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const v = ref.current;
    if (!v) return;
    const sheet = recvSheet(dto, token);
    if (sheet) mountLetter(v, sheet, Math.min(520, innerWidth - 80));
  }, [dto, token]);
  return <div ref={ref} />;
}
