# 更新日志

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.6.5] - 2026-12-26

修复新会话引导页「模型」分页柱状图横轴日期标签排版问题，更新新版界面纯净预览图，并精简文档与统一卡片式毛玻璃表述。

### 修复

- **模型分布图横轴中文日期裁切与粘连**（`src/runtime/home-guide.js`、`test/home-guide.test.mjs`）：
  - 调宽中文日期刻度最小间距，避免右侧倒数第二个日期标签与右对齐末标签紧贴重叠；
  - 对靠近坐标轴左端点的首个非零刻度改用左对齐（`translateX(0%)`），彻底解决首标签被容器裁去首位数字的问题，并补充回归测试用例。

### 文档、文案与预览图

- **更新新版纯净预览图**（`assets/showcase-home-guide.png`、`assets/showcase-conversation.png`、`screenshots.json`、`README.md`）：
  - 新增深色新会话引导仪表盘预览图（含概览指标、26 周主题色活跃热力图、书本等效对照及右下角「模型」分层柱状图浮卡）；
  - 重拍扁平三栏对话预览图，展示「DSH 原生」统一圆角输入栏、实时统计胶囊、右侧工作区文件树及展开态融合模型选择器与物理推理滑条。
- **全面精简 `README.md` 与统一品牌中性文案**（`README.md`、`package.json`、`skin.json`、`locale/*.json`、`src/runtime/i18n.js`）：
  - 精简 `README.md` 中过时描述与底层实现细节，改为面向用户的清晰功能概览；
  - 移除其他产品名借用，统一采用「卡片式扁平毛玻璃皮肤」定位，并将 `ds-bot` 等第三方插件收敛至兼容性说明。

## [0.6.4] - 2026-12-26

新增独立模式新会话引导仪表盘（居中 480px 扁平卡片 + 底部输入框布局）与全局「显示昵称」同步，完整保留 DSH 原生像素鲸鱼跃水彩蛋，并内置零外部依赖的 Host 增量统计引擎与持久化磁盘缓存。

### 新增

- **新会话引导仪表盘（独立模式首页，默认开启）**（`src/runtime/home-guide.js`、`src/css/48-home-guide.css`）：
  - 重排新会话空白首页结构：问候标题与 `480px` 扁平统计卡片水平居中展示，工作区/模式选择行与输入框顺畅落底，兼顾视觉聚焦与原生输入体验；完整保留 DSH 原生像素鲸鱼画布（点击卡片外部空白即可触发跃水动画，卡片内部交互隔离防误触）。
  - **概览页（Overview）**：支持 `全部 / 30 天 / 7 天` 窗口切换，展示 6 项核心指标（会话数、消息数、Token 总量、活跃天数、高峰时段、最常用模型）、26 周主题色活跃热力图（事件委托复用单枚悬浮提示）及 26 本经典著作 Token 等效书本对照（支持独立开关）。
  - **模型页（Models）**：纯 CSS 分层堆叠日柱状图（含纵/横轴刻度，`--is-chart-0..7` 深浅双色板且榜首模型联动主题色）与按用量排序的模型占比列表（默认展示前 6 项，支持展开/收起全部）。
  - **双语分时段问候语**：提供 `按时段变化`（清晨 / 午间 / 下午 / 晚间 / 深夜 5 档中英随机问候）、`固定风格` 与 `宿主原生` 三档切换，未设置昵称时自动回退无称呼自然句式。
- **Host 增量统计引擎与本地持久化缓存**（`src/shared/home-stats-core.js`、`src/host/home-stats.js`、`src/host/index.js`）：
  - 新增 `/api/illuminating-usage/getHomeStats` RPC（独立于余额监控开关运行），直接复用 DSH 原生 `sessionQuery`、`sessionPersistence`（自动过滤 `subagent` / `side` 衍生会话）、`workspaceRegistry` 与可选 `cost-meter/ledger.json`，支持 `当前工作区 / 全部工作区 / 全部会话` 三档统计范围。
  - 完整复刻会话种子重置、`turn/step` 覆盖替换与跨日会话去重；缓存按文件 `{ size, mtimeMs }` 原子写盘至 `$DSH_HOME/state/illuminating-skin/home-stats-cache.json`，活跃会话维护 `nextSeq` 增量游标并分片让出事件循环；Host 不可用时客户端自动降级至 `uiSession` 内存快照。
- **显示昵称同步与设置页选项**（`src/runtime/prefs.js`、`src/runtime/settings-page.js`、`src/runtime/i18n.js`）：
  - 在「设置 → Illuminating Skin → 布局」新增独立的「显示昵称」输入行（支持一键清空）与「新会话引导页」开关及折叠子面板（问候语风格、统计范围、底部书本对照）。
  - 设置昵称后，以非破坏式就地 `Text` 节点补丁同步更新新会话问候语与左侧栏左下角已登录账号显示名（自动跳过未登录「更多」按钮，清空、关闭皮肤或退让时完整还原原文本）。

### 优化与测试

- **全扁平设计门禁零豁免**：`src/css/48-home-guide.css` 全量消费语义变量与新增图表色阶 `--is-chart-0..7`，以 `0` 硬编码颜色纳入 `scripts/design-baseline.json`。
- **单元测试扩充**：新增 `test/home-stats.test.mjs` 与 `test/home-guide.test.mjs` 并扩充 `test/prefs-i18n.test.mjs`，覆盖事件折叠、Cordis 4 严格代理、双语问候、昵称还原与底部输入框 flex 排序回归，测试总量扩充至 71 项。

## [0.6.3] - 2026-12-26

围绕现代扁平化设计语言完成全插件视觉体系与交互体验升级：建立直接映射宿主变量的三层语义 CSS 变量与字号/圆角统一阶梯，新增构建期设计规范静态门禁；重塑三款扁平化彩色卡片（素笺 / 轻雾 / 清廓）、DSH 原生 / Claude 双风格输入栏、设置页四档界面字体切换、左侧栏取消固定持久化与顶部固定、非 DS-Bot 状态原生窗口标题恢复及多项界面一致性修复。

### 新增

- **三款扁平化「彩色卡片」风格（关闭 / 素笺 / 轻雾 / 清廓）**：
  - 替代原有大块实色染色方案，支持在顶栏外观菜单循环切换或在设置页四段式选择器中点选（旧版开启「彩色卡片」的用户自动迁移至「素笺」）：
    - **素笺（Vellum）**：`oklch` 极淡主题色温底纸 + 略深侧栏/底栏层次 + 主题色发丝描边；
    - **轻雾（Mist）**：零模糊高不透明浅透层次，透出顶部光晕，并在全局轻量渲染或系统减少透明度时自动回退至实色素笺；
    - **清廓（Edge）**：保持纯中性高对比主画布 + `1px` 清晰主题色外轮廓环 + 浅染色侧栏/底栏。
- **输入栏双风格切换与纯扁平重构**（设置页「布局 → 输入栏风格」）：
  - 新增 **DSH原生** 风格，将工具栏按钮、统计栏与模型选择器一并纳入整张 `12px` 圆角卡片并对齐主栏底部间距，与 **Claude风格**（单行输入条 + 外置底栏）随时切换；
  - 去除拟物浮雕与大块染色底，改用纯扁平微抬色阶（浅色模式聚焦保持稳定色温不泛白）；左下角 `+` 按钮去除常驻外框（悬停显现）并优化左侧按钮间距。
- **设置页「界面字体」四档切换与字重映射联动**（设置页「布局 → 界面字体」）：
  - 支持 **Google Sans**（默认，内嵌 Google Sans Flex / Google Sans Code）、**跟随宿主**（移除皮肤字体覆写，沿用 DSH 原生外观字体）、**系统默认** 与 **自定义**（独立配置正文与等宽字体栈，输入实时预览并过滤非法 CSS 字符）；
  - 切离 Google Sans 时自动暂停 `weight-map` 并置灰「字重映射」开关，原有开关偏好完整保留。
- **左栏体验增强**：
  - **取消固定持久化**（`src/runtime/sidebar-pins.js`）：持久化用户通过宿主原生菜单取消固定的左栏入口，重启 DSH 不再恢复；
  - **顶部入口吸顶固定**：滚动工作区与会话列表时，工作区上方的入口区域与工具栏固定不动；
  - **底栏对齐与纯图标返回**：修正底部账号按钮左对齐，将「返回 DS Bot」按钮收纳为位于 Remote 右侧的 `26×26px` 纯图标按钮（使用视觉隐藏保留无障碍名称并补充悬停提示）。
- **非 DS-Bot 状态恢复 DSH 原生窗口标题**（`src/runtime/window-title.js`）：
  - 在关闭 DS-Bot 切回经典 Agents（独立模式）时脱离 DS-Bot 对 `<title>` 的持续覆写，恢复 `<会话标题> — DeepSeek Harness` / `DeepSeek Harness` 原生任务栏标题；切回 DS-Bot 模式时自动还原 `DS Bot`。
- **三层语义变量体系、字号/圆角阶梯与构建期设计门禁**：
  - 在 `src/css/00-tokens.css` 建立直接映射宿主 `--dsw-*` 的三层语义变量（表面 `--is-surface-*`、文字 `--is-text-*`、边框 `--is-line*`、语义色 `--is-{accent,good,warn,danger}-{text,bg,line}`、阴影 `--is-shadow-*`）；
  - 统一 5 级字号阶梯（`11 / 12 / 13 / 15 / 20px`）与对齐宿主的 4 级圆角阶梯（`4 / 8 / 12 / 16px` + `999px` 胶囊 + 嵌套公式 `calc(var(--is-r-sm) + 2px)`），皮肤控件字重收敛至两档（`400 / 500`）并补充 `tabular-nums`，设置页与侧栏分隔线统一 `.5px` 极细线；
  - 新增 `scripts/check-design.mjs` 与 `scripts/design-baseline.json`（纳入 `npm run check` 与 `test/design-lint.test.mjs`，零运行时开销），构建期自动校验最小字号、两档字重、圆角阶梯、扁平表面约束及组件硬编码颜色只减不增棘轮。

### 优化

- **去拟物化与静态发光收敛**：移除浮层与模态框顶部白色内高光、顶部渐变底、滑条内凹槽与设置页徽章渐变投影，改用纯色微色温浮层与轻层级阴影；移除顶栏主题色圆点、消息导航刻度、平滑光标及滑条 Max 行的静态外发光。
- **推理滑条默认配色与「最高档特效」整合**：推理滑条默认配色改为「跟随主题色」（已手动选过配色的用户不受影响）；将「最高档振动反馈」整合为「最高档特效」（统一管控微振、档位弹跳、能量扫光与星尘粒子，默认关闭以保持界面扁平）。
- **设置页重组、文案精简与图标统一**：设置页整合为「外观与光效 / 布局 / 模型选择器与推理滑条 / 账户余额与配额监控」四大分组（「全局轻量渲染优化」移至「外观与光效」末项）；全界面统一「主题色」称谓、精简 15 条设置行说明、修正英文句首大写并去除 CCSwitch 下拉框 `★` 符号；`src/runtime/icons.js` 抽取统一 React 图标精灵助手 `spriteIconEl` 并对齐收件箱后备描边线宽。
- **单元测试扩充**：新增 `test/sidebar-pins.test.mjs`、`test/window-title.test.mjs` 与 `test/design-lint.test.mjs`，测试总量扩充至 62 项。

### 修复

- **DS-Bot 输入框宽度与对话内容对齐**：修正 DS-Bot 模式下输入框宽度与气泡内容列宽不一致的问题。
- **交互与对比度细节**：修复顶栏新建会话按钮悬停局部变暗、外观菜单「更多设置…」悬停仅显示半个胶囊形、浅色模式外观提示框文字对比度不足，以及融合上下文弹窗被通用非模态对话框规则误加模糊的问题；修正 `README.md` 胭脂色值勘误（`#C4566E`）。

## [0.6.2] - 2026-12-26

新增融合上下文窗口与完全独立的账户余额/配额监控子系统（零第三方插件与 npm 运行时依赖，覆盖 10 类主流数据源），同步精简设置页分组与交互层级，并修复 Cordis 4 严格代理下的 Host 计时器初始化问题。

### 新增

- **独立 Host 端余额与配额抓取引擎**（`src/host/*`、`src/shared/usage-core.js`）：
  - 基于 DSH 原生 `connection.fetch.register` 与 `connection.rpc.call('/api', 'illuminating-usage/*')` 实现零外部依赖的 Host↔Client 通讯，彻底脱离对 `dsh-usage-state` 的运行时依赖；配置采用原子写盘持久化至 `$DSH_HOME/state/illuminating-skin/usage-config.json`（目录 `0o700` / 文件 `0o600`），所有密钥与 Token 仅留存于 Host 进程内并对错误消息自动脱敏。
  - 开箱内置 10 类数据源适配器：**DeepSeek**（官方 API 余额与登录账号双模式）、**OpenCode Zen Go**、**Antigravity**（本机 `agy usage --json` 与旧版回退，支持多配额池拆分与 AI Credits）、**CCSwitch**（Claude Code 本地只读 SQLite WAL 快照与 null-prototype `node:vm` 安全沙箱）、**OpenAI Codex**（OAuth，自动桥接 `dsh-codex-subscription` 订阅额度）、**Z.ai / 智谱**、**Kimi**、**MiniMax**、**RouterHub** 与 **Sub2API**。
  - 内置请求去重、轮次结束合并刷新、失败保留最近有效快照与最小请求间隔保护（1 分钟预设下自动下调至 45 秒节流，避免网络延迟或计时抖动跳过相邻周期）。
- **融合上下文与余额弹出窗口**：
  - 将当前会话上下文窗口用量（已用占比、压缩次数、进度条与「查看构成」展开详情）与当前模型所属渠道的实时余额、配额进度条、重置倒计时与多池摘要融合至输入框上下文占用环的统一磨砂浮层中，支持一键手动刷新与高/中/低额度警示胶囊。
  - 拆分外层触发器与展开弹窗组件，弹窗闭合态与流式输出期间零多余重绘，并在 DS-Bot 群聊上下文下按需静默隐藏。
- **设置页「账户余额与配额监控」分区**（`src/runtime/settings-usage.js`）：
  - 提供单一总开关「启用账户余额与配额监控」（关闭即停止全部后台轮询并即时恢复 DSH 原生上下文弹窗）、显示剩余/已用百分比切换、自动刷新间隔预设（`1 分钟 / 5 分钟 / 30 分钟 / 仅手动`，默认 `5 分钟`）与预警/告急双阈值（默认 `80% / 95%`）。
  - 提供默认折叠的「渠道详细设置」子面板（折叠行展示 `{ready} / {total} 已就绪` 汇总徽章），展开可查看各渠道只读凭据来源及单独覆盖查询模式、数据源、API 地址、环境变量名、CCSwitch 配置或 `agy` 可执行文件路径；底部附上次同步时间与「立即刷新」按钮。
- **双端零依赖构建与单元测试扩充**：
  - `scripts/build.mjs` 升级为同步编译自包含的 `lib/client.js` 与 `lib/index.js`（自动去重合并 `node:*` 导入），`npm run check` 纳入 `lib/index.js` 语法校验。
  - 新增 `test/usage-bridge.test.mjs` 与 `test/usage-host.test.mjs`（含 Cordis 4 严格 Proxy 回归护栏），测试总量扩充至 48 项。

### 优化

- **设置页分组与文案精简**：将设置页前三组标题精简为「外观」「布局」「输入框」；将上下文弹窗开关与余额监控开关合并为单一总开关，避免重复控制；渠道明细默认折叠以保持设置页首屏紧凑；清理文档与界面文案，统一原生中性表述。

### 修复

- **Cordis 4 严格代理下 Host 初始化失败导致前端报「网络请求失败」**：修复 Host 侧未注入 `timer` 服务时直接探测 `ctx.interval` 触发 `cannot get property "timer" without inject` 进而中断 RPC 路由注册的问题，改用原生 `setTimeout` / `setInterval`（`.unref()` 并在 `ctx.effect` 清理阶段释放），并补充单元测试防止回归。
- **`dsh.client.immediately` 抢先挂载时的连接自动恢复**：客户端存储补充 `ctx.inject(['connection'])` 延迟订阅，在上下文组件早于连接服务完成挂载时自动等待并重试首屏同步。

## [0.6.1] - 2026-12-26

新增独立模式融合模型选择器与物理推理滑条、全局轻量渲染优化与最高档振动独立开关；对齐 DSH 宿主异步提交模型以彻底消除切档闪锁与合成抖动；修复窗口最大化后画面停留在旧尺寸的问题，并大幅精简运行时观察器、门禁与测试体系。

### 新增

- **独立模式融合模型选择器与物理推理滑条**（`src/runtime/model-picker.js`、`src/runtime/model-directory.js`、`src/runtime/effort-engine.js`、`src/css/45-model-slider.css`）：
  - 通过 `conversation.input.right` 无感锚点将独立模式的两级模型菜单整合为单层毛玻璃浮层（原生 `ModelSelect` 隐藏保留以兼容宿主快捷键与状态，DS-Bot 模式保持原生右栏滑条）。
  - 顶部嵌入物理阻尼推理强度滑条（弹簧跟手、刻度棘轮与 Auto 回默认胶囊），提供 3 套视觉主题（`自动双主题`：Codex 蓝紫星尘 / Claude 6 行像素点阵；`跟随极光色`；`统一星尘`）、3 档动画手感（`完整物理` / `快速棘轮` / `简洁直跳`）、3 档刻度点显示（`亮白高亮` / `均匀柔和` / `隐藏`）、3 种切模型档位记忆策略（`按模型记忆` / `跨模型沿用` / `回模型默认`）及「允许 DeepSeek 渠道显示 Off 档」开关。
  - 浮层内置模型搜索（超过 4 个模型自动显示）、渠道分组、行内原生「开启智能体团队协作」开关，并完整托管第三方插件注册的 `conversation.input.model.options` 与 `.pane` 扩展子页面。
  - 检测到独立插件 `dsh-codex-effort-slider` 时自动暂挂避让避免双滑条冲突，同时在设置页提供「强制由本皮肤接管模型菜单」开关。
- **全局轻量渲染优化与最高档振动开关**：
  - 在「设置 → Illuminating Skin → 外观与光效」新增「全局轻量渲染优化」（`lightRender` / `data-is-light-render="on"`）：实时关闭全局 `--dsw-menu-backdrop-filter` 与浮层毛玻璃模糊，简化全屏 5 层极光渐变与重阴影，隐藏滑条星空/扫光/外光晕、停止 Claude 闲置点阵 rAF 循环并跳过 WAAPI 图层提升，显著降低 GPU 合成负载。
  - 在「模型选择器与推理滑条」新增「最高档振动反馈」（`effortShake`），可独立开关切入最高思考强度时的面板微振与档位弹跳反馈。

### 优化与精简

- **对齐 DSH 宿主最小视觉提交模型，消除切档闪锁与卡顿**：
  - 参照 DSH 宿主 `dir.select(payload)` 直接异步提交机制，移除冗余的提交队列、7 档退避重试、轮询超时与 `nativeBtn` 观察器，改用 25 行非阻塞乐观更新层（切档即刻响应，不再灰化列表、闪现禁用光标或显示底部等待旋转器）；配合墙钟子步进弹簧物理与 `React.memo` 隔离次级区块重绘，彻底消除切思考强度时的 300–600ms 锁定感与合成峰值。
- **运行时观察器与过度防御精简**：
  - `smooth-caret.js` 移除整卡片子树 `foreignObserver` 全量遍历与兼容状态机，改为仅监听当前聚焦输入框的 4 项属性。
  - `weight-map.js` 复用共享 `dom-bus` 的 `mode` / `yield` 订阅，移除独立 `bodyObserver` / `yieldObserver` 与多重缓存；`glow-switcher.js` 与 `settings-page.js` 移除重复主题监听、`cloneNode` 检查与冗余轮询。
- **门禁、测试与 CI 轻量化**：
  - 移除耗时的 Playwright 浏览器回归脚本（`scripts/browser-regression.mjs`）及 10 项高耦合 DOM Mock 测试，保留 4 组核心纯逻辑单元测试（`composer-dock`、`dom-bus`、`effort-engine`、`prefs-i18n`，37 项用例约百毫秒完成）。
  - 精简 `scripts/check-css.mjs`、`scripts/check-package.mjs`、`package.json` 脚本及 `.github/workflows/ci.yml`（单 Node 22 任务执行 `npm run check` + `npm test`）。

### 修复

- **窗口最大化后界面卡死在原窗口尺寸**：为全屏背景与卡片伪元素补充 `contain: paint style`（`src/css/10-canvas-overlays.css`、`src/css/20-cards-layout.css`、`src/css/55-ds-bot.css`），修复 Chromium/Electron 合成层在窗口最大化时未随视口重新栅格化导致画面停留在旧尺寸的问题。

## [0.6.0] - 2026-12-24

三阶段架构、性能与原生体验全面升级：零依赖源码模块化与自动化 CI、流式零重排性能治理、全栏位统一 8px 卡片系统、原生「设置 → Illuminating Skin」分区、双模式平滑输入光标、`uiSession` 按会话 ID 精准投影直读、DSH 原生图标集复用及多表面兼容。

### 新增

- **原生「设置 → Illuminating Skin」分区**（`settings.section` / `settings.section.icon`）：
  - 提供总开关（一键停用/恢复整套皮肤而无需卸载，关闭或退让时设置页保持可用）、主题切换、6 色预设与自定义发光取色、彩色卡片、标题进入顶栏（低频项收归设置页）、字重映射热启停、平滑输入光标开关与兼容状态徽章、底部统计栏 3 档显示模式与行内二次确认的「恢复默认设置」。
  - 状态条实时展示版本号、当前渲染模式、检测表面、实际统计来源（`实时投影` / `混合来源` / `DOM 回退` / `原生显示` / `已暂停`）及光标暂停/让位状态；遇其他完整皮肤退让时显示明确原因提示。
  - 通过响应式偏好存储（`prefs.js`）实现设置页、顶栏 `.is-glow` 快捷菜单与跨窗口 `storage`（含删除/清空/重置）实时同步；存储不可写时在当前窗口无感降级为内存态。
  - `.is-glow` 快捷菜单精简移除低频「标题进入顶栏」开关，底部新增「更多设置…」入口，兼容 DSH 与 DS-Bot 八种语言（中/英/日/西/法/德/俄/葡）带快捷键提示的账号菜单并直达 `Illuminating Skin` 分区。
- **平滑输入光标（默认开启可关）**：
  - 覆盖独立模式与 DS-Bot 双模式的 Lexical `[data-composer-input]`，配色跟随 `--is-glow-rgb`（深色附轻柔光晕），同行 GPU 丝滑移动、纵向换行瞬切，免疫聊天气泡滚动。
  - 精准对齐 DSH `DraftEditorRuntime` 段落末尾插入点，在选中命令标签（含按住退格触发）、输入法组合态、选区非折叠、禁用编辑、系统开启「减弱动态效果」、窗口失焦或检测到外来 `data-*caret*` 插件时第一时间恢复原生光标；CSS 静态门禁锁定 `caret-color: transparent` 永不无条件生效。
- **`uiSession` 实时统计投影直读 + 3 档显示模式**：
  - 通过可选子注入 `ctx.inject(['uiSession'])` 订阅 `sessionStats` 与 `tokenUsage` 投影，按主会话 ID 严格匹配；未标识容器、侧边对话（`[data-sidechat]`）、嵌入会话或投影缺失时自动回退各自输入框的原生统计，切换会话零串台。
  - 缓存命中率与宿主高精度口径完全一致（部分命中自动保留必要小数位，如 `99.9%` / `99.99%`，仅全部命中显示 `100%`）。
  - 支持在设置页切换 `精简`（默认）/ `仅图标` / `完整` 三档模式，始终保持模型选择器最右，窗口变窄时按「三项统计图标化 → 模型图标化 → 双行工具栏」三级平滑降级。
- **DSH 原生图标集复用与多表面兼容**：
  - 通用 UI 图标统一迁移至 `#dsw-icon-*` sprite（自动跟随 `ui-theme` 图标包与 `currentColor`），仅保留鲸鱼品牌标、DS-Bot 收件箱托盘回退与声波/停止动效为自绘例外，并由 `test/icons.test.mjs` 锁定。
  - 新增 `surface.js` 首帧检测 Windows / macOS / Linux 桌面端与 Web Profile，消除非 Windows 表面下全屏右栏顶距与 `body > .is-glow` 右侧偏移。
- **商店清单与国际化规范**：补齐 `dsh.client.immediately: true`、`skin.json`、180×180 PNG 图标、`locale/zh.json` & `locale/en.json`、`engines.dsh` / `compatibility`（`>=0.2.2-rc.1 <0.5.0-0`），内置中英文界面随 `<html lang>` 自动切换。

### 变更与性能优化

- **零依赖模块化重构与自动化 CI**：将单文件拆分为 `src/fonts/`、`src/css/`（10 片）、`src/runtime/`（16 模块）与零依赖构建脚本 `scripts/build.mjs`，构建产物 `lib/client.js` 保持完全自包含、`lib/index.js` 保持空实现；配套静态门禁（`check-css` / `check-package`）、55 项 Node 单元测试、离线 Chromium 浏览器回归与 GitHub Actions CI（`src/`、`scripts/`、`test/`、`.github/` 不打入 14 文件运行包）。
- **流式零重排与观察器治理**：
  - 引入共享每帧调度器 `dom-bus.js`，全树 `document.body` 子树观察器由 8 个降至 **1 个**，顶层 `body:has()` 由 18 条降至 **0 条**，精准过滤纯 `[data-chat-flow]` 流式消息增删。
  - 解耦 `composer-dock.js` 文案格式化与布局测算，流式速度刷新与消息追加期间的皮肤折叠写入与 rAF 同步布局均降至 **0 / 0**。
  - 专注 **Standalone + DS-Bot** 双模式，检测到 `dsh-claude-style` / `dsh-islands-ui` / 皮肤中心外部皮肤时彻底静默退让并无痕清理全部副作用（移除旧版会污染退让/卸载态的通用 `composer-guard`）。
- **统一 8px 卡片系统与光学/微交互打磨**：
  - 抽离统一卡片视觉令牌，将主栏、原生右栏、全屏右栏、DS-Bot 详情抽屉 `.bt-panel`、Better Sidebar 底栏工作台 `[data-dsh-bottom-panel]` 与 DSH 原生 `[data-shell-bottom]` 全部统一为 `16px` 圆角、发丝内描边环与 `8px`（`4px + 4px`）玻璃分隔槽。
  - 修复 `[data-composer-card]` 的 `isolation: isolate` 模糊截断，补充正圆/胶囊 `corner-shape: round`、语义化模糊分级（`16/24/28px`）、`contain: strict` 隔离、GPU 合成弹入与弹簧开关动效，并完整尊重宿主/DS-Bot/Better Sidebar 原有过渡与 `prefers-reduced-motion` / `prefers-reduced-transparency`。

### 修复

- **底栏与主栏重叠及双底栏共存**：主栏玻璃底衬改为直接响应 `--dsh-sidebar-height` 并按原生 Inspector 实占空间动态调整工作台，彻底消除底栏与主栏融合、开合动画短暂交叠、全屏切换交叠、屏幕键盘弹出挤压与 Inspector 双底栏重叠（全流程最小间距 ≥ `6.68px`，稳定态与拖拽态严格 `8px`）。
- **顶栏外观菜单遮挡与矮窗截断**：将 `.is-glow__menu` 提升挂载至 `document.body`（`position: fixed; z-index: 1102`），不再被 DS-Bot 托管设置页遮挡；矮窗口下支持菜单内部滚动。
- **发送等待期间停止按钮无法点击**：双 `_primary` 按钮并存时将发送进度转为外围进度环且不拦截指针事件，保留停止按钮完整可点击区域（独立与 DS-Bot 双模式通过）。
- **语音代理禁用 60Hz 空转与无效状态**：修复禁用态自触发死循环（60 帧回调 60 → **0**），请求/转写/反馈态隐藏代理按钮以保留宿主原生操作。
- **长模型名截断与极窄输入框交叠**：依据实际触发器字体、盒模型与最大宽度测算，窄窗切长模型后拉宽可完整展开；极窄宽度（260–300px）自动切换双行工具栏，拉宽自动恢复单行。
- **隐藏旧会话右栏跨会话误判与生命周期泄漏**：主卡片改读所属 `AppFrame` 原生属性，隔离隐藏后台会话的右栏状态；修复 `brand-menu` `window.blur` 监听泄漏、`pill.title` 卸载未还原、`weight-map` 同规则数/原位 CSSOM 修改缓存失效及停用冷启动残留 `data-is-band-off` 问题。

## [0.5.9] - 2026-12-24

独立模式输入框底部恢复会话统计与 token 用量两个原生按钮，重构右侧排列顺序并支持窄宽优先收起文字。

### 变更

- **输入框右侧工具区重排（独立模式）**：
  - 将模型选择菜单（`[data-slot="conversation.input.model"]`）固定在工具行最右侧，上下文占用环与恢复后的两个统计按钮依次紧贴在其左侧，排列顺序为 `会话统计 → token 用量 → 上下文 → 模型选择（最右）`。
  - 兼容宿主内联 `display: contents` 插槽：对非空 `[data-slot="conversation.input.model"]` 设为 `display: inline-flex!important` 以承载左侧预留边距（`--is-comp-dock-reserve`），并保持 `[data-composer-dock]` 作为卡片兄弟节点通过 CSS Anchor Positioning 与 `--is-comp-dock-right` 动态贴齐模型左缘，不搬动 React DOM、完整保留原生点击详情弹窗。
- **统计按钮文字精简**：
  - 新增 `formatActivityStat()` / `formatUsageStat()` 与第 10 个运行时 effect `mountComposerDock()`：会话统计仅展示生成速度（如 `277 tok/s`，无速度时仅显示图标），token 用量统一展示为 `xxxM tok / 97%`（兼容中/英/日/西语，单侧缺失时只展示已有项）。
  - 通过 `data-is-stat-text` 属性与 CSS `::after` 渲染精简文案而不改写 React 文本节点，并将完整原始统计同步到按钮 `title` 供悬停查看。
- **窄宽两级自适应折叠**：
  - 宽度不足时优先为 `[data-composer-dock]` 标记 `data-is-dock-compact`，将会话统计、token 用量、上下文三个按钮同步折叠为 `24px` 紧凑图标，保留模型选择器完整文字；极窄时再通过 `data-is-model-compact` 将模型选择器折叠为图标，避免与左侧工具区重叠，拉宽后自动恢复展开。

## [0.5.8] - 2026-12-02

适配 `ds-bot@0.4.5` 左栏标题占位、顶栏工具栏（收件箱与未读角标）及分组列表悬停竖线，并加固热重载 DOM 残留清理。

### 变更

- **`ds-bot@0.4.5` 顶栏工具按钮适配**：
  - 顶栏工具组调整为语义键 `搜索 → 收件箱 → 新建`（与 `ds-bot@0.4.5` `.bt-side-top` 顺序一致，自动忽略旧缓存中失效的「新建分组」文件夹图标，并内置三个按钮的回退 SVG）。
  - `sourceTool()` 改按 `.bt-ib-trigger`（折叠态 rail 自动回退 `.bt-leftcol-foot-rail`）与多语言标签匹配（排除 `.bt-update` / `.bt-side-collapse`），并在旧版 `ds-bot <= 0.3.x` 无 `.bt-ib-trigger` 时自动回退到「新建分组」。
  - `syncTools()` 同步收件箱的 `aria-current="page"` 激活态高亮、`data-has`、未读角标 `.is-bot-tool__badge` 与动态 `aria-label` / `title`，同时扩展 `mountBrandMenu()` 观察属性过滤（`aria-current` / `data-has` / `aria-label`）。

### 修复

- **`ds-bot@0.4.5` 左栏主 Bot 头像上移与顶栏重叠**：`ds-bot@0.4.5` 在 Windows 标题栏下将 `.bt-leftcol` 顶部内边距归零并改由 `.bt-side-top` 占位，而本皮肤 B1 模式隐藏 `.bt-side-top`；现为 `html[data-is-brand="bot"] body[data-is-mode="bot"] .bt-leftcol[data-left="open"]` 显式补回 `padding-top: var(--bt-top-clearance, var(--dsh-windows-titlebar-height, 40px))`（不影响 `rail` / `drawer` 模式，兼容 `ds-bot <= 0.3.x`）。
- **`ds-bot@0.4.5` 左栏分组展开悬停竖线重叠头像**：隐藏 `.bt-sec .bt-sec-body-in::before`，移除压在 Bot / 群聊头像左缘的 `1.5px` 竖向引导线。
- **`ds-bot@0.4.5` rail 模式下点击顶栏搜索无响应**：`activateTool()` 由判定 `.bt-leftcol` 改为判定 `.bt-leftcol[data-left="open"]`，确保 rail 折叠态也能正常临时展开并触发源按钮。
- **热重载残留节点重叠防护**：`apply(ctx)` 挂载前先移除残留的 `[data-dsh-plugin="illuminating-skin"]` 节点，防止 DSH 热重载未清理旧实例时出现新旧 `.is-brand` / `.is-bot-tools` 重叠。

## [0.5.7] - 2026-11-21

精简顶栏「更多对话视图（`···`）」溢出菜单、修复无插件 / 空白新会话时右上角按钮重叠，并补充市场展示截图。

### 新增

- **顶栏「更多对话视图（`···`）」精简与按需显隐**：
  - 隐藏 `[role="menu"][class*="_viewsMoreMenu"]` 中由 `entry-customization` 注入的「浏览更多插件」「创建你的插件」及其上方分隔线（并兜底隐藏空菜单），左栏「更多」与右栏菜单完全不受影响。
  - 新增第 9 个运行时 effect `mountViewsMore(ctx)`，对比 `slots.entries('conversation.view')`（联动 `configForms.developerTools.enabled` 是否启用 `trajectory`）与顶栏可见标签数量；全部视图均已展示时自动隐藏 `···`（`data-is-views-more-empty`），窗口变窄或视图溢出时即时恢复，独立模式 `mountHeaderBand()` 同步刷新 `--is-band-tabs-half`。
- **市场展示截图**：新增 6 色顶部发光斜向叠放图（`assets/showcase-themes.png`）、完整对话主界面图（`assets/showcase-conversation.png`）与 `screenshots.json`。

### 修复

- **空白新会话 / 无第三方插件时右上角按钮重叠**：`findGlowHost()` 在无 `[class*="_headerUtilities"]` 时优先挂载至 `[data-conversation-header-corner]` 并追加到右栏开关右侧（保持 `8px` 间距并锁定 `.is-glow__chev` 为 `8×8px`），待 `_headerUtilities` 出现后自动迁回；`mountHeaderBand()` 同步为 `body > .is-glow` 保留右侧宽度兜底，避免外观圆点与右栏开关重叠。

## [0.5.6] - 2026-11-21

统一独立模式与 `dsh-claude-style`（`cs` 模式）的 Windows 左上角品牌菜单与按钮组，补齐模式切换与顶栏搜索按钮，并移除与宿主重复的自建左栏入口收起（S3）。

### 新增

- **标题栏接管扩展至 `dsh-claude-style`（`cs` 模式，Windows）**：
  - Windows 非全屏下，左上角品牌标签（`.is-brand` + 「应用 / 编辑」原生下拉）与按钮组接管范围由独立模式扩展至 `cs` 模式，排列顺序为「品牌下拉 | 收起左栏 | 搜索 | 新会话」。
  - 启用 `dsh-claude-style` 且处于 Windows 非全屏标题栏时，在「收起左栏」与「新会话」之间挂载搜索按钮（`.is-cs-search`，仅 `cs` 模式显示），点击调用 claude-style 的搜索面板；同时隐藏左栏内重复的 `.dsh-claude-search-trigger-icon` 所在入口与 `search-slot`（保留 DOM 可点击触发）。
  - 抬升收起左栏、搜索、新会话三个按钮的层序至 `z-index: 45`（压过 claude-style 的顶栏层 `30` 与 `sidebar-peek` 悬停层 `40`），移除 claude-style 的旋转 `::before` 加号并恢复宿主 `16px` 新会话图标。
  - 将 `cs` 下未展开的原生 `[data-windows-menu]` 锚定在三按钮右侧 `1px` 处并在布局变化时安全派发 `resize`，让 claude-style 的 `headerBand`（`menuRight`）自动避让三个按钮。
- **品牌下拉首项模式切换（S2e / B3）**：仅在 `ds-bot` 插件运行时出现——普通与 `cs` 界面顶部新增「DS-Bot模式」（点击 `.bt-return` 切回 bot 界面）；bot 界面顶部新增「经典Agents模式」（驱动 ds-bot 账号菜单切回 Agent 界面，左栏收起时自动临时展开后点击）。

### 变更

- **新会话按钮移进标题栏（S2c，Windows）**：宿主 `button._newSession` 在展开 / 收起两态统一固定在标题栏内（独立模式位于 `+34px`，`cs` 模式位于 `+68px`），收起左栏前后位置不变，消除收起态下的错位重复按钮；独立模式会话标题左缘改对齐至新会话按钮右侧。
- **移除 claude-style 的界面切换按钮**：隐藏左上角的 `.dsh-claude-surface-switch`，DS-Bot 与经典 Agent 切换统一收口到品牌下拉菜单首项。
- **左栏顶部空隙对齐（S2d）**：`_newSessionRow` 高度与外边距归零消掉空行盒；展开态左栏首行距标题栏统一为 `12px`（独立模式 `padding-top: 0` + `4 + 8`，`cs` 模式显式 `padding-top: 12px`，与 `ds-bot` 一致）。
- **统一顶栏按钮样式与悬浮提示（`.is-band-tip`）**：收起左栏、搜索、新会话三按钮统一 `28×28` 尺寸、圆角与悬停底色；插件补绘的悬浮提示改为单胶囊 `<kbd>` + `+` 结构，与宿主 `ShortcutKeys`（`Ctrl+X`）一致。
- **移除插件自建左栏入口收起（S3）**：DSH 0.2.2-rc.5 已原生提供「从左侧栏取消固定」与「更多」菜单，移除 `mountPanelOverflow`、`.is-panels*` 样式与 `data-is-panel-hidden`；`apply()` 首次启动一次性清理历史 `dsh-illuminating-skin:sidebar-hidden` 缓存，运行时 effect 精简为 8 个。

### 修复

- **品牌按钮与下拉菜单字体**：`.is-brand` / `.is-brand-menu` / `.is-brand-menu__item` 强制使用 T1 字体栈，修复 `ds-bot` 界面「DS Bot」品牌按钮及下拉菜单文字回落系统字体的问题（注：「应用 / 编辑」二级菜单由主进程 `Menu.buildFromTemplate().popup()` 原生绘制，仍使用系统字体）。

## [0.5.5] - 2026-11-21

字体与字重改用「Google Sans Flex + Google Sans Code + Noto Sans SC」排版方案。字号不变。

### 新增

- **字体**：界面字体栈为 `"Google Sans Flex","Google Sans","Noto Sans SC",system-ui,…`，代码字体栈为 `"Google Sans Code","Noto Sans SC",ui-monospace,…`；同时写入 `--dsw-font-family` / `--dsh-font-family-text(-default)` / `--ds-font-family-code` / `--dsh-font-family-code(-default)`，claude-style 的字体变量也改为同一套。
  - 页面 CSP 只允许 `font-src data:`（远程地址与插件目录文件实测 404），Google Sans Flex / Code 的拉丁子集以 base64 内嵌。Flex 用 fontTools 实例化：opsz 固定 18，保留 wdth 92–100、wght 100–1000、ROND 0–20、slnt −10–0，体积 1MB → 139KB。
  - 中文使用本机思源黑体可变版（Noto Sans SC，wght 100–900），不内嵌。
- **字重与可变轴**（排版块 T1）：正文 350、`"ROND" 0,"slnt" 0,"wdth" 92`、`no-contextual`、antialiased；h1/h2 550 + ROND 20 + wdth 100，h3–h6 550 + wdth 94；加粗 `max(600, 490)`（英文 wght 轴 490）；斜体用 slnt −10；代码恢复整数字重与 `font-variation-settings:normal`；图标字体不受影响。
- **宿主字重换算**（`mountWeightMap()`）：运行时扫描页面样式表，把写死的字重换算到阶梯（300→250、400→350、500→450、600→550、700/bold→650、800/900→850），输出到放在 head 末尾的 `<style id="dsh-illuminating-skin-weights">`；样式表增删、改写或 `<link>` 加载时以 rAF 合并重新扫描。代码与图标规则跳过。
- **表单控件**：`button` / `input` / `select` / `textarea` 继承正文的可变轴与连字设置（零特异性，只覆盖浏览器默认重置）。

### 变更

- 插件自身元素的字重按同一阶梯换算（品牌标签、编辑侧栏标题、外观提示、bot 标题胶囊、左栏分区标题）。

## [0.5.4] - 2026-11-15

标题栏与左栏整理（独立模式、ds-bot 界面）。

### 新增

- **品牌标签进标题栏**（独立模式、Windows）：插件自绘品牌按钮（复制宿主品牌图形并缓存，左栏收起时也能显示），放在标题栏最左侧；点击不再新建会话，而是展开「应用 / 编辑」下拉。原生菜单栏（preload 的 `[data-windows-menu]` shadow host）移出屏幕，选中下拉项时把它挪到该项右侧并点击真实按钮，原生菜单行为不变。原生菜单关闭后等待 250ms 再决定是否收起下拉，避免关闭菜单的那次点击穿透到左栏。
- **收起左栏后的标题栏**（独立模式）：收起按钮移到品牌右侧；收起后布局不变，不显示宿主的新建会话按钮，会话名紧跟收起按钮；主栏卡片左右各留 8px。
- **左栏入口收进「更多」**（独立模式）：参照 claude-style 的「编辑侧栏」，隐藏的入口按 aria-label 记在 localStorage，在「更多」菜单顶部用宿主菜单项的类名克隆出来；末尾加「编辑侧栏…」勾选对话框。
- **ds-bot 标题栏**（Windows）：品牌按钮为宿主原版 DeepSeek 鲸鱼（`FishLogo` 路径内联为常量）+「DS Bot」，同一套「应用 / 编辑」下拉；收起左栏、新建分组、搜索、新建按钮放在其右，后三个由插件自建、点击转给 ds-bot 原按钮，左栏收起时临时展开完成操作再收回。
- **ds-bot 会话标题进标题栏**：`.bt-head` 固定在标题栏、按左右按钮组之间的空隙居中，胶囊 28px；ds-bot 原有的悬停切换、箭头与点击打开详情全部保留。群聊目标进度栏留在主栏顶部，收起时按内容宽度、展开时按面板宽度，始终以主栏中心定位，主栏宽度变化（打开右侧详情）时通过 ResizeObserver 重新居中。

### 修复

- **ds-bot 左栏收起后被误判为普通视图**：模式判断原先只看 `.bt-leftcol`，ds-bot 收起左栏时会卸载它，导致标题栏换成普通视图布局、找不到左栏按钮。现在 `.bt-leftcol` 或 `.bt-head` 任一存在即为 bot 模式，并观察子树变化。
- **「打开侧边栏」图标不居中**：ds-bot 往收起按钮里塞的更新圆点改为浮在右上角，不再挤偏图标。
- ds-bot 左栏收起时主栏卡片左侧只剩 4px，改为与右侧一致的 8px。

### 变更

- 外观按钮的悬停提示由原生 title「顶部发光颜色」改为与宿主一致的提示框「外观」。
- 紧凑左栏间距略放宽：入口行 30px、会话行 28px、分组间距 6px、账号行 34px；新会话行去掉底色与外框，与入口同列对齐。
- ds-bot 左栏整体上移，主 Bot 卡片顶部距标题栏约 12px。

## [0.5.3] - 2026-11-14

输入框与语音输入整理、ds-bot 输入框统一，以及标题栏两处修复。

### 新增

- **输入框浮雕与缓冲**（独立模式、ds-bot）：输入条用 ds-bot 同款浮雕（柔和投影 + 内侧顶边高光），浅色 / 深色各一套；输入框座位的不透明底色上方留 16px 由透明到卡片色的渐变，对话滚到这里淡出。彩色卡片下终点为卡片色。
- **两态提交按钮**（独立模式）：没有内容时显示发光色声波图标，有内容时换成箭头，每次切换播放一次缩放 + 旋转的弹出动画。
- **语音输入按钮**：宿主内置语音输入插件（`dsh-experimental-voice-input-bundle`）启用时，输入条内提交按钮左侧出现圆形麦克风，宿主工具行里的麦克风隐藏；按钮只把点击转给宿主按钮，录音、停止、引擎未就绪时的设置对话框、识别与报错全部走宿主流程。录音时按钮变红闪动，录音条占满工具行，停止键与输入条右缘对齐（暂时隐藏占用环）。插件停用时不显示麦克风，ds-bot 自带的 Web Speech 麦克风也一并隐藏。
- **ds-bot 输入框**：改成与独立模式相同的结构：单行输入条（宿主输入色、发光色聚焦光圈）、工具在下方一行、麦克风与提交 / 语音对话按钮在右下角；底部不再透明。群聊（没有语音对话按钮）在没有内容时显示声波状态的提交按钮。
- **ds-bot 回到底部按钮**：恢复宿主样式（34px 浮动圆按钮，靠对话栏右侧）。

### 修复

- **右栏按钮点不动**（独立模式）：视图标签外框是窗口拖动区，宽度只避开了右栏按钮的右边缘，正好盖住这个 28px 的按钮，系统把点击当成拖动窗口。外框宽度改为避开右侧控件的左边缘（`--is-band-clear-right`）。
- **右栏打开时工具行挤乱**（独立模式）：工具行各项按原宽排列，不再被压成竖排；宽度不超过 600px 时隐藏计费胶囊与提示词增强，右侧组不会伸出卡片。

### 变更

- **标题与主栏对齐**（独立模式）：会话名不再紧跟原生菜单，而是与主栏内容左对齐；左栏收起或拖动宽度时跟着移动（ResizeObserver 观察主栏）。
- **紧凑左栏间距略放宽**：入口行 28 → 30px，工作区 / 会话行 24 → 28px，分组间距 2 → 6px，账号行 32 → 34px，字号不变。
- 运行版 `lib/client.js` 统一为 LF 换行。

## [0.5.2] - 2026-11-14

独立模式下左栏改为紧凑排布（仅尺寸与间距）。claude-style 模式与 ds-bot 界面不受影响。

### 新增

- **紧凑左栏**（独立模式）：参照 claude-style 的 compact 布局。
  - 新会话去掉底色与外框，与面板入口同一列对齐（同样的内边距、图标列与悬停高亮），行高 28px。
  - 插件 / 插件市场 / 自动化任务等入口行高 36 → 28px，字号 13、图标 14、圆角 8。
  - 「工作区」标题行高 36 → 28px，标签 12px、tertiary 色。
  - 工作区行与会话行高 34 / 32 → 24px，圆角 6，标题 13px、时间 11px；分组间距 4 → 2px。
  - 底部区域上方加分隔线，账号行高 44 → 32px。其他插件放在底部的按钮（ds-bot、Remote、计费）不改样式。
- 宿主左栏没有 `data-*` 锚点，规则按类名后缀匹配并限定在 `[data-slot="sidebar"]` 内；宿主改版换类名时退回宿主原尺寸。

## [0.5.1] - 2026-11-14

独立模式下重绘输入框（仅外观）。claude-style 模式与 ds-bot 界面不受影响。

### 新增

- **输入框重绘**（独立模式，会话内输入框；新会话首页保持宿主样式）：参照 claude-style 的 inline 输入框。宿主输入卡片变透明，由 `::before` 在工具行上方画出一条圆角单行输入条，附件、多行草稿与工作区虚线框都留在条内并向上长高；工具行固定一行排在输入条下方。
- 发送 / 停止按钮缩为 24px，放在输入条右下角，使用发光色；无内容时变淡。聚焦时输入条描边与外圈光晕使用发光色。深色主题下输入条底色混入少量发光色，与卡片同色调。
- 上下文占用环移到模型选择右侧，与输入条右缘对齐（CSS anchor positioning，锚定到输入卡片）；轮次 / 速度 / 用量与缓存命中这一行统计隐藏，输入框下方不再多占一行。

### 已知限制

- 只重绘外观，附件拖放、粘贴等行为仍是宿主原样，不移植 claude-style 输入框的行为逻辑。

## [0.5.0] - 2026-11-14

皮肤可以脱离 dsh-claude-style 独立使用。装了 claude-style 时行为与 0.4.18 一致。

### 新增

- **独立模式**：运行时检测当前环境，在 body 上写入 `data-is-mode="standalone|cs|bot"`，全部样式按它切换；启用 / 停用 claude-style、进出 ds-bot 界面都会实时切换，无需重装。
- **标题进入顶栏**（独立模式、Windows）：会话标题放到原生菜单右侧，视图标签居中常驻，工具区与右栏按钮靠在窗口按钮左侧。只测量菜单右缘、窗口按钮宽度与标签条宽度三个值，其余定位由 CSS 完成；找不到的部件保持宿主原位。标签外框保持可拖动，只有标签胶囊与「···」不可拖动，标题栏仍可拖动窗口、双击最大化。
- 外观菜单新增「标题进入顶栏」开关（仅独立模式 + Windows 显示，默认开启）。
- 独立模式下沿用宿主自带的上下文占用环与消息导航，改用发光色。

### 修复

- 插件页、自动化任务等没有会话头的页面不显示外观按钮。现在退回挂在 body 上、固定在标题栏右侧。
- 挂在 body 上的外观按钮点不动：按钮被插在外框之前，Chromium 按文档顺序合并 `-webkit-app-region`，外框的拖动条盖住了按钮。改为追加到 body 末尾。

### 变更

- 旧的「无 claude-style」玻璃叠层（mode 1）只保留给 ds-bot 界面；独立模式改用与 claude-style 模式共用的卡片规则。
- README 与 package.json：dsh-claude-style 由「必须」改为「可选」，补充两种使用方式的区别。

### 已知限制

- 独立模式下输入框保持宿主样式，重绘推迟到 0.5.1。
- 独立模式下没有 claude-style 提供的「聊天 / 代码」切换按钮。

## [0.4.18] - 2026-11-14

ds-bot 界面恢复标题栏拖动与双击最大化。

### 修复

- **bot 界面下标题栏无法拖动、双击不能最大化**：宿主页面上唯一的窗口拖动区域，就是外框 `_frame::before` 顶部那条标题栏高度的伪元素（`-webkit-app-region:drag`）。0.4.12 为了去掉 bot 模式下多出的外框玻璃，把这个伪元素整个 `display:none`，拖动区域随之消失。现在只清掉它的背景与模糊，并把它恢复成顶部 40px 的透明拖动条。

## [0.4.17] - 2026-11-14

视图标签条（对话 / 阅读 / 轨迹…）常驻显示。

### 变更

- claude-style 把标签条移进标题栏后默认透明，只在鼠标位于主栏卡片或标签条本身时淡入；鼠标移到侧栏或标题栏空白（拖动区域，收不到悬停）就淡出。现在去掉淡入淡出，标签条一直显示。是否渲染仍由宿主决定：会话已开始、且注册了不止一个视图时才出现。

## [0.4.16] - 2026-11-14

轨迹 / 上下文页顶部不再被渐变条遮挡；聊天 / 代码切换按钮与视图标签外观统一；浅色提示框文字可读。

### 修复

- **轨迹、上下文页顶部渐变条遮住内容**：claude-style 在会话头下方画了一条渐变（`conversation-header::after`，彩色卡片下高 56px），用来柔化滚到头部下面的对话。轨迹页的筛选栏、上下文页的「刷新 / 打开 Web UI」按钮紧贴在头部下面，被这条渐变盖住。现在只有对话和阅读两个视图保留渐变，其余视图隐藏。
- **聊天 / 代码切换按钮与视图标签不一致**：claude-style 的界面切换按钮（装了 ds-bot 才出现）选中项用实心 bg-base，而旁边的视图标签用半透明 overlay 胶囊，两者透明度不同。浅色主题下改用同一套底槽与选中填充；深色主题两者本来一致。
- **浅色主题下提示框文字是白色**：宿主提示框把文字色写死为白色（默认底色是深色），而本皮肤把浅色主题的提示框底改成了近白色，文字因此看不清。浅色主题下改用主文字色。

## [0.4.15] - 2026-11-14

全面检查后清理冗余叠层、修正两处监听问题。

### 修复

- **主栏卡片描边画了三层**：会话根节点、中栏 `::before`、中栏 `::after`（彩色卡片）各有一圈 0.5px 内描边，叠成一条更粗更深的边。现在只保留 `::after` 这一层，并对彩色卡片开 / 关两种情况都生效。
- **外观菜单的主题监听不清理**：`themeObserver` 只在 `beforeunload` 断开，每次热重载都残留一个。改为在 effect 的清理函数里断开。
- **输入框守卫监听过宽**：原先监听 body 下所有属性变化，空闲 4 秒触发 24 次回调、303 条记录。改为只监听 `class` / `style` / `hidden` / `aria-selected` 和 claude-style 的两个输入框标记，同样场景降到 5 次、12 条。
- **右栏选择器过宽**：`[data-sidebar-right-panel] [class*="pane"]` 会把 better-sidebar 的 pane 标签、diff / html 面板等一并去掉边框和背景。收窄为只匹配外框容器（`*_pane`、`paneCard`、`panelBody`、`paneContent`、`tabBody`）。
- **浅色主题下「彩色卡片」开关打开时仍显示灰色**：浅色专用的灰底规则优先级更高，盖住了开启态的主题色。

### 清理

- mode 1 的外框 `::before` 不再先写一次侧栏玻璃再被覆盖。
- 删除彩色卡片下两条不生效的 `prefers-reduced-transparency` 规则（目标元素本身没有 `backdrop-filter`）。

## [0.4.14] - 2026-11-14

插件页卡片左上角恢复圆角。

### 修复

- 插件管理页的吸顶头 `[data-plugin-bar]::before` 是一块从卡片左上角开始的直角不透明底（用来遮住滚动的列表），盖住了中栏 `::before` 卡片的 16px 圆角，所以左上角是尖的；右上角因为滚动条让出了宽度，看起来仍是圆的。页面根节点本身就是滚动容器，不能加 `overflow:clip`，因此改为给这块底板自己加上 `16px 16px 0 0` 的圆角。

## [0.4.13] - 2026-11-14

彩色卡片开启时，主栏里的吸顶条不再是白色。

### 修复

- **阅读视图折叠条白底**：dsh-better-display 的折叠摘要行（`turnProcessSticky` / `closedProcessSummary` / `liveFoldContainer` 及其 `box-shadow` 补边）用 `--dsw-alias-bg-base` 铺不透明底，好让正文从下面滚过时被遮住。彩色卡片下卡片色是 `--is-card-fill`，而 bg-base 仍是宿主原值（浅色主题为纯白），于是折叠条成了白色横条。
- **插件页顶部白底**：插件管理页吸顶头 `.V7pFBG_pageBar[data-natural]::before` 同样用 bg-base 铺底，问题相同。
- 两处一并处理：彩色卡片开启时，在中栏内把 `--dsw-alias-bg-base` 指向 `--is-card-fill`。`--is-card-fill` 不读取 bg-base，不会循环引用。

## [0.4.12] - 2026-11-14

DS-Bot 界面改为与默认界面一致的「一整块玻璃 + 一张卡片」渲染。

### 修复

- **根因**：bot 模式下 dsh-claude-style 会撤掉 `body[data-dsh-claude-style]`，皮肤落入 mode 1，外框 / 中栏 / header / 内容区四层玻璃叠在光晕上。bot 分支现在用 `BOTX`（`:not(#is-bot)` 提权）整体撤销这层叠加，并按 mode 2 重建单张主栏卡片。
- **左栏、标题栏、窗口按钮色差**：`--bt-leftcol-fill` 与 body 上的 `--dsw-specific-sidebar-fill` 改为透明。宿主把后者测出来设成原生窗口按钮底色（`setTitleBarOverlay`），透明后按钮区与标题带连成一片；中栏内部仍还原为 bg-base。
- **主栏多张宽度不同的卡片**：去掉 `[data-conversation-content]` 的 8px 卡片、header 玻璃带与输入框座位的填充，只保留中栏 `::before` 一张卡（彩色卡片开时用 `--is-card-fill`）和 ds-bot 自己的输入卡。
- **外观按钮落在标题栏下方**：0.4.11 把按钮挂进 ds-bot header，而 header 带 `backdrop-filter`，`position:fixed` 以它为包含块，按钮落到 y≈46。bot 模式下改挂 `body`，固定在标题栏内、窗口按钮左侧。

## [0.4.11] - 2026-11-14

适配 ds-bot（团队外壳）模式：bot 模式下皮肤不再被它的浅色调色板和不透明条带盖掉。所有规则都以 `body:has(.bt-leftcol)` 为前提，退出 bot 模式即恢复原样。

### 新增

- **ds-bot 配色**：ds-bot 通过 `ctx.theme.overrideTokens()` 把宿主 `--dsw-*` 表面 token 改成自己的浅色值（窗口按钮因此变白），在 body 上按深 / 浅主题分别重申本皮肤的取值，并重配 ds-bot 自己的 `--bt-*` 调色板，让玻璃面板上的文字保持可读。
- 去掉 ds-bot 画在居中标题胶囊背后的 60px 不透明渐变条；给被 ds-bot 改写的输入框补回 `--is-card-fill`，「彩色卡片」开关在 bot 模式下重新生效。
- **切换器挂载**：bot 模式下宿主工具栏被挤成零宽，切换器改挂到 ds-bot 的 header 上并固定在右上角；`MutationObserver` 在进入 / 退出 bot 模式时重新选择挂载点。

### 修复

- 无 claude-style 时（例如 ds-bot）浅色主题下会话头仍是深色玻璃带，补上 `GLASS_LIGHT` 分支。

## [0.4.10] - 2026-11-14

修复 0.4.9 引入的回归：主栏圆角卡片整体消失。

### 修复

- 0.2.2-rc.1 把会话主体 slot 从 `conversation.content` 改成了 `main` / `main.conversation`，0.4.9 删掉哈希并列分支后，`[data-dsh-claude-part~="center-column"] [data-phase]:has(> [data-slot="conversation.content"])` 整条判空，会话列的圆角/留缝/内描边/裁剪一起失效。
- 判定改用常驻的 `:has(> [data-slot="conversation.header"])`（5 处），header slot 在无会话时也存在，并能排除另一个带 `[data-phase]` 的输入框。
- README 的锚点清单与「坑」列表同步：新增第 7 条说明 slot 名会随宿主重构改名。
## [0.4.9] - 2026-11-14

把最后一批宿主侧硬编码 CSS module 哈希全部换成宿主语义属性锚点，DSH 升级不再需要逐个重查浮层类名。

### 变更

- 浮层锚点：设置遮罩改用 `div:has(> [data-shortcut-modal="settings"]) > [aria-hidden="true"]`（删掉冗余的哈希分支）；通用对话框遮罩/面板改用 `div[role="presentation"] > [aria-hidden="true"]` 与 `div[role="presentation"] > [role="dialog"][aria-modal="true"]:not([data-shortcut-modal])`；复制/链接悬浮卡用 `[style*="--dsh-hover-preview-fade"]`；Tooltip 用 `[role="tooltip"][data-side]`；Toast 用 `[style*="--dsh-toast-hold"]`。
- 面板锚点：插件市场「源」下拉 → `[data-install-registry]`；字体缺失提示 → `[role="dialog"]:not([aria-modal="true"])`；dockkit 浮窗 → `[data-dockkit-float]`；轨迹轮次预览卡 → `[role="tooltip"]:not([data-side])`；发送队列 dock → `[data-queue-dock]`；自动化任务页 → `[data-testid="task-manager-page"]`；插件管理/市场页 → `[data-plugin-panel]`；「已编辑 N 个文件」卡 → `[data-changed-files]`；思考块 → `[data-variant="think"]`。
- 会话列根删掉 `[class*="an3WzG_root"]` 并列分支，统一走 `[data-dsh-claude-part~="center-column"] [data-phase]:has(> [data-slot="conversation.content"])`。
- README 新增「属性锚点清单」；「六个坑」第 6 条与「已知限制」同步改写。

## [0.4.8] - 2026-11-14

外观菜单最下方新增主题切换，可在浅色 / 深色 / 跟随系统之间循环。

### 新增

- **主题切换**：面板底部一行「主题」，pill 显示当前偏好，点击按 跟随系统 → 浅色 → 深色 → 跟随系统 循环；从「跟随系统」进入时按当前实际外观取反并固化。走宿主 `ctx.theme.setTheme()`，原生标题栏与 claude-style 配色一起跟随。
- `lib/client.js` 的 factory 返回值补上 `inject: ["theme"]`（cordis 要求先声明才能访问服务，否则整个切换器挂载失败）。

## [0.4.7] - 2026-11-14

适配 DSH 0.2.2-rc.1：五个浮层的 CSS module 哈希改名已逐个对齐，输入框守卫补上只在对话标签页生效与防抖动逻辑。

### 变更

- 浮层哈希更新：`_card_38jqx`→`_card_bgejw`、`_toast_l6cvn`→`_toast_hr9yd`、`_dialog_o6lrb`→`_dialog_14mp3`、`_mask_o6lrb`→`_mask_14mp3`、`_float_6nhg2`→`_float_3oazc`。
- 输入框守卫新增 `onChatTab()` 判定与「已生效就不再 release/force」的防抖动，避免非对话视图强制显示输入框、以及每轮采样造成的闪烁。

## [0.4.6] - 2026-11-07

适配 DSH 0.2.2 的会话头结构，并补上输入框被第三方插件隐藏时的兜底。

### 新增

- **输入框守卫（composer seat guard）**：监视宿主自己的 `[data-composer-seat]`，记住宿主在可见状态下给它的 `display`，一旦被别的插件算成 `none`，就用内联 `!important` 还原并打一条 `console.warn`。起因是 dsh-claude-style 0.19.6 只用「`[data-conversation-tabs]` 里第一个 `[role="tab"]` 是否 `aria-selected`」判断当前是不是对话视图，而宿主 0.2.2 把「对话」固定在第一，于是任何非对话视图（例如阅读视图）都会被判成仅检视、整块隐藏输入框。守卫不点名对方的任何属性：宿主换了 display 值它跟着走，对方改了属性名它就自动不再触发。

### 修复

- **会话头按钮只剩上半缘**：宿主 0.2.2 把 `headerActions` 挂进了 `titleCluster`，而本皮肤早先为了让 team / PTC chips 避开卡片上缘给它加过 `top:22px`，按钮被推到 `titleCluster` 的裁剪窗口之外。只加 `overflow:visible` 不够——元素带 `mask-image` 时 Chrome 的 `mask-clip` 默认是 `border-box`，溢出内容同样会被 mask 的绘制区域裁掉（视觉不可见、`elementFromPoint` 会穿透到 `header`）。改为同时清掉该节点的 `overflow` 与 `mask-image`；标题横条早已由 claude-style 固定到系统标题栏，去掉这个横向淡出没有视觉损失。
- **bili 上游不可用横幅**：`[data-shell-overlay]` 里带 `rgba(217,63,11,…)` 内联橙色的 `[role="status"]` 会盖住页面，已隐藏（覆盖有空格与无空格两种序列化形式）。

## [0.4.5] - 2026-10-30

颜色菜单里的开关名称改为「彩色卡片」。

### 变更

- 开关文案由「玻璃卡片」改为「彩色卡片」，与卡片当前的材质一致——它是「主题色 + 底色」混合出的平铺色，既不采样背景也不做模糊，叫玻璃会误导。
- 同步更新 aria-label（「主栏与右栏使用彩色卡片」）与 README 中的三处命名。

## [0.4.4] - 2026-10-30

玻璃卡片改用「主题色 + 底色」混合出的平铺色，不再透出背景。

### 变更

- **着色原理**：主栏与右栏从 `rgba(23,26,33,.88)` + `backdrop-filter: blur(24px)` 改为单一不透明填充 `--is-card-fill = color-mix(in srgb, rgb(var(--is-glow-rgb)) var(--is-card-tint, 8%), 混合基色)`。深色基色 `rgb(20,23,30)`、浅色 `rgb(240,242,246)`，按黛蓝算下来深色约 `rgb(24,29,43)`。原先透出的是本插件画在最底层的 `body::before` 光晕，纵向衰减会让主栏从上到下暗 3~5 阶，与上下两条不透明标题行撞色；平铺后梯度消失，且省掉每帧一次模糊重算。
- **五处统一引用**：主栏底衬 `_centerCol::before`、右栏面板、会话标题行、输入框容器、`--dsh-claude-fade-stops`。
- **两个可调项**：`--is-card-tint`（默认 8%，主题色占比）与混合基色（明度基准）。换主题色时卡片跟着换调。

### 修复

- **右栏左侧留缝被涂满**：玻璃填充原先写成 `background` 简写，会把 `background-clip` 重置回 `border-box`，卡片色涂进面板那 4px 透明左边框，渲染范围比 `.5px` 描边宽 4px。改用 `background-color` + 显式 `background-clip:padding-box`。
- **内层容器在平色底上消失**：宿主 `--dsw-alias-bg-layer-1/2/3` 与 `.HOHHba_card` 仍是 `.62` 半透明，叠在不透明平色上落在底色几阶之内，卡片读起来等于不存在。改为从 `--is-card-fill` 派生——`layer-1/2/3` 混 6% / 9% / 12% 白，变化卡混 8% 白，保持宿主 +14/+21/+28 的抬升节奏。
- **主栏背景加深**：混合基色 `rgb(25,29,38)` → `rgb(20,23,30)`，渲染值 `rgb(29,35,50)` → `rgb(24,29,43)`。
## [0.4.3] - 2026-10-30

按实测反馈修正玻璃卡片的材质与残留实色。

### 修复

- **透明度**：玻璃底 `.62` → `.84`（浅色 `.88`），与设置面板同档。
- **上下两条灰条**：claude-style 的转录区淡出遮罩（`--dsh-claude-fade-stops`）原本用 `--dsw-alias-bg-base` 作渐变终点，落在玻璃上就是两条实色横带。改为把该变量置为全透明，两个伪元素都不再绘制。
- **底部文字穿透**：输入框所在的 `[data-composer-seat]` 改为 `rgba(28,31,38,.55)`（浅色 `rgba(248,249,251,.55)`）——因为它叠在卡片玻璃内部，用低 alpha 就能挡住下方滚动的正文。
- **「深度求索中」状态条**：`[data-chat-running]` 的 `--dsh-claude-canvas` 直接置为 `transparent`。
- **表格右缘缺失**：「宽表钳宽」两条规则原本只在玻璃模式生效，现在对所有 claude-style 模式生效——卡片边距让列宽比宿主假定值窄 12px，`table-scroll` 的 0.5px 右边框会掉出裁剪区。
- **「已编辑 N 个文件」卡片**：宿主 `.HOHHba_card` 用实色 `--dsw-alias-bg-layer-1` + `neutral-850` 标题带，玻璃模式下改为 `rgba(30,33,39,.62)`，标题带透明。
- **其余宿主容器**：在主栏子树内重映射 `--dsw-alias-bg-layer-1/2/3` 为半透明玻璃色，工具结果卡、文件行等一次性跟随，侧栏/菜单/弹窗不受影响。

## [0.4.2] - 2026-10-30

玻璃模式下的 markdown 表面与右栏细节。

### 修复

- 代码块、代码块标题带、表头、行内代码的四个 token 改为按原深浅顺序排列的半透明玻璃色。
- 右栏 tab 条透明，滚动区顶部渐隐从 16px 加长到 32px，正文不会穿到标签行上。
- 「宽表钳宽」首次引入（当时仅玻璃模式生效）。
## [0.4.1] - 2026-10-30

颜色菜单新增「玻璃卡片」开关。

### 新增

- **玻璃卡片开关**：发光面板底部一行开关。开启后主栏与右栏换成与设置面板同源的材质——`rgba(28,31,38,.72)` 半透明底 + `blur(24px) saturate(140%)` + 随发光色变化的顶部蓝光，保留原有 `.5px` 内描边，不加边框和外阴影。
  - 主栏玻璃画在 `_centerCol::before` 底衬上（与插件页、自动化任务等路由页同一元素），会话列根只设透明——`backdrop-filter` 不落到内容层，会话内 `position:fixed` 浮层（@ 提及、斜杠菜单、模型选择）仍以视口为包含块。
  - 右栏面板直接改背景，内部 dockkit pane 早已透明。
  - 状态存 `localStorage['dsh-illuminating-skin:card-glass']`，默认关闭。
  - `prefers-reduced-transparency: reduce` 下自动关闭模糊。

## [0.4.0] - 2026-10-30

标题栏发光颜色可切换：光色抽成单一变量，新增会话头右侧的色点按钮。

### 新增

- **顶部发光切换器**：挂进会话头工具区（claude-style 的 `data-dsh-claude-part~="header-utilities"`，与「…」并排）的一个圆形色点按钮，点开为玻璃下拉面板。
  - 六套预设：黛蓝（默认）/ 天青 / 竹青 / 紫檀 / 赭石 / 胭脂。
  - 自定义取色：原生 `<input type="color">`，拖动实时生效。
  - 键盘：`↓` / `Enter` / `Space` 打开，`Esc` 关闭，选项可 `Tab` 遍历。
  - 持久化：`localStorage['dsh-illuminating-skin:glow']`。
  - 关闭：点面板外部（capture 阶段 `pointerdown`）或再点一次按钮；不用 `blur`，因为它在选项 click 之前触发。
- **光色抽成变量**：13 处 `rgba(72,100,193,…)` 与 13 处 `rgba(120,150,228,…)` 统一改为 `rgba(var(--is-glow-rgb, 72, 100, 193), …)`，覆盖 `body::before` 的标题带光晕与卡片缝隙、设置面板与通用对话框的顶部高光。`--is-glow-rgb` 在 `:root` 有兜底值，未运行切换器时观感与 0.3.1 完全一致。
- **宿主重挂**：`MutationObserver` 监听 `document.body`，只在按钮 `isConnected === false` 时重新插入宿主——不轮询、不做布局测量。

### 兼容

- 仍是 `dsh-claude-style >= 0.19.0` 的叠加层。缺少 claude-style 标记时，按钮依次回退到 `[data-slot="conversation.header"]` 内的 `_headerUtilities` / `_headerActions`；两者都找不到则不挂载，插件其余部分照常工作。

## [0.3.1] - 2026-10-30

适配 DeepSeek Harness 0.2.1-rc.5，补齐两个一直没对上的浮层选择器。

### 适配复查

- **宿主哈希未变**：rc.5 的 CSS module 前缀与 rc.3 完全一致（`mP3x-q_*` / `an3WzG_*` / `acoR2W_*` / `AnXs9G_*` / `olCj9W_*` / `V7pFBG_*` / `F07MqG_*` / `eze_pW_*`），主结构无需改动。
- **稳定锚点仍在**：`data-slot` / `data-conversation-content` / `data-phase` / `data-dockkit-*` / `data-sidebar-right-panel` / `data-shortcut-modal` 全部存在；claude-style 0.19.5 的 160 个 `data-dsh-claude-part` 值也未变。
- **第三方包哈希未变**：`IIa07q_shell`（dsh-mnemon 0.5.36）、`nUhMVa_panelHost`（dshmarket 1.70.2）、`bdiHEa_paneBody` / `nArs4W_paneCard`（dsh-better-sidebar 0.28.2）。
- **实机像素复核**：主栏卡片圆角、四周缝隙与内描边、左栏玻璃、标题带蓝光均正常（缝隙 `(50,54,67)`、卡片 `(21,21,23)`、标题带峰值 `(55,68,107)`）。

### 修复

- 插件市场「源」下拉与轨迹轮次预览卡此前一直是纯实色板——选择器在 rc.3 就已失效，这次重新定位：
  - `fO69Vq_registry` → `V7pFBG_registry`（随插件市场页前缀一起变成 `V7pFBG_`）
  - `xpvNua_preview` → `SNx2jG_preview`（轨迹模块换了哈希前缀）

  两处连同 `prefers-reduced-transparency` 降级块一并更新。

## [0.3.0] - 2026-10-30

首个公开发布版，适配 DeepSeek Harness 0.2.1-rc.3 / dsh-claude-style 0.19.5。

### 新增

- README 增加「安装」「已知限制」「许可证」章节，六条踩坑记录与选择器策略说明。
- 「选择器策略」五档稳定性表：宿主 `data-slot` > 宿主语义属性 > claude-style `data-dsh-claude-part` > 类名后缀 > 完整哈希。
- rc.2 → rc.3 哈希对照表，方便宿主再升级时快速重定位。

### 变更（破坏性）

主结构的选择器从 CSS module 哈希类名替换为稳定属性锚点：

| 用途 | 0.2.x | 0.3.0 |
| --- | --- | --- |
| 会话头 | `[class*="an3WzG_header"]` + 6 个 `:not()` 排除 | `[data-slot="conversation.header"] > *` |
| 窗口框架 | `[class*="mP3x-q_frame"]` | `[data-slot="root"] > [class*="_frame"]` |
| 会话主体 | `[class*="an3WzG_body"]` | `[data-conversation-content]` |
| 会话列根（claude-style 模式） | `[class*="an3WzG_root"]` | `[data-dsh-claude-part~="center-column"] [data-phase]:has(> [data-slot="conversation.content"])` |
| 会话列根（普通 DSH 模式） | `[class*="an3WzG_root"]` | `[data-phase]:has(> [data-slot="conversation.content"])` |

旧哈希类名仍作为并列选择器保留一轮，便于灰度；浮层部分继续用哈希兜底（失效只影响该浮层，不破坏主结构）。

### 修复

- **主栏圆角卡片在 DSH 0.2.1-rc.3 升级后整体失效**：宿主重建了全部 CSS module 哈希，三十多个硬编码类名一次性全部落空。这是 0.3.0 重构的直接原因。
- 消息气泡发送瞬间的深色一闪（隐藏 claude-style 的发送飞行副本 + 换成 `scale(.94)` 淡入）。
- 字体栈指向包内不存在的 Anthropic 字体导致的三条 404。

## [0.2.1] - 2026-10-20

### 新增

- 埋点：消息气泡入场动画改为 220ms `scale(.94)` + 淡入，不再从 `scale(0)` 放大。
- 字体：覆盖 `data-dsh-claude-typeface="claude"` 下的 5 个字体栈，消除 Anthropic 字体 404。

### 变更

- 删除了全部运行时轮询与 DOM 查询（`nudgeChips` / `alignRightPanes` / 探针），改为纯静态 CSS；右栏对齐改用 `[data-sidebar-right-panel]{top:4px;bottom:8px}`。
- 清理重复的浅色主题规则。

## [0.2.0] - 2026-10-20

### 变更

- 说明中明确前置要求：必须先安装 dsh-claude-style 并把「配色」设为跟随宿主。
- 描述中补充未安装时的退化行为（主栏卡片、标题带整合、chips 位置退化）。

## [0.1.0] - 2026-10-20

### 新增

- 首个版本：IntelliJ IDEA 深灰毛玻璃、侧栏整列与窗口标题带连成的 L 形一体玻璃、标题带中央蓝色径向光、主栏四周留缝卡片、设置 / 搜索 / 菜单 / tooltip / toast 统一磨砂。
