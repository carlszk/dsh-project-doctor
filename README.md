# DSH Project Doctor（项目医生）

一个面向 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的只读项目体检插件。

它会在智能体修改代码之前检查当前会话的项目目录，识别常见的版本控制、安全与工程化风险，并生成一份 **0–100 分**的结构化健康报告。

## 为什么需要它

智能体进入陌生项目时，通常需要先回答几个问题：

- 仓库里是否存在尚未解决的 Git 冲突？
- 当前工作区是否已经有其他人留下的修改？
- `.env`、私钥或证书是否被意外提交？
- 项目是否有锁文件、测试脚本和构建入口？
- README、许可证和 CI 是否齐全？
- Git 中是否保存了不合适的超大文件？

Project Doctor 将这些检查整合为一个原生 Harness 工具，让智能体在动手之前先了解风险。

## 检查内容

| 检查项 | 说明 |
| --- | --- |
| Git 仓库 | 判断工作区是否位于有效的 Git 仓库中 |
| 合并冲突 | 检测尚未解决的冲突文件 |
| 工作区状态 | 统计暂存、修改和未跟踪文件 |
| 敏感文件名 | 检查 Git 是否跟踪 `.env`、私钥、证书和常见凭据文件 |
| `.gitignore` | 检查根目录是否存在忽略规则 |
| 依赖可复现性 | 根据项目清单检查锁文件或校验文件 |
| 项目自动化 | 检查 `test`、`lint`、`typecheck`、`check` 和 `build` 脚本 |
| 基础文档 | 检查 README 与许可证 |
| 持续集成 | 检查常见 GitHub、GitLab 和 Azure Pipelines 配置入口 |
| 大文件 | 找出超过指定阈值的 Git 跟踪文件 |

每项结果分为 `pass`、`warn` 和 `fail`。默认从 100 分开始，警告扣 7 分，失败扣 20 分，最低为 0 分。

## 安装

要求：

- DeepSeek Harness Web UI 可以正常运行；
- Node.js 22 或更高版本；
- DSH `0.1.0-rc.6` 或兼容版本。

### 从 GitHub 安装

```powershell
dsh plugin --profile web add github:carlszk/dsh-project-doctor
```

安装后重启 Web UI：

```powershell
dsh web
```

### 本地开发安装

```powershell
dsh plugin --profile web add link:D:/你的路径/dsh-project-doctor
```

使用 `link:` 安装后，本地代码修改会直接作用于插件；重新启动 `dsh web` 即可加载新版本。

## 使用方法

在 DSH Web UI 中打开一个项目会话，然后对智能体说：

> 运行 Project Doctor，检查当前项目。

也可以指定大文件告警阈值，例如：

> 运行 Project Doctor，把 5 MiB 以上的 Git 文件视为大文件。

智能体将调用 `project_doctor`，并在对话中显示原生工具卡和结构化报告。

报告示例：

```json
{
  "score": 86,
  "grade": "B",
  "summary": "0 failing, 2 warning, 8 passing checks."
}
```

## 安全边界

Project Doctor 是只读工具：

- 不修改或删除项目文件；
- 不安装、升级依赖；
- 不执行项目中的测试或构建脚本；
- 不自动提交或推送 Git；
- 不上传仓库内容到外部服务；
- 不读取敏感文件的具体内容，只根据 Git 元数据和文件名识别风险。

扫描结果只能作为工程风险提示，不能替代专业的密钥扫描、依赖漏洞扫描或人工安全审计。

## 支持的项目清单

目前可识别以下生态的常见清单和锁文件：

- Node.js：`package.json` 与 npm、pnpm、Yarn、Bun 锁文件；
- Python：`pyproject.toml`、`requirements.txt`、uv、Poetry、Pipenv；
- Rust：`Cargo.toml` 与 `Cargo.lock`；
- Go：`go.mod` 与 `go.sum`；
- Ruby：`Gemfile` 与 `Gemfile.lock`；
- PHP：`composer.json` 与 `composer.lock`。

## 卸载

```powershell
dsh plugin --profile web remove @local/dsh-project-doctor
```

然后重新启动 `dsh web`。

## 开发与测试

```powershell
pnpm install
pnpm test
pnpm check
```

项目结构：

```text
dsh-project-doctor/
├── src/
│   ├── index.js       # DSH 插件入口与 project_doctor 工具
│   └── scanner.js     # 只读项目扫描器
├── test/
│   └── scanner.test.js
├── cordis.patch.yml   # DSH Profile 挂载配置
└── package.json
```

## 后续计划

- 更丰富的语言与构建系统识别；
- 可导出的 Markdown/HTML 体检报告；
- 与专业密钥扫描器、依赖审计工具集成；
- 可配置的团队检查策略；
- 健康分历史趋势与提交间对比。

欢迎通过 [Issues](https://github.com/carlszk/dsh-project-doctor/issues) 提交建议和问题。

## 许可证

[MIT](./LICENSE)
