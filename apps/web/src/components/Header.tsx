/**
 * 頁首：慢信標誌、導覽、模擬時間與「快轉」（開發環境）。
 * 年代風格的切換已經拿掉：新網站只有一種風格（2026-11-24 使用者決定），舊頁面固定用八〇年代。
 */
import { useNavigate, useLocation } from 'react-router';
import { api } from '../api/client.ts';
import { forgetTokens } from '../lib/prefs.ts';
import { clockTxt, fmt } from '../lib/time.ts';
import { useApp } from '../state/app.tsx';
import { useNow } from './common.tsx';
import { T, TT } from '../newdesk/i18n.ts';
import { CakeIcon } from './FastForward.tsx';

/** 【隨手做的，不算數】舊頁首（追蹤、收信等還沒有手繪圖的頁面在用）的分頁，不屬於網頁版全螢幕的範圍；要還原就 git checkout 這個檔案。
 * tr3.0：沒有「去郵局」那一趟（D-076，櫃台在書桌寫完之後直接進去），收藏與字紙冢併成一個抽屜 */
export const VIEWS = [
  ['home', '首頁', '/'],
  ['desk', '書桌', '/desk'],
  ['track', '追蹤', '/track'],
  ['inbox', '收信', '/inbox'],
  ['drawer', '抽屜', '/drawer'],
] as const;

export function viewOf(path: string): string {
  if (path === '/') return 'home';
  const seg = path.split('/')[1] ?? '';
  if (seg === 'r') return 'inbox';
  if (seg === 'admin') return 'admin';
  if (seg === 'coll' || seg === 'tomb') return 'drawer'; // 【隨手做的，不算數】同上
  return VIEWS.find(([, , p]) => p === '/' + seg)?.[0] ?? '';
}

const FF: [string, number][] = [
  ['+1 小時', 3600000],
  ['+1 天', 86400000],
  ['+7 天', 604800000],
  ['+30 天', 2592000000],
];

export function Header() {
  const app = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const t = useNow(1000);
  const cur = viewOf(loc.pathname);
  const n = app.counts;
  const num: Record<string, number> = { track: n.track, inbox: n.inbox, drawer: n.coll + n.tomb };

  const ff = async (ms: number | 'reset', el: HTMLElement) => {
    try {
      if (ms === 'reset') await api.dev.resetClock();
      else await api.dev.advance(ms);
      await app.syncTime();
      app.bumpTime();
      app.toast('模擬時間：' + fmt(app.now()));
    } catch (e) {
      app.toast((e as Error).message);
    }
    el.closest('details')?.removeAttribute('open');
  };

  const logout = async () => {
    await api.logout().catch(() => undefined);
    forgetTokens();
    app.setUser(null);
    nav('/');
    app.toast(T('登出了。'));
  };

  return (
    <header className="top">
      <div className="top-in">
        <div className="brand">
          <span className="logo" style={{ cursor: 'pointer' }} onClick={() => nav('/')}>
            如今也慢
          </span>
          <span className="motto">slow still</span>
        </div>
        <nav className="tabs" aria-label={T('主要區域')}>
          {VIEWS.map(([k, label, path]) => (
            <button key={k} type="button" data-view={k} aria-current={cur === k ? 'page' : 'false'} onClick={() => nav(path)}>
              {T(label)}
              {k in num ? <span className="n">{num[k] || ''}</span> : null}
            </button>
          ))}
          {app.admin && (
            <button type="button" data-view="admin" aria-current={cur === 'admin' ? 'page' : 'false'} onClick={() => nav('/admin')}>
              {T('管理')}
            </button>
          )}
        </nav>
        <div className="clock">
          <span className="lbl">{app.devOffset !== null ? '模擬時間' : T('現在')}</span>
          <span id="clockTxt">{clockTxt(t, app.prefs.era)}</span>
          {app.devOffset !== null ? (
            <details className="ff">
              <summary aria-label="快轉">
                <CakeIcon size={22} />
                <span className="sr-only">快轉</span>
              </summary>
              <div className="ffm">
                <p>開發用。快轉的是後端的時鐘：路程、物流、簽收提醒、退信、30 天詢問都照新時間計算。</p>
                <div className="row">
                  {FF.map(([l, ms]) => (
                    <button key={ms} type="button" className="btn small" data-ff={ms} onClick={(e) => void ff(ms, e.currentTarget)}>
                      {l}
                    </button>
                  ))}
                </div>
                <button type="button" className="btn small ghost" data-ff="reset" onClick={(e) => void ff('reset', e.currentTarget)}>
                  回到現在
                </button>
                <p style={{ marginTop: 6 }}>{app.user ? TT('登入中：{x}', { x: app.user.email }) : '還沒登入。'}</p>
                <div className="row">
                  <button type="button" className="btn small" onClick={(e) => (nav('/mailbox'), e.currentTarget.closest('details')?.removeAttribute('open'))}>
                    本機信箱
                  </button>
                  {app.user ? (
                    <>
                      <button type="button" className="btn small" onClick={(e) => (nav('/account'), e.currentTarget.closest('details')?.removeAttribute('open'))}>
                        {T('帳號設定')}
                      </button>
                      <button type="button" className="btn small ghost" onClick={(e) => (void logout(), e.currentTarget.closest('details')?.removeAttribute('open'))}>
                        {T('登出')}
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn small" onClick={(e) => (nav('/login'), e.currentTarget.closest('details')?.removeAttribute('open'))}>
                      {T('登入')}
                    </button>
                  )}
                </div>
              </div>
            </details>
          ) : app.user ? (
            <details className="ff">
              <summary>{T('帳號')}</summary>
              <div className="ffm">
                <p>{TT('登入中：{x}', { x: app.user.email })}</p>
                <div className="row">
                  <button type="button" className="btn small" onClick={(e) => (nav('/account'), e.currentTarget.closest('details')?.removeAttribute('open'))}>
                    {T('帳號設定')}
                  </button>
                  <button type="button" className="btn small ghost" onClick={() => void logout()}>
                    {T('登出')}
                  </button>
                </div>
              </div>
            </details>
          ) : (
            !app.userLoading && (
              <button type="button" className="btn small" onClick={() => nav('/login')}>
                {T('登入')}
              </button>
            )
          )}
        </div>
      </div>
    </header>
  );
}
