# 出处与致谢

## 上游项目

本项目派生自：

- **上游仓库**：https://github.com/cr-zhichen/pi-bridge
- **原作者**：cr-zhichen
- **许可证**：MIT（见 [LICENSE](LICENSE)，原始版权声明 `Copyright (c) 2026 cr-zhichen` 依许可证要求完整保留）
- **派生起点**：commit `c0f0ba2`（v0.12.1，2026-11-24）

上游项目是一个成熟的「网页版 AI ↔ 本机 agent」桥接方案：Cloudflare Workers 负责
OAuth、多设备路由与消息中转，本机 CLI 通过 Pi（[pi.dev](https://pi.dev)）执行文件操作和命令。
本项目的架构、协议设计、OAuth 流程均来自上游，未做重写。

## 本项目做了什么

在保留上游全部功能的前提下，做了以下改动（详见 [CHANGES.md](CHANGES.md)）：

| 类别       | 内容                                                                  |
| ---------- | --------------------------------------------------------------------- |
| 品牌       | Worker、包名、CLI 命令、数据目录、系统服务统一为 `web-mcp-link`       |
| 安全加固   | 新增内置命令策略层（黑白名单 + 总开关），在 Pi 扩展钩子之前拦截 `run` |
| 部署简化   | 纯 CLI 部署脚本、环境预检查、一键初始化、本地开发脚本                 |
| 无 R2 降级 | 新增 `wrangler.nor2.jsonc`，缺少 R2 时临时文件工具返回提示而非崩溃    |
| 域名       | 支持自定义域名（只存在本地 `.deploy.env`，不写入仓库）                |

## 上游的使用方式

本仓库**不跟踪、不合并上游改动**。上游仅作为对照学习的参考：

```bash
git fetch upstream
git log upstream/main --oneline        # 看上游演进
git diff HEAD upstream/main -- <路径>  # 对比差异
```

如需吸收上游某个修复，请手动挑选（`git cherry-pick` 或手工移植），
不要直接 `merge`——两边在命名、配置和若干源文件上已经不同。

## 许可证义务

MIT 许可证要求保留原始版权声明与许可文本。因此：

- `LICENSE` 保持上游原文不变
- 本文件记录派生关系
- 再分发时请同时保留 `LICENSE` 与本文件
