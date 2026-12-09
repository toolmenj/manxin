/**
 * 郵局：寫完信、登入之後直接到櫃台（D-076：選地點、交通方式、路上倒數都拿掉了）。
 * 進到這一頁就把書桌上的信拿到櫃台（POST /letters/:id/trip），桌邊的舊信紙由後端順手收進抽屜。
 */
import type { LetterDTO } from '@manxin/shared';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../api/client.ts';
import { Empty } from '../components/common.tsx';
import { slowSkin } from '../lib/art.ts';
import { letterHas, loadCurrentLetter } from '../lib/letters.ts';
import { useApp } from '../state/app.tsx';
import { Counter } from './Counter.tsx';

export function PostPage() {
  const app = useApp();
  const nav = useNavigate();
  const [L, setL] = useState<LetterDTO | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      let cur = await loadCurrentLetter(app.prefs.era, false);
      // 重複送也沒關係：已經在櫃台的話，後端直接回目前的狀態
      if (cur && !cur.trip && letterHas(cur)) {
        {
          let r: Awaited<ReturnType<typeof api.startTrip>>;
          try {
            r = await api.startTrip(cur.id);
          } catch (e) {
            // 現在這張信紙還是空白的（例如謄寫之後還沒寫）：不是郵局壞了，請他回書桌寫
            if (e instanceof ApiError && e.code === 'LETTER_EMPTY') {
              setL({ ...cur, trip: null });
              setErr(null);
              return;
            }
            throw e;
          }
          // 第一次到櫃台：照畫面風格擺好預設的信封和郵票
          const c = r.counter;
          const pristine = !c.envLocked && !c.stampPos && !c.pmPos && !c.addrOk && c.env === 'post' && c.stamp === 'plum' && !c.stampAttachmentId;
          if (pristine) {
            const want: Parameters<typeof api.patchCounter>[1] = {};
            if (slowSkin()) {
              // 手繪版：組員畫的牛皮紙信封和郵票
              want.env = 'kraft';
              want.stamp = 's5';
            } else {
              if (app.prefs.era === 'minguo') want.env = 'chinese';
              if (app.prefs.era === 'doodle') want.stamp = 'tear';
              else if (app.prefs.era === 'minguo') want.stamp = 'junk';
            }
            if (Object.keys(want).length) await api.patchCounter(cur.id, want).catch(() => undefined);
          }
          // 桌邊的舊信紙已經跟著收進抽屜了
          cur = { ...cur, refs: [], trip: r.trip };
          void app.refreshCounts();
        }
      }
      setL(cur);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    void load();
  }, [load, app.timeVersion]);

  if (err)
    return (
      <Empty title="郵局沒開">
        <p>{err}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          再試一次
        </button>
        <button type="button" className="btn" onClick={() => nav('/desk')}>
          回書桌
        </button>
      </Empty>
    );
  if (L === undefined) return <p className="hint">把信拿到櫃台…</p>;
  if (!L || !L.trip)
    return (
      <Empty title="書桌上還沒有信">
        <p>現在這張信紙還是空白的。先寫點什麼，再來郵局。</p>
        <button type="button" className="btn primary" onClick={() => nav('/desk')}>
          回書桌
        </button>
      </Empty>
    );
  return <Counter letter={L} trip={L.trip} onLetter={setL} reload={load} />;
}
