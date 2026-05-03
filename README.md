# TaskAI — AI 优先级待办

基于 Stitch 页面结构与 PRD（任务增删、完成态、按优先级排序、筛选、AI 拆解）的单页 Web 应用。

## 功能

- **输入区**：标题、优先级（P0–P3）、截止日期、「添加」（Enter 同效）
- **AI 拆解**：调用 `/api/ai/decompose`；未配置 API Key 时使用服务端内置示例拆解
- **任务列表**：勾选完成（PRD 方案 A：未完成在上、已完成沉底）、编辑、删除；自动按优先级与截止日期排序
- **筛选**：全部 / 未完成 / 已完成；顶栏支持标题搜索
- **采纳 AI**：生成父任务（输入框原文）+ 勾选的子任务（可改标题与优先级）

数据保存在浏览器 **localStorage**（键名 `taskai-v1`）。

## 运行

```bash


npm install
npm start
```

浏览器打开：<http://localhost:3000>

> 必须通过 Node 服务访问页面，`fetch('/api/ai/decompose')` 在直接双击打开 HTML 时会失败。

## 可选：OpenAI 真实拆解

```bash
export OPENAI_API_KEY="sk-..."
# 可选：export OPENAI_MODEL="gpt-4o-mini"
npm start
```

未设置 Key 时服务端返回示例子任务列表（响应中带 `"mock": true`，界面显示「示例模式」）。

## 目录

- `public/index.html` — Stitch 风格布局 + PRD 控件
- `public/app.js` — 前端逻辑与持久化
- `server.mjs` — 静态资源与 AI 接口
