/** 信件內容（純文字為主，寄出時再轉一份 HTML 版，見 mailHtml）。日期用公曆，並附上時區。 */
import { spaced, tp, type ReturnPostmark } from '@manxin/engine';

/**
 * 寄件人自己填的名稱會出現在通知信裡：拿掉網址與換行、限制長度，不讓人拿來夾帶釣魚連結（review 低）。
 */
export function cleanName(name: string | null | undefined): string {
  return (name ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/(https?:\/\/|www\.)\S*/gi, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30);
}

const when = (t: number) => {
  const d = tp(t);
  return `${d.toFormat('yyyy/MM/dd HH:mm')}（UTC${d.toFormat('ZZ')}）`;
};

export function deliveryMail(o: {
  fromName: string;
  postcard: boolean;
  sentAt: number;
  office: string;
  link: string;
}) {
  return {
    subject: '【如今也慢】有人給你寄了一封信',
    text: [
      `${cleanName(o.fromName) || '有個人'}寫了一封${o.postcard ? '明信片' : '信'}給你，${when(o.sentAt)}從${o.office}寄出，現在送到了。`,
      '',
      '信不會自己打開。點下面的連結，親手打開它：',
      o.link,
      '',
      '（這個連結只屬於你，不要轉寄。）',
    ].join('\n'),
  };
}

export function remindMail(o: { which: 24 | 48; no: string; toLabel: string; trackLink: string }) {
  return {
    subject: `${o.which}小時未簽收，確認一下信箱有沒有寫對`,
    text: [
      o.which === 24
        ? `你寄給 ${o.toLabel} 的信（${spaced(o.no)}）已送達 24 小時，還沒有人簽收。可以修改一次收件信箱。`
        : `你寄給 ${o.toLabel} 的信（${spaced(o.no)}）已送達 48 小時，還沒有人簽收。這是最後一次可以修改收件信箱的機會。`,
      '',
      `查看與修改：${o.trackLink}`,
    ].join('\n'),
  };
}

export function returnMail(o: { no: string; dest: string; pm: ReturnPostmark; trackLink: string }) {
  return {
    subject: '你的信被退回了',
    text: [
      `送達 30 天無人簽收，信件（${spaced(o.no)}）已退回。`,
      `退件郵戳：${o.pm.place}　${o.pm.date}`,
      '',
      `查看：${o.trackLink}`,
    ].join('\n'),
  };
}

export function unsentAskMail(o: { toName: string; shelvedAt: number; days: number; deskLink: string }) {
  return {
    subject: '之前寫的那封信現在想寄出了嗎？',
    text: [
      `${when(o.shelvedAt)} 寫給${o.toName || '某個人'}的那封信，已經放了 ${o.days} 天。`,
      '現在想寄出了嗎？',
      '',
      `回到書桌：${o.deskLink}`,
    ].join('\n'),
  };
}

export function magicLinkMail(o: { link: string; minutes: number }) {
  return {
    subject: '【如今也慢】登入連結',
    text: [`點下面的連結登入如今也慢（${o.minutes} 分鐘內有效，只能用一次）：`, o.link, '', '不是你本人要求的，忽略這封信就好。'].join('\n'),
  };
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * 純文字信轉成 HTML 版（D-050）。只有純文字的信比較容易被 Gmail 當成垃圾信，所以兩種一起寄。
 * 網址轉成連結，而且畫面上顯示的就是完整網址（顯示文字跟實際連結不同，會被當成釣魚）。
 * 不放圖片、外部字型、追蹤像素。
 */
export function mailHtml(text: string): string {
  const body = text
    .split('\n')
    .map((line) => {
      if (!line.trim()) return '<br>';
      const html = esc(line).replace(/https?:\/\/[^\s<>"]+/g, (u) => `<a href="${u}" style="color:#7a3b1f;word-break:break-all">${u}</a>`);
      return `<p style="margin:0 0 8px">${html}</p>`;
    })
    .join('\n');
  return [
    '<!doctype html>',
    '<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>',
    '<body style="margin:0;padding:24px 12px;background:#f3ecdf">',
    '<div style="max-width:520px;margin:0 auto;padding:24px;background:#fffaf0;border:1px solid #d8c9ad;color:#3b2f24;font-family:Noto Serif TC,PMingLiU,serif;font-size:16px;line-height:1.7">',
    body,
    '<p style="margin:16px 0 0;color:#8a7a66;font-size:13px">從前慢，如今也慢。</p>',
    '</div></body></html>',
  ].join('\n');
}
