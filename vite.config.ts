import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  define: { 'import.meta.env.VITE_REFSPACE_CORE_ONLY': JSON.stringify('1') },
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
})
