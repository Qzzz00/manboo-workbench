# CLAUDE.md

先读同目录的 `AGENTS.md`:仓库规矩、红线、凭据纪律都在那里,这里不重复。本文件只放 Claude 独有的一条:心跳(现在不用 Claude 报,见下)。

## 心跳(2026-11-30 第五回合补充:改由 Mac 侧探测代发,Claude 这边不用再报)

第五回合原方案是 Claude 在虚拟机里自己 curl 到 Mac:8791。实测不通:虚拟机直连局域网被沙箱拦(exit 7),
走出网代理被白名单拦(403 Connection blocked by network allowlist)。所以改成**工作台服务端自己看**:
`workbench-plugin/src/server/claudeMacWatch.ts` 每 20 秒用辅助功能只读一眼 Claude 桌面 App 的窗口
(只认「停止」键与「允许 / 拒绝」这类批准键,不读会话内容),代报 在干活 / 在等你 / 空闲;App 没开 3 分钟后显示读不到。

**Claude 在这个仓库里干活时不用发心跳**,也别再尝试从虚拟机连 Mac 的 8791(连不上,也不要换路去绕)。
