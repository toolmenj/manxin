// 手繪圖轉成 WebP（檔名與副檔名照舊，瀏覽器看內容判斷格式，前端就不用改）。音樂不放進展示版。
import { mkdir, readdir, stat, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
const src = path.resolve(import.meta.dirname, '../../web/public/newart'), out = path.resolve(import.meta.dirname, '../public/newart');
await mkdir(out, { recursive: true });
let before = 0, after = 0;
for (const f of (await readdir(src)).filter((n) => n.endsWith('.png'))) {
  const a = path.join(src, f), b = path.join(out, f), s = await stat(a), o = await stat(b).catch(() => null);
  before += s.size;
  if (!o || o.mtimeMs < s.mtimeMs) {
    const w = s.size > 20_000 ? await sharp(a).webp({ quality: 82, alphaQuality: 90, effort: 5 }).toBuffer() : null;
    if (w && w.length < s.size) await writeFile(b, w);
    else await copyFile(a, b);
  }
  after += (await stat(b)).size;
}
console.log(`手繪圖 ${(before / 1e6).toFixed(1)} MB → ${(after / 1e6).toFixed(1)} MB`);
