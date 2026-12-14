import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

// แอปหน้า "สรุปอีเมลวันนี้" อยู่ใน web/ แล้ว build ไปที่ public/pages/emails-today
// ไลบรารีทั้งหมดถูกรวมในไฟล์ที่ build ไม่โหลดจาก CDN
export default defineConfig({
  root: path.resolve(import.meta.dirname, 'web'),
  base: '/pages/emails-today/',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'web/src') } },
  build: {
    outDir: path.resolve(import.meta.dirname, 'public/pages/emails-today'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
});
