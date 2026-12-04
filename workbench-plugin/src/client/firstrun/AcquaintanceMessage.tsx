import { MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives'
const labels = { code: { copyLabel: '复制', copiedLabel: '已复制' }, footnotes: '注释' }
/** 沿用宿主的增量 Markdown 渲染和安全链接处理，局部排版继承应用主题。 */
export function AcquaintanceMessage({text, streaming = false}: {text: string, streaming?: boolean}) {
  return <div className="ben-wb__acq-message"><MarkdownText text={text} streaming={streaming} labels={labels} /></div>
}
