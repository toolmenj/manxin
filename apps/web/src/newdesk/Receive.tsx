/**
 * 收信（/r/:token）：用信裡的開信連結進來，整個畫面是一張桌面（跟封面、書桌同一套：白底、紙紋、手繪的按鈕與窗口）。
 * 底下是組員畫的抽屜（抽屜-最下、抽屜-最上），信封躺在抽屜裡；
 * 收下 → 信封落在桌上（郵票、郵戳、火漆都是組員畫的圖）→ 翻面、打開 → 正中間攤開一張大信紙（疊組員畫的折痕）→ 收進抽屜。
 * 想收藏郵票或火漆，就按住它慢慢撬下來。邏輯與 API 全在 pages/Receive.tsx 的 ReceiveView，這裡只管外框。
 * 位置全照 assets.json 的原始座標（2717 × 1698），沒有自己量的尺寸；詳見 receive.css。
 */
import { useNavigate } from 'react-router';
import { ReceiveView } from '../pages/Receive.tsx';
import { A, M, SCENE_H, SCENE_W } from './art.ts';
import { useLang } from './i18n.ts';
import { Scene, Sprite } from './Scene.tsx';
import './receive.css';

/** 原始座標 → 百分比（放在跟畫面等比的底板裡） */
const pct = (name: string): React.CSSProperties => {
  const m = M[name]!;
  return { left: `${(m.x / SCENE_W) * 100}%`, top: `${(m.y / SCENE_H) * 100}%`, width: `${(m.w / SCENE_W) * 100}%`, height: `${(m.h / SCENE_H) * 100}%` };
};

/** path：正在顯示的那一頁的網址。換頁時要先載圖、還停在這一頁，網址列卻已經是下一頁的，所以不能自己讀 useLocation */
export function NewReceivePage({ path }: { path: string }) {
  const nav = useNavigate();
  const { t } = useLang();
  const token = decodeURIComponent(path.replace(/^\/r\//, '').replace(/\/+$/, ''));
  return (
    <Scene className="nd-page nd-receive">
      <img className="nd-page-texture" src={A('纸纹通用正片叠底')} alt="" draggable={false} />
      <Sprite name="2+-回到封面" label={t('back')} onClick={() => nav('/')} className="nd-page-home" />
      {/* 跟畫面等比的底板：抽屜在最底，信紙、信封、郵票、火漆全照原始座標疊在上面（見 receive.css） */}
      <div className="nd-rv">
        <img className="nd-asset nd-rv-art" src={A('抽屉-最下')} alt="" draggable={false} style={pct('抽屉-最下')} />
        <img className="nd-asset nd-rv-art" src={A('抽屉-最上')} alt="" draggable={false} style={pct('抽屉-最上')} />
        <ReceiveView token={token} key={token} scene />
      </div>
    </Scene>
  );
}
