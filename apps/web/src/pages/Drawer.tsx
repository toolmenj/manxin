/**
 * 抽屜：tr3.0 只有「一個抽屜」——舊信紙、未寄出的信、收到的信、撬下來的郵票和火漆，全都收在裡面。
 * 以前字紙冢（/tomb）和收藏（/coll）是兩個抽屜、互相連結；手繪版把它們併成這一個（舊網址還開得到，畫的是同一個抽屜）。
 * 畫法（抽屜圖、擺放）在 newdesk/Drawer.tsx：整個畫面照 assets.json 的原始座標，沒有側邊清單；信封疊在組員畫的「例」的位置，
 * 其他東西照例的透視拉成平行四邊形、零散放在中間。兩邊的東西各自怎麼畫、怎麼點開，仍在 Tomb.tsx、Collection.tsx。
 */
import type { CollectionDTO, TombDTO, LetterDTO } from '@manxin/shared';
import { useNavigate } from 'react-router';
import { DrawerStage, type DrawerItem } from '../newdesk/Drawer.tsx';
import { useLang } from '../newdesk/i18n.ts';
import { useApp } from '../state/app.tsx';
import { useCollectionData, useCollParts, type LetterItem } from './Collection.tsx';
import { useTombData, useTombParts } from './Tomb.tsx';

export function DrawerPage() {
  const app = useApp();
  const { data, takeOut } = useTombData();
  const { C, letters, tokens } = useCollectionData();
  if (!data || !C) return <p className="hint nd-drawer-loading">打開抽屜…</p>;
  return <DrawerContent data={data} C={C} letters={letters} tokens={tokens} now={app.now()} takeOut={takeOut} />;
}

function DrawerContent({
  data,
  C,
  letters,
  tokens,
  now,
  takeOut,
}: {
  data: TombDTO;
  C: CollectionDTO;
  letters: LetterItem[];
  tokens: Record<string, string>;
  now: number;
  takeOut: (u: LetterDTO) => Promise<void>;
}) {
  const nav = useNavigate();
  const { t } = useLang();
  const tomb = useTombParts(data, now, takeOut);
  const coll = useCollParts(C, letters, tokens);

  // 信封（沒寄的、收到的）交錯著放，接著舊信紙、郵票、火漆；位置與疊法在 newdesk/Drawer.tsx
  const envs: DrawerItem[] = [];
  for (let i = 0; i < Math.max(tomb.unsent.length, coll.letters.length); i++) {
    if (tomb.unsent[i]) envs.push(tomb.unsent[i]!);
    if (coll.letters[i]) envs.push(coll.letters[i]!);
  }
  const items: DrawerItem[] = [...envs, ...tomb.sheets, ...coll.stamps, ...coll.waxes, ...coll.photos];

  return <DrawerStage label={t('drawer')} items={items} onClose={() => nav('/')} />;
}
