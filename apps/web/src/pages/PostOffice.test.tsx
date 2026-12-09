/**
 * 郵局與追蹤：時間、狀態都由後端判斷，前端照實顯示。
 */
import type { ShipmentDTO } from '@manxin/shared';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BASE_ROUTES, counterOf, fakeApi, httpError, letterOf, renderPage } from '../test/fakeApi.tsx';
import { fontCSS as fontCSSOf } from '../lib/paper.ts';
import { PostPage } from './Post.tsx';
import { TrackPage } from './Track.tsx';

const NOW = Date.UTC(2026, 9, 14, 13, 0);
const trip = (o = {}) => ({ id: 't', letterId: 'L', placeName: '社區郵局', box: 'green' as const, startAt: NOW, ...o });

describe('郵局', () => {
  it('進郵局頁就把信拿到櫃台：POST /trip 不帶地點、不用等，直接看到櫃台', async () => {
    const L = letterOf('小雯：');
    const api = fakeApi({
      ...BASE_ROUTES,
      'GET /letters': () => ({ letters: [L] }),
      'POST /letters/:id/trip': () => ({ trip: trip(), counter: counterOf({ env: 'kraft' }) }),
      'GET /letters/:id/counter': counterOf({ env: 'kraft' }),
    });
    renderPage(<PostPage />, '/post');
    await screen.findByText('社區郵局・櫃台');
    const post = api.calls.find((c) => c.method === 'POST' && c.path.endsWith('/trip'))!;
    expect(post.body).toBeUndefined();
    expect(api.calls.some((c) => c.path === '/places')).toBe(false);
    expect(screen.queryByText('帶著信出發')).toBeNull();
  });

  it('桌邊還有舊信紙：照樣到櫃台（後端順手收進抽屜）', async () => {
    const L = letterOf('小雯：', { refs: [letterOf('舊').sheet] });
    fakeApi({
      ...BASE_ROUTES,
      'GET /letters': () => ({ letters: [L] }),
      'POST /letters/:id/trip': () => ({ trip: trip(), counter: counterOf({ env: 'kraft' }) }),
      'GET /letters/:id/counter': counterOf({ env: 'kraft' }),
    });
    renderPage(<PostPage />, '/post');
    await screen.findByText('社區郵局・櫃台');
  });

  it('櫃台：裝進信封不用自己摺，直接送 insert 再 seal', async () => {
    const L = letterOf('小雯：', { trip: trip() });
    let now = counterOf({ addrOk: true, missing: ['INSERT', 'STAMP'] });
    const api = fakeApi({
      ...BASE_ROUTES,
      'GET /letters': () => ({ letters: [L] }),
      // 跟真的後端一樣：動作做完之後，再讀櫃台拿到的就是最新的狀態（動畫播完會重新讀一次）
      'GET /letters/:id/counter': () => now,
      'POST /letters/:id/counter/insert': () => (now = counterOf({ addrOk: true, inserted: true, missing: ['SEAL', 'STAMP'] })),
      'POST /letters/:id/counter/seal': () => (now = counterOf({ addrOk: true, inserted: true, sealed: true, missing: ['STAMP'] })),
    });
    renderPage(<PostPage />, '/post');
    await screen.findByText('社區郵局・櫃台');
    // 三個步驟：確認地址 → 裝進信封 → 拖進郵筒
    expect([...document.querySelectorAll('#steps li')].map((li) => li.textContent)).toEqual(['✓ 確認地址', '2 裝進信封', '3 拖進郵筒']);
    // 桌上是一張完整的信紙，沒有摺信的把手
    expect(document.querySelector('#ctFold .pk')).not.toBeNull();
    expect(document.querySelector('#ctFold .pk-reach')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '裝進信封' }));
    await waitFor(() => expect(api.calls.some((c) => c.path.endsWith('/counter/seal'))).toBe(true), { timeout: 8000 });
    expect(api.calls.some((c) => c.path.endsWith('/counter/folds'))).toBe(false);
    expect(api.calls.filter((c) => c.path.endsWith('/counter/insert'))).toHaveLength(1);
  }, 15_000);

  it('櫃台：可以換郵筒（綠色普通／紅色限時）', async () => {
    const L = letterOf('小雯：', { trip: trip() });
    const api = fakeApi({
      ...BASE_ROUTES,
      'GET /letters': () => ({ letters: [L] }),
      'GET /letters/:id/counter': counterOf(),
      'POST /letters/:id/trip/box': (b: unknown) => trip({ box: (b as { box: 'red' }).box }),
    });
    renderPage(<PostPage />, '/post');
    await screen.findByText('社區郵局・櫃台');
    fireEvent.click(screen.getByRole('button', { name: '紅色郵筒・限時' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '紅色郵筒・限時' })).toHaveAttribute('aria-pressed', 'true'));
    expect(api.calls.find((c) => c.path.endsWith('/trip/box'))?.body).toEqual({ box: 'red' });
  });

  it('櫃台：確認地址前會提醒「如無法收信，退回所需時間很長」', async () => {
    const L = letterOf('小雯：', { trip: trip() });
    const api = fakeApi({
      ...BASE_ROUTES,
      'GET /letters': () => ({ letters: [L] }),
      'GET /letters/:id/counter': counterOf(),
      'POST /letters/:id/counter/confirm-address': counterOf({ addrOk: true, missing: ['INSERT', 'STAMP'] }),
    });
    renderPage(<PostPage />, '/post');
    await screen.findByText('社區郵局・櫃台');
    fireEvent.click(screen.getByRole('button', { name: '確認地址' }));
    expect(await screen.findByText('如無法收信，退回所需時間很長。')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '地址沒錯' }));
    await waitFor(() => expect(api.calls.some((c) => c.path.endsWith('/confirm-address'))).toBe(true));
    await waitFor(() => expect(screen.getByRole('button', { name: '地址確認過了・再看一次' })).toBeInTheDocument());
  });
});

const ship = (o: Partial<ShipmentDTO> = {}): ShipmentDTO => ({
  no: 'RR123456785TW',
  reminded48: false,
  letterId: 'L',
  sentAt: NOW - 3 * 86400e3,
  office: '巷口郵筒',
  box: 'green',
  state: 'transit',
  curEmail: 'wen@example.org',
  curDeliver: NOW,
  editsLeft: 0,
  reached: 1,
  stops: ['臺北大安區 巷口郵筒', '臺北郵件處理中心', '臺南東區郵局 投遞股'],
  events: [{ t: NOW - 3 * 86400e3, tx: '已交寄（綠色郵筒・普通）', pl: '臺北大安區 巷口郵筒' }],
  deliverAt: null,
  signedAt: null,
  returnedAt: null,
  returnPostmark: null,
  env: { fromName: '阿哲', fromEmail: 'zhe@example.com', fromAddr: '', toName: '小雯', toEmail: 'wen@example.org', toAddr: '' },
  calc: null,
  ...o,
});

describe('追蹤', () => {
  it('運送中：送達前不透露送達時間，計算明細也還沒有', async () => {
    fakeApi({ ...BASE_ROUTES, 'GET /shipments': { shipments: [ship()] } });
    renderPage(<TrackPage />, '/track');
    expect(await screen.findByText('送達前不透露')).toBeInTheDocument();
    expect(screen.getAllByText('運送中').length).toBeGreaterThan(0);
    expect(screen.getByText(/送達之後，這裡會列出實際怎麼算的/)).toBeInTheDocument();
    expect(screen.getByText('已交寄（綠色郵筒・普通）')).toBeInTheDocument();
  });

  it('已送達未簽收：顯示後端給的計算明細；可改信箱時用 POST /recipient-email', async () => {
    const s = ship({
      state: 'waiting',
      editsLeft: 1,
      deliverAt: NOW - 86400e3,
      calc: { start: NOW - 3 * 86400e3, base: 3, baseWhy: '跨區域', randDelay: 2 * 3600e3, wDelay: 0, raw: NOW - 86400e3, deliver: NOW - 86400e3 },
    });
    const api = fakeApi({
      ...BASE_ROUTES,
      'GET /shipments': { shipments: [s] },
      'POST /shipments/:no/recipient-email': (b: unknown) => ship({ ...s, state: 'rerouting', curEmail: (b as { email: string }).email, editsLeft: 0 }),
    });
    renderPage(<TrackPage />, '/track');
    expect(await screen.findByText(/基礎時間/)).toHaveTextContent('3 天');
    expect(screen.getByText('跨區域', { exact: false })).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('正確的收件信箱'), { target: { value: 'wen2@example.org' } });
    fireEvent.click(screen.getByRole('button', { name: '修改並重新投遞' }));
    await waitFor(() => expect(api.calls.find((c) => c.path.endsWith('/recipient-email'))?.body).toEqual({ email: 'wen2@example.org' }));
    await waitFor(() => expect(screen.getAllByText('改寄中').length).toBeGreaterThan(0));
  });

  it('已退回：畫出後端給的退件郵戳', async () => {
    fakeApi({
      ...BASE_ROUTES,
      'GET /shipments': { shipments: [ship({ state: 'returned', returnPostmark: { place: '臺南東區', shape: 2, color: '#2B3F73', date: '115.11.20' }, returnedAt: NOW })] },
    });
    renderPage(<TrackPage />, '/track');
    expect(await screen.findByText(/郵戳依目的地「臺南東區」產生/)).toBeInTheDocument();
    expect(document.querySelector('.returned .pmark')).toHaveAttribute('aria-label', '退件郵戳：臺南東區 115.11.20');
  });
});

describe('投進郵筒', () => {
  const ready = () => counterOf({ addrOk: true, inserted: true, sealed: true, stampPos: { x: 0.85, y: 0.3, r: 2 }, missing: [] });
  const drop = () => {
    fireEvent.pointerDown(document.querySelector('#ctEnv')!, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 10, pointerId: 1 });
  };

  it('先送 POST /post，動畫同時播；郵差收信的過場可以略過，播完到追蹤頁', async () => {
    const L = letterOf('小雯：', { trip: trip() });
    let posted = 0;
    const api = fakeApi({
      ...BASE_ROUTES,
      'GET /letters': () => ({ letters: [L] }),
      'GET /letters/:id/counter': ready(),
      'POST /letters/:id/post': () => {
        posted++;
        return ship();
      },
    });
    renderPage(<PostPage />, '/post');
    await screen.findByText('社區郵局・櫃台');
    // 郵筒照年代畫，有投信口
    expect(document.querySelector('#ctBox .pbx .slit')).not.toBeNull();
    drop();
    // 請求在動畫之前就送出了
    await waitFor(() => expect(posted).toBe(1));
    expect(document.querySelector('[data-testid="elsewhere"]')).toBeNull();
    const skip = await waitFor(
      () => {
        const b = document.querySelector<HTMLButtonElement>('.scene .skip');
        expect(b).not.toBeNull();
        return b!;
      },
      { timeout: 4000 },
    );
    expect(document.querySelector('.scene .pb-stage .pbx')).not.toBeNull();
    fireEvent.click(skip);
    await waitFor(() => expect(screen.getByTestId('elsewhere')).toBeInTheDocument(), { timeout: 6000 });
    // 過場收乾淨，不留殘影
    expect(document.querySelector('.scene')).toBeNull();
    expect(document.querySelector('.dragghost')).toBeNull();
    expect(api.calls.filter((c) => c.path.endsWith('/post'))).toHaveLength(1);
  }, 15_000);

  it('寄不出去：信抽回來，提示後端的訊息，不跳頁也不播收信過場', async () => {
    const L = letterOf('小雯：', { trip: trip() });
    fakeApi({
      ...BASE_ROUTES,
      'GET /letters': () => ({ letters: [L] }),
      'GET /letters/:id/counter': ready(),
      'POST /letters/:id/post': () => {
        throw httpError(409, 'NOT_READY', '還沒貼郵票。');
      },
    });
    renderPage(<PostPage />, '/post');
    await screen.findByText('社區郵局・櫃台');
    drop();
    await waitFor(() => expect(document.querySelector('#toast')).toHaveTextContent('還沒貼郵票。'), { timeout: 4000 });
    await waitFor(() => expect(document.querySelector('.dragghost')).toBeNull(), { timeout: 4000 });
    expect(document.querySelector('.scene')).toBeNull();
    expect((document.querySelector('#ctEnv') as HTMLElement).style.visibility).toBe('');
    expect(document.querySelector('[data-testid="elsewhere"]')).toBeNull();
  }, 15_000);

  it('換頁（元件卸載）時過場立刻收掉，也不會再自動跳到追蹤頁', async () => {
    const L = letterOf('小雯：', { trip: trip() });
    fakeApi({
      ...BASE_ROUTES,
      'GET /letters': () => ({ letters: [L] }),
      'GET /letters/:id/counter': ready(),
      'POST /letters/:id/post': () => ship(),
    });
    const view = renderPage(<PostPage />, '/post');
    await screen.findByText('社區郵局・櫃台');
    drop();
    await waitFor(() => expect(document.querySelector('.scene')).not.toBeNull(), { timeout: 4000 });
    view.unmount();
    expect(document.querySelector('.scene')).toBeNull();
    await waitFor(() => expect(document.querySelector('.dragghost')).toBeNull(), { timeout: 6000 });
  }, 15_000);
});
