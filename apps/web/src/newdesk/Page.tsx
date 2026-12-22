/**
 * 新美術的一般頁面外框：白底、手繪鉛筆框（組員畫的「窗口」）、左上角回封面。
 * 組員還沒畫的頁面（登入、郵局、追蹤…）先用這個外框加文字排版，風格跟封面、書桌一致；之後有畫再換。
 */
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { A } from './art.ts';
import { useLang } from './i18n.ts';
import { Scene, Sprite } from './Scene.tsx';
import './page.css';

export function NdPage({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  const nav = useNavigate();
  const { t } = useLang();
  return (
    <Scene className="nd-page">
      <Sprite name="2+-回到封面" label={t('back')} onClick={() => nav('/')} className="nd-page-home" />
      <div className="nd-page-scroll">
        <div className={'nd-panel' + (wide ? ' nd-panel-wide' : '')}>
          <h1 className="nd-page-title">
            {title}
          </h1>
          {children}
        </div>
      </div>
    </Scene>
  );
}
