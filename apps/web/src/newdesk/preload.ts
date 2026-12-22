/**
 * 換頁前先把「那一頁用到的全部圖」載好、解碼好，再進去：不會進了頁面才看到圖一張一張慢慢長出來，
 * 點開氣泡、換工具、切換語言時也不用再等。進下一頁就載下一頁的，載好才切過去。
 *
 * 清單是照各頁的程式碼與樣式表列的：新增或改名圖檔時，在下面對應的頁面加一行。
 * 圖檔網址一律走 art.ts 的 A()，跟頁面裡用的是同一個網址，瀏覽器才會當成已經有了。
 */
import { A, M } from './art.ts';
import { getLang, type Lang } from './i18n.ts';

export type PageKey = 'cover' | 'desk' | 'drawer' | 'receive' | 'login' | 'post';

/** 每一頁都有的：滑鼠旁的小氣泡、叉叉、提示條與氣泡的框、回到封面 */
const COMMON = ['鼠标', '鼠标气泡-始', '鼠标气泡-终', '鼠标气泡-中', '叉', '窗口', '窗口垫底', '大气泡中间', '大气泡四角'];
/** 設定氣泡（音量）、語言氣泡 */
const BUBBLES = ['语言-单行', '滑条-单行', '滑块'];
/** 這一頁的紙紋與框 */
const PAGE = ['纸纹通用正片叠底', '窗口-折痕正片叠底'];

export const coverArt = (l: Lang): string => (l === 'en' ? '封面-英' : l === 'ja' ? '封面-日' : l === 'zh-TW' ? '封面-繁' : '封面-简');
const ALL_COVERS = ['封面-繁', '封面-简', '封面-英', '封面-日'];

const LISTS: Record<PageKey, () => string[]> = {
  cover: () => [coverArt(getLang()), '封面配件', '封面设置符号', '封面语言符号', ...BUBBLES, ...COMMON],
  desk: () => [
    ...COMMON,
    ...BUBBLES,
    '2+-回到封面',
    '2+-设置',
    '2+-语言',
    '信纸',
    '信纸-全屏',
    '信纸垫底-标准',
    '信纸垫底2',
    '参考',
    '参考-最小化',
    '参考-叉',
    '切换键盘',
    '切换键盘垫底',
    '切换手写-蓝',
    '键盘',
    '键盘-可编辑',
    '键盘-落子无悔',
    '键盘未选择',
    '划线',
    '字体',
    '字色',
    '颜色',
    '加纸',
    '手写-可编辑',
    '手写-落子无悔',
    '橡皮',
    '笔盖',
    '钩',
    '明信片-中',
    '明信片-全屏',
    '明信片-蓝',
    '明信片-预设',
    '明信片always',
    '明信片垫底',
    '明信片重叠',
    '更多',
    '更多-全屏',
    '更多-切换信纸_明信片',
    '更多-自定义信纸_明信片',
    '附件',
    '拍纸',
    '拍纸-正',
    '横纸-正',
    '格纸-正',
    '竖纸-正',
    '退出全屏',
  ],
  drawer: () => ['2+-回到封面', '抽屉-信封例1', '抽屉-信封例2', '抽屉-最上', '抽屉-最下', '横纸-正', ...PAGE, ...COMMON, ...BUBBLES],
  receive: () => ['2+-回到封面', '抽屉-最上', '抽屉-最下', '横纸-正', '格纸-正', '竖纸-正', '信封-牛', '信封-透', '收信折痕正片叠底', ...PAGE, ...COMMON],
  login: () => ['2+-回到封面', ...PAGE, ...COMMON, ...BUBBLES],
  post: () => [
    '2+-回到封面',
    '桌面-收纳',
    '信封-牛',
    '信封-透',
    '信纸-全屏',
    '钩',
    '切换键盘',
    '切换键盘垫底',
    '切换手写',
    '切换手写-蓝',
    '印章-使用',
    '印章-收纳',
    '邮筒',
    '邮戳',
    '邮票遮罩',
    '邮票2',
    '邮票5',
    '邮票6',
    '邮票7',
    '邮票10',
    '火漆0',
    '火漆1',
    '读信折痕正片叠底',
    '横纸-正',
    '格纸-正',
    '竖纸-正',
    ...PAGE,
    ...COMMON,
  ],
};

/** 載完這一頁之後，順便先載「接下來最可能去的」頁面（一頁一頁依序，不跟目前這頁搶頻寬） */
const NEXT: Partial<Record<PageKey, PageKey[]>> = {
  cover: ['desk', 'drawer', 'login'],
  desk: ['post', 'drawer'],
  drawer: ['desk'],
  login: ['desk'],
  post: ['desk'],
};

/** 網址 → 頁面；不在清單裡的（舊頁面）回 null，不擋 */
export function pageKey(pathname: string): PageKey | null {
  if (pathname === '/') return 'cover';
  if (pathname === '/desk') return 'desk';
  if (pathname === '/drawer' || pathname === '/tomb' || pathname === '/coll') return 'drawer';
  if (pathname.startsWith('/r/')) return 'receive';
  if (pathname === '/login') return 'login';
  if (pathname === '/post') return 'post';
  return null;
}

/** 載到的圖都留著，不讓瀏覽器很快就丟掉解好的圖 */
const kept = new Map<string, HTMLImageElement>();
const loading = new Map<string, Promise<void>>();

function loadOne(url: string): Promise<void> {
  const hit = loading.get(url);
  if (hit) return hit;
  // 沒有 decode() 的環境（測試用的 jsdom）不預載，直接放行
  if (typeof Image === 'undefined' || !('decode' in Image.prototype)) return Promise.resolve();
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  const p = img.decode().then(
    () => void kept.set(url, img),
    // 找不到或解不開的圖不擋整頁（頁面自己照常顯示壞掉的那張）
    () => undefined,
  );
  loading.set(url, p);
  return p;
}

/** 一次最多同時載幾張：太多會互相搶，最先要看到的反而最晚到 */
const PARALLEL = 6;

async function loadAll(urls: string[], onDone?: (done: number, total: number) => void): Promise<void> {
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < urls.length) {
      const u = urls[next++]!;
      await loadOne(u);
      onDone?.(++done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, urls.length) }, worker));
}

const urlsOf = (key: PageKey): string[] => {
  const names = [...new Set(LISTS[key]())];
  // 有「-蓝」的（滑過去、選到時換上的圖）一起載
  return names.flatMap((n) => (M[n + '-蓝'] ? [n, n + '-蓝'] : [n])).map((n) => A(n));
};

const ready = new Set<string>();
const pending = new Map<string, Promise<void>>();

export const isReady = (key: PageKey): boolean => ready.has(key + ':' + (key === 'cover' ? getLang() : ''));

/** 載好這一頁的全部圖。最多等 30 秒，之後不管載好沒有都放行（不要卡死在載入畫面） */
export function preloadPage(key: PageKey, onProgress?: (done: number, total: number) => void): Promise<void> {
  const id = key + ':' + (key === 'cover' ? getLang() : '');
  if (ready.has(id)) return Promise.resolve();
  let p = pending.get(id);
  if (!p) {
    p = loadAll(urlsOf(key), onProgress).then(() => void ready.add(id));
    pending.set(id, p);
  }
  return Promise.race([p, new Promise<void>((ok) => setTimeout(ok, 30000))]);
}

/** 這一頁載好、已經顯示出來之後，在背景接著載下一批（封面另外把其他兩種語言的封面圖也載好，換語言不用等） */
export function preloadNext(key: PageKey): () => void {
  let stop = false;
  const run = async () => {
    for (const k of NEXT[key] ?? []) {
      if (stop) return;
      await preloadPage(k);
    }
    if (key === 'cover') {
      for (const c of ALL_COVERS) {
        if (stop) return;
        await loadOne(A(c));
      }
    }
  };
  // 等畫面空下來再開始
  const t = setTimeout(() => void run(), 800);
  return () => {
    stop = true;
    clearTimeout(t);
  };
}
