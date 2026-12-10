import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveAcceptanceDependencies } from '../desktop-onboarding-acceptance/dependencies.mjs'
const here = fileURLToPath(new URL('.', import.meta.url)), plugin = resolve(here, '../..')
const deps = resolveAcceptanceDependencies(plugin)
const { createServer } = await import(deps.viteEntry)
const root = await mkdtemp(join(tmpdir(), 'manboo-model-qa-'))
let api
const vite = await createServer({ plugins: [{ name: 'model-qa', configureServer(server) { server.middlewares.use('/qa/config', (_, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ baseUrl: api.url })) }) } }], root: here, configFile: false, cacheDir: join(root, 'cache'),
 resolve: { alias: { react: join(plugin, 'node_modules/react'), 'react-dom': join(plugin, 'node_modules/react-dom'), '@deepseek-ai/dsh-client-store': deps.storeSource } },
 define: { __WORKBENCH_VERSION__: '"model-qa"' }, oxc: { jsx: { runtime: 'automatic' } },
 server: { host: '127.0.0.1', port: 18769, strictPort: true, fs: { allow: deps.fsAllow } },
})
const load = name => vite.ssrLoadModule(join(plugin, 'src/server', name + '.ts'))
const { createModelService } = await load('modelService')
const { startWorkbenchServer } = await load('http')
const { createWorkbenchService } = await load('service')
await mkdir(join(root, 'home'), { recursive: true })
await writeFile(join(root, 'home/settings.yaml'), 'agent-default-model:\n  provider: deepseek-official\n  model: deepseek-v4-flash\n')
const model = createModelService({ modelFile: join(root, 'model.json'), credentialFile: join(root, 'credentials.json'), dshHome: join(root, 'home'),
 fetchImpl: async (_, init) => {
   // Only deterministic fixtures. No external network, user credentials, or real model calls.
   await new Promise((resolve, reject) => { const timer = setTimeout(resolve, 800); init?.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('cancelled', 'AbortError')) }, { once: true }) })
   return new Headers(init?.headers).get('authorization') === 'Bearer demo-invalid'
     ? Response.json({}, { status: 401 }) : Response.json({ choices: [{ message: { content: '在。' } }] })
 },
})
api = await startWorkbenchServer({ port: 0, service: createWorkbenchService(), model, tickIntervalMs: 0 })
await vite.listen(); console.log('Isolated UI: http://127.0.0.1:18769 · external model requests disabled')
const stop = async () => { await api.close(); await vite.close(); process.exit() }
process.on('SIGTERM', stop); process.on('SIGINT', stop)
