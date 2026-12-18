# 四人麻将联机版（家乡规则）

朋友不用注册任何账号，用手机或电脑浏览器打开网址，输入昵称就能一起打。

- 洗牌、发牌、吃碰杠胡判定、计分、电脑玩家、计时，全部在服务器上运行
- 每个人只收到自己的牌，别人的手牌和牌墙都看不到
- 有人掉线不会托管，轮到他时 20 秒到就自动打出摸到的牌；重新打开网址就回到原来的座位
- 房主离开，房主身份会自动交给房间里的其他人
- 一局结束后，房主 30 秒没点「下一局」会自动开始
- 在线语音：进房间后点「开麦」就能说话；默认关麦。能直连的人之间声音直接传；连不上的会自动改由服务器转送（多用一点流量），所以不会有人听不到
- 房间密码：按「创建房间」时会问要不要设 4 位数字密码（也可以选「不需要密码」）；有密码的房间，别人要输入房主给的密码才能进，房主在房间里可以改或取消密码
- 开局抓位子：每人掷骰子，点数大的先抽东南西北，抽到哪个风就坐哪个位，抽到东的做第一庄；点数一样的要重掷

## 文件说明

| 文件 | 作用 |
|---|---|
| `server.js` | 服务器（房间、同步、计时、电脑玩家） |
| `engine.js` | 麻将规则引擎（计台、计分、幺鸡、杠、诈胡等全部规则） |
| `public/index.html` | 游戏网页（画面、动画、语音都在这一个文件里） |
| `package.json` | 告诉服务器要装什么、怎么启动 |

## 部署到 Render（免费，大约 20～30 分钟）

需要准备：一个 GitHub 账号、一个 Render 账号（可以直接用 GitHub 登录）。

### 第 1 步：把代码放上 GitHub

1. 登录 https://github.com ，右上角「+」→「New repository」。
2. Repository name 填 `mahjong-online`，选 **Private（私人）**，点「Create repository」。
3. 在新仓库页面点「uploading an existing file」。
4. 把解压后 `mj-online` 文件夹里的**所有东西**拖进去：`server.js`、`engine.js`、`package.json`、`README.md`，还有整个 `public` 文件夹。
   - 注意：要拖文件夹**里面**的东西，不是拖 `mj-online` 文件夹本身。
5. 点「Commit changes」。

### 第 2 步：在 Render 建服务

1. 登录 https://render.com ，点「New +」→「Web Service」。
2. 选「Build and deploy from a Git repository」，连接你的 GitHub，选 `mahjong-online`。
3. 设定这几项（其他保持默认）：
   - **Runtime**：Node
   - **Build Command**：`npm install`
   - **Start Command**：`node server.js`
   - **Instance Type**：Free
4. 点「Create Web Service」，等 2～5 分钟，看到 `Live` 就完成了。
5. 页面左上方会有一个网址，像 `https://mahjong-online-xxxx.onrender.com`，这就是你们的麻将网址。

### 第 3 步：开打

1. 打开网址，输入昵称，点「创建房间」。
2. 在房间里点「复制邀请链接」，发到 WhatsApp / 微信群。
3. 朋友点链接、输入昵称、点「加入」、选座位。
4. 空位可以点「加电脑」，坐满后房主点「开始游戏」。

## 以后要改规则怎么办

把新的 `engine.js` 或 `public/index.html` 重新上传到 GitHub 仓库（覆盖旧文件），Render 会自动重新部署，几分钟后生效。

## 注意

- **免费方案会睡觉**：Render 免费服务 15 分钟没人用会休眠，下次打开要等大约 30～60 秒才醒来，之后就正常。想要随时秒开，可以在 Render 升级到付费方案（约每月 7 美元）。
- **重新部署或服务器重启时，正在打的房间会消失**，积分不会保存。打完一场记得截图结算。
- 一个房间 30 分钟没有人在线会自动删除。

## 在自己电脑上试（可选）

装好 Node.js 18 以上，在这个文件夹里执行：

```
npm install
node server.js
```

然后打开 http://localhost:3000 。同一个 Wi-Fi 的朋友可以用 `http://你的电脑IP:3000` 连进来。
