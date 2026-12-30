import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const here = import.meta.dirname, shim = (n: string) => path.join(here, 'src/shims', n + '.ts');
const router = path.resolve(here, '../../node_modules/react-router');

/** 本機信箱在正式專案裡是開發工具，說明文字換成訪客看得懂的。原文改了就讓打包失敗，不要默默漏掉 */
const wording = (): Plugin => ({
  name: 'demo-wording', enforce: 'pre',
  transform(code, id) {
    if (!/pages[\\/]Mailbox\.tsx$/.test(id)) return;
    const next = code.replace(/本機信箱（開發用）<\/h2>\s*<p className="hint">[^<]*<\/p>/, '信箱</h2>\n<p className="hint">展示版不會真的寄信。慢信寄出的通知都在這裡，信裡的連結可以直接點。</p>');
    if (next === code) throw new Error('Mailbox.tsx 的說明文字改過了，請更新 apps/demo/vite.config.ts');
    return next;
  },
});

export default defineConfig({
  root: here,
  base: './',
  plugins: [wording(), react()],
  resolve: {
    alias: [
      { find: /^react-router$/, replacement: shim('react-router') },
      { find: /^react-router-real$/, replacement: router },
      { find: /^fastify$/, replacement: shim('fastify') },
      { find: /^@fastify\/(cookie|multipart|static)$/, replacement: shim('plugin') },
      { find: /^node:crypto$/, replacement: shim('crypto') },
      { find: /^(node:(fs|fs\/promises|path|url|net)|pino|pg|nodemailer|drizzle-orm\/node-postgres(\/migrator)?|drizzle-orm\/pglite\/migrator)$/, replacement: shim('node') },
    ],
  },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: { target: 'es2023', chunkSizeWarningLimit: 4000 },
  server: { port: 5320, strictPort: true, fs: { allow: [path.resolve(here, '../..')] } },
  preview: { port: 5321, strictPort: true },
});
