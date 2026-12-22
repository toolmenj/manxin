/**
 * 追蹤頁上面的地圖：一條路線從交寄的地方畫到收件的地方，走過的是實線、還沒走的是虛線，
 * 目前在哪一站就在那裡標出狀態（運送中／已送達・未簽收／已簽收／已退回）。
 *
 * 地圖是自己畫的臺灣輪廓（簡化的海岸線，不精確，只是讓人看得出南北），不載外部圖資。
 * 站名（後端給的字串）裡找得到縣市或郵件處理中心就放到那個位置；
 * 找不到（地址沒寫縣市、寄到國外）就不畫島，只畫一條示意的路線。
 */
import type { ShipState } from '@manxin/shared';
import { TE } from '../newdesk/i18n.ts';

/** 經度、緯度 */
type LL = [number, number];

const COAST: LL[] = [
  [121.54, 25.3], [121.75, 25.15], [122.0, 25.01], [121.83, 24.86], [121.87, 24.59], [121.75, 24.31], [121.63, 23.98],
  [121.52, 23.6], [121.38, 23.1], [121.17, 22.75], [120.9, 22.35], [120.85, 21.9], [120.74, 21.92], [120.71, 22.07],
  [120.59, 22.36], [120.45, 22.46], [120.27, 22.62], [120.15, 23.0], [120.05, 23.13], [120.13, 23.38], [120.18, 23.78],
  [120.4, 24.05], [120.52, 24.27], [120.67, 24.49], [120.92, 24.85], [121.05, 25.04], [121.41, 25.18],
];

/** 郵件處理中心：跟所在縣市錯開一點，同一個縣市內寄送時路線才不會縮成一個點 */
const CENTERS: [string, LL][] = [
  ['臺北郵件處理中心', [121.36, 25.06]],
  ['臺中郵件處理中心', [120.6, 24.25]],
  ['高雄郵件處理中心', [120.36, 22.76]],
  ['花蓮郵件轉運站', [121.55, 23.9]],
  ['離島航運轉運站', [119.62, 23.57]],
  ['國際郵件處理中心', [121.23, 25.08]],
];
const CITY: [string[], LL][] = [
  [['臺北', '台北'], [121.56, 25.04]],
  [['新北'], [121.46, 24.98]],
  [['基隆'], [121.74, 25.13]],
  [['桃園'], [121.3, 24.96]],
  [['新竹'], [120.99, 24.79]],
  [['宜蘭'], [121.75, 24.72]],
  [['苗栗'], [120.82, 24.56]],
  [['臺中', '台中'], [120.68, 24.15]],
  [['彰化'], [120.54, 24.06]],
  [['南投'], [120.69, 23.91]],
  [['雲林'], [120.44, 23.71]],
  [['嘉義'], [120.45, 23.48]],
  [['臺南', '台南'], [120.21, 23.0]],
  [['高雄'], [120.31, 22.63]],
  [['屏東'], [120.49, 22.67]],
  [['花蓮'], [121.6, 23.98]],
  [['臺東', '台東'], [121.14, 22.76]],
  [['澎湖'], [119.57, 23.57]],
  [['金門'], [119.38, 24.44]], // 實際更西邊，放在地圖左緣
  [['連江', '馬祖'], [119.95, 25.36]], // 實際更北邊，放在地圖上緣
];

/** 站名在地圖上的位置；找不到回傳 null。先比對郵件處理中心（它的名字裡也有縣市名），再比對縣市 */
export function stopLL(stop: string): LL | null {
  for (const [name, ll] of CENTERS) if (stop.includes(name)) return ll;
  for (const [names, ll] of CITY) if (names.some((n) => stop.includes(n))) return ll;
  return null;
}

// 畫布不要太寬：手機上整張圖會縮小，太寬的話島和標籤的字都會變得很小
const W = 560,
  H = 430,
  K = 108; // 緯度 1 度 = 108 px
const LON0 = 120.92,
  LAT0 = 23.6,
  COS = Math.cos((23.6 * Math.PI) / 180);
const xy = ([lon, lat]: LL): [number, number] => [W / 2 + (lon - LON0) * COS * K, H / 2 - (lat - LAT0) * K];

/** 過每一點的平滑曲線（Catmull-Rom 轉成貝茲） */
function smooth(pts: [number, number][], closed = false): string {
  const n = pts.length;
  if (n < 2) return '';
  const at = (i: number) => (closed ? pts[(i + n) % n]! : pts[Math.max(0, Math.min(n - 1, i))]!);
  let d = `M${pts[0]![0].toFixed(1)},${pts[0]![1].toFixed(1)}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${c1[0]!.toFixed(1)},${c1[1]!.toFixed(1)} ${c2[0]!.toFixed(1)},${c2[1]!.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d + (closed ? 'Z' : '');
}

/** 縣市名（站名的前半段），標在起點與終點旁邊 */
const shortName = (stop: string) => stop.split(/\s+/)[0]!.replace(/郵局$/, '');

function Bubble({ x, y, text, kind, below }: { x: number; y: number; text: string; kind: 'from' | 'now'; below?: boolean }) {
  const w = Math.max(64, [...text].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 16 : 9), 0) + (kind === 'now' ? 44 : 46));
  const h = 32;
  const bx = Math.max(6, Math.min(W - w - 6, x - w / 2));
  const by = below ? y + 12 : y - h - 12;
  const tip = below ? `M${x - 6},${by + 1} L${x},${by - 7} L${x + 6},${by + 1}` : `M${x - 6},${by + h - 1} L${x},${by + h + 7} L${x + 6},${by + h - 1}`;
  return (
    <g className={'tm-bubble tm-' + kind}>
      <rect x={bx} y={by} width={w} height={h} rx={10} />
      <path d={tip} />
      {kind === 'now' ? (
        <>
          <circle cx={bx + 19} cy={by + h / 2} r={9} className="tm-badge" />
          <path d={`M${bx + 14.5},${by + h / 2} l3.2,3.4 l6,-6.6`} className="tm-check" />
        </>
      ) : (
        <>
          <circle cx={bx + 19} cy={by + h / 2} r={10} className="tm-badge-soft" />
          <text x={bx + 19} y={by + h / 2 + 4.5} textAnchor="middle" className="tm-fa">
            發
          </text>
        </>
      )}
      <text x={bx + 36} y={by + h / 2 + 5.5} className="tm-text">
        {text}
      </text>
    </g>
  );
}

export function TrackMap({ stops, reached, state, label }: { stops: string[]; reached: number; state: ShipState; label: string }) {
  // 還沒有路線資料（剛寄出、資料還沒回來）就先不畫
  if (!stops.length) return null;
  const lls = stops.map(stopLL);
  const known = lls.filter((p): p is LL => !!p);
  const onMap = known.length >= 2 && new Set(known.map((p) => p.join())).size >= 2;
  // 找不到位置的站：有地圖時略過；整條都找不到就畫示意路線（右上到左下的一道彎）
  const pts: [number, number][] = onMap
    ? known.map(xy)
    : stops.map((_s, i) => {
        const t = stops.length > 1 ? i / (stops.length - 1) : 0;
        return [W / 2 + 70 * Math.sin(t * Math.PI * 1.5) - 30, 340 - t * 250];
      });
  // 每一站對應到 pts 的第幾個點（略過的站算在前一個點上）
  let k = -1;
  const idx = lls.map((p) => (onMap ? (p ? ++k : Math.max(0, k)) : ++k));
  const last = stops.length - 1;
  const arrived = state === 'waiting' || state === 'signed';
  const here = state === 'returned' ? 0 : arrived ? last : Math.max(0, Math.min(reached, last));
  const cur = idx[here] ?? 0;
  const done = state === 'returned' ? pts : pts.slice(0, cur + 1);
  const from = pts[0]!,
    now = pts[cur]!;
  // 起點跟目前位置很近的時候，兩個標籤會疊在一起：只留目前狀態那一個（起點在圖下面那一排站名裡看得到）
  const close = Math.abs(from[0] - now[0]) < 90 && Math.abs(from[1] - now[1]) < 60;
  const fromBelow = from[1] < 70;

  return (
    <figure className="trackmap" data-state={state} data-onmap={onMap ? '1' : '0'} aria-label={`${label}：${stops.join(' → ')}`}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-hidden="true">
        <defs>
          {/* 鉛筆線的手抖 */}
          <filter id="tm-wobble" x="-5%" y="-5%" width="110%" height="110%">
            <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="5" />
          </filter>
        </defs>
        {onMap && (
          <g filter="url(#tm-wobble)">
            <path className="tm-land" d={smooth(COAST.map(xy), true)} />
            {/* 澎湖 */}
            <path className="tm-land" d={smooth([[119.52, 23.66], [119.66, 23.62], [119.64, 23.5], [119.5, 23.52]].map((p) => xy(p as LL)), true)} />
          </g>
        )}
        <path className="tm-route tm-todo" d={smooth(pts)} />
        {done.length > 1 && <path className="tm-route tm-done" d={smooth(done)} />}
        {pts.map((p, i) => (
          <circle key={i} className={'tm-stop' + (i <= cur || state === 'returned' ? ' tm-passed' : '')} cx={p[0]} cy={p[1]} r={i === 0 || i === pts.length - 1 ? 5 : 3.5} />
        ))}
        <circle className="tm-here" cx={now[0]} cy={now[1]} r={7} />
        {!(state === 'returned') && cur !== 0 && !close && <Bubble x={from[0]} y={from[1]} text={shortName(stops[0] ?? '')} kind="from" below={fromBelow} />}
        <Bubble x={now[0]} y={now[1]} text={label} kind="now" below={now[1] < 60} />
      </svg>
      <figcaption className="tm-stops">
        {stops.map((s, i) => (
          <span key={i} className={i <= reached || arrived ? 'tm-passed' : ''}>
            {TE(s)}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
