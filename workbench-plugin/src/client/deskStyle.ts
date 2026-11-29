/**
 * 「今日待办 · 目标」与「AI 工具使用成本」两格的样式(2026-11-29 自媒体布局第三回合)。
 *
 * 独占 `ben-wb__agenda*` 与 `ben-wb__aicost*` 两个前缀、单独一个文件(理由同 pipelineStyle.ts)。
 * 照做产品:只读 Mono 令牌;悬停只换底色 .12s;按钮 / 输入框用本体 `wb-ui-*`(组件里),这里只管排布。
 * 「没办成」那几句照做产品 monoStyle 外层那一组(左 2px 语义红线、soft 底、语义红字)。
 * 金字塔是她点名要的立体图(3D 变形只用在那一处,不自己转、没有光效);做产品模板不会出现这两格。
 */
export const DESK_STYLE = `
.ben-wb__agenda { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.ben-wb__agenda-body { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(140px, 1fr); gap: 14px; }
.ben-wb__agenda-todos { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.ben-wb__agenda-add { display: flex; gap: 6px; }
.ben-wb .ben-wb__agenda-add .wb-ui-field { flex: 1 1 auto; width: auto; }
.ben-wb__agenda-sec-h {
  margin: 0; padding-bottom: 4px; display: flex; align-items: baseline; justify-content: space-between;
  border-bottom: var(--wb-hair) solid var(--wb-line); font-size: var(--wb-t3); font-weight: 600; color: var(--wb-ink);
}
.ben-wb__agenda-count { font-weight: 400; color: var(--wb-faint); }
.ben-wb__agenda-none { margin: 4px 0 0; font-size: var(--wb-t4); color: var(--wb-faint); }
.ben-wb__agenda-list { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.ben-wb__agenda-item {
  display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: var(--wb-r-field);
  font-size: var(--wb-t3); color: var(--wb-ink); transition: background-color .12s ease;
}
.ben-wb__agenda-item:hover { background: var(--wb-soft); }
.ben-wb__agenda-item[data-dragging="true"] { background: var(--wb-field); }
.ben-wb__agenda-item[data-done="true"] .ben-wb__agenda-title { text-decoration: line-through; color: var(--wb-faint); }
.ben-wb .ben-wb__agenda-grip {
  flex: none; padding: 0 2px; border: 0; background: transparent; color: var(--wb-faint);
  font-size: var(--wb-t4); cursor: grab; touch-action: none; user-select: none;
}
.ben-wb .ben-wb__agenda-grip:active { cursor: grabbing; }
.ben-wb__agenda-title { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.ben-wb__agenda-tag { flex: none; font-size: var(--wb-t5); font-weight: 600; color: var(--wb-ink); }
.ben-wb__agenda-goals { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding-left: 12px; border-left: var(--wb-hair) solid var(--wb-line); }
.ben-wb__agenda-goal { display: flex; flex-direction: column; gap: 4px; }
.ben-wb__agenda-goal-k { font-size: var(--wb-t4); color: var(--wb-sub); }
.ben-wb__agenda-goal-note { font-size: var(--wb-t5); color: var(--wb-faint); }
.ben-wb .ben-wb__agenda-err, .ben-wb .ben-wb__aicost-err, .ben-wb .ben-wb__agenda-goal-note[role="alert"] {
  margin: 0; padding: 7px 10px; border-left: 2px solid var(--dsw-alias-state-error-primary); background: var(--wb-soft);
  color: var(--dsw-alias-state-error-primary); font-size: var(--wb-t3);
}

.ben-wb__aicost { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.ben-wb__aicost-body { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; }
.ben-wb__aicost-viz { min-height: 0; display: flex; flex-direction: column; align-items: stretch; gap: 8px; }
.ben-wb__aicost-empty { margin: 0; font-size: var(--wb-t3); color: var(--wb-sub); }
.ben-wb__aicost-stage {
  flex: 0 0 auto; height: 150px; display: grid; place-items: center; perspective: 640px;
  border-radius: var(--wb-r-field); cursor: grab; touch-action: none; user-select: none;
}
.ben-wb__aicost-stage:active { cursor: grabbing; }
.ben-wb__aicost-stage:focus-visible { outline: 2px solid var(--wb-ink); outline-offset: 2px; }
.ben-wb__aicost-pyramid { position: relative; transform-style: preserve-3d; }
.ben-wb__aicost-face { position: absolute; left: 0; clip-path: polygon(50% 0, 100% 100%, 0 100%); backface-visibility: hidden; }
.ben-wb__aicost-legend, .ben-wb__aicost-records { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.ben-wb__aicost-legend li, .ben-wb__aicost-records li { display: flex; align-items: center; gap: 8px; font-size: var(--wb-t3); color: var(--wb-ink); }
.ben-wb__aicost-swatch { flex: none; width: 8px; height: 8px; border-radius: 2px; }
.ben-wb__aicost-tool { flex: none; min-width: 48px; }
.ben-wb__aicost-bar { flex: 1 1 auto; height: 6px; border-radius: 99px; background: var(--wb-soft); overflow: hidden; }
.ben-wb__aicost-bar i { display: block; height: 100%; border-radius: inherit; }
.ben-wb__aicost-num { margin-left: auto; font-variant-numeric: tabular-nums; }
.ben-wb__aicost-pct { flex: none; min-width: 36px; text-align: right; color: var(--wb-faint); font-variant-numeric: tabular-nums; }
.ben-wb__aicost-sum { padding-top: 4px; border-top: var(--wb-hair) solid var(--wb-line); font-weight: 600; }
.ben-wb__aicost-ledger { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
.ben-wb__aicost-form { display: flex; flex-wrap: wrap; gap: 6px; }
.ben-wb .ben-wb__aicost-form .wb-ui-field { width: auto; flex: 1 1 90px; }
.ben-wb__aicost-date { flex: none; color: var(--wb-sub); font-variant-numeric: tabular-nums; }
.ben-wb .ben-wb__aicost-del {
  flex: none; padding: 0 6px; border: 0; border-radius: var(--wb-r-chip); background: transparent;
  color: var(--wb-faint); cursor: pointer; transition: background-color .12s ease;
}
.ben-wb .ben-wb__aicost-del:hover { background: var(--wb-soft); color: var(--wb-ink); }
`
