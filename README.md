# 🎀 兄控 × 妹控 聚集地

一个「兄控 / 妹控」主题的**互联网实时随机匹配聊天网页**：
打开页面 → 选择身份（兄控 / 妹控）→ 选择匹配条件（只想和妹控聊 / 只想和兄控聊 / 无限制）→ 排队匹配 → 一对一实时聊天，聊完可以点「下一个」换人。

---

## 📁 目录结构

```
├── index.html            前端页面（GitHub Pages 直接托管）
├── style.css             样式
├── app.js                前端逻辑
├── config.js             ★ 服务器地址配置（部署时只改这一个文件）
└── server/
    ├── server.js         匹配服务器（Node.js + ws）
    ├── package.json      服务器依赖
    └── test_clients.js   匹配逻辑自动化测试
```

---

## ⚠️ 先说清楚一件重要的事

**GitHub Pages 只能托管静态网页（前端），它跑不了实时匹配服务器。**
「随机匹配 + 实时聊天」需要一台真正运行代码的 WebSocket 服务器。

所以标准部署方案是：

> **前端放在 GitHub Pages（免费）+ 匹配服务器放在免费云平台（推荐 Render 免费层）**

整个过程都不花钱，下面有手把手步骤。

---

## 💻 本地先跑起来看看

需要 Node.js（v16+）。

```bash
# 1. 启动匹配服务器
cd server
npm install
npm start
# 看到 [兄控妹控聚集地] 匹配服务器已启动 即成功

# 2. 启动前端（随便一个静态服务器，如）
cd ..
npx serve .
# 或者 python -m http.server 3000

# 3. 打开 http://localhost:3000 （默认 config.js 连 ws://localhost:8080）
```

> 💡 双击直接打开 index.html（file://）一般也能连上 localhost:8080 测试。

**验证匹配逻辑**（可选，需另开一个终端）：

```bash
cd server
npm test
# 应输出：结果: 21 通过, 0 失败
```

测试覆盖：互补匹配、同偏好不匹配、无限制匹配、队列复用、消息转发、
结束/重新匹配、多人排队矩阵、断线通知。

---

## 🚀 部署上线（完整步骤）

### 第 1 步：前端 → GitHub Pages

1. 把这个文件夹推到一个 GitHub 仓库
2. 仓库 **Settings → Pages → Branch** 选 `main`，目录选 `/ (root)`，保存
3. 一分钟后访问 `https://你的用户名.github.io/仓库名/` 看到页面

### 第 2 步：匹配服务器 → Render 免费层（推荐）

1. 把仓库也推到 GitHub（同一个仓库即可）
2. 注册/登录 [render.com](https://render.com)（可用 GitHub 账号登录）
3. **New → Web Service** → 选择这个 GitHub 仓库
4. 配置：
   - **Root Directory**: `server`
   - **Runtime**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - 实例类型选 **Free**
5. 创建后等几分钟，得到地址 `https://你的服务名.onrender.com`

> 免费实例 15 分钟没人访问会休眠，下次有人连会自动唤醒（第一次连接要等几十秒）。页面上的「当前 N 人在线」能帮你确认服务器醒着。

### 第 3 步：把两者连起来

编辑 **config.js**（就一行）：

```js
window.DSH_SERVER_URL = 'wss://你的服务名.onrender.com';
```

注意：网页是 HTTPS（GitHub Pages），所以必须用 **wss://** 不能用 ws://。
改完推送到 GitHub，Pages 自动更新，完成！

> 🔧 调试小技巧：不改 config.js 也可以在网址后加参数临时切换服务器
> `https://…/index.html?server=wss://你的服务名.onrender.com`

---

## 🧩 匹配规则（服务器实现）

| 你的身份 | 匹配条件 | 能配上的对象 |
| --- | --- | --- |
| 兄控 | 只想和妹控聊 | 妹控，且对方愿意和兄控聊 |
| 兄控 | 只想和兄控聊 | 兄控（对方无限制，或也想找兄控） |
| 兄控 | 无限制 | 任何允许和你聊的人 |
| ……（妹控同理） | | |

配对要求**双向满足**：你选的条件要接受对方，对方的条件也要接受你。
服务器对同一时刻进来的多人按先进先出排队，单线程事件循环内完成配对，无竞态。

---

## 📡 通信协议（JSON over WebSocket）

```
C → S  { type: "match", role: "brocon"|"siscon", want: "brocon"|"siscon"|"any", nick }
C → S  { type: "msg",   text }
C → S  { type: "leave" }

S → C  { type: "online",  n }                    // 全服在线人数
S → C  { type: "wait",    online: n }            // 排队中
S → C  { type: "matched", peer: { role, want, nick } }
S → C  { type: "msg",     from: "peer", text }   // 只转发对方消息
S → C  { type: "peer_left" }                     // 对方离开/断线
S → C  { type: "error",   message }
```

服务器自带：30s 心跳清死连接、单条消息 2000 字上限、每秒 8 条限流、HTTP `/` 健康检查端点（部署平台探活用）。

---

## 📌 已知限制 & 免责

- 聊天记录不保存，刷新即失（玩具项目定位）
- 匿名使用，无实名认证 —— 请文明聊天，勿分享个人信息
- 服务器无人工审核，建议后续按需加敏感词过滤 / 举报功能
