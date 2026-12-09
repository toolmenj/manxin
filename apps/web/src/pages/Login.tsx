/**
 * 登入：email magic link（D-008 暫定）。/login?token=… 是登入信裡的連結。
 * 畫面是新美術（newdesk/Page.tsx 的手繪框），跟封面、書桌同一套；文字跟著封面選的語言。
 */
import { useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { api, isApiError } from '../api/client.ts';
import { okMail } from '../lib/util.ts';
import { useLang } from '../newdesk/i18n.ts';
import { NdPage } from '../newdesk/Page.tsx';
import { useApp } from '../state/app.tsx';

/**
 * 登入後要去哪（?next=）：登入信裡的連結不帶這個，所以寄登入信時記在這台瀏覽器，點連結回來再讀。
 * 20 分鐘內有效（登入連結 15 分鐘）；在別台裝置點連結就沒有，照舊去書桌。
 */
const NEXT_KEY = 'mx-login-next';
function rememberNext(next: string | null) {
  try {
    if (next) localStorage.setItem(NEXT_KEY, JSON.stringify({ next, at: Date.now() }));
    else localStorage.removeItem(NEXT_KEY);
  } catch {
    /* 存不了就算了 */
  }
}
function recallNext(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(NEXT_KEY) ?? 'null') as { next?: unknown; at?: unknown } | null;
    localStorage.removeItem(NEXT_KEY);
    return v && typeof v.next === 'string' && typeof v.at === 'number' && Date.now() - v.at < 20 * 60_000 ? v.next : null;
  } catch {
    return null;
  }
}

export function LoginPage() {
  const app = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const token = sp.get('token');
  const nextParam = sp.get('next');
  const { t } = useLang();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const tried = useRef(false);

  // D-030：登入連結只能用一次。郵件安全掃描器會自動打開信裡的連結，
  // 所以不能一打開就登入，要使用者按一下「登入」才換成 session。
  const verify = () => {
    if (!token || tried.current) return;
    tried.current = true;
    setBusy(true);
    api
      .verify(token)
      .then((r) => {
        app.setUser(r.user);
        app.toast(t('loggedIn'));
        const next = nextParam || recallNext() || '/desk';
        nav(next.startsWith('/') && !next.startsWith('//') ? next : '/desk', { replace: true });
      })
      .catch((e) => setErr(isApiError(e, 'INVALID_TOKEN') ? t('badToken') : (e as Error).message))
      .finally(() => setBusy(false));
  };

  const send = async () => {
    const v = email.trim();
    if (!okMail(v)) {
      setErr(t('badEmail'));
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.magicLink(v);
      rememberNext(nextParam);
      setSent(v);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (app.user && !token)
    return (
      <NdPage title={t('loginDone')}>
        <p>
          <b>{app.user.email}</b>
        </p>
        <div className="nd-page-row">
          <button type="button" className="nd-page-btn" onClick={() => nav('/desk')}>
            {t('toDesk')}
          </button>
        </div>
      </NdPage>
    );

  return (
    <NdPage title={t('loginTitle')}>
      {token ? (
        err ? (
          <>
            <p className="nd-page-warn">{err}</p>
            <div className="nd-page-row">
              <button type="button" className="nd-page-btn" onClick={() => (setErr(null), nav('/login' + (nextParam ? '?next=' + encodeURIComponent(nextParam) : '')))}>
                {t('loginAgain')}
              </button>
            </div>
          </>
        ) : (
          <>
            <p>{t('loginPress')}</p>
            <div className="nd-page-row">
              <button type="button" className="nd-page-btn" id="loginConfirm" disabled={busy} onClick={verify}>
                {busy ? t('loginBusy') : t('loginGo')}
              </button>
            </div>
          </>
        )
      ) : sent ? (
        <>
          <p>
            {t('loginSentA')} <b>{sent}</b> {t('loginSentB')}
          </p>
          {app.devOffset !== null && (
            <p className="nd-page-hint">
              {t('devNoMail')}{' '}
              <button type="button" className="nd-page-link" onClick={() => nav('/mailbox?to=' + encodeURIComponent(sent))}>
                {t('openMailbox')}
              </button>
            </p>
          )}
          <div className="nd-page-row">
            <button type="button" className="nd-page-link" onClick={() => setSent(null)}>
              {t('otherEmail')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="nd-page-hint">{t('loginIntro')}</p>
          {app.guest && <p className="nd-page-hint">{t('loginKeep')}</p>}
          <form
            className="nd-page-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <input className="nd-page-input" type="email" autoComplete="email" placeholder="name@example.com" aria-label={t('emailLabel')} value={email} onChange={(e) => setEmail(e.target.value)} />
            <button type="submit" className="nd-page-btn" disabled={busy}>
              {t('sendLink')}
            </button>
          </form>
          {err && <p className="nd-page-warn">{err}</p>}
          <p className="nd-page-hint">
            {t('agreeA')}
            <a href="/terms" onClick={(e) => (e.preventDefault(), nav('/terms'))}>
              {t('terms')}
            </a>
            {t('agreeB')}
            <a href="/privacy" onClick={(e) => (e.preventDefault(), nav('/privacy'))}>
              {t('privacy')}
            </a>
            {t('agreeC')}
          </p>
          {app.devOffset !== null && <p className="nd-page-hint">開發用範例帳號：zhe@example.com（寄件人）、wen@example.org（收件人）。</p>}
        </>
      )}
    </NdPage>
  );
}
