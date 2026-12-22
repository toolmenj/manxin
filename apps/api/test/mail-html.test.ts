import { describe, expect, it } from 'vitest';
import { magicLinkMail, mailHtml } from '../src/services/mails.ts';

describe('信件的 HTML 版（D-050）', () => {
  it('網址變成連結，顯示文字就是完整網址；角括號與引號被跳脫', () => {
    const m = magicLinkMail({ link: 'https://x.trycloudflare.com/login?token=abc_DEF-1', minutes: 15 });
    const h = mailHtml(m.text);
    expect(h).toContain('<a href="https://x.trycloudflare.com/login?token=abc_DEF-1"');
    expect(h).toContain('>https://x.trycloudflare.com/login?token=abc_DEF-1</a>');
    expect(h).toContain('15 分鐘內有效');
    const bad = mailHtml('阿哲 <script>alert("x")</script>');
    expect(bad).not.toContain('<script>');
    expect(bad).toContain('&lt;script&gt;alert(&quot;x&quot;)');
  });

  it('不放圖片與外部資源', () => {
    const h = mailHtml('你好\n\nhttps://example.com/a');
    expect(h).not.toMatch(/<img|<link|@import|url\(/i);
    expect(h).toContain('<br>');
  });
});
