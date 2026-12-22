/**
 * 書桌上的彈窗：舊信紙處理、紙本匯入的影像校正、明信片翻面、附件。
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { mountCardArt, slowSkin } from '../lib/art.ts';
import { DEFAULT_SCAN, drawScan, type ScanState } from '../lib/image.ts';
import { type PaperEnv, type ViewSheet } from '../lib/paper.ts';
import { discardMotion } from '../lib/wastepaper.ts';
import { SheetThumb } from './common.tsx';

/** 桌邊的舊信紙：看一看，或完好地收進抽屜（D-076：沒有揉成團／對摺，也不能丟垃圾桶） */
export function RefModal({
  sheet,
  env,
  onTomb,
}: {
  sheet: ViewSheet;
  env: PaperEnv;
  /** 回傳一個 promise：收進抽屜（資料寫入）；動畫同時進行 */
  onTomb: () => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const big = useRef<HTMLDivElement>(null);
  const W = Math.min(520, innerWidth - 80);
  return (
    <>
      <div className="mhead">
        <b>舊信紙</b>
        <button type="button" className="btn small" data-close disabled={busy}>
          先留在桌邊
        </button>
      </div>
      <div className="mcenter">
        <div ref={big}>
          <SheetThumb sheet={sheet} width={W} env={env} />
        </div>
      </div>
      <div className="mfoot">
        <button
          type="button"
          className="btn primary"
          id="toTomb"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const [ok] = await Promise.all([onTomb(), big.current ? discardMotion(big.current) : Promise.resolve()]);
            if (!ok) setBusy(false);
          }}
        >
          收進抽屜
        </button>
      </div>
    </>
  );
}

export function ScanEditor({ img, onOk }: { img: HTMLCanvasElement; onOk: (out: HTMLCanvasElement) => Promise<void> }) {
  const [st, setSt] = useState<ScanState>(DEFAULT_SCAN);
  const [busy, setBusy] = useState(false);
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (cv.current) drawScan(cv.current, img, st, 640);
  }, [img, st]);
  const set = (p: Partial<ScanState>) => setSt((s) => ({ ...s, ...p }));
  return (
    <>
      <div className="mhead">
        <b>匯入紙本・影像校正</b>
        <button type="button" className="btn small" data-close>
          取消
        </button>
      </div>
      <canvas className="scan-cv" ref={cv} />
      <div className="ctrls">
        <label>
          微調角度 <input type="range" min="-15" max="15" step=".5" value={st.fine} onChange={(e) => set({ fine: +e.target.value })} />
        </label>
        <label>
          亮度 <input type="range" min="60" max="160" value={st.br} onChange={(e) => set({ br: +e.target.value })} />
        </label>
        <label>
          對比 <input type="range" min="60" max="220" value={st.ct} onChange={(e) => set({ ct: +e.target.value })} />
        </label>
        <label>
          裁掉邊緣 <input type="range" min="0" max="18" value={st.crop} onChange={(e) => set({ crop: +e.target.value })} />
        </label>
      </div>
      <div className="mfoot" style={{ justifyContent: 'space-between' }}>
        <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn small" onClick={() => set({ rot: (st.rot + 90) % 360 })}>
            轉 90°
          </button>
          <label className="btn small">
            <input type="checkbox" checked={st.bw} onChange={(e) => set({ bw: e.target.checked })} /> 白紙化
          </label>
        </span>
        <button
          type="button"
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const o = document.createElement('canvas');
            drawScan(o, img, st, 1400);
            await onOk(o);
            setBusy(false);
          }}
        >
          放上書桌
        </button>
      </div>
    </>
  );
}

/** 明信片：正面圖片與背面（信紙）翻來翻去 */
/** 手繪版的明信片面：白底＋她畫的 明信片-中 描邊＋左半的字（blank＝只有描邊，裡面空白）。跟櫃檯、收信頁上的是同一套 */
function CardArt({ sheet, width, blank, plain = false }: { sheet: ViewSheet; width: number; blank: boolean; plain?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) mountCardArt(ref.current, sheet, width, blank, plain);
  }, [sheet, width, blank, plain]);
  return <div ref={ref} className="cf-box" style={{ width, height: Math.round((width * 862) / 1368) }} />;
}

export function FlipCard({
  front,
  sheet,
  env,
  title = '明信片',
  startOnSheet = false,
  cardSide = null,
}: {
  front: string | null;
  sheet: ViewSheet;
  env: PaperEnv;
  title?: string;
  startOnSheet?: boolean;
  cardSide?: 'front' | 'back' | null;
}) {
  const art = slowSkin();
  // 手繪版：一打開就是收信頁上看到的那一面（字寫在地址面：有字的地址面；字寫在另一面：只有描邊的空地址面），按「翻面」才看另一面。
  // 舊版（startOnSheet）：地址寫在另一面的明信片，一打開就是信的那一面
  const [flipped, setFlipped] = useState(art ? cardSide !== 'back' : startOnSheet);
  const W = Math.min(560, innerWidth - 80),
    H = art ? Math.round((W * 862) / 1368) : Math.round((W * 2) / 3);
  const back = cardSide === 'back';
  return (
    <>
      <div className="mhead">
        <b>{title}</b>
        <button type="button" className="btn small" data-close>
          放下
        </button>
      </div>
      <div className={'flipcard' + (flipped ? ' flipped' : '')} style={{ width: W }}>
        <div className="in" style={{ height: H }}>
          {/* 手繪版沒有上傳的正面圖片：字在地址面的話，另一面是純白；字在另一面的話，這一面是只有描邊的空地址面 */}
          {art && !front ? (
            <div className="sidef cf-side">
              <CardArt sheet={sheet} width={W} blank plain={!back} />
            </div>
          ) : (
            <div className="sidef" style={{ height: H, backgroundImage: front ? `url(${front})` : undefined, backgroundColor: front ? undefined : '#fff' }} />
          )}
          <div className="sideb">{art ? <CardArt sheet={sheet} width={W} blank={false} plain={back} /> : <SheetThumb sheet={sheet} width={W} env={env} />}</div>
        </div>
      </div>
      <div className="mfoot">
        <button type="button" className="btn primary" onClick={() => setFlipped((f) => !f)}>
          翻面
        </button>
      </div>
    </>
  );
}

export function ImageModal({ src, title = '附件' }: { src: string; title?: string }) {
  return (
    <>
      <div className="mhead">
        <b>{title}</b>
        <button type="button" className="btn small" data-close>
          關閉
        </button>
      </div>
      <img src={src} alt="附件" style={{ width: '100%', borderRadius: 4 }} />
    </>
  );
}

export function Confirm({ title, body, cancel, ok, onOk }: { title: string; body: string; cancel: string; ok: string; onOk: () => void | Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="mhead">
        <b>{title}</b>
      </div>
      <p style={{ margin: 0 }}>{body}</p>
      <div className="mfoot">
        <button type="button" className="btn" data-close disabled={busy}>
          {cancel}
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onOk();
            } finally {
              setBusy(false);
            }
          }}
        >
          {ok}
        </button>
      </div>
    </>
  );
}
