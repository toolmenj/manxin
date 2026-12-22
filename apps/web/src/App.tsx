import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, type Location } from 'react-router';
import { Empty, Modal } from './components/common.tsx';
import { FastForward } from './components/FastForward.tsx';
import { Header, viewOf } from './components/Header.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AccountPage } from './pages/Account.tsx';
import { AdminPage } from './pages/Admin.tsx';
import { PrivacyPage, TermsPage } from './pages/Legal.tsx';
import { CollectionPage } from './pages/Collection.tsx';
import { DrawerPage } from './pages/Drawer.tsx';
import { DeskPage } from './pages/Desk.tsx';
import { HomePage } from './pages/Home.tsx';
import { InboxPage, prefetchInbox } from './pages/Inbox.tsx';
import { LoginPage } from './pages/Login.tsx';
import { MailboxPage } from './pages/Mailbox.tsx';
import { PostPage } from './pages/Post.tsx';
import { prefetchRecv, ReceivePage } from './pages/Receive.tsx';
import { TombPage } from './pages/Tomb.tsx';
import { TrackPage } from './pages/Track.tsx';
import { CoverPage } from './newdesk/Cover.tsx';
import { NewDeskPage } from './newdesk/Desk.tsx';
import { NewReceivePage } from './newdesk/Receive.tsx';
import { isReady, pageKey, preloadNext, preloadPage } from './newdesk/preload.ts';
import { AppProvider, useApp } from './state/app.tsx';
import { T, useLang } from './newdesk/i18n.ts';

/** 每一頁都是 main 底下的一個 section（原型的 #v-xxx），換頁時重新掛上去，播「墨水暈開」的進場 */
function View({ id, children, login = true }: { id: string; children: ReactNode; login?: boolean }) {
  const app = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  let body = children;
  if (login && !app.user) {
    body = app.userLoading ? (
      <p className="hint">{T('讀取中…')}</p>
    ) : (
      <Empty title={T('先登入')}>
        <p>{T('書桌、郵局、追蹤和抽屜都跟著帳號。用信箱登入，不用密碼。')}</p>
        <button type="button" className="btn primary" onClick={() => nav('/login?next=' + encodeURIComponent(loc.pathname))}>
          {T('用信箱登入')}
        </button>
      </Empty>
    );
  }
  return (
    <section id={'v-' + id} className="entering" key={id}>
      <ErrorBoundary resetKey={loc.pathname}>{body}</ErrorBoundary>
    </section>
  );
}

/** 抽屜跟著帳號：沒登入先去登入，回來就是抽屜 */
function DrawerRoute() {
  const app = useApp();
  const loc = useLocation();
  if (app.userLoading) return null;
  if (!app.user) return <Navigate to={'/login?next=' + encodeURIComponent('/drawer')} replace state={{ from: loc.pathname }} />;
  return <DrawerPage />;
}

/**
 * 換頁前先把那一頁的圖和資料全部載好再切過去：圖照 newdesk/preload.ts 的清單；收信頁（/r/…）先取好那封信、
 * 信箱（/inbox）先取好清單。載的時候還停在原本那一頁，第一次進站則是空白底加一條細細的進度線，不會進了頁面才看到「讀取中」。
 * 資料最多等 8 秒，之後照樣進頁面（頁面自己還會再取、顯示該有的錯誤）。載好後在背景接著載下一批可能去的頁面。
 */
const DATA_WAIT = 8000;
function dataGate(pathname: string, signedIn: boolean, userLoading: boolean): Promise<unknown> | null {
  let p: Promise<unknown> | null = null;
  if (pathname.startsWith('/r/')) p = prefetchRecv(decodeURIComponent(pathname.slice(3)));
  else if (pathname === '/inbox' && !userLoading) p = prefetchInbox(signedIn);
  return p && Promise.race([p, new Promise((ok) => setTimeout(ok, DATA_WAIT))]);
}
const needsData = (pathname: string) => pathname.startsWith('/r/') || pathname === '/inbox';

function useLoadedLocation(): { shown: Location | null; progress: number | null } {
  const loc = useLocation();
  const app = useApp();
  const [shown, setShown] = useState<Location | null>(() => {
    const k = pageKey(loc.pathname);
    return (!k || isReady(k)) && !needsData(loc.pathname) ? loc : null;
  });
  const [progress, setProgress] = useState<number | null>(null);
  useEffect(() => {
    const k = pageKey(loc.pathname);
    if ((!k || isReady(k)) && !needsData(loc.pathname)) {
      setShown(loc);
      setProgress(null);
      return;
    }
    let live = true;
    setProgress(0.08);
    const imgs = k && !isReady(k) ? preloadPage(k, (d, n) => live && setProgress(Math.max(0.08, d / n))) : Promise.resolve();
    void Promise.all([imgs, dataGate(loc.pathname, !!app.user, app.userLoading)]).then(() => {
      if (!live) return;
      setShown(loc);
      setProgress(null);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc]);
  const shownKey = shown ? pageKey(shown.pathname) : null;
  useEffect(() => (shownKey ? preloadNext(shownKey) : undefined), [shownKey]);
  return { shown, progress };
}

function Shell() {
  useLang(); // 語言一換，整個畫面重畫（舊頁面用 T() 查翻譯，不自己訂閱）
  const { shown, progress } = useLoadedLocation();
  const nav = useNavigate();
  const bar = progress === null ? null : <i className="nd-loadbar" style={{ width: progress * 100 + '%' }} />;
  if (!shown)
    return (
      <div className="nd-boot" aria-busy="true">
        {bar}
      </div>
    );
  const loc = shown;
  const v = viewOf(loc.pathname);
  // 新美術的頁面（封面、書桌、登入、抽屜、收信）自己鋪滿整個畫面，不套頁首與頁尾；舊首頁、舊書桌留在 /classic、/classic/desk
  // 抽屜只有一個（tr3.0）：/tomb（字紙冢）、/coll（收藏）是舊網址，畫的是同一個抽屜
  const p = loc.pathname;
  const nd =
    p === '/' ? (
      <CoverPage />
    ) : p === '/desk' ? (
      <NewDeskPage />
    ) : p === '/login' ? (
      <LoginPage />
    ) : p === '/drawer' || p === '/tomb' || p === '/coll' ? (
      <DrawerRoute />
    ) : p.startsWith('/r/') ? (
      <NewReceivePage path={p} />
    ) : null;
  if (nd)
    return (
      <ErrorBoundary resetKey={loc.pathname}>
        {nd}
        <Modal />
        <FastForward />
        {bar}
      </ErrorBoundary>
    );
  return (
    <>
      <Header />
      <main data-view={v}>
        <Routes location={loc}>
          <Route path="/classic" element={<View id="home" login={false}><HomePage /></View>} />
          <Route path="/classic/desk" element={<View id="desk"><DeskPage /></View>} />
          <Route path="/post" element={<View id="post"><PostPage /></View>} />
          <Route path="/track" element={<View id="track" login={false}><TrackPage /></View>} />
          <Route path="/track/:no" element={<View id="track" login={false}><TrackPage /></View>} />
          <Route path="/inbox" element={<View id="inbox"><InboxPage /></View>} />
          <Route path="/r/:token" element={<View id="inbox" login={false}><ReceivePage /></View>} />
          <Route path="/coll" element={<View id="coll"><CollectionPage /></View>} />
          <Route path="/tomb" element={<View id="tomb"><TombPage /></View>} />
          <Route path="/login" element={<View id="login" login={false}><LoginPage /></View>} />
          <Route path="/account" element={<View id="account"><AccountPage /></View>} />
          <Route path="/privacy" element={<View id="privacy" login={false}><PrivacyPage /></View>} />
          <Route path="/terms" element={<View id="terms" login={false}><TermsPage /></View>} />
          <Route path="/admin" element={<View id="admin"><AdminPage /></View>} />
          <Route path="/mailbox" element={<View id="mailbox" login={false}><MailboxPage /></View>} />
          <Route path="*" element={<View id="404" login={false}><Empty title={T('這裡沒有內容')} /></View>} />
        </Routes>
      </main>
      <footer className="site-foot">
        <a href="/privacy" onClick={(e) => (e.preventDefault(), nav('/privacy'))}>{T('隱私權政策')}</a>
        <span aria-hidden="true">・</span>
        <a href="/terms" onClick={(e) => (e.preventDefault(), nav('/terms'))}>{T('使用條款')}</a>
      </footer>
      <Modal />
      {bar}
    </>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <Shell />
      </AppProvider>
    </BrowserRouter>
  );
}
