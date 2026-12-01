/*
 * ## 2026-12-01:「收藏网址」的「管理」挪进页签行右端(维护者截图拍板:页签行下那条工具带左侧全空,别留空)
 *
 * 原来管理钮独占一行(.cf-links-bar,flex 到右端),页签行与分区列表之间空出一条。现在撤掉那一行,
 * 管理钮长在页签行里(margin-left:auto 顶到右端),只在收藏页且有条目时出现。
 */
/*
 * ## 2026-11-30:素材入口改「账号树」(维护者拍板:七类平铺分得太细,真机七个文件夹全空)
 *
 * 结构收成 `素材/<账号>/<分类>/`(分类固定三类:脚本 / 图片素材 / 视频素材,本体 OPS_ASSET_CATEGORIES)。
 * 这一格按路径认出账号树:账号一行、点开横展出三类分支、分支上标文件数(读不到就不标,不编数);
 * 路径不带「素材/<账号>/<分类>」两段的(账号、选题、旧布局那几颗平的)照旧平铺,旧布局没换过来之前不空。
 * 浏览 / 双击打开 / 复制 / 拖出那一套一个字没动。
 */
/*
 * ## 2026-11-30:撤掉「整理与图谱」页签
 *
 * 那一页嵌的是本体 FilesModule(graphify 图谱:把项目文件夹画成可点的关系网,
 * 要先装 graphify)。维护者的自媒体流程用不上它,页签撤掉,只留「素材入口 / 收藏网址」。
 * LegacyFilesModule 的 import 留在原地没动 —— 哪天想装回来,加回页签那一颗就行。
 */
/*
 * ## 2026-11-29(自媒体布局第三回合):素材入口在这一格里打开,不再弹 Finder
 *
 * 维护者原话整理:点素材入口会打开 Finder,它占窗口槽、跟槽里的应用打架。改成文件夹内容直接在这一格里展开:
 * 文件名单、双击打开(默认应用)、「复制」(文件进剪贴板,到槽里的应用粘贴)、把文件拖进窗口槽的应用
 * (拖出去的是 text/uri-list 的 file:// 地址 + 纯文本路径);打开着的文件夹记在 localStorage,点别的应用不退回。
 * 服务端三条口子:POST /files/list | /files/open | /files/copy(只认回环,范围同 /files/reveal)。
 */
/*
 * ## 2026-10-21:搬出本体,进用户层(卡「分层第一刀」,设计 docs/设计-分层第一刀-2026-10-21.md)
 *
 * 原来在 workbench-plugin/src/client/air/files.js,编进本体;现在是用户层里的一格小组件,
 * 由本体的加载口(client/userLayer.tsx)按 widget.json 装进来。**逻辑、文案、CSS 一个字没动**,
 * 只换了两处写法:
 *
 * - 顶上那几行 `import … from '../X.tsx'` → `require(…)`:react、react/jsx-runtime 照旧,
 *   本体那几样一律从 `require('@workbench/host')` 拿(那张表在本体 client/userLayerHost.ts);
 * - `export function FilesModule(` → `function FilesModule(`,文件末尾 `module.exports = { FilesModule }`。
 *
 * 下面是这一格搬家之前的全部档案,原样留着。原件存档在 user-layer/原件/air-20261002/(只读)。
 *
 * ## 2026-10-23(分层二刀二):mono 那一层里只服务这一格的规则搬进这份 <style>
 *
 * 本体 monoStyle.ts 那组 .ben-wb .creator-files .cf-* 规则只画这一格的 DOM、本体没有
 * 别的消费者 —— 本体不留双份,整组搬进上面 css 模板的末尾。级联等价的核对与两格
 * 截图对照见 docs/交接-1023-分层二刀二.md。
 */

/*
 * 原件:contrib/air-20261002/src/files.js,2026-10-03 原封不动接入,只做了下面这几处机械替换:
 *
 * - `(0, react_jsx_runtime.jsx)` → `jsx`(1 处)
 * - `(0, react.useState)` → `useState`(6 处)
 * - `function FilesModule(` → `export function FilesModule(`
 * - `LegacyFilesModule` 改成 import ../FilesModule.tsx —— 他原件里那一份 `LegacyFilesModule`就是 0.4.85 本体 FilesModule 的逐字拷贝,源码这边把本体那一份还原回去再 import,不留两份
 *
 * **逻辑、文案、CSS 一个字没动**(缩进也照原件,`css` 那几个模板字符串里的空白是原文)。
 * 要改这一格先改这里 —— `contrib/air-20261002/` 是他交来的原件存档,只读。
 *
 * ## 2026-10-03 之二:紫色点缀色 → 本体点缀色令牌(维护者:「这个紫色的点缀色真是太丑了」)
 *
 * **只换颜色值,布局与别的 CSS 一个字没动。** 换成的是工作台本体现成的那一个 ——
 * `var(--dsw-alias-state-business-primary)`,它在 `client/neutralStyle.ts` 里被重定义成
 * 主文字色(深色主题里是白、浅色主题里是墨),2026-09-24 维护者「改成白色底黑字吧,中性一点,
 * 这是全局的」那一条就是它。带透明度的那几个换成 `color-mix(in srgb,<令牌> N%,transparent)`
 * (N = 原来那两位十六进制折成的百分比);他拿近白的紫当主文字色用的那几处换成
 * `var(--dsw-alias-label-primary)`;实心强调底上的字(.cp-primary / .ct-primary)按
 * neutralStyle.ts 同一条规矩取底色反色 `var(--dsw-alias-bg-base)`。**用变量不写死。**
 * 逐处:
 *
 * - `#b7aae6` ×2 / `#c5b9f1` ×1 → `var(--dsw-alias-state-business-primary)`
 * - `#a391cc0c` → 5% / `#a391cc12` → 7% / `#a391cc18` → 9% / `#a391cc20` → 13% / `#a99ada18` → 9% / `#b7aae644` → 27% / `#b7aae666` ×2 → 40%(都是 `color-mix` 到 transparent)
 *
 * ## 2026-10-22:照评审页 0cf75042 系统文件夹那一格重排(统筹转维护者拍板 16「照稿」)
 *
 * 「素材入口 / 整理与图谱」两颗照旧切页,样子换成带图标的常用位置小钮(\`.folder-shortcuts\`);
 * 「待整理文件 N 项」那一行挪到格头右端「N 项 ›」,点开是「待整理文件」那张居中弹层(本体 \`headerWith\` / \`ui.Dialog\`;
 * 老本体没有就照旧);搜索框带图标、写「搜索 N 项待整理文件」;列表整列可滚,不再先只列 5 条;每行 图标 · 名 · 位置 · ↗;
 * 搜不到画「没有找到匹配项」那一块(带「清除搜索」)。定位逻辑一个字没动。稿里还有一颗「+ 添加文件夹」,本体没有对应的口,不画。
 */
const { useEffect, useState } = require('react')
const { jsx } = require('react/jsx-runtime')
const host = require('@workbench/host')
const { ModuleBox, Dialog, Icon } = host.ui
const { FilesModule: LegacyFilesModule } = host.builtin

        function FilesModule(props) {
            const {box,header,headerWith,headingId,baseUrl,fetchImpl,assetDirs,assetFiles,inbox,veil}=props;
            const h=(type,p,...children)=>jsx(type,{...p,...(children.length?{children:children.length===1?children[0]:children}:{})});
            const [mode,setMode]=useState("library");
            /* 2026-11-29 收藏网址(iPhone 分享流):经 GET /module/data?name=收藏网址 读导入器落的清单,
               一行一条、点行复制链接(给 Kimi 出逐字稿 / 分析用)。读不到就说读不到,不编。 */
            const [links,setLinks]=useState(null);
            useEffect(()=>{if(mode!=="links")return undefined;let live=true;setLinks((prev)=>prev??{loading:true,items:[]});
                (async()=>{const r=await fetchImpl(`${baseUrl}/module/data?name=${encodeURIComponent("收藏网址")}`);const j=await r.json();return j})()
                    .then(j=>{if(!live)return;try{const v=JSON.parse(j.text??"{}");setLinks({items:Array.isArray(v.items)?v.items:[],at:v.updated_at})}catch{setLinks({items:[],error:"清单数据读不出来"})}},
                        e=>{if(live)setLinks({items:[],error:e instanceof Error?e.message:"请重试"})});
                return()=>{live=false}},[mode]);
            async function copyLink(it){try{await navigator.clipboard.writeText(it.url);setFeedback(`已复制链接，发给 Kimi 就能分析「${(it.title??it.url).slice(0,18)}」`)}catch{try{const ta=document.createElement("textarea");ta.value=it.url;document.body.appendChild(ta);ta.select();document.execCommand("copy");ta.remove();setFeedback("已复制链接")}catch(e){setFeedback(`没复制上：${e instanceof Error?e.message:"请重试"}`)}}}
            const linkDate=iso=>{const d=new Date(iso);return Number.isFinite(d.getTime())?`${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`:""};
            /* 2026-11-30 分区 + 管理态:
               - 快捷指令在链接末尾放「分区:某某」,导入器记进条目,这里按分区分组;
                 组头在多于一组时才画(都没分区就不多一个「未分类」的累赘)。
               - 点「管理」进管理态:拖排序(拖到某行=插到它前面并落进它的分区;拖到组头=进那个分区的末尾)、
                 下拉改分区(可新建)、「删」下架。
               - 写回走收件口 POST /links/manage(只认本机回环,同工作台 /collector/* 那道门):
                 把想要的完整顺序+分区整单发过去;没发过去的条目服务端标 removed,
                 留在 items.json 当「见过的哈希」,导入器凭它不重收。失败就还原成本地上一份。 */
            const [manage,setManage]=useState(false);
            const [newZoneFor,setNewZoneFor]=useState("");
            const zoneList=()=>[...new Set((links?.items??[]).map(x=>x.zone).filter(z=>typeof z==="string"&&z!==""))];
            async function syncLinks(next){
                const prev=links.items;
                setLinks({...links,items:next});
                try{
                    const r=await fetch("http://127.0.0.1:8797/links/manage",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({order:next.map(it=>({hash:it.hash,zone:it.zone??""}))})});
                    if(!r.ok)throw new Error(`写回失败(${r.status})`);
                    setFeedback("已存");
                }catch(e){setLinks({...links,items:prev});setFeedback(`没存上：${e instanceof Error?e.message:"请重试"}，清单已还原`)}
            }
            function moveLink(hash,beforeHash,zone){
                const items=(links?.items??[]).slice();
                const from=items.findIndex(x=>x.hash===hash);
                if(from<0)return;
                const [it]=items.splice(from,1);
                let next=it;
                if(zone!==undefined){next={...it};if(zone==="")delete next.zone;else next.zone=zone}
                let at=beforeHash===null?items.length:items.findIndex(x=>x.hash===beforeHash);
                if(at<0)at=items.length;
                items.splice(at,0,next);
                syncLinks(items);
            }
            function dropToZone(zone,hash){
                const items=links?.items??[];
                const zv=zone==="未分类"?"":zone;
                let after=null;
                for(let i=items.length-1;i>=0;i-=1){if((items[i].zone??"")===zv){after=i+1<items.length?items[i+1].hash:null;break}}
                moveLink(hash,after,zv);
            }
            function setZone(it,zone){syncLinks((links?.items??[]).map(x=>{if(x.hash!==it.hash)return x;if(zone===""){const y={...x};delete y.zone;return y}return{...x,zone}}))}
            function removeLink(it){syncLinks((links?.items??[]).filter(x=>x.hash!==it.hash));setFeedback(`已删「${(it.title??it.url).slice(0,18)}」`)}
            const linkRow=(it)=>h("div",{className:"cf-file",key:it.hash,...(manage?{draggable:true,onDragStart:e=>{e.dataTransfer.setData("text/plain",it.hash);e.dataTransfer.effectAllowed="move"},onDragOver:e=>{e.preventDefault();e.dataTransfer.dropEffect="move"},onDrop:e=>{e.preventDefault();const hash=e.dataTransfer.getData("text/plain");if(hash!==""&&hash!==it.hash)moveLink(hash,it.hash,it.zone??"")}}:{})},
                        manage?h("span",{className:"cf-grip","aria-hidden":true},"⠿"):null,
                        h("button",{type:"button",className:"cf-file-main",title:it.url,"aria-label":`复制链接 ${it.title??it.url}`,onClick:()=>copyLink(it)},
                            h("span",{className:"cf-icon"},ico("arrow-up-right")),
                            h("span",{className:"cf-file-copy"},
                                h("span",{className:"cf-file-name"},it.title??it.url),
                                h("span",{className:"cf-file-path"},[it.source,linkDate(it.added_at)].filter(Boolean).join(" · "),it.tags?.length?` · ${it.tags.slice(0,3).join(" / ")}`:""))),
                        manage?(newZoneFor===it.hash
                            ?h("input",{key:"zi",className:"cf-zone-input",autoFocus:true,placeholder:"新分区名，回车定",onKeyDown:e=>{if(e.key==="Enter"&&e.target.value.trim()!==""){setZone(it,e.target.value.trim());setNewZoneFor("")}else if(e.key==="Escape")setNewZoneFor("")}})
                            :h("select",{key:"zs",className:"cf-zone-sel",value:it.zone??"",onChange:e=>{const v=e.target.value;if(v==="__new")setNewZoneFor(it.hash);else setZone(it,v)},"aria-label":`改 ${it.title??it.url} 的分区`},
                                h("option",{value:""},"未分类"),
                                ...zoneList().map(z=>h("option",{key:z,value:z},z)),
                                h("option",{value:"__new"},"＋新分区…")))
                        :h("button",{type:"button",className:"cf-copy","aria-label":`复制 ${it.title??it.url}`,onClick:()=>copyLink(it)},"复制"),
                        manage?h("button",{key:"del",type:"button",className:"cf-copy",onClick:()=>removeLink(it)},"删"):null);
            /* 2026-11-30 分区收纳:默认全收起,点分区行才展开看链接(行上带条数);管理态强制全展开,不然没法跨区拖。 */
            const [openZones,setOpenZones]=useState(()=>new Set());
            function toggleZone(zone){const next=new Set(openZones);if(next.has(zone))next.delete(zone);else next.add(zone);setOpenZones(next)}
            const linksView=()=>{
                const groups=new Map();
                if(links&&!links.loading&&!links.error)for(const it of links.items){const z=typeof it.zone==="string"&&it.zone!==""?it.zone:"未分类";if(!groups.has(z))groups.set(z,[]);groups.get(z).push(it)}
                const rows=[];
                for(const [zone,arr] of groups){if(groups.size>1){const isOpen=manage||openZones.has(zone);rows.push(h("div",{className:`cf-zone${isOpen?" open":""}`,key:`z-${zone}`,role:manage?undefined:"button",tabIndex:manage?undefined:0,"aria-expanded":isOpen,...(manage?{onDragOver:e=>e.preventDefault(),onDrop:e=>{e.preventDefault();const hash=e.dataTransfer.getData("text/plain");if(hash!=="")dropToZone(zone,hash)}}:{onClick:()=>toggleZone(zone),onKeyDown:e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();toggleZone(zone)}}})},h("span",{className:"cf-zone-caret","aria-hidden":true},isOpen?"▾":"▸"),h("span",{className:"cf-zone-name"},zone),h("span",{className:"cf-zone-count"},`${arr.length} 条`)));if(!isOpen)continue}for(const it of arr)rows.push(linkRow(it))}
                return h("div",{className:"cf-browse"},
                feedback&&h("div",{className:"cf-status",role:"status","aria-live":"polite"},feedback),
                !links||links.loading?h("p",{className:"cf-note"},"正在读收藏清单…")
                    :links.error?h("p",{className:"cf-error",role:"alert"},`打不开收藏清单：${links.error}`)
                    :links.items.length===0?empty("还没有收藏网址","在 iPhone 上敲两下背面，选个分区，链接就过来了。","","","list-checks")
                    :h("div",{className:"cf-list",role:"list","aria-label":"收藏网址清单"},...rows))};
            const [query,setQuery]=useState("");
            const [selected,setSelected]=useState("");
            const [feedback,setFeedback]=useState("");
            const [busy,setBusy]=useState(false);
            const [listOpen,setListOpen]=useState(false);
            /* 2026-11-29 自媒体布局第三回合「素材管理格内打开」:点素材入口不再弹 Finder(它会占窗口槽、跟槽里的应用打架)。
               文件夹内容直接在这一格里展开:文件名单、双击打开、能复制(文件进剪贴板,到槽里的应用粘贴)、
               能把文件拖进窗口槽的应用;打开着的那个文件夹记在 localStorage,点别的应用 / 重画都不退回。 */
            const OPEN_KEY="ben-wb:files-open";
            const [openDir,setOpenDir]=useState(()=>{try{const raw=window.localStorage?.getItem(OPEN_KEY);const v=raw?JSON.parse(raw):null;return v&&typeof v.path==="string"&&typeof v.name==="string"?v:null}catch{return null}});
            const [listing,setListing]=useState(null);
            async function post(path,body){const r=await fetchImpl(`${baseUrl}${path}`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});let j={};try{j=await r.json()}catch{}if(!r.ok||j.ok!==true)throw new Error(j.error??"没有响应");return j}
            function remember(dir){try{if(dir)window.localStorage?.setItem(OPEN_KEY,JSON.stringify(dir));else window.localStorage?.removeItem(OPEN_KEY)}catch{}}
            function browse(path,name){const dir={path,name};setOpenDir(dir);remember(dir);setSelected("");setFeedback("")}
            function back(){setOpenDir(null);remember(null);setListing(null);setFeedback("")}
            useEffect(()=>{if(!openDir)return undefined;let live=true;setListing({path:openDir.path,loading:true,entries:[]});
                post("/files/list",{path:openDir.path}).then(j=>{if(live)setListing({path:openDir.path,entries:Array.isArray(j.entries)?j.entries:[],truncated:j.truncated===true})},e=>{if(live)setListing({path:openDir.path,entries:[],error:e instanceof Error?e.message:"请重试"})});
                return()=>{live=false}},[openDir?.path]);
            async function openFile(f){if(busy)return;setSelected(f.path);setBusy(true);try{await post("/files/open",{path:f.path});setFeedback(`已打开「${f.name}」`)}catch(e){setFeedback(`没打开：${e instanceof Error?e.message:"请重试"}`)}finally{setBusy(false)}}
            async function copyFile(f){setSelected(f.path);try{await post("/files/copy",{path:f.path});setFeedback(`已复制「${f.name}」，到窗口槽的应用里粘贴即可`)}catch(e){setFeedback(`没复制上：${e instanceof Error?e.message:"请重试"}`)}}
            function dragFile(e,f){try{e.dataTransfer.setData("text/uri-list",`file://${encodeURI(f.path)}`);e.dataTransfer.setData("text/plain",f.path);e.dataTransfer.effectAllowed="copy"}catch{}}
            const activate=f=>f.kind==="dir"?browse(f.path,f.name):openFile(f);
            const entries=[...Object.entries(assetDirs??{}).map(([name,path])=>({name,path,kind:"dir"})),...Object.entries(assetFiles??{}).map(([name,path])=>({name,path,kind:"file"}))];
            /* 2026-11-30 账号树:素材库从七类平铺收成 `素材/<账号>/<分类>/`(脚本 / 图片素材 / 视频素材)。
               路径长成 `…/素材/<账号>/<分类>` 的进树(按账号分组、点账号展开三类、类上标文件数)。
               2026-12-01(维护者):「账号」「选题」两颗从这格拿掉 —— 它们不是素材,
               各有自己的格(项目时间带 / 选题池)。平铺兜底只留素材根之下的(旧布局那几颗平的),
               旧布局没换过来之前这一格照样不空。 */
            const treeGroups=[];const flatEntries=[];
            for(const f of entries){
                const m=f.kind==="dir"?f.path.match(/\/素材\/([^/]+)\/([^/]+)$/):null;
                if(m){let g=treeGroups.find(g=>g.account===m[1]);if(!g){g={account:m[1],cats:[]};treeGroups.push(g)}g.cats.push({name:m[2],path:f.path})}
                else if(f.path.includes("/素材/"))flatEntries.push(f)}
            const TREE_KEY="ben-wb:files-tree-account";
            const [openAccount,setOpenAccount]=useState(()=>{try{return window.localStorage?.getItem(TREE_KEY)||null}catch{return null}});
            const [counts,setCounts]=useState({});
            function fetchCounts(g){for(const c of g.cats){if(counts[c.path]!==undefined)continue;
                post("/files/list",{path:c.path}).then(j=>{setCounts(prev=>prev[c.path]!==undefined?prev:{...prev,[c.path]:Array.isArray(j.entries)?j.entries.length:0})}).catch(()=>{})}}
            function toggleAccount(g){
                const next=openAccount===g.account?null:g.account;
                setOpenAccount(next);
                try{if(next)window.localStorage?.setItem(TREE_KEY,next);else window.localStorage?.removeItem(TREE_KEY)}catch{}
                if(next)fetchCounts(g)}
            /* 展开态记着了(上次正看着哪个账号),回来那一拍把这棵树的文件数补齐。 */
            useEffect(()=>{if(!openAccount)return undefined;const g=treeGroups.find(g=>g.account===openAccount);if(g)fetchCounts(g);return undefined},[]);
            const all=inbox?.items??[];
            const files=all.filter(f=>!query.trim()||f.name.toLowerCase().includes(query.trim().toLowerCase()));
            const css=`.creator-files{min-height:0;flex:1;display:flex;flex-direction:column;overflow:hidden;color:var(--wb-ink);font-size:12px;line-height:1.6}.creator-files *{box-sizing:border-box}.creator-files button{font:inherit;color:inherit;cursor:pointer}.cf-tabs{flex:none;display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}.cf-tabs button{display:inline-flex;align-items:center;gap:6px;min-height:29px;padding:5px 9px;border:0;border-radius:6px;background:var(--wb-soft);font-size:11px}.cf-tabs button[aria-pressed=true]{font-weight:600}.cf-tabs button:hover{background:var(--wb-field)}.cf-library{min-height:0;flex:1;display:flex;flex-direction:column}.cf-grid{flex:none;display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}.cf-folder{display:inline-flex;align-items:center;gap:6px;min-height:29px;padding:5px 9px;border:0;border-radius:6px;background:var(--wb-soft);font-size:11px}.cf-folder:hover{background:var(--wb-field)}.creator-files [data-selected=true]{font-weight:600}.creator-files button:disabled{cursor:wait;opacity:.6}.cf-icon{flex:none;display:flex;color:var(--wb-sub)}.cf-search{flex:none;display:flex;align-items:center;gap:7px;margin-bottom:6px;padding:6px 9px;border-radius:6px;background:var(--wb-soft);color:var(--wb-sub)}.cf-search input{flex:1;min-width:0;padding:0;border:0;outline:none;background:transparent;color:var(--wb-ink);font:400 11px/1.5 var(--wb-font)}.cf-search input::placeholder{color:var(--wb-faint)}.cf-list{min-height:0;flex:1;overflow:auto;scrollbar-width:thin}.cf-file{display:flex;align-items:center;gap:10px;width:100%;min-width:0;padding:10px 0;border:0;border-bottom:var(--wb-hair) solid var(--wb-line);border-radius:0;background:transparent;text-align:left}.cf-file:last-child{border-bottom:0}.cf-file:hover .cf-file-name{text-decoration:underline}.cf-file-copy{min-width:0;flex:1}.cf-file-name{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;font-weight:500}.cf-file-path{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:3px;color:var(--wb-faint);font-size:10px}.cf-arrow{flex:none;display:flex;color:var(--wb-faint)}.cf-status{flex:none;margin:0 0 10px;padding:7px 10px;border-left:2px solid var(--wb-line);background:var(--wb-soft);font-size:11px;overflow-wrap:anywhere}.cf-status small{display:block;margin-top:3px;color:var(--wb-faint);font-size:10px}.cf-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;min-height:95px;padding:18px 14px;text-align:center}.cf-empty>svg{width:22px;height:22px;margin-bottom:3px;color:var(--wb-faint)}.cf-empty strong{font-size:13px;font-weight:600}.cf-empty p{max-width:280px;margin:0;color:var(--wb-sub);font-size:11px;line-height:1.7}.cf-empty button{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:4px 9px;border:var(--wb-hair) solid var(--wb-line);border-radius:6px;background:transparent;font-size:11px}.cf-error{flex:none;margin:12px 0 0;padding:7px 10px;border-left:2px solid var(--dsw-alias-state-error-primary);background:var(--wb-soft);color:var(--dsw-alias-state-error-primary);font-size:11px}.cf-zone{flex:none;margin:12px 0 0;padding:0 2px;color:var(--wb-faint);font-size:10px;font-weight:600;letter-spacing:.08em}.cf-grip{flex:none;color:var(--wb-faint);cursor:grab;font-size:12px}.cf-zone-sel{flex:none;max-width:88px;padding:2px 4px;border:var(--wb-hair) solid var(--wb-line);border-radius:5px;background:var(--wb-soft);color:var(--wb-sub);font-size:10px}.cf-zone-input{flex:none;width:88px;padding:2px 6px;border:var(--wb-hair) solid var(--wb-line);border-radius:5px;background:var(--wb-field);color:var(--wb-ink);font-size:10px}
/* 2026-10-23(分层二刀二):本体 monoStyle 里只服务这一格的那组规则搬进来(本体不留双份)。
   原在 STYLE 约 2/3 处;选择器都带 .ben-wb 前缀、特异度高于上面本组件自己的单子类规则,
   落点从「STYLE 里」换到「这份 <style> 里」胜家逐条不变。 */
.ben-wb .creator-files .cf-tabs{gap:6px;margin-bottom:12px}
.ben-wb .creator-files .cf-tabs button{display:inline-flex;align-items:center;gap:6px;min-height:29px;padding:5px 9px;border:0;border-radius:6px;background:var(--wb-soft);box-shadow:none;color:var(--wb-ink);font-size:11px;font-weight:400}
.ben-wb .creator-files .cf-tabs button:is(.active,[aria-pressed=true],[aria-selected=true],[data-on=true]){color:var(--wb-ink);font-weight:600;box-shadow:none}
/* 2026-12-01(维护者截图拍板):「管理」挪进页签行右端,原来页签行下独占一行的工具条撤掉,不留空带。 */
.ben-wb .creator-files .cf-tabs .cf-manage{margin-left:auto;padding:3px 9px;border:var(--wb-hair) solid var(--wb-line);border-radius:6px;background:transparent;color:var(--wb-sub);font-size:10.5px}
.ben-wb .creator-files .cf-tabs .cf-manage:hover{background:var(--wb-field)}
.ben-wb .creator-files>div>p.cf-note:first-child{display:none}
.ben-wb .creator-files .cf-file-head strong{color:var(--wb-ink);font-size:11px;font-weight:400}
.ben-wb .creator-files .cf-file-head .cf-note{color:var(--wb-sub);font-size:11px;font-weight:400;letter-spacing:0}
.ben-wb .creator-files .cf-search{min-height:0;margin-bottom:6px;padding:6px 9px;border:0;border-radius:6px;background:var(--wb-soft);color:var(--wb-ink);font-size:11px}
.ben-wb .creator-files .cf-file{gap:10px;padding:10px 0;border:0;border-bottom:var(--wb-hair) solid var(--wb-line);border-radius:0;background:transparent;box-shadow:none}
.ben-wb .creator-files .cf-file:last-child{border-bottom:0}
.ben-wb .creator-files .cf-file-name{color:var(--wb-ink);font-size:11.5px;font-weight:500}
.ben-wb .creator-files .cf-file-path{margin-top:3px;color:var(--wb-faint);font-size:10px;opacity:1}
.ben-wb .creator-files .cf-icon{width:16px;height:16px;color:var(--wb-sub)}
.ben-wb .creator-files .cf-arrow{width:12px;height:12px;color:var(--wb-faint);font-size:12px}
/* 2026-11-29 格内打开:一行 = 主按钮(单击选中、双击 / 回车打开)+「复制」;能拖的行拿手型。 */
.ben-wb .creator-files .cf-file{display:flex;align-items:center}
.ben-wb .creator-files .cf-file[draggable=true]{cursor:grab}
.ben-wb .creator-files .cf-file-main{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:10px;padding:0;border:0;background:transparent;text-align:left}
.ben-wb .creator-files .cf-file[data-selected=true] .cf-file-name{font-weight:600}
.ben-wb .creator-files .cf-copy{flex:none;padding:2px 8px;border:var(--wb-hair) solid var(--wb-line);border-radius:6px;background:transparent;color:var(--wb-sub);font-size:11px;transition:background-color .12s ease}
.ben-wb .creator-files .cf-copy:hover{background:var(--wb-soft);color:var(--wb-ink)}
.ben-wb .creator-files .cf-browse{min-height:0;flex:1;display:flex;flex-direction:column;gap:8px;overflow-y:auto}
.ben-wb .creator-files .cf-browse-head{display:flex;align-items:center;gap:10px}
.ben-wb .creator-files .cf-back{padding:4px 9px;border:0;border-radius:6px;background:var(--wb-soft);font-size:11px}
.ben-wb .creator-files .cf-back:hover{background:var(--wb-field)}
.ben-wb .creator-files .cf-browse-name{font-size:12px;font-weight:600}
/* 2026-11-30 账号树:账号一行 + 展开的三类分支;文件数读不到就不标(不编数)。 */
.ben-wb .creator-files .cf-tree{flex:none;display:flex;flex-direction:column;gap:2px;margin-bottom:12px}
.ben-wb .creator-files .cf-account-head{display:flex;align-items:center;gap:6px;width:100%;min-height:29px;padding:5px 9px;border:0;border-radius:6px;background:var(--wb-soft);color:var(--wb-ink);font-size:11.5px;font-weight:600;text-align:left}
.ben-wb .creator-files .cf-account-head:hover{background:var(--wb-field)}
.ben-wb .creator-files .cf-account-head .cf-icon{transition:transform .12s ease}
.ben-wb .creator-files .cf-account-head[aria-expanded=true] .cf-icon{transform:rotate(90deg)}
.ben-wb .creator-files .cf-branches{display:flex;flex-direction:column;gap:2px;margin:2px 0 6px 16px;padding-left:12px;border-left:var(--wb-hair) solid var(--wb-line)}
.ben-wb .creator-files .cf-branch{display:flex;align-items:center;gap:6px;min-height:26px;padding:4px 8px;border:0;border-radius:6px;background:transparent;color:var(--wb-ink);font-size:11px;text-align:left}
.ben-wb .creator-files .cf-branch:hover{background:var(--wb-soft)}
.ben-wb .creator-files .cf-count{margin-left:auto;color:var(--wb-faint);font-size:10px}`;
            const ico=name=>Icon?h(Icon,{name,size:16}):null;
            const fileIcon=kind=>ico(kind==="dir"?"folder":"file-text");
            const row=f=>h("div",{className:"cf-file","data-kind":f.kind,"data-selected":selected===f.path,draggable:f.kind==="file",onDragStart:e=>dragFile(e,f)},
                h("button",{type:"button",className:"cf-file-main",title:f.path,"aria-label":f.name,onClick:()=>setSelected(f.path),onDoubleClick:()=>activate(f),onKeyDown:e=>{if(e.key==="Enter"){e.preventDefault();activate(f)}}},h("span",{className:"cf-icon"},fileIcon(f.kind)),h("span",{className:"cf-file-copy"},h("span",{className:"cf-file-name"},f.name),f.hint!==false&&h("span",{className:"cf-file-path"},f.path))),
                f.kind==="file"&&h("button",{type:"button",className:"cf-copy","aria-label":`复制 ${f.name}`,onClick:()=>copyFile(f)},"复制"));
            const browseView=()=>h("div",{className:"cf-browse"},
                h("div",{className:"cf-browse-head"},h("button",{type:"button",className:"cf-back",onClick:back},"← 素材入口"),h("strong",{className:"cf-browse-name"},openDir.name)),
                feedback&&h("div",{className:"cf-status",role:"status","aria-live":"polite"},feedback),
                !listing||listing.loading?h("p",{className:"cf-note"},"正在读这个文件夹…")
                    :listing.error?h("p",{className:"cf-error",role:"alert"},`打不开这个文件夹：${listing.error}`)
                    :listing.entries.length===0?empty("这个文件夹是空的","把素材放进来，这里就列出来。","","","folder")
                    :h("div",{className:"cf-list",role:"list","aria-label":`${openDir.name} 里的文件`},...listing.entries.map(f=>row({...f,hint:false}))),
                listing?.truncated&&h("p",{className:"cf-note"},"只列了前 300 项"));
            const empty=(title,hint,action,onAction,icon)=>h("div",{className:"cf-empty"},ico(icon),h("strong",{},title),h("p",{},hint),action&&h("button",{type:"button",onClick:onAction},action,Icon&&h(Icon,{name:"arrow-right"})));
            const head=headerWith&&Dialog?headerWith(h("button",{type:"button",onClick:()=>setListOpen(true)},`${all.length} 项`,Icon?h(Icon,{name:"chevron-right"}):" ›")):header;
            return h(ModuleBox,{...box},h("section",{className:"ben-wb__card ben-wb__card--fill","aria-labelledby":headingId},head,h("style",{},css),h("div",{className:"creator-files"},
                h("div",{className:"cf-tabs"},h("button",{type:"button","aria-pressed":mode==="library",onClick:()=>setMode("library")},ico("folder"),"素材入口"),h("button",{type:"button","aria-pressed":mode==="links",onClick:()=>setMode("links")},ico("list-checks"),"收藏网址"),
                    mode==="links"&&links&&!links.loading&&!links.error&&links.items.length>0&&h("button",{type:"button",className:"cf-manage","aria-pressed":manage,onClick:()=>{setManage(!manage);setNewZoneFor("")}},manage?"完成":"管理")),
                mode==="links"?linksView():(openDir?browseView():h("div",{className:"cf-library"},
                    treeGroups.length>0&&h("div",{className:"cf-tree","aria-label":"素材账号树"},...treeGroups.map(g=>h("div",{className:"cf-account",key:g.account},
                        h("button",{type:"button",className:"cf-account-head","aria-expanded":openAccount===g.account,"aria-label":`展开${g.account}`,onClick:()=>toggleAccount(g)},
                            h("span",{className:"cf-icon"},ico("chevron-right")),h("span",{className:"cf-account-name"},g.account)),
                        openAccount===g.account&&h("div",{className:"cf-branches"},...g.cats.map(c=>h("button",{type:"button",className:"cf-branch",key:c.path,title:c.path,"aria-label":`打开${g.account}的${c.name}`,disabled:busy,onClick:()=>browse(c.path,`${g.account} · ${c.name}`)},
                            h("span",{className:"cf-icon"},ico("folder")),h("span",{className:"cf-branch-name"},c.name),
                            counts[c.path]!==undefined&&h("span",{className:"cf-count"},String(counts[c.path])))))))),
                    flatEntries.length>0&&h("div",{className:"cf-grid","aria-label":"素材分类"},...flatEntries.map(f=>h("button",{type:"button",className:"cf-folder",title:f.path,"aria-label":`打开${f.name}`,disabled:busy,"data-selected":selected===f.path,onClick:()=>activate(f)},h("span",{className:"cf-icon"},fileIcon(f.kind)),h("span",{},f.name)))),
                    feedback&&h("div",{className:"cf-status",role:"status","aria-live":"polite"},feedback,h("small",{},selected)),
                    h("label",{className:"cf-search"},ico("scan-search"),h("input",{type:"search",placeholder:`搜索 ${all.length} 项待整理文件`,"aria-label":"搜索待整理文件",value:query,onChange:e=>setQuery(e.target.value)})),
                    files.length?h("div",{className:"cf-list"},...files.map(row)):query.trim()?empty("没有找到匹配项","换一个词，或清除搜索。","清除搜索",()=>setQuery(""),"scan-search"):empty("还没有待整理文件","收件箱里来了新文件，会列在这里。","","","folder"),
                    inbox?.error&&h("p",{className:"cf-error",role:"status"},inbox.error)))
            ),listOpen&&h(Dialog,{title:"待整理文件",onClose:()=>setListOpen(false),...(veil?{veil}:{})},
                all.length?h("div",{className:"cf-list"},...all.map(row)):empty("还没有文件","收件箱里来了新文件，会列在这里。","","","folder"))));
        }

module.exports = { FilesModule }
