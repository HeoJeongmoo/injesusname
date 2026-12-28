import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// 개발(vite dev)·미리보기(vite preview) 때 /api 와 /uploads 를 서버(Express)로 넘겨 줘요.
// 배포(docker) 때는 nginx 가 같은 일을 해요.
const target = process.env.API_URL || 'http://localhost:3000'
const proxy = { '/api': { target }, '/uploads': { target } }

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy },
  preview: { proxy },
})
