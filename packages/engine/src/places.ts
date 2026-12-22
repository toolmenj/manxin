/** 地址解析、物流中心、郵局與前往方式（移植自原型）。 */

export type Region = '北' | '中' | '南' | '東' | '島' | '外';

export const CITIES: ReadonlyArray<readonly [string, Region]> = [
  ['臺北', '北'], ['台北', '北'], ['新北', '北'], ['基隆', '北'], ['桃園', '北'], ['新竹', '北'], ['宜蘭', '北'],
  ['苗栗', '中'], ['臺中', '中'], ['台中', '中'], ['彰化', '中'], ['南投', '中'], ['雲林', '中'],
  ['嘉義', '南'], ['臺南', '南'], ['台南', '南'], ['高雄', '南'], ['屏東', '南'],
  ['花蓮', '東'], ['臺東', '東'], ['台東', '東'],
  ['澎湖', '島'], ['金門', '島'], ['連江', '島'], ['馬祖', '島'],
];

export const CENTER: Readonly<Record<Region, string>> = {
  北: '臺北郵件處理中心',
  中: '臺中郵件處理中心',
  南: '高雄郵件處理中心',
  東: '花蓮郵件轉運站',
  島: '離島航運轉運站',
  外: '國際郵件處理中心',
};

export interface Place {
  city: string;
  region: Region;
  dist: string;
}

/** 實體地址不要求精確：找得到縣市就好，找不到當作「外」 */
export function parsePlace(a: string | null | undefined): Place | null {
  if (!a || !a.trim()) return null;
  a = a.replace(/\s/g, '');
  for (const [c, r] of CITIES) {
    const i = a.indexOf(c);
    if (i >= 0) {
      const rest = a.slice(i + c.length).replace(/^[市縣]/, '');
      const m = rest.match(/^(.{1,3}?[區鄉鎮市])/);
      return { city: c.replace('台', '臺'), region: r, dist: m ? m[1]! : '' };
    }
  }
  return { city: a.slice(0, 6), region: '外', dist: '' };
}

/** 電子信箱的網域（沒有實體地址時拿來當地名） */
export const domain = (e: string | null | undefined): string =>
  (String(e || '').split('@')[1] || '未知網域').toLowerCase();

/* ---------- 郵局 ---------- */

export type MailboxColor = 'green' | 'red';

/** 交寄的郵局名字（物流第一站）。「去郵局」的選地點與路程拿掉之後（D-076），只有這一間 */
export const POST_OFFICE = '社區郵局';
