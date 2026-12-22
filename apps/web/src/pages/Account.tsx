/**
 * 帳號設定：偏好跟著帳號走（D-034）、封鎖名單、登出所有裝置、刪除帳號。
 * 刪除帳號（使用者決定）：寄出的信留給收件人，其他都刪掉。
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/client.ts';
import { forgetTokens } from '../lib/prefs.ts';
import { fmt } from '../lib/time.ts';
import { useApp } from '../state/app.tsx';
import { T, TT } from '../newdesk/i18n.ts';

export function AccountPage() {
  const app = useApp();
  const nav = useNavigate();
  const [blocks, setBlocks] = useState<{ id: string; senderName: string; createdAt: number }[] | null>(null);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api
      .blocks()
      .then((r) => setBlocks(r.blocks))
      .catch(() => setBlocks([]));
  }, []);
  useEffect(load, [load]);

  if (!app.user) return null;
  const email = app.user.email;

  const unblock = async (id: string) => {
    try {
      await api.unblock(id);
      app.toast(T('解除封鎖了。之後這個人寄來的信會照常送到。'));
      load();
    } catch (e) {
      app.toast((e as Error).message);
    }
  };

  const logoutAll = async () => {
    setBusy(true);
    try {
      await api.logoutAll();
      forgetTokens();
      app.setUser(null);
      app.toast(T('所有裝置都登出了。'));
      nav('/');
    } catch (e) {
      app.toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (confirm.trim().toLowerCase() !== email.toLowerCase()) {
      app.toast(T('要輸入自己的信箱才能確認。'));
      return;
    }
    setBusy(true);
    try {
      await api.closeAccount(confirm.trim());
      forgetTokens();
      try {
        localStorage.clear();
      } catch {
        /* 略過 */
      }
      app.setUser(null);
      app.toast(T('帳號刪除了。寄出去的信還在收件人那裡。'));
      nav('/');
    } catch (e) {
      app.toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="account">
      <div className="tomb-head">
        <h2 className="h2">{T('帳號設定')}</h2>
        <p className="hint">{TT('登入中：{x}', { x: email })}</p>
      </div>

      <div className="section panel" style={{ padding: 16 }}>
        <span className="label">{T('偏好')}</span>
        <p>{T('書桌、打字機和筆的設定跟著帳號，換裝置登入也一樣。')}</p>
      </div>

      <div className="section panel" style={{ padding: 16 }}>
        <span className="label">{T('封鎖名單')}</span>
        <p className="hint">{T('封鎖的人寄的信不會送來，對方不會知道。')}</p>
        {!blocks ? (
          <p className="hint">{T('讀取中…')}</p>
        ) : !blocks.length ? (
          <p className="hint">{T('沒有封鎖任何人。')}</p>
        ) : (
          <ul className="plain-list">
            {blocks.map((b) => (
              <li key={b.id}>
                <span>
                  {TT('{x}（{y} 封鎖）', { x: b.senderName, y: fmt(b.createdAt, { time: false }) })}
                </span>
                <button type="button" className="btn small ghost" onClick={() => void unblock(b.id)}>
                  {T('解除封鎖')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="section panel" style={{ padding: 16 }}>
        <span className="label">{T('登出所有裝置')}</span>
        <p className="hint">{T('在別人的電腦登入過，或手機掉了，可以一次登出所有裝置。')}</p>
        <button type="button" className="btn" disabled={busy} onClick={() => void logoutAll()}>
          {T('登出所有裝置')}
        </button>
      </div>

      <div className="section panel danger-zone" style={{ padding: 16 }}>
        <span className="label">{T('刪除帳號')}</span>
        <p>
          {T('會一併刪除：還沒寄的信、字紙冢、上傳的檔案、收藏、封鎖名單和偏好。')}
        </p>
        <p>
          <b>{T('已經寄出的信不會收回。')}</b>
          {T('它們已經屬於收件人，就像寄出的實體信。信上的寄件人名稱會留著，你的信箱會移除，之後不會收到提醒或退信通知。')}
        </p>
        <p className="hint">{T('刪除後不能復原。同一個信箱之後可以重新登入，但會是新帳號。')}</p>
        <label className="field">
          <span>{T('輸入你的信箱確認：')}</span>
          <input type="email" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={email} autoComplete="off" />
        </label>
        <button type="button" className="btn danger" id="deleteAccount" disabled={busy || confirm.trim().toLowerCase() !== email.toLowerCase()} onClick={() => void remove()}>
          {T('刪除帳號')}
        </button>
      </div>
    </div>
  );
}
