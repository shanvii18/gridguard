import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Reads VITE_* variables from the repo-root .env (only VITE_-prefixed values reach the browser).
export default defineConfig({
  plugins: [react()],
  envDir: '..',
})
