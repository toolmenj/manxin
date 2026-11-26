/**
 * 新封面（組員手繪）：寫信、抽屜、語言、設定。
 * 「寫信」沒登入時先帶去信箱登入；「抽屜」是先放著不寄的信（後端的 shelved）。
 * 其他頁面（收信、追蹤、郵局…）新美術還沒畫，先用右上角的文字入口連到原本的頁面。
 */
import type { LetterDTO } from '@manxin/shared';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/client.ts';
import { SheetThumb } from '../components/common.tsx';
import { ownSheet } from '../lib/letters.ts';
import { fmt } from '../lib/time.ts';
import { useApp } from '../state/app.tsx';
import { A, boxStyle, SCENE_H, SCENE_W, useViewport } from './art.ts';
import { getVolumes, setVolumes, type Volumes } from './audio.ts';
import { LANGS, setLang, useLang } from './i18n.ts';
import { Bubble, Scene } from './Scene.tsx';

type PopupKind = 'language' | 'settings' | 'drawer';

/** 封面圖上四個字的位置（原始座標）：寫信、抽屜、語言、設定 */
const HITS: [PopupKind | 'write', number, number, number, number][] = [
  ['write', 1780, 1130, 620, 210],
  ['drawer', 1770, 1360, 630, 210],
  ['language', 480, 1440, 280, 110],
  ['settings', 480, 1550, 280, 120],
];

export function CoverPage() {
  const app = useApp();
  const nav = useNavigate();
  const { lang, t } = useLang();
  const vp = useViewport();
  const [popup, setPopup] = useState<{ kind: PopupKind; anchor: HTMLElement } | null>(null);
  const close = useCallback(() => setPopup(null), []);

  // 直的畫面只看得到封面右半（標題與兩個主要入口），照組員原本的算法
  const portrait = vp.w / vp.h < 1.1;
  const s = portrait ? Math.min(vp.h / SCENE_H, vp.w / 1300) : Math.min(vp.w / SCENE_W, vp.h / SCENE_H);
  const left = portrait ? (vp.w - 1300 * s) / 2 - 1230 * s : (vp.w - SCENE_W * s) / 2;
  const top = (vp.h - SCENE_H * s) / 2;

  // 不用先登入（D-056）：沒登入的人進書桌會拿到暫時帳號，寫完要去郵局時才登入
  const write = () => nav('/desk');
  const act = (k: PopupKind | 'write', el: HTMLElement) => (k === 'write' ? write() : setPopup({ kind: k, anchor: el }));
  // 封面圖上的字有繁中、簡中、英文三個版本（繁中那張是整個畫面的大小）；日文用文字蓋在上面
  const labelled = lang === 'ja';
  const cover = lang === 'en' ? '封面-英' : lang === 'zh-TW' ? '封面-繁' : '封面-简';
  const n = app.counts;

  return (
    <Scene className="nd-cover">
      <div className="nd-cover-stage" style={{ transform: `scale(${s})`, left, top }}>
        <img className="nd-asset" src={A(cover)} alt="" draggable={false} style={boxStyle(cover)} />
        <img className="nd-asset nd-cover-accessory" src={A('封面配件')} alt="" draggable={false} style={boxStyle('封面配件', 2)} />
        {HITS.map(([k, x, y, w, h]) => (
          <button
            key={k}
            type="button"
            className={'nd-hit' + (k === 'language' || k === 'settings' ? ' nd-cover-aux' : '') + (labelled ? ' nd-cover-label' : '')}
            aria-label={t(k)}
            data-act={k}
            style={{ left: x, top: y, width: w, height: h }}
            onClick={(e) => act(k, e.currentTarget)}
          >
            {labelled ? t(k) : null}
          </button>
        ))}
      </div>

      <nav className="nd-cover-compact">
        {(
          [
            ['封面语言符号', 'language'],
            ['封面设置符号', 'settings'],
          ] as const
        ).map(([img, k]) => (
          <button key={k} type="button" onClick={(e) => act(k, e.currentTarget)}>
            <img src={A(img)} alt="" />
            <span>{t(k)}</span>
          </button>
        ))}
      </nav>

      <nav className="nd-sitenav" aria-label={t('more')}>
        {(
          [
            ['inbox', '/inbox', n.inbox],
            ['track', '/track', n.track],
            ['postOffice', '/post', 0],
            ['collection', '/coll', 0],
            ['grave', '/tomb', 0],
          ] as const
        ).map(([k, path, num]) => (
          <button key={k} type="button" data-nav={k} onClick={() => nav(path)}>
            {t(k)}
            {num ? <span className="nd-n">{num}</span> : null}
          </button>
        ))}
        {app.admin && (
          <button type="button" data-nav="admin" onClick={() => nav('/admin')}>
            {t('admin')}
          </button>
        )}
        {app.user ? (
          <button type="button" data-nav="account" title={app.user.email} onClick={() => nav('/account')}>
            {t('account')}
          </button>
        ) : (
          !app.userLoading && (
            <button type="button" data-nav="login" onClick={() => nav('/login?next=' + encodeURIComponent('/'))}>
              {t('login')}
            </button>
          )
        )}
      </nav>

      {popup?.kind === 'language' && (
        <Bubble anchor={popup.anchor} title={t('language')} onClose={close}>
          {LANGS.map(([v, label]) => (
            <button key={v} type="button" className="nd-language-choice" aria-pressed={lang === v} onClick={() => setLang(v)}>
              {label}
            </button>
          ))}
        </Bubble>
      )}
      {popup?.kind === 'settings' && (
        <Bubble anchor={popup.anchor} title={t('settings')} onClose={close}>
          <VolumeRows />
        </Bubble>
      )}
      {popup?.kind === 'drawer' && (
        <Bubble anchor={popup.anchor} title={t('drawer')} onClose={close}>
          <Drawer />
        </Bubble>
      )}
    </Scene>
  );
}

/** 音樂與音效的音量（封面與書桌的「設定」共用） */
export function VolumeRows() {
  const { t } = useLang();
  const [v, setV] = useState<Volumes>(getVolumes);
  const change = (k: keyof Volumes, x: number) => {
    const nv = { ...v, [k]: x };
    setV(nv);
    setVolumes(nv);
  };
  return (
    <>
      {(
        [
          ['music', 'musicVolume'],
          ['sound', 'soundVolume'],
        ] as const
      ).map(([k, f]) => (
        <label key={k} className="nd-volume-row">
          <span>{t(k)}</span>
          <input type="range" min={0} max={1} step={0.01} value={v[f]} aria-label={t(k)} onChange={(e) => change(f, +e.target.value)} />
        </label>
      ))}
    </>
  );
}

/** 抽屜：先放著不寄的信。這裡只能看；拿出來、處理都在字紙冢頁 */
function Drawer() {
  const app = useApp();
  const nav = useNavigate();
  const { lang, t } = useLang();
  const [list, setList] = useState<LetterDTO[] | null | 'error'>(null);
  const [open, setOpen] = useState<string | null>(null);
  const uid = app.user?.id ?? null;

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    api
      .listLetters('shelved')
      .then((r) => alive && setList(r.letters))
      .catch(() => alive && setList('error'));
    return () => {
      alive = false;
    };
  }, [uid]);

  if (!uid)
    return (
      <div className="nd-drawer">
        <p>{t('loginFirst')}</p>
        <button type="button" className="nd-text-choice nd-link" onClick={() => nav('/login?next=' + encodeURIComponent('/'))}>
          {t('login')}
        </button>
      </div>
    );
  if (list === null) return <p>{t('loading')}</p>;
  if (list === 'error') return <p>{t('loadError')}</p>;
  // 日期照專案規則用民國紀年；英文、日文介面用當地的寫法
  const day = (ts: number) => (lang === 'en' || lang === 'ja' ? new Date(ts).toLocaleDateString(lang, { timeZone: 'Asia/Taipei' }) : fmt(ts, { time: false, wk: false }));
  return (
    <div className="nd-drawer">
      {!list.length && <p>{t('empty')}</p>}
      {list.map((u) => (
        <div key={u.id}>
          <button type="button" className="nd-text-choice" aria-expanded={open === u.id} data-letter={u.id} onClick={() => setOpen(open === u.id ? null : u.id)}>
            {day(u.shelvedAt ?? u.createdAt)}　{t('to')} {u.env.toName || t('someone')}
          </button>
          {open === u.id && (
            <div className="nd-drawer-view">
              <SheetThumb sheet={ownSheet(u)} width={240} env={u.env} />
            </div>
          )}
        </div>
      ))}
      <p className="nd-note">{t('drawerNote')}</p>
      <button type="button" className="nd-text-choice nd-link" onClick={() => nav('/tomb')}>
        {t('grave')}
      </button>
    </div>
  );
}
