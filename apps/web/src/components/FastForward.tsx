/**
 * 快轉（開發用）：讓伺服器的時鐘往前走，不用真的等好幾天就能看到送達、簽收提醒、退信。
 * 圖示是線條生日蛋糕。只有後端開了開發路由（app.devOffset 不是 null）才會出現；正式環境不會有。
 * 【隨手做的，不算數】畫面右下角的位置是程式自己放的，不是組員畫的；舊頁首（Header）裡原本的「快轉」選單照舊。
 */
import { useState } from 'react';
import { api } from '../api/client.ts';
import { fmt } from '../lib/time.ts';
import { T } from '../newdesk/i18n.ts';
import { useApp } from '../state/app.tsx';

const STEPS: [string, number][] = [
  ['+1 小時', 3600000],
  ['+1 天', 86400000],
  ['+7 天', 604800000],
  ['+30 天', 2592000000],
];

/** 線條生日蛋糕：兩層、三根蠟燭 */
export function CakeIcon({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 28.5H29" />
      <rect x="5" y="19" width="22" height="9.5" rx="1.6" />
      <path d="M5 23q2.75 2.6 5.5 0t5.5 0 5.5 0 5.5 0" />
      <rect x="9" y="12" width="14" height="7" rx="1.6" />
      <path d="M12.5 12V8.6M16 12V8.6M19.5 12V8.6" />
      <path d="M12.5 7.4c-1.1-1-1.1-2.3 0-3.4 1.1 1.1 1.1 2.4 0 3.4zM16 7.4c-1.1-1-1.1-2.3 0-3.4 1.1 1.1 1.1 2.4 0 3.4zM19.5 7.4c-1.1-1-1.1-2.3 0-3.4 1.1 1.1 1.1 2.4 0 3.4z" />
    </svg>
  );
}

export function FastForward() {
  const app = useApp();
  const [open, setOpen] = useState(false);
  if (app.devOffset === null) return null;
  const go = async (ms: number | 'reset') => {
    try {
      if (ms === 'reset') await api.dev.resetClock();
      else await api.dev.advance(ms);
      await app.syncTime();
      app.bumpTime();
      app.toast(T('模擬時間：') + fmt(app.now()));
    } catch (e) {
      app.toast((e as Error).message);
    }
    setOpen(false);
  };
  return (
    <div className="ff-fab" data-ff-fab>
      {open && (
        <div className="ff-menu" role="menu">
          {STEPS.map(([l, ms]) => (
            <button key={ms} type="button" className="btn small" data-ff={ms} onClick={() => void go(ms)}>
              {T(l)}
            </button>
          ))}
          <button type="button" className="btn small ghost" data-ff="reset" onClick={() => void go('reset')}>
            {T('回到現在')}
          </button>
        </div>
      )}
      <button type="button" className="ff-btn" aria-label={T('快轉')} aria-expanded={open} onClick={() => setOpen(!open)}>
        <CakeIcon size={34} />
      </button>
    </div>
  );
}
