/**
 * 櫃台「看信」那一步：把要寄的信紙照書桌全螢幕的比例（信纸-全屏，72,53 2573 × 1645）攤開，唯讀，可以一路翻到底。
 * 對鉤（裝進信封）在右下角，跟其他步驟同一個位置，紙上不放按鈕。位置照 assets.json 的原始座標換成百分比，跟櫃台桌面（2717 × 1698）一起縮放。
 */
import type { SheetDTO } from '@manxin/shared';
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { attachmentUrl, paperTemplateUrl } from '../api/client.ts';
import { A, M } from './art.ts';
import { loadUi } from './draft.ts';
import { DOC_W, docH, mountReadonly } from './ndPaper.ts';
import './desk.css';

/** 在 2717 × 1698 的畫面上，換成百分比 */
const pct = (name: string): React.CSSProperties => {
  const m = M[name]!;
  return { left: (m.x / 27.17).toFixed(3) + '%', top: (m.y / 16.98).toFixed(3) + '%', width: (m.w / 27.17).toFixed(3) + '%', height: (m.h / 16.98).toFixed(3) + '%' };
};

export function ReadPaper({ sheet, label, children, style }: { sheet: SheetDTO; label: string; children?: ReactNode; style?: React.CSSProperties }) {
  const ui = useMemo(loadUi, []);
  const hostRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const H = docH(sheet.kind);

  // 信紙的寬 1200 要剛好填滿框裡的寬度（跟書桌全螢幕一樣）
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const fit = () => setZoom(el.clientWidth / DOC_W);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (hostRef.current) mountReadonly(hostRef.current, sheet, ui.color);
  }, [sheet, ui.color]);

  const bg = sheet.style === 'custom' ? (sheet.bgAttachmentId ? attachmentUrl(sheet.bgAttachmentId) : sheet.bgTemplate ? paperTemplateUrl(sheet.bgTemplate) : null) : null;
  const padOn = ui.pad.includes(sheet.id);
  const pattern = bg ? null : sheet.style === 'bahang' ? '竖纸-正' : sheet.style === 'grid' ? '格纸-正' : sheet.style === 'plain' || sheet.style === 'custom' ? null : padOn ? '拍纸-正' : '横纸-正';

  return (
    <section className="ct-read" aria-label={label} style={style ?? pct('信纸-全屏')}>
      <div className="ct-read-white" />
      <img className="ct-read-frame" src={A('信纸-全屏')} alt="" draggable={false} />
      <div className="ct-read-content" ref={contentRef}>
        <div className="nd-document-scroll ct-read-scroll">
          {/* 文件的高度 + 底下留一塊空白，翻到底最後幾行才不會貼著邊 */}
          <div className="nd-doc-spacer" style={{ height: zoom * H + 220 * zoom }}>
            <div className="nd-document ct-read-doc" style={{ height: H, transform: `scale(${zoom})` }} data-style={sheet.style} data-kind={sheet.kind}>
              {bg && <img className="nd-paper-pattern nd-paper-bg" src={bg} alt="" draggable={false} />}
              {pattern && <img className={pattern === '拍纸-正' ? 'nd-paper-pattern nd-paper-pad' : 'nd-paper-pattern'} src={A(pattern)} alt="" draggable={false} />}
              <div className="ct-read-host" ref={hostRef} />
            </div>
            <div className="ct-read-end" style={{ top: zoom * H + 40 * zoom }}>
              {children}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
