import { defineConfig } from 'vite'
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const paginas = Object.fromEntries(
  readdirSync(__dirname)
    .filter(arquivo => arquivo.endsWith('.html'))
    .map(arquivo => [arquivo.replace('.html', ''), resolve(__dirname, arquivo)])
)

function startOnHome() {
  return {
    name: 'start-on-home',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/' || req.url === '/home') {
          req.url = '/home.html'
        }
        next()
      })
    }
  }
}

export default defineConfig({
  plugins: [startOnHome()],
  build: { rollupOptions: { input: paginas } },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true
      }
    }
  }
})
