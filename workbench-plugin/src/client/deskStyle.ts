/**
 * 「今日待办 · 目标」与「账户余额」两格的样式(2026-11-29 自媒体布局第三回合;「账户余额」原叫「AI 工具使用成本」,
 * 2026-11-30 第六回合改成余额大数字 + 流水,金字塔与横条图删掉)。
 *
 * 独占 `ben-wb__agenda*` 与 `ben-wb__aicost*` 两个前缀、单独一个文件(理由同 pipelineStyle.ts)。
 * 照做产品:只读 Mono 令牌;悬停只换底色 .12s;按钮 / 输入框用本体 `wb-ui-*`(组件里),这里只管排布。
 * 「没办成」那几句照做产品 monoStyle 外层那一组(左 2px 语义红线、soft 底、语义红字)。
 * 支出徽标与花超了的余额用那一个语义红(配色照旧黑白红,不引新色);做产品模板不会出现这两格。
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

.ben-wb__aicost { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.ben-wb__aicost-head { flex: none; display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 8px 16px; }
.ben-wb__aicost-balance, .ben-wb__aicost-month { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ben-wb__aicost-k { font-size: var(--wb-t4); color: var(--wb-sub); }
.ben-wb__aicost-big {
  font-size: calc(var(--wb-t1) * 2.4); line-height: 1.1; font-weight: 600; color: var(--wb-ink);
  font-variant-numeric: tabular-nums; overflow-wrap: anywhere;
}
.ben-wb__aicost-big[data-negative="true"] { color: var(--dsw-alias-state-error-primary); }
.ben-wb__aicost-months { display: flex; gap: 16px; }
.ben-wb__aicost-mnum { font-size: var(--wb-t2); color: var(--wb-ink); font-variant-numeric: tabular-nums; }
.ben-wb__aicost-empty { margin: 0; font-size: var(--wb-t3); color: var(--wb-sub); }
.ben-wb__aicost-form { flex: none; display: flex; flex-wrap: wrap; gap: 6px; }
.ben-wb .ben-wb__aicost-form .wb-ui-field { width: auto; flex: 1 1 90px; }
.ben-wb__aicost-records {
  flex: 1 1 auto; min-height: 0; overflow-y: auto; list-style: none; margin: 0; padding: 0;
  display: flex; flex-direction: column; gap: 4px;
}
.ben-wb__aicost-records li { display: flex; align-items: center; gap: 8px; font-size: var(--wb-t3); color: var(--wb-ink); }
.ben-wb__aicost-date { flex: none; color: var(--wb-sub); font-variant-numeric: tabular-nums; }
.ben-wb__aicost-badge {
  flex: none; padding: 0 5px; border: var(--wb-hair) solid var(--wb-line); border-radius: var(--wb-r-chip);
  font-size: var(--wb-t5); line-height: 1.6; color: var(--wb-sub);
}
.ben-wb__aicost-badge[data-kind="spend"] { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.ben-wb__aicost-tool { flex: none; min-width: 48px; }
.ben-wb__aicost-num { margin-left: auto; font-variant-numeric: tabular-nums; }
.ben-wb .ben-wb__aicost-del {
  flex: none; padding: 0 6px; border: 0; border-radius: var(--wb-r-chip); background: transparent;
  color: var(--wb-faint); cursor: pointer; transition: background-color .12s ease;
}
.ben-wb .ben-wb__aicost-del:hover { background: var(--wb-soft); color: var(--wb-ink); }
`
