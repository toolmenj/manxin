/**
 * 追蹤頁的「看信」：跟櫃台裝進信封前看信是同一個畫面（桌面上攤開的信紙，唯讀，可以翻到底），
 * 不另外開視窗。右下角的叉（跟櫃台同一張圖、同一個位置）關掉回追蹤頁。
 */
import type { SheetDTO } from '@manxin/shared';
import { createPortal } from 'react-dom';
import { M, SCENE_H } from './art.ts';
import { T } from './i18n.ts';
import { ReadPaper } from './ReadPaper.tsx';
import { Scene, Sprite } from './Scene.tsx';

export function SentLetterView({ sheet, onClose }: { sheet: SheetDTO; onClose: () => void }) {
  const ok = M['钩']!;
  const x = M['叉']!;
  // 叉放在櫃台對鉤的位置（這裡沒有對鉤，所以叉就在對鉤那格的中央）
  const style = {
    width: (x.w / 27.17).toFixed(3) + '%',
    height: (x.h / 16.98).toFixed(3) + '%',
    left: ((ok.x + ok.w / 2 - x.w / 2) / 27.17).toFixed(3) + '%',
    top: ((SCENE_H - 54 - ok.h / 2 - x.h / 2) / 16.98).toFixed(3) + '%',
  };
  return createPortal(
    <Scene className="nd-counter">
      <div className="counter ct-full">
        <div className="ct-table">
          <div className="ct-stage" data-step="read">
            <ReadPaper sheet={sheet} label={T('信紙')} />
            <Sprite name="叉" label={T('關閉')} onClick={onClose} className="ct-back" style={style} />
          </div>
        </div>
      </div>
    </Scene>,
    document.getElementById('root') ?? document.body,
  );
}
