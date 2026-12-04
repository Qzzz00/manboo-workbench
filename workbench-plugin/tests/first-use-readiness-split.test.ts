import { expect, it, vi } from 'vitest'
import { readinessDoor } from '../src/server/firstUse.ts'
import { loginAgent } from '../src/client/firstrun/firstRunApi.ts'

it('missing speech service does not block a text morning report', () => {
  expect(readinessDoor('morning', { model: true, voice: false, worker: 'unknown' }, 'desk')).toBeUndefined()
})
it('shows the actual login launcher failure instead of HTTP 500', async () => {
  const request = vi.fn(async () => new Response(JSON.stringify({ ok: false, note: '没能打开终端登录窗口。' }), { status: 500 }))
  await expect(loginAgent('', 'codex', request)).rejects.toThrow('没能打开终端登录窗口。')
})
