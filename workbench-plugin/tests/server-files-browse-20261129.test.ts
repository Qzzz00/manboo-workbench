// @vitest-environment node
/**
 * 「素材管理格内打开」服务端那一半(2026-11-29 自媒体布局第三回合)。
 *
 * 维护者原话整理:点素材入口不再打开 Finder(它会占窗口槽、跟槽内应用打架);文件夹内容直接在素材管理这一格里
 * 展开 —— 文件名单、双击打开、能复制、能把文件从格子里拖进窗口槽的应用。这一份钉服务端的三条口子:
 * 列(只列一层、隐藏文件不列、文件夹在前)、打开(`open <文件>`)、复制(文件进剪贴板),
 * 范围与 `/files/reveal` 同一份 —— 越界一条命令都不跑。
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { appleScriptQuoted, createRevealService } from '../src/server/reveal.ts'

const dirs: string[] = []
afterEach(() => { while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true }) })

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'wb-browse-'))
  dirs.push(root)
  const assets = join(root, '运营', '素材', '脚本')
  mkdirSync(join(assets, '第三期'), { recursive: true })
  writeFileSync(join(assets, '口播稿.md'), '…')
  writeFileSync(join(assets, 'b-roll.mp4'), '…')
  writeFileSync(join(assets, '.DS_Store'), '')
  const outside = mkdtempSync(join(tmpdir(), 'wb-browse-out-'))
  dirs.push(outside)
  writeFileSync(join(outside, '别人的.txt'), '…')
  const ran: string[][] = []
  const service = createRevealService({
    roots: [join(root, '项目根')],
    listedPaths: async () => [assets],
    runCommand: async (cmd) => { ran.push([...cmd]); return { ok: true, stdout: '' } },
  })
  return { assets, outside, ran, service }
}

describe('列一个素材文件夹', () => {
  it('★ 只列一层:文件夹在前,隐藏文件不列,带绝对路径与类型', async () => {
    const { assets, service } = setup()
    const out = await service.list?.(assets)
    expect(out?.ok).toBe(true)
    if (out?.ok !== true) return
    expect(out.entries.map(one => [one.name, one.kind])).toEqual([['第三期', 'dir'], ['b-roll.mp4', 'file'], ['口播稿.md', 'file']])
    expect(out.entries[0]?.path).toMatch(/第三期$/)
    expect(out.truncated).toBe(false)
  })

  it('素材文件夹里的子文件夹也列得出来(在列出来的那几条之内)', async () => {
    const { assets, service } = setup()
    expect((await service.list?.(join(assets, '第三期')))?.ok).toBe(true)
  })

  it('★ 越界(既不在扫描根、也不在列出来的素材文件夹里)不列', async () => {
    const { outside, service } = setup()
    const out = await service.list?.(outside)
    expect(out?.ok).toBe(false)
  })
})

describe('打开与复制', () => {
  it('★ 打开 = 用默认应用开那个文件(open <文件>,不是 open -R 弹 Finder)', async () => {
    const { assets, ran, service } = setup()
    expect((await service.open?.(join(assets, '口播稿.md')))?.ok).toBe(true)
    expect(ran).toHaveLength(1)
    expect(ran[0]?.[0]).toBe('open')
    expect(ran[0]?.[1]).toMatch(/口播稿\.md$/)
    expect(ran[0]).not.toContain('-R')
  })

  it('★ 复制 = 把文件放进剪贴板(到窗口槽的应用里粘贴)', async () => {
    const { assets, ran, service } = setup()
    expect((await service.copy?.(join(assets, 'b-roll.mp4')))?.ok).toBe(true)
    expect(ran[0]?.slice(0, 2)).toEqual(['osascript', '-e'])
    expect(ran[0]?.[2]).toMatch(/^set the clipboard to \(POSIX file ".*b-roll\.mp4"\)$/)
  })

  it('越界的打开 / 复制一条命令都不跑', async () => {
    const { outside, ran, service } = setup()
    expect((await service.open?.(join(outside, '别人的.txt')))?.ok).toBe(false)
    expect((await service.copy?.(join(outside, '别人的.txt')))?.ok).toBe(false)
    expect(ran).toEqual([])
  })

  it('路径里的引号与反斜杠在 AppleScript 里转义', () => {
    expect(appleScriptQuoted('/a/"b"\\c')).toBe('"/a/\\"b\\"\\\\c"')
  })
})
