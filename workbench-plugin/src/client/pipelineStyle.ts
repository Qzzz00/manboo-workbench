/**
 * 「内容流水线」与中间大区切换条的样式(2026-11-28,自媒体布局重建)。
 *
 * 独占 `ben-wb__pipeline*` 与 `ben-wb__stage-switch` 两个前缀、单独一个文件,理由同 `topicDeckStyle.ts`:
 * `style.ts` 常年被好几张卡同时改着。颜色只用本体令牌(Mono 那一套黑白灰 + surface 微光),
 * 不新造颜色、不带紫(维护者 10-13「自媒体布局的所有紫色改成黑白灰」)。
 *
 * 字号比底部那几格高一档(维护者:主区要看得清):卡片标题走 `--wb-t2`、阶段名走 `--wb-t1`。
 * 做产品模板不会出现这两样东西 —— 这些规则在那边一条都命中不了。
 */
export const PIPELINE_STYLE = `
.ben-wb__stage-switch { display: flex; gap: 4px; flex: 0 0 auto; padding: 0 2px 8px; }
.ben-wb .ben-wb__stage-switch button {
  padding: 4px 12px; border: 1px solid var(--wb-surface-line); border-radius: 999px;
  background: transparent; color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: var(--wb-t3); cursor: pointer;
}
.ben-wb .ben-wb__stage-switch button[aria-selected="true"] {
  background: var(--wb-surface-raised); border-color: var(--wb-surface-edge);
  color: var(--dsw-alias-label-primary); font-weight: 600;
}

.ben-wb__pipeline { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.ben-wb__pipeline-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex: 0 0 auto; }
.ben-wb__pipeline-today { margin: 0; display: flex; align-items: baseline; gap: 8px; font-size: var(--wb-t2); color: var(--dsw-alias-label-primary); }
.ben-wb__pipeline-today-k { font-size: var(--wb-t4); color: var(--dsw-alias-label-tertiary); letter-spacing: .04em; }
.ben-wb .ben-wb__pipeline-new {
  margin-left: auto; padding: 5px 12px; border: 1px solid var(--wb-surface-edge); border-radius: 8px;
  background: var(--wb-surface-raised); color: var(--dsw-alias-label-primary);
  font: inherit; font-size: var(--wb-t3); cursor: pointer;
}
.ben-wb .ben-wb__pipeline-new:hover { background: var(--wb-surface-hover); }

.ben-wb__pipeline-form { display: flex; flex-wrap: wrap; gap: 6px; flex: 0 0 auto; }
.ben-wb .ben-wb__pipeline-form input, .ben-wb .ben-wb__pipeline-form select {
  padding: 5px 8px; border: 1px solid var(--wb-surface-line); border-radius: 6px;
  background: var(--wb-surface-soft); color: var(--dsw-alias-label-primary); font: inherit; font-size: var(--wb-t3);
}
.ben-wb .ben-wb__pipeline-form input:not([type="date"]) { flex: 1 1 260px; }
.ben-wb .ben-wb__pipeline-form button {
  padding: 5px 12px; border: 1px solid var(--wb-surface-edge); border-radius: 6px;
  background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: var(--wb-t3); cursor: pointer;
}

.ben-wb__pipeline-empty { margin: 0; font-size: var(--wb-t2); color: var(--dsw-alias-label-secondary); }

.ben-wb__pipeline-cols { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.ben-wb__pipeline-col {
  min-height: 0; display: flex; flex-direction: column; gap: 8px; padding: 10px;
  border: 1px solid var(--wb-surface-line); border-radius: 12px; background: var(--wb-surface-soft);
}
.ben-wb__pipeline-phase {
  margin: 0; display: flex; align-items: baseline; justify-content: space-between;
  font-size: var(--wb-t1); font-weight: 600; color: var(--dsw-alias-label-primary);
}
.ben-wb__pipeline-count { font-size: var(--wb-t3); font-weight: 400; color: var(--dsw-alias-label-tertiary); }
.ben-wb__pipeline-none { margin: 0; font-size: var(--wb-t3); color: var(--dsw-alias-label-tertiary); }
.ben-wb__pipeline-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; overflow-y: auto; min-height: 0; }
.ben-wb .ben-wb__pipeline-card {
  width: 100%; display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; text-align: left;
  border: 1px solid var(--wb-surface-line); border-radius: 10px; background: var(--wb-surface-raised);
  color: var(--dsw-alias-label-primary); font: inherit; cursor: pointer;
}
.ben-wb .ben-wb__pipeline-card:hover { background: var(--wb-surface-hover); border-color: var(--wb-surface-edge); }
.ben-wb__pipeline-title { font-size: var(--wb-t2); line-height: 1.45; font-weight: 600; }
.ben-wb__pipeline-meta { display: flex; flex-wrap: wrap; gap: 6px 10px; font-size: var(--wb-t3); color: var(--dsw-alias-label-secondary); }
.ben-wb__pipeline-stage { color: var(--dsw-alias-label-tertiary); }
.ben-wb__pipeline-meta [data-kind="overdue"] { color: var(--dsw-alias-label-primary); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }
.ben-wb__pipeline-meta [data-kind="published"] { color: var(--dsw-alias-label-tertiary); }

.ben-wb__pipeline-deck { min-width: min(880px, 80vw); max-height: 72vh; overflow: auto; }

/* 弹层里指挥台整段被裁掉(2026-11-29 真机):card--fill 与 topics-scroll 那套
   「flex:1 + min-height:0 + overflow:hidden」是为看板格(高度有界)写的;
   弹层高度由内容撑,这套会把滚动区压成 0 高、只看得见底部那句流程提示。
   弹层自己滚(上面的 max-height:72vh),里层放开交给内容。 */
.ben-wb__pipeline-deck .ben-wb__card--fill { flex: none; height: auto; }
.ben-wb__pipeline-deck .ben-wb__topics-scroll { flex: none; overflow-y: visible; }
/* 列里列表同样是 flex:1 1 0 + min-height:0:在弹层的 auto 高度链里会塌成 0,
   只剩列头(2026-11-29 真机第二轮)。 */
.ben-wb__pipeline-deck .ben-wb__topics-list { flex: none; overflow-y: visible; }
`
