/**
 * 「项目时间带」的样式(2026-11-29 自媒体布局第四回合;独占 `ben-wb__tl*` 前缀,理由同 pipelineStyle.ts)。
 * 照做产品:只读 Mono 令牌;段与「现在」一行的色块由组件按那一家给(工作台「一家一色」那一套,见 timelineModel.ts);
 * 「在等你」那颗红点用宿主语义红。悬停只换描边、.12s;没有动态光效。做产品模板不会出现这一格。
 *
 * 太窄只画色块:每一段自己是尺寸容器(container-type: inline-size),段宽不够两个字就把字藏起来 ——
 * 不用在脚本里量宽度,窗口拉宽拉窄、横竖屏切换都跟着走。
 */
export const TIMELINE_STYLE = `
.ben-wb__tl { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.ben-wb__tl-now { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; font-size: var(--wb-fs-body); color: var(--wb-ink); }
.ben-wb__tl-now-cell { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.ben-wb__tl-now-cell[data-source="ima"] { color: var(--wb-faint); }
.ben-wb__tl-swatch { display: inline-block; width: 10px; height: 10px; border-radius: 3px; }
.ben-wb .ben-wb__tl-dot {
  width: 9px; height: 9px; min-height: 0; padding: 0; border: 0; border-radius: 50%;
  background: var(--dsw-alias-state-error-primary); cursor: pointer;
}
.ben-wb .ben-wb__tl-dot:focus-visible { outline: 2px solid var(--wb-ink); outline-offset: 2px; }
.ben-wb__tl-bar { display: flex; align-items: center; gap: 6px; }
.ben-wb .ben-wb__tl-bar .ben-wb__tl-day { width: auto; flex: 0 0 auto; font-variant-numeric: tabular-nums; }
.ben-wb__tl-today { font-size: var(--wb-fs-meta); color: var(--wb-sub); }
.ben-wb__tl-gap { flex: 1 1 auto; }
.ben-wb__tl-form { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.ben-wb .ben-wb__tl-form .wb-ui-field { width: auto; flex: 0 1 112px; }
.ben-wb .ben-wb__tl-form .ben-wb__tl-form-min { flex-basis: 72px; }
.ben-wb .ben-wb__tl-form .ben-wb__tl-form-what { flex: 1 1 200px; }
.ben-wb .ben-wb__tl-err {
  margin: 0; padding: 7px 10px; border-left: 2px solid var(--dsw-alias-state-error-primary); background: var(--wb-soft);
  color: var(--dsw-alias-state-error-primary); font-size: var(--wb-fs-meta);
}
.ben-wb__tl-empty { margin: 0; font-size: var(--wb-fs-meta); color: var(--wb-sub); }
.ben-wb__tl-grid { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.ben-wb__tl-axis {
  position: relative; flex: 0 0 auto; height: 14px; font-size: var(--wb-fs-source); color: var(--wb-faint);
  border-bottom: 1px solid var(--wb-line);
}
.ben-wb__tl-axis span { position: absolute; top: 0; translate: -50% 0; font-variant-numeric: tabular-nums; }
.ben-wb__tl-axis span:first-child { translate: 0 0; }
.ben-wb__tl-axis span:last-child { translate: -100% 0; }
.ben-wb__tl-row { display: flex; flex-direction: column; gap: 4px; flex: 0 0 auto; }
.ben-wb__tl-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; font-size: var(--wb-fs-body); color: var(--wb-ink); }
.ben-wb__tl-head strong { font-weight: 600; }
.ben-wb__tl-task, .ben-wb__tl-more { font-size: var(--wb-fs-meta); color: var(--wb-sub); }
.ben-wb__tl-lane { position: relative; height: 24px; border-radius: 6px; background: var(--wb-soft); overflow: hidden; }
.ben-wb__tl-nowline { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--wb-faint); pointer-events: none; }
.ben-wb .ben-wb__tl-seg {
  position: absolute; top: 2px; bottom: 2px; min-width: 3px; min-height: 0; padding: 0 5px; border: 0; border-radius: 4px;
  font-size: var(--wb-fs-source); line-height: 20px; text-align: left; white-space: nowrap; overflow: hidden;
  cursor: pointer; container-type: inline-size; transition: box-shadow .12s ease;
}
.ben-wb .ben-wb__tl-seg:hover { box-shadow: inset 0 0 0 1px currentColor; }
.ben-wb .ben-wb__tl-seg:focus-visible { outline: 2px solid var(--wb-ink); outline-offset: 1px; }
.ben-wb .ben-wb__tl-seg[data-manual="true"] { outline: 1px dashed var(--wb-ink); outline-offset: -1px; }
.ben-wb .ben-wb__tl-seg[data-external="true"] { outline: 1px dotted var(--wb-ink); outline-offset: -1px; }
.ben-wb__tl-seg-text { display: block; overflow: hidden; text-overflow: ellipsis; }
@container (max-width: 28px) {
  .ben-wb__tl-seg-text { display: none; }
}
.ben-wb__tl-detail p { margin: 0 0 6px; font-size: var(--wb-fs-body); color: var(--wb-ink); }
.ben-wb__tl-detail .ben-wb__tl-report { font-size: var(--wb-fs-head); line-height: 1.5; }
.ben-wb__tl-detail .ben-wb__tl-note { font-size: var(--wb-fs-meta); color: var(--wb-sub); }
.ben-wb__tl-detail .ben-wb__tl-tag {
  display: inline-block; margin-right: 6px; padding: 0 6px; border: 1px solid var(--wb-line); border-radius: 6px;
  font-size: var(--wb-fs-meta); color: var(--wb-sub);
}
`
