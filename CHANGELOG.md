# Changelog

本项目的版本号和变更记录遵循 [Semantic Versioning](https://semver.org/) 与 [Keep a Changelog](https://keepachangelog.com/) 的约定。

## [1.0.0-beta.1] - 2026-12-17

### Added

- 首个公开 beta：模型协作中心，用于管理模型协作路由并核对当前会话。
- 以 MIT 许可证在公开 GitHub 仓库发布。
- 可直接从 GitHub 仓库根目录安装为 DSH bundle；无需安装脚本或运行时依赖。
- Host 入口 `dsh-model-relay:center`、Client 模块 `dsh-model-relay` 和连接端点 `dsh-model-relay-v1`。
- 随包提供 README、默认示例配置、`skills/model-relay-config` 配置技能与根目录 CLI。
- Windows/Linux、Node.js 22 的 CI，以及基于 `v*` 标签的 GitHub Release 打包与 SHA256 校验资产。

### Security

- 包标记为 `private`，不发布到 npm；发布流程只创建 GitHub Release 资产。
