/**
 * 「内容流水线」与中间大区切换条的样式(2026-11-28,自媒体布局重建)。
 *
 * 独占 `ben-wb__pipeline*` 与 `ben-wb__stage-switch` 两个前缀、单独一个文件,理由同 `topicDeckStyle.ts`:
 * `style.ts` 常年被好几张卡同时改着。做产品模板不会出现这两样东西 —— 这些规则在那边一条都命中不了。
 *
 * ## 2026-11-29 第二回合:照做产品
 *
 * 维护者:「按做产品的方式来设计交互，点击按钮要非常流畅, 感觉不到卡顿」。所以这里只读 Mono 那一套令牌
 * (`tokens.ts` 的色板与尺寸刻度、`style.ts` 的字号阶),不读材质层 / 点缀色那几层间接变量;
 * 唯一的例外是「没办成」那一句,照做产品用宿主那个语义红(monoStyle 外层那一组,10-21 拍板语义色保留);
 * 没有动画、变形、渐变、外发光;悬停只换底色 / 字色,.12s(同 `uiStyle.ts` 的 `wb-ui-btn`)。
 * - 切换条照做产品的页签(`monoStyle.ts` 的 `.ben-wb__viewswitch`):灰字,选中那一个黑字加粗、下面一条发丝线;
 * - 卡片照做产品的「软底块」:`--wb-soft` 底、无描边,悬停换 `--wb-field`(同设置里的跳转键);
 * - 按钮与输入框直接用本体那一套组件类(`wb-ui-btn` / `wb-ui-field`,PipelineModule.tsx),这里只管排布。
 * 用例 client-ops-skin-product-20261129 逐条钉着上面这几样。
 *
 * 字号比底部那几格高一档(维护者:主区要看得清):卡片标题走 `--wb-t2`、阶段名走 `--wb-t1`。
 */
export const PIPELINE_STYLE = `
.ben-wb__stage-switch { display: flex; gap: 18px; flex: 0 0 auto; padding: 0 2px 8px; }
.ben-wb .ben-wb__stage-switch button {
  padding: 2px 0; border: 0; border-radius: 0; background: transparent; box-shadow: none;
  color: var(--wb-faint); font-size: var(--wb-fs-body); cursor: pointer; transition: color .12s ease;
}
.ben-wb .ben-wb__stage-switch button:hover { color: var(--wb-ink); }
.ben-wb .ben-wb__stage-switch button[aria-selected="true"] {
  color: var(--wb-ink); font-weight: 600; box-shadow: inset 0 -1px 0 var(--wb-ink);
}

.ben-wb__pipeline { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.ben-wb__pipeline-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex: 0 0 auto; }
.ben-wb__pipeline-today { margin: 0; display: flex; align-items: baseline; gap: 8px; font-size: var(--wb-t2); color: var(--wb-ink); }
.ben-wb__pipeline-today-k { font-size: var(--wb-t4); color: var(--wb-faint); letter-spacing: .04em; }
.ben-wb .ben-wb__pipeline-new { margin-left: auto; }

.ben-wb__pipeline-form { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex: 0 0 auto; }
.ben-wb .ben-wb__pipeline-form .wb-ui-field { width: auto; flex: 0 1 auto; }
.ben-wb .ben-wb__pipeline-form .ben-wb__pipeline-form-title { flex: 1 1 260px; }

.ben-wb__pipeline-empty { margin: 0; font-size: var(--wb-t2); color: var(--wb-sub); }

.ben-wb__pipeline-cols { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.ben-wb__pipeline-col { min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.ben-wb__pipeline-phase {
  margin: 0; padding-bottom: 6px; display: flex; align-items: baseline; justify-content: space-between;
  border-bottom: var(--wb-hair) solid var(--wb-line);
  font-size: var(--wb-t1); font-weight: 600; color: var(--wb-ink);
}
.ben-wb__pipeline-count { font-size: var(--wb-t3); font-weight: 400; color: var(--wb-faint); }
.ben-wb__pipeline-none { margin: 0; font-size: var(--wb-t3); color: var(--wb-faint); }
.ben-wb__pipeline-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; overflow-y: auto; min-height: 0; }
.ben-wb .ben-wb__pipeline-card {
  width: 100%; display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; text-align: left;
  border: 0; border-radius: var(--wb-r-field); background: var(--wb-soft); box-shadow: none;
  color: var(--wb-ink); cursor: pointer; transition: background-color .12s ease;
}
.ben-wb .ben-wb__pipeline-card:hover { background: var(--wb-field); }
.ben-wb__pipeline-title { font-size: var(--wb-t2); line-height: 1.45; font-weight: 600; }
.ben-wb__pipeline-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: var(--wb-t3); color: var(--wb-sub); }
.ben-wb__pipeline-meta [data-kind="account"] {
  padding: 0 5px; border: var(--wb-hair) solid var(--wb-line); border-radius: var(--wb-r-chip); color: var(--wb-ink);
}
.ben-wb__pipeline-meta [data-kind="account"][data-empty="true"] { border-style: dashed; color: var(--wb-faint); }
.ben-wb__pipeline-stage { color: var(--wb-faint); }
.ben-wb__pipeline-meta [data-kind="overdue"] { color: var(--wb-ink); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }
.ben-wb__pipeline-meta [data-kind="published"] { color: var(--wb-faint); }

.ben-wb__pipeline-deck { min-width: min(880px, 80vw); max-height: 72vh; overflow: auto; }
.ben-wb__pipeline-account { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 12px; font-size: var(--wb-t3); color: var(--wb-sub); }
.ben-wb .ben-wb__pipeline-account .wb-ui-field { width: auto; min-width: 160px; }
/* 「账号没改成」照做产品「没办成」那一句(monoStyle 外层那一组):左 2px 语义红线、soft 底、语义红字。 */
.ben-wb .ben-wb__pipeline-account-err {
  margin: 0; padding: 7px 10px; border-left: 2px solid var(--dsw-alias-state-error-primary); background: var(--wb-soft);
  color: var(--dsw-alias-state-error-primary); font-size: var(--wb-t3);
}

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
