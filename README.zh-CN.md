# 圈片 · Circle Take

在本地浏览器放映室里并排或拉帘对比多条小样，停在任意帧用红笔圈出要改的地方、写一句话；你的 AI Agent 直接拿到片名、精确时码、带圈整帧和圈内局部放大图。另配一条命令行工具，给每场戏设积分上限，只有你本人能批。

[English](README.md) · v0.2.0 · [MIT 许可](LICENSE) · 仅需 Python 3.9+ 标准库与浏览器（无运行依赖，能跑命令行或 MCP 的 Agent 都能接）。

![灯塔示范片的看片界面](docs/screen.zh.jpg)

## 先试两分钟

```sh
git clone https://github.com/xsj0413abc-ui/circle-take && cd circle-take
python3 -m circle_take demo "./《守灯人》 · 五镜连看 · 第一版"
```

1. 浏览器打开一份 5 镜静音示范片。空格播放/暂停，逗号和句号逐帧进退；在画面上拖出一个红圈，输入修改意见（光标点进输入框自动静音）。
2. 点第二张卡比较第八镜的三条备选小样：按 `G` 并排同放，按 `W` 拉帘对细节，按数字键选定采用哪一条。按 `?` 查看当前卡快捷键。
3. 打开 **keyframes** 最后一张六宫格拼图：点任一格放大、左右键翻格写意见，也可一键穿回高清原图再返回拼图原位。
4. 点 **提交**（`⌘ Return` 或 `Ctrl Enter`）将本轮意见、带圈整帧与局部裁图写入本地 `.circle-take/`；点 **导出** 支持 HTML 报告、CSV、Markdown、JSON、Resolve 标记 EDL 与 Final Cut 标记 FCPXML。

![用拉帘比较两条素材](docs/compare.jpg)

## 安装

```sh
uv tool install git+https://github.com/xsj0413abc-ui/circle-take      # 或 pipx install git+https://github.com/xsj0413abc-ui/circle-take
```

需要 Python 3.9 以上，不装别的东西。没有上 PyPI，别按名字 `pip install`。不想安装就在克隆目录里用 `python3 -m circle_take` 代替 `circle-take`（Windows 用 `py -m circle_take`）。

把仓库链接发给你的 Agent，说一句「帮我装好」，它照[英文说明的 Set it up 一节](README.md#set-it-up-for-the-agent-reading-this)做。接 MCP、接 `STUDIO.md`、挂 Claude Code 钩子都在那一节和下一节。

## 每场的积分上限

画面过了是一回事，花钱是另一回事，所以分成两条命令。两条都由你本人在自己的终端里跑，要亲手输入 `yes`；没有终端的 Agent 命令行跑不了。

```sh
circle-take budget approve-visual ./renders --scene S01 --files ./renders/keyframes/S01.png          # 只过画面，0 积分
circle-take budget approve-budget ./renders --scene S01 --cap 30 --files ./renders/keyframes/S01.png  # 这一场累计最多 30
circle-take budget spend ./renders --scene S01 --cost 12 -- <你的生成命令>                              # Agent 用这条投
```

没批、超上限、参考图批完又改过，`spend` 都会拒绝。额度在终端里批，网页上没有批积分的按钮。

它防的是 Agent 忘事和自作主张，不是沙箱。`--cost` 是 Agent 自己报的数，不是平台账单；没写进钩子 `--match` 的脚本它也看不见。平台那边的消费上限照样要设。

示范片《守灯人》由 AI 生成，人物都是虚构的，同样按 MIT 许可。本机服务只监听 `127.0.0.1`；通过 MCP 连接云端客户端时默认会附带截图，若只需文字和本地路径请传 `images: false`。
