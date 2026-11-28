import path from 'path'
import { fileURLToPath } from 'url'
import { mergeConfig, defineConfig, loadEnv } from 'vite'
import { createBaseViteConfig } from '../../vite.base.config.js'
import { createFederationHostPlugin } from '../../packages/shared/src/federation/createFederationHostPlugin.js'
import { PLATFORM_MODULES } from '../../packages/modules/registry.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')
const mode = process.env.NODE_ENV || 'development'
const env = { ...process.env, ...loadEnv(mode, repoRoot, '') }
const federationPlugin = createFederationHostPlugin({ modules: PLATFORM_MODULES, env })
const federationEnabled = env.VITE_FEDERATION_ENABLED === 'true'

export default mergeConfig(
  createBaseViteConfig({
    appRoot: __dirname,
    srcDir: path.resolve(__dirname, 'src'),
    publicDir: path.resolve(repoRoot, 'public'),
    outDir: path.resolve(__dirname, 'dist'),
    pwaManifest: path.resolve(repoRoot, 'platform/manifest.json'),
    manualChunksExtra: {
      'platform-core': [
        path.resolve(__dirname, 'src/routes/platformRoutes.jsx'),
        path.resolve(__dirname, 'src/App.jsx'),
      ],
    },
  }),
  defineConfig({
    envDir: repoRoot,
    // Only the module addresses reach the browser. Reading import.meta.env as a whole object (as moduleConfig.js
    // did) makes Vite copy EVERY VITE_ setting into the bundle — that leaked the service key (v1360 finding).
    define: {
      __NIDUS_MODULE_URLS__: JSON.stringify(Object.fromEntries(PLATFORM_MODULES.map((m) => [m.federationName, env[m.envKey] || null]))),
    },
    plugins: federationPlugin ? [federationPlugin] : [],
    resolve: {
      alias: {
        '@nidus/shared/federation': path.resolve(repoRoot, 'packages/shared/src/federation'),
        // v1240: module source compiled inside this app resolves app-side components the same way
        // module builds do ('@shell' = the shell app's src in packages/modules/*/vite.config.js).
        '@shell': path.resolve(__dirname, 'src'),
      },
    },
    server: {
      port: 5173,
      strictPort: true,
    },
    build: {
      target: federationEnabled ? 'esnext' : undefined,
      rollupOptions: {
        input: path.resolve(__dirname, 'index.html'),
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: [path.resolve(__dirname, 'src/test/setup.js')],
      globals: true,
    },
  }),
)
