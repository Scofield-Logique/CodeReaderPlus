# 代码阅读增强 · Code Reader Plus

在 [DeepSeek Harness](https://github.com/deepseek-ai)（DSH）的右侧文档预览中阅读代码时，可以直接从工具栏切换语法高亮。插件会按文件后缀记住你的选择。

最初是为了 `.lua.txt`：DSH 内置的代码预览只看文件名的**最后一段后缀**，`init.lua.txt` 会拿到 `txt`，于是整份 Lua 源码显示成纯文本。本插件按“最长后缀”接管，默认把 `lua.txt` 映射为 Lua；你也可以临时把任何已接管的文件切成别的语言。

![icon](icon.svg)

## 功能

- **工具栏语言选择框**：可选 `自动（按文件后缀）`、`纯文本` 和新版 DSH 代码查看器支持的 48 种语法。
- **即时生效**：选中后立刻重排高亮，不刷新、不重开标签页。
- **按后缀记忆**：`lua.txt` 选过一次 Lua，之后所有 `*.lua.txt` 都按 Lua 显示；记忆存在浏览器 `localStorage`，刷新仍在。
- **与内置查看器共存**：工具栏的查看器菜单里多一项「代码阅读增强」，随时可切回内置的「代码 / 纯文本」，互不影响。
- **默认窄接管**：只接管配置里列出的后缀（默认 `lua.txt`），不改变其它文件的行为。
- **零构建、零运行时依赖**：`client.js` 就是浏览器侧产物，安装后不需要 `npm install`，也不需要构建步骤。

## 安装

面向 DSH Web 与桌面应用，已按 `0.4.0-rc.1` 适配。标准安装包含文档预览和代码查看器，桌面版无需另外安装 Node.js。

1. 在 [GitHub 仓库](https://github.com/Scofield-Logique/CodeReaderPlus) 点 **Code → Download ZIP** 解压到打算长期保留的目录；或直接 `git clone`。
2. 打开 DSH 的 **插件 → 添加插件**，选择**包含 `package.json` 和 `cordis.patch.yml` 的目录**（不要选压缩包或外层空目录）。本地安装会链接到该目录，**安装后请不要移动或删除它**。
3. 按 DSH 的提示刷新当前页面（客户端脚本更新后需要一次刷新才会加载）。

## 使用

| 想做什么 | 怎么做 |
| --- | --- |
| **看 `.lua.txt` 的 Lua 高亮** | 直接打开即可，默认就按 Lua 显示。 |
| **临时换个语言** | 文档工具栏右侧打开语言选择框 → 选 `Python`、`TypeScript`…… |
| **回到自动判断** | 菜单第一项 `自动（按文件后缀）`；没有配置默认值的文件会退回内置的语言推导，再不行就是纯文本。 |
| **彻底关掉高亮** | 选 `纯文本`，仍可在查看器内查找和复制。 |
| **换回内置预览** | 工具栏的查看器菜单 → 选「代码」或「纯文本」，语言选择框随之消失。 |

悬停在选择框上可查看当前语言和记忆范围。选「自动」会清除这个后缀的手动选择。

## 配置

插件在 `cordis.patch.yml` 里带默认配置；想改的话，在你的 DSH 配置档里给 `dsh-pick-language` 那一行加 `config`：

```yaml
- id: dsh-pick-language
  config:
    extensions: [lua.txt, lua, conf]     # 要接管的后缀（含 .lua.txt 这类复合后缀）
    allCodeFiles: false                  # true = 接管所有代码后缀，见下
    languages:                           # 每个后缀的默认高亮；用户选择优先
      lua.txt: lua
      conf: ini
```

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `extensions` | `string[]` | `["lua.txt"]` | 接管的后缀，大小写不敏感、可带前导点；声明**复合后缀**即可压过同名的单后缀（`lua.txt` 优先于内置 `txt`）。 |
| `languages` | `Record<string, string>` | `{"lua.txt": "lua"}` | 后缀 → 语言 id，作为“自动”的默认值。 |
| `allCodeFiles` | `boolean` | `false` | `true` 时接管内置代码高亮的全部后缀，让任何代码文件都能选语言。`md`/`markdown`/`mdx`/`html`/`htm`/`svg`/`csv`/`tsv` 会被跳过，继续走内置的 Markdown / HTML / 图片 / 表格预览。 |

可用语言 id 见 `client.js` 的 `LANGUAGES`。旧选择或配置中的语言不在新版查看器支持范围时，按纯文本显示，可随时改选其他语言。

## 行为与边界

- **只作用于右侧文档预览**：对话中 ``` 代码块、工具卡片里的代码片段仍走 DSH 原生逻辑。
- **按后缀记忆、跨工作区共享**：记忆键是后缀（而不是具体路径），存在浏览器里；清站点数据会丢。
- **不替换内置预览**：本插件是额外注册的查看器（`priority: 'extension'`），在查看器菜单里与内置项并列；只有你主动停留或切换过去时才生效。`allCodeFiles: true` 时会成为代码文件的默认查看器（这也是它默认关闭的原因）。
- **原生代码查看器**：复用 DSH 的 `code.viewer`，保留行号、文件内查找、复制、自动换行和滚动定位。语言选择只改变传给高亮器的路径提示，不修改文件名或内容。查看器不可用时退回纯文本。

## 开发

```sh
npm test        # 离线冒烟测试：Host 注入 + 客户端注册 + 语言解析
```

目录结构：

```
index.js            Host 半：把配置通过 webserver/index-inject 注入页面全局
client.js           浏览器半：预览定义、语言选择和原生查看器接入
cordis.patch.yml    安装补丁：插入插件行与默认配置
test/smoke.test.mjs 离线测试
```

没有构建步骤：`client.js` 通过 `window.__ModuleLoader__.load({ id, factory(require) })` 注册，只从模块表读取 `react`。

## 兼容性

- DSH `0.4.0-rc.1`（`engines.dsh: "^0.4.0-rc.1"`）
- 自定义 Web 组合需挂载 `@deepseek-ai/dsh-client-ui-sidebar-documentpreview` 和 `@deepseek-ai/dsh-client-ui-code-viewer`。

## License

MIT
