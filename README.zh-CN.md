# 圈片 · Circle Take

在画面上圈出哪里不对，你的编程 Agent 去改，改好了对着你自己画的圈核。

[English](README.md) · [MIT 许可](LICENSE) · 在你自己的电脑上跑，有 Python 3.9 以上和浏览器就行，不用装别的

![煤油灯跳到了桌子另一边：圈出来、交出去，新的一版回来，新旧两边都带着同一个圈对着看](docs/round.gif)

- **你**停在一帧上，画个圈，写一句话，点提交。
- **你的 Agent** 拿到文件名、时码、带圈的整帧，和圈里那一小块的放大图。
- **改好的**回到原来的位置。按 `R`，新旧两版摆在一起，圈还在，旁边写着 Agent 说它改了什么。

给用 Claude Code、Codex 或别的能跑命令行的 Agent 做图做视频的人用。同一镜有几条备选，按 `G` 一起放，按 `W` 拉帘比，选中哪条跟意见一起交。

## 先试一下

```sh
uvx --from git+https://github.com/xsj0413abc-ui/circle-take circle-take demo
```

没有 [uv](https://docs.astral.sh/uv/) 就把仓库克隆下来，在里面跑 `python3 -m circle_take demo`（Windows 把 `python3` 换成 `py`）。

浏览器会打开一部静音短片，右上角能切中文。S04 里的煤油灯放错了边：圈出来，写一句，点提交。按 `?` 看快捷键。

## 安装

```sh
uv tool install git+https://github.com/xsj0413abc-ui/circle-take      # 或 pipx install git+https://github.com/xsj0413abc-ui/circle-take
```

没有上 PyPI，别按名字 `pip install`。

然后把仓库链接发给你的 Agent，说一句「帮我装好」，它照[英文说明的 Set it up 一节](README.md#set-it-up-for-the-agent-reading-this)做。点提交只是把意见存下来，不会自己叫醒 Agent，交完跟它说一声。

## 每场的积分上限

画面过了是一回事，花钱是另一回事，所以分成两条命令。两条都由你在自己的终端里跑，要亲手输入 `yes`；没有终端的命令行跑不了，Agent 平时用的就是那种。

```sh
circle-take budget approve-visual ./renders --scene S01 --files ./renders/keyframes/S01.png          # 只过画面，0 积分
circle-take budget approve-budget ./renders --scene S01 --cap 30 --files ./renders/keyframes/S01.png  # 这一场累计最多 30
circle-take budget spend ./renders --scene S01 --cost 12 -- <你的生成命令>                              # Agent 用这条投
```

没批、超上限、参考图批完又改过，`spend` 都会拒绝。参考图在你上次交意见以后换过，批之前会先告诉你。

**光有这几条命令，只是提醒，不是锁。** 它拦得住忘事的 Agent，拦不住绕开 `spend` 的。用 Claude Code 就把[英文说明里的钩子](README.md#credit-caps-per-scene)挂上。`--cost` 是 Agent 自己报的数，不是账单，平台那边的消费上限照样要设。

示范片《守灯人》由 AI 生成，人物都是虚构的。
