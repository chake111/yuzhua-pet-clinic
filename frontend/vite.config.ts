import type { ClientRequest, IncomingMessage } from 'node:http'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'
import { BRAND } from './src/brand.ts'
import { assertNoForbiddenEntryModules } from './tools/entry-boundary-check.mjs'

const BACKEND = process.env.VITE_BACKEND || 'http://127.0.0.1:8081'
const brandLogoPath = fileURLToPath(new URL('./src/assets/logo.svg', import.meta.url))
const ELEMENT_PLUS_CSS_RE = /[\\/]node_modules[\\/]element-plus[\\/]theme-chalk[\\/].*\.css$/
const ELEMENT_PLUS_EN_LOCALE_RE = /[\\/]node_modules[\\/]element-plus[\\/]es[\\/]locale[\\/]lang[\\/]en\.mjs$/
const ZH_CN_LOCALE_PATH = fileURLToPath(new URL('./node_modules/element-plus/es/locale/lang/zh-cn.mjs', import.meta.url))

function brandHtml(): Plugin {
  return {
    name: 'brand-html',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html
        .replace('%BRAND_LOGO%', () => readFileSync(brandLogoPath, 'utf8').trim())
        .replaceAll('%BRAND_TITLE%', BRAND.title)
        .replaceAll('%BRAND_DESCRIPTION%', BRAND.description)
        .replaceAll('%BRAND_NAME%', BRAND.name)
        .replaceAll('%BRAND_TAGLINE%', BRAND.tagline)
    }
  }
}

function elementPlusLayer(): Plugin {
  return {
    name: 'element-plus-layer',
    enforce: 'pre',
    load(id) {
      if (!id || id.startsWith('\0')) return null
      const [cleanId] = id.split('?')
      if (cleanId && ELEMENT_PLUS_EN_LOCALE_RE.test(cleanId)) {
        return readFileSync(ZH_CN_LOCALE_PATH, 'utf8')
      }
      return null
    },
    transform(code, id) {
      if (!id || id.startsWith('\0')) return null
      const [cleanId, query = ''] = id.split('?')
      if (!cleanId || /(?:^|&)(?:raw|url)(?:=|&|$)/.test(query)) return null
      if (!ELEMENT_PLUS_CSS_RE.test(cleanId)) return null
      return {
        code: `@layer element-plus {\n${code}\n}`,
        map: null
      }
    },
    generateBundle(_options, bundle) {
      assertNoForbiddenEntryModules(bundle)
    }
  }
}

export default defineConfig({
  plugins: [
    brandHtml(),
    elementPlusLayer(),
    vue({
      template: {
        compilerOptions: {
          isCustomElement: (tag) => tag === 'search'
        }
      }
    }),
    Components({
      dts: false,
      resolvers: [ElementPlusResolver({ importStyle: 'css', directives: true })]
    })
  ],
  optimizeDeps: {
    esbuildOptions: {
      plugins: [
        {
          name: 'element-plus-default-zh-cn',
          setup(build) {
            build.onLoad({ filter: ELEMENT_PLUS_EN_LOCALE_RE }, () => ({
              contents: readFileSync(ZH_CN_LOCALE_PATH, 'utf8'),
              loader: 'js'
            }))
          }
        }
      ]
    }
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) }
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    open: true,
    proxy: {
      '/api': {
        target: BACKEND,
        changeOrigin: false,
        ws: true,
        configure(proxy) {
          const source = (out: ClientRequest, req: IncomingMessage) => {
            for (const name of ['forwarded', 'x-forwarded-host', 'x-forwarded-port', 'x-forwarded-proto']) {
              out.removeHeader(name)
            }
            const address = req.socket.remoteAddress ?? '127.0.0.1'
            out.setHeader('X-Forwarded-For', address)
            out.setHeader('X-Real-IP', address)
          }
          proxy.on('proxyReq', source)
          proxy.on('proxyReqWs', source)
          proxy.on('error', (err, req) => {
            console.warn('[proxy] 后端不可达', req?.url, err.message)
          })
        }
      }
    }
  },
  build: {
    manifest: true,
    assetsInlineLimit: (file) => resolve(file) === brandLogoPath ? false : undefined,
    chunkSizeWarningLimit: 1200
  }
})
