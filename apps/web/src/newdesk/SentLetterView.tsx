/**
 * 追蹤頁的「看信」：疊在追蹤頁上面，攤開那張寄出的信紙（唯讀，可以翻到底）。
 * 不鋪櫃台的背景，只有一層淡淡的白、信紙跟右上角的叉。
 * 信紙的寬度照書桌上沒點全屏時紙擺的樣子（M['信纸'] 的寬），整張等比例縮小，所以看起來比櫃台小一些。
 * 點紙外面、按 Esc、按叉都會關掉回追蹤頁。
 */
import type { SheetDTO } from '@manxin/shared';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { M, SCENE_H, SCENE_W } from './art.ts';
import { T } from './i18n.ts';
import { ReadPaper } from './ReadPaper.tsx';
import { Scene, Sprite } from './Scene.tsx';

const pct = (v: number, total: number) => ((v / total) * 100).toFixed(3) + '%';

export function SentLetterView({ sheet, onClose }: { sheet: SheetDTO; onClose: () => void }) {
  const desk = M['信纸']!; // 書桌上沒點全屏的紙，用它的寬
  const full = M['信纸-全屏']!; // 全屏的紙框，比例照它
  const cross = M['叉']!;
  const w = desk.w;
  const h = (w * full.h) / full.w;
  const left = (SCENE_W - w) / 2;
  const top = (SCENE_H - h) / 2;
  const k = w / full.w;
  // 叉在全屏的紙上是右上角那個位置：換算到縮小後的紙上，位置的比例不變
  const crossX = left + (cross.x - full.x) * k;
  const crossY = top + (cross.y - full.y) * k;

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  return createPortal(
    <Scene className="nd-counter nd-sent">
      <div className="counter ct-full">
        <div className="ct-table">
          <div
            className="ct-stage ct-bare"
            data-step="read"
            onClick={(e) => {
              if (!(e.target as HTMLElement).closest('.ct-read')) onClose();
            }}
          >
            <ReadPaper
              sheet={sheet}
              label={T('信紙')}
              style={{ left: pct(left, SCENE_W), top: pct(top, SCENE_H), width: pct(w, SCENE_W), height: pct(h, SCENE_H) }}
            />
            <Sprite
              name="叉"
              label={T('關閉')}
              onClick={onClose}
              className="ct-back"
              style={{ left: pct(crossX, SCENE_W), top: pct(crossY, SCENE_H), width: pct(cross.w, SCENE_W), height: pct(cross.h, SCENE_H), zIndex: 40 }}
            />
          </div>
        </div>
      </div>
    </Scene>,
    document.getElementById('root') ?? document.body,
  );
}
