import { describe, expect, it } from 'vitest'
import { defaultAuthTable, parseAuthMarkdown, renderAuthMarkdown } from '../src/server/authorization.ts'
import { collectAgentMemories } from '../src/server/memoryCollect.ts'
describe('首次认识的独立持续授权', () => {
  it('新旧用户都不从旧读取权限推导持续许可', () => {
    expect(defaultAuthTable().collect_client_memories.status).not.toBe('可以')
    const old = parseAuthMarkdown('| read_client_files | 旧资料授权 | 可以 | 2026-10-01 |')
    expect(old.read_client_files.status).toBe('可以')
    expect(old.collect_client_memories.status).not.toBe('可以')
    expect(old.read_session_content.status).not.toBe('可以')
  })
  it('撤销持续许可不改变旧历史入口权限', () => {
    const table = defaultAuthTable()
    table.read_client_files.status = '可以'
    table.collect_client_memories.status = '不可以'
    const loaded = parseAuthMarkdown(renderAuthMarkdown(table, '2026-11-25'))
    expect(loaded.collect_client_memories.status).toBe('不可以')
    expect(loaded.read_client_files.status).toBe('可以')
  })
  it('没有持续许可时不调用读取器', async () => {
    let reads = 0
    const result = await collectAgentMemories({ repo: '/not-read', home: '/not-read', date: '2026-11-25', clientFiles: async () => '可以', continuous: async () => '未答', importMemories: async () => { reads++; throw new Error('不应读取') } })
    expect(reads).toBe(0)
    expect(result.skipped).toBeDefined()
  })
})

it('旧客户端授权不能独立触发自动收集，撤销后不再读', async () => {
 let reads = 0, permission = '可以'
 const input = { repo: '/not-read', home: '/not-read', date: '2026-11-25', continuous: async () => permission,
  importMemories: async () => { reads++; return { copied: [], written: [], index: [], added: [], left: [], line: '' } } }
 await collectAgentMemories(input)
 permission = '不可以'
 await collectAgentMemories(input)
 expect(reads).toBe(1)
 const { continuous: _continuous, ...legacy } = input
 const old = await collectAgentMemories({ ...legacy, clientFiles: async () => '可以' })
 expect(old.skipped).toBeDefined(); expect(reads).toBe(1)
})
