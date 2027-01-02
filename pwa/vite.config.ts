import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import { buildSync } from 'esbuild'
import path from 'node:path'
import fs from 'node:fs'

// 构建完成时自动生成精准预缓存清单，让 Service Worker 离线缓存所有带内容哈希的打包资源。
function nishiSwManifestPlugin() {
  return {
    name: 'nishi-sw-manifest',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist')
      const assetsDir = path.join(distDir, 'assets')
      const precache = ['index.html', 'manifest.webmanifest', 'icons/192.png?nishi', 'icons/512.png?nishi', 'icons/apple.png?nishi']
      if (fs.existsSync(assetsDir)) {
        for (const f of fs.readdirSync(assetsDir)) {
          if (!f.startsWith('admin') && !f.endsWith('.map')) precache.push(`assets/${f}`)
        }
      }
      const version = `v5-${Date.now().toString(36)}`
      const pocketShare = buildSync({
        entryPoints: [path.resolve(__dirname, 'src/pocket/shareTarget.ts')],
        bundle: true, format: 'iife', globalName: 'pocketShare', write: false, target: 'es2022', minify: true,
      }).outputFiles[0].text
      const swCode = `// 自动生成的泥石 PWA Service Worker（按部署路径隔离缓存，/api/* 与 /admin 始终直连网络）
const scope = self.registration.scope
${pocketShare}
const prefix = 'nishi:' + scope + ':'
const version = prefix + '${version}'
const assets = ${JSON.stringify(precache)}.map(p => new URL(p, scope).href)

self.addEventListener('install', event => {
  // Keep the current version active until the user accepts or closes all tabs.
  event.waitUntil(caches.open(version)
    .then(c => c.addAll(assets.map(u => new Request(u, { cache: 'reload' }))))
    .catch(async error => {
      await caches.delete(version)
      throw error
    }))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(k => k.startsWith(prefix) && k !== version)
    await Promise.all(old.map(k => caches.delete(k)))
    await self.clients.claim()
  })())
})

self.addEventListener('message', event => {
  if (event.data === 'activate') event.waitUntil(self.skipWaiting())
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method === 'POST' && request.mode === 'navigate' && request.url === new URL('share-pocket', scope).href) {
    event.respondWith(pocketShare.receive(request, scope))
    return
  }
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return
  // 支付宝收银桥页必须直接拉网络 HTML，不能被 PWA 导航回退成 index.html
  if (url.pathname.endsWith('/alipay-cashier.html')) return
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(version).then(async c => (await c.match(new URL('index.html', scope).href)) || fetch(request))
    )
    return
  }
  if (!assets.includes(url.href)) return
  event.respondWith(caches.open(version).then(async c => (await c.match(url.href)) || fetch(request)))
})
`
      fs.writeFileSync(path.join(distDir, 'sw.js'), swCode, 'utf8')
    },
  }
}

export default defineConfig({
  plugins: [preact(), nishiSwManifestPlugin()],
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        admin: path.resolve(__dirname, 'admin.html'),
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:4173',
    },
  },
})
