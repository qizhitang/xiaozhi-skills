---
description: 小智伴学开源协议仓（xiaozhi-skills）双仓职责边界、门面编译与多平台著作权声明保护记忆
---

# Project Memory & Guardrails (`xiaozhi-skills`)

1. **双仓严格隔离**：本仓为公开 MIT 协议仓（L1 Open-Protocol Edition），仅存放 87 个开源原子技能、13 套 `9+4` 渐进披露门面套件（`facades/suites.manifest.json`）、开源 `shared/` 契约与基础评测用例。**严禁**在本仓添加任何特定平台（WorkBuddy / 豆包工作等）的打包构建脚本、商业考情包、闭源港系资产或平台线上 ID，所有多平台分发适配器统一位于同级闭源私有仓 `../xiaozhi-skills-pro/platforms/`。
2. **官方发布主体权属声明保护**：`README.md` 顶部的「杭州优黑科技有限公司」著作权归属声明（涵盖 WorkBuddy 开放平台 `ent_9so1jnct` 与豆包开放平台 `https://open.doubao.com`）用于各开放平台人工审核核验企业著作权，**切勿删除或弱化**。
3. **修改后必跑校验**：修改技能、`shared/` 或 `README.md` 后，务必执行 `npm run docs:check`、`npm run check:review-risk`、`npm run check:shared` 与 `npm run check:facades` 确保契约同步与零风控触发。
