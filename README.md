# dsh-illuminating-skin

**DeepSeek Harness 卡片式扁平毛玻璃皮肤。** 左栏与窗口标题栏连成一整块玻璃，标题栏中央透出可换色的光晕，主栏与侧栏以四周留缝的扁平圆角卡片呈现；支持深色与浅色主题。

`DSH >= 0.2.2-rc.1 < 0.5.0` ｜ `GPL-3.0` ｜ 遇其他完整主题自动静默退让

![多色顶部发光与毛玻璃左栏预览](assets/showcase-themes.png)

![新会话引导仪表盘（概览与模型分布）预览](assets/showcase-home-guide.png)

![扁平三栏毛玻璃、DSH 原生输入栏与融合模型推理滑条预览](assets/showcase-conversation.png)

---

## 功能亮点

- **一体毛玻璃与三款彩色卡片**：左栏与标题栏无缝相连并透出可自定义的主题色光晕；主栏、右栏与底栏以统一圆角卡片留缝呈现，「彩色卡片」提供 **关闭 / 素笺 / 轻雾 / 清廓** 四档扁平质感。
- **新会话引导页与显示昵称**：空白新会话展示居中的双语问候语与用量总览卡片（概览指标、26 周主题色热力图、名著等效对照与模型分布柱状图），输入框自然落底，同时完整保留点击空白触发的原生像素鲸鱼彩蛋；支持自定义「显示昵称」，同步展示于问候语与左下角已登录账号处。
- **融合模型选择器与物理推理滑条**：将两级模型菜单整合为单层面板，内置模型搜索、渠道分组、「智能体团队协作」开关与物理阻尼推理滑条（默认跟随主题色，可选自动双主题或统一星尘，最高档特效默认关闭）。
- **上下文弹窗融合余额与配额监控**：在输入框上下文占用环弹窗内直接查看当前渠道的实时余额、配额与重置倒计时；本地运行且无需额外插件，支持 **DeepSeek（API / 账号）、OpenCode Zen Go、Antigravity、CCSwitch、OpenAI Codex、Z.ai / 智谱、Kimi、MiniMax、RouterHub、Sub2API** 共 10 类数据源，可在设置页一键开关。
- **灵活布局与交互打磨**：支持 **DSH原生 / Claude风格** 双输入栏切换、四档界面字体（Google Sans / 跟随宿主 / 系统默认 / 自定义）、主题色平滑输入光标、左栏入口吸顶固定与取消固定持久化，以及降低 GPU 负载的「全局轻量渲染优化」。
- **快捷外观菜单与原生设置页**：点击标题栏右侧色点可快速切换主题色、彩色卡片与浅色/深色/跟随系统主题；完整选项集成在「设置 → Illuminating Skin」，无需卸载即可随时启停。

---

## 安装

### 从 GitHub 安装

```bash
dsh plugin --profile desktop add github:ExTetragon/dsh-illuminating-skin
```

### 从本地目录安装

```bash
dsh plugin --profile desktop add link:/absolute/path/to/dsh-illuminating-skin
```

> **Windows 桌面端提示**：管理 desktop profile 需使用桌面端自带的命令行工具（路径通常为 `%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd`）。安装完成后**重启 DeepSeek Harness** 生效。

---

## 主题色预设

在标题栏右侧「外观」菜单或设置页中可选择 6 套预设主题色，也可通过取色器任意自定义；顶部光晕、焦点描边、彩色卡片、平滑光标与默认推理滑条均随之同步变化。

| 预设 | 色值 |
| --- | --- |
| 黛蓝（默认） | `#4864C1` |
| 天青 | `#3894BE` |
| 竹青 | `#3E9E78` |
| 紫檀 | `#7E5CC4` |
| 赭石 | `#C47C3E` |
| 胭脂 | `#C4566E` |

---

## 兼容性说明

- **其他完整主题**：检测到 `dsh-claude-style`、`dsh-islands-ui` 或皮肤中心外部主题启用时，本皮肤会自动静默退让，避免样式冲突。
- **独立推理滑条插件**：检测到 `dsh-codex-effort-slider` 时会自动暂挂本皮肤的融合模型菜单；如需由本皮肤统一接管，可在设置页开启「强制由本皮肤接管模型菜单」。
- **常见扩展插件**：兼容 [ds-bot](https://github.com/Fei2411/DS-Bot)、`dsh-better-display` 与 `dsh-better-sidebar`（若第三方插件大幅改版，专属兼容样式可能需随版本更新）。
- **平台差异**：标题栏整合仅在 Windows 桌面端非全屏下生效，macOS / Linux / Web 自动保持宿主原生标题栏布局；默认字体方案下中文使用系统思源黑体（未安装时回退系统字体，也可在设置页自由切换字体）。
- **隐私说明**：余额与配额查询均在本地 Host 进程读取既有配置或登录态执行，关闭设置页对应总开关后立即停止一切后台刷新并恢复原生上下文弹窗。

---

## 本地开发

```bash
npm run build # 构建浏览器端与 Host 端产物
npm run check # 校验构建一致性、语法与静态规范
npm test      # 运行单元测试
```

## 许可证

[GPL-3.0](./LICENSE)
