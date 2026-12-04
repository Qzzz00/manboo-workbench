import '@testing-library/jest-dom/vitest'
import {it,expect} from 'vitest'
import {render,screen,cleanup} from '@testing-library/react'
import {AcquaintanceMessage} from '../src/client/firstrun/AcquaintanceMessage.tsx'
it('复用真实 Markdown 渲染器，支持层级、表格、代码和安全链接',()=>{
 const {container}=render(<AcquaintanceMessage text={'# 标题\n\n**重点**和*强调*\n\n- 第一项\n  - 子项\n\n1. 步骤\n\n> 引用\n\n`变量`\n\n```js\nconst x = 1\n```\n\n[链接](https://example.com)\n\n| 项 | 值 |\n|---|---|\n|甲|乙|'} />)
 expect(screen.getByRole('heading',{name:'标题'})).toBeInTheDocument();expect(container.querySelector('strong')).toHaveTextContent('重点');expect(container.querySelector('em')).toHaveTextContent('强调');expect(container.querySelector('table')).toBeInTheDocument();expect(container.querySelector('blockquote')).toHaveTextContent('引用');expect(container.querySelector('pre')).toBeInTheDocument();expect(screen.getByRole('link',{name:'链接'})).toHaveAttribute('href','https://example.com');cleanup()
})
it('分段增长不重建整个消息容器；完成时正确解析未闭合语法',()=>{
 const {container,rerender}=render(<AcquaintanceMessage text={'第一段\n\n**逐步'} streaming />);const root=container.firstChild
 rerender(<AcquaintanceMessage text={'第一段\n\n**逐步完成**\n\n- 要点'} streaming />)
 expect(container.firstChild).toBe(root);expect(screen.getAllByText('第一段')).toHaveLength(1)
 rerender(<AcquaintanceMessage text={'第一段\n\n**逐步完成**\n\n- 要点'} />);expect(container.querySelector('strong')).toHaveTextContent('逐步完成');cleanup()
})
