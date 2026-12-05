# AGENTS.md

## 环境要求
项目全局使用 `pnpm` 进行操作。

常用命令：`pnpm build`（打唯一产物：`src/browser.js` → `client.js`）、`pnpm test`（先构建，再跑 `node --test`）。

发布：单包用 pnpm 发布（`pnpm publish`，或 `pnpm pack` 后 `npm publish <tarball>`）。发布前确认 `client.js` 已重建。

## 工作原则
- **禁止修改 `dsh` 源代码。**
- 高内聚低耦合，文件及文件夹职责清晰。
- 保持简洁。如无必要，勿增实体。

- 不保留向后兼容性。直接移除过时的路径，而不是添加兼容层、回退机制或迁移逻辑。
- 注意 `dsh` 的接口可用性。

## 项目地图

```text
dsh-webui-transition/                         # 根包 = bundle + 主 client 插件
├── .agents/plan/                             # 为 agent 编写的计划文档 
│   ├── v0.1.0/...
│   ├── v0.2.0/...
│   ├── v0.3.0/...
│   ├── v1.1.0/...
│   ├── v1.2.0/...
│   └── v2.1.0/...
├── .github/workflows/ci.yml                  # CI：install / build / test / 产物一致性
├── assets/icons/logo.png                     # 插件清单图标（package.json.icon）
├── src/                                      # ESM 源码（esbuild 入口：src/browser.js）
│   ├── defs.js                               # 常量（含宿主缓动 token 兜底）+ SURFACE_DEFS 表面描述符（含表面原点策略 origin：trigger / center 与 surfaceDefFor）
│   ├── utils.js                              # 通用小工具（CSS 解析 / 缓动白名单 / 默认依赖 / 语义工具 / 视觉卡解析）
│   ├── policy.js                             # createPolicy：token / reduced-motion / 读取设置计算最终 timing（含缓动优先级、菜单模糊半径）
│   ├── tracker.js                            # createSurfaceTracker：表面状态机 + DOM 分类；导出 findMask（供 runtime 判模态卡片）
│   ├── gate.js                               # createGate：兼容性门卫（WAAPI / CSS animation / CSS transition）
│   ├── settings.js                           # 设置契约：回退方式 + 五参数（时长 / 初始缩放 / 透明度起点 / 缓动 / 菜单组模糊半径）+ 分表面组（读/逐字段清洗/写）
│   ├── settings-page.js                      # React 配置页：回退方式 + 目标 + 数字字段（按目标分派，菜单与列表多一个模糊半径）+ 缓动字段与预设（插件详情页内嵌）
│   ├── settings-locale.js                    # 配置页 zh/en 扁平字典
│   ├── origin.js                             # 交互捕获 / 触发源解析 / origin 几何
│   ├── marker.js                             # 表面级中心原点标记契约（opt-in，无自动打标方）+ 中心几何
│   ├── frames.js                             # 纯帧函数：关键帧 + 动画规格拆分（含原点感知、伪元素玻璃、模糊帧、timing 覆盖）
│   ├── runtime.js                            # createTransitionRuntime：观察 / 批量 / 入场 / 幽灵 / 清理（入场与退场按视觉卡解析；dialog 按形态取中心 / 触发源原点；document-portal 包装层卸载时按入场记录补退场）
│   └── browser.js                            # 唯一客户端入口：运行时 + 配置页注册
├── scripts/
│   └── build.mjs                             # 构建入口：单入口 cjs + __ModuleLoader__ factory 包装
├── test/
│   ├── helpers/
│   │   └── env.mjs                           # jsdom 装配 / fake loader / fake animate / fake storage
│   ├── policy.test.mjs                       # token / clamp / 设置优先级与实时读取
│   ├── tracker.test.mjs
│   ├── gate.test.mjs
│   ├── utils.test.mjs                        # 视觉卡解析（visualSurface）
│   ├── settings.test.mjs                     # 主包设置契约（默认形状 / 逐字段清洗 / 范围 clamp / canonical JSON）
│   ├── origin.test.mjs                       # 触发源解析 / 闸门 / 新鲜度 / 几何
│   ├── frames.test.mjs                       # 关键帧 / 规格拆分 / timing 覆盖
│   ├── runtime.test.mjs                      # 观察 / 入场 / 幽灵 / 清理 / dialog 按形态取原点 + 标记 opt-in / timing 透传
│   ├── settings-page.test.mjs                # 配置页渲染 / 目标切换 / 字段提交与重置 / 跨标签同步
│   └── bundle.test.mjs                       # 唯一产物冒烟：classic 契约 + 冻结签名 + apply 装配
├── locale/en.json / locale/zh.json           # 根包展示元信息（meta.title/description）
├── AGENTS.md
├── .gitignore
├── LICENSE
├── package.json                              # bundle manifest + dsh.client + build/test scripts
├── pnpm-workspace.yaml                       # allowBuilds: esbuild（单包，无 workspace glob）
├── cordis.patch.yml                          # Loader 补丁：insert 一行（主插件）
├── index.js                                  # Host 半区：空 apply()（占位，满足 bundle 行）
├── client.js                                 # 唯一构建产物（pnpm build 生成，不手改）
└── README.md / README.en.md                  # 中英文说明（安装、效果、设置、退出开关、已知边界）
```
