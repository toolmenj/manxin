/**
 * 新美術畫面的共用外框：鋪滿整個視窗、手繪滑鼠與說明氣泡、背景音樂與點擊音效；
 * 以及共用的小零件：可點的圖（Sprite）、氣泡彈窗（Bubble）。
 */
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { A, M, useViewport } from './art.ts';
import { effect, startAudio, stopAudio } from './audio.ts';
import { useLang } from './i18n.ts';
import './newdesk.css';

export function Scene({ className, children }: { className?: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const guide = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const r = root.current,
      c = cursor.current,
      g = guide.current;
    if (!r || !c || !g) return;
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        c.style.display = 'none';
        r.classList.remove('nd-custom');
        return;
      }
      r.classList.add('nd-custom');
      c.style.display = 'block';
      c.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
      last = { x: e.clientX, y: e.clientY };
      say(e.target as HTMLElement | null, e.clientX, e.clientY);
    };
    // 滑鼠指到有功能的東西就說它是做什麼的：有寫說明（data-guide）用說明，沒有就用它的名稱（aria-label）
    let last = { x: -1, y: -1 };
    const say = (el: HTMLElement | null, x: number, y: number) => {
      const target = el?.closest?.<HTMLElement>('[data-guide],button[aria-label],a[aria-label]');
      const text = target ? target.dataset.guide || target.getAttribute('aria-label') || '' : '';
      g.style.display = text ? 'flex' : 'none';
      if (target && text) {
        g.querySelector('span')!.textContent = text;
        // 氣泡外框是絕對定位、寬度會被游標那 24px 夾住，offsetWidth 偏小；用內容真正撐出的寬度（scrollWidth）才不會在右邊被切掉
        const w = g.scrollWidth;
        g.style.left = x + w > window.innerWidth - 8 ? -w + 20 + 'px' : '-5px';
        g.style.bottom = y < 80 ? '-45px' : '63px';
      }
    };
    const leave = () => (c.style.display = 'none');
    const down = () => void startAudio();
    const click = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('button')) effect();
      // 點下去之後那個東西可能不見了（選好信封、關掉氣泡）：照現在滑鼠底下的東西重新說，不要把舊的留在那裡
      setTimeout(() => last.x >= 0 && say(document.elementFromPoint(last.x, last.y) as HTMLElement | null, last.x, last.y), 80);
    };
    r.addEventListener('pointermove', move);
    document.addEventListener('pointerleave', leave);
    r.addEventListener('pointerdown', down, { capture: true });
    r.addEventListener('click', click);
    return () => {
      r.removeEventListener('pointermove', move);
      document.removeEventListener('pointerleave', leave);
      r.removeEventListener('pointerdown', down, { capture: true });
      r.removeEventListener('click', click);
      stopAudio();
    };
  }, []);

  return (
    <div className={'nd' + (className ? ' ' + className : '')} ref={root}>
      {children}
      <div className="nd-cursor" ref={cursor} aria-hidden="true">
        <img src={A('鼠标')} alt="" />
        <div className="nd-guide" ref={guide}>
          <img src={A('鼠标气泡-始')} alt="" />
          <span></span>
          <img src={A('鼠标气泡-终')} alt="" />
        </div>
      </div>
    </div>
  );
}

/** 一張可以點的圖；有「-蓝」版本的話，滑過去或選中時換成藍色那張 */
export function Sprite({
  name,
  label,
  onClick,
  className,
  guide,
  selected,
  style,
  children,
}: {
  name: string;
  label: string;
  onClick?: (el: HTMLButtonElement) => void;
  className?: string;
  /** 滑鼠停在上面時，手繪滑鼠旁邊顯示的說明 */
  guide?: string;
  selected?: boolean;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={'nd-object' + (className ? ' ' + className : '') + (selected ? ' nd-selected' : '')}
      aria-label={label}
      data-guide={guide}
      style={style}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(e.currentTarget);
      }}
    >
      <img className="nd-base" src={A(name)} alt="" draggable={false} />
      {M[name + '-蓝'] && <img className="nd-blue" src={A(name + '-蓝')} alt="" draggable={false} />}
      {children}
    </button>
  );
}

/**
 * 氣泡彈窗：貼著 anchor（沒有就放在畫面中央）。點外面、按 Esc、按叉叉都會關。
 */
export function Bubble({
  anchor,
  title,
  onClose,
  className,
  fixed,
  scale,
  children,
}: {
  anchor: HTMLElement | null;
  title: string;
  onClose: () => void;
  className?: string;
  /** 不貼著 anchor，直接指定位置（「更多」的氣泡畫在圖上固定的地方） */
  fixed?: CSSProperties;
  /** 跟著整個畫面的縮放一起縮放（書桌上的氣泡用：不然在小螢幕或高解析度螢幕上會比圖上其他東西大一截） */
  scale?: number;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const vp = useViewport();
  const { t } = useLang();

  useLayoutEffect(() => {
    const p = ref.current;
    if (!p || fixed) return;
    const place = () => {
      const iw = window.innerWidth,
        ih = window.innerHeight;
      const r = anchor?.isConnected ? anchor.getBoundingClientRect() : { left: iw / 2, right: iw / 2, top: ih / 2, bottom: ih / 2 };
      // 用畫面上實際的大小（有縮放時 offsetWidth 還是縮放前的）
      const { width: w, height: h } = p.getBoundingClientRect();
      const x = Math.min(iw - w - 14, Math.max(14, (r.left + r.right - w) / 2));
      let y = r.top - h - 15;
      if (y < 14) y = r.bottom + 12;
      if (y + h > ih - 14) y = Math.max(14, ih - h - 14);
      p.style.left = x + 'px';
      p.style.top = y + 'px';
    };
    place();
    // 內容晚一點才長出來（讀清單、圖片載完）時再擺一次
    const ro = new ResizeObserver(place);
    ro.observe(p);
    return () => ro.disconnect();
  }, [anchor, vp.w, vp.h, fixed, scale]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const tg = e.target as Node;
      if (!ref.current?.contains(tg) && !anchor?.contains(tg)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        anchor?.focus?.();
      }
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [anchor, onClose]);

  return (
    <section className={'nd-bubble' + (className ? ' ' + className : '')} role="dialog" aria-label={title} ref={ref} style={fixed ? { ...fixed, ['--bs' as string]: scale ?? 1 } : scale ? { transform: `scale(${scale})`, transformOrigin: 'top left', ['--bs' as string]: scale } : undefined}>
      <Sprite name="叉" label={t('close')} onClick={onClose} className="nd-bubble-close" />
      <div className="nd-bubble-content">{children}</div>
    </section>
  );
}
