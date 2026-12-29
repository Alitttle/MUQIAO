# 本地账号与开发信箱

从 `/account/#register` 输入邮箱。打开验证链接后填写姓名、组织和密码，系统创建独立的空工作区并登录。已有团队用户名仍可在 `/account/#login` 登录。演示资料从登录页的“体验演示工作区”单独进入。

## 开发信箱

本地模式将每封验证或重置邮件写为 UTF-8 文本。默认目录为项目根目录下的 `.local-data/private-mail/`。指定 `REEL_DATA` 后，目录为 `<REEL_DATA>/private-mail/`。只给本机开发者所在的操作系统账户授予此数据目录的读取权限，Windows 文件使用父目录的访问控制。该目录位于 Web 静态目录之外。

在此目录查找 `To:` 与目标邮箱一致、时间最新的 `.txt` 文件。复制其中的完整链接到浏览器，包括 `#` 之后的内容。注册与旧账号绑定链接有效 24 小时，密码重置链接有效 30 分钟。开发信箱用于本机验证，目前不会投递到真实邮箱。邮件包含一次性凭证，请勿将它放进测试报告、截图或版本库。

使用 Vite 单独启动前端时，可在启动后端前设置 `REEL_ACCOUNT_ORIGIN=http://127.0.0.1:5173`，将邮件链接指向该前端端口。正常的一体化本地启动会自动使用当前服务地址。

## 已有账号

- 旧用户名及密码可继续使用。新添加的工作区成员使用团队分配的用户名。
- 已有邮箱型用户名的用户先登录，在同一浏览器打开 `/account/#verify` 申请绑定，通过验证后即可找回密码。
- `/account/#forgot` 通过已验证的邮箱申请重置。密码更新后，原有设备会话全部失效。

## 联调

写请求带 `X-Reel-Request: studio` 和 `Content-Type: application/json`。以下路径相对于 `/api/v1`。

| POST 路径 | 请求字段 | 成功响应 |
| --- | --- | --- |
| `/accounts/register` | email，lang 可选（zh / en / es-MX / pt-BR / ja-JP） | 202，统一确认 |
| `/accounts/verify` | token、name、organization、password | 201，登录用户与 HttpOnly cookie |
| `/session/login` | login、password | 200，登录用户与 HttpOnly cookie |
| `/accounts/link` | lang 可选；需要旧账号会话 | 202 |
| `/accounts/link/confirm` | token；需要同一旧账号会话 | 200 |
| `/accounts/forgot` | email，lang 可选 | 202，统一确认 |
| `/accounts/reset` | token、password | 200 |
| `/inquiries` | kind（contact / demo）、name、email、message | 201，写入 inquiries 表 |

数据库仅保存令牌的 SHA-256 摘要。申请与找回接口不会返回链接。项目根目录执行 `python -m tests.accounts` 可在临时数据目录复验注册、登录、旧账号绑定、密码恢复、会话撤销和联系表单。
