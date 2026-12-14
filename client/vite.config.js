import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // หน้าเว็บกับ API อยู่ origin เดียวกัน (research R1) และส่ง IP จริงต่อให้ตัวนับการลองผิด (R10)
    proxy: {
      '/api': { target: 'http://localhost:3001', xfwd: true },
    },
    // ให้ import กฎจาก ../shared ได้ (research R11)
    fs: { allow: ['..'] },
  },
})
