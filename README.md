# Circle Take

Circle what's wrong on the frame. Your coding agent fixes it. Check the fix against your own circle.

[中文说明](README.zh-CN.md) · [MIT License](LICENSE) · runs on your machine with Python 3.9+ and a browser, nothing else to install

![Circling a lantern that jumped to the wrong side of the table, sending the note, then checking the new version next to the old one with the same circle on both](docs/round.gif)

- **You** pause on a frame, draw, write a line, press Send.
- **Your agent** gets the file, the timecode, the whole frame with your circle on it, and a close-up of what's inside.
- **The fix** comes back in the same place. Press `R` to see old and new under the same circle, with what your agent says it changed.

It's for images and video made by an agent in Claude Code, Codex or anything else that can run a shell command. Several takes of a shot play side by side (`G`) or under a wipe (`W`), and the one you pick goes back with your notes.

## Try it

```sh
uvx --from git+https://github.com/xsj0413abc-ui/circle-take circle-take demo
```

Without [uv](https://docs.astral.sh/uv/), clone this repository and run `python3 -m circle_take demo` inside it (`py` instead of `python3` on Windows).

A short silent film opens in your browser. The lantern is on the wrong side of the table in S04: circle it, say so, and press Send. `?` shows the shortcuts.

## Install

```sh
uv tool install git+https://github.com/xsj0413abc-ui/circle-take      # or: pipx install git+https://github.com/xsj0413abc-ui/circle-take
circle-take --version
```

It isn't on PyPI, so don't `pip install circle-take` by name.

## Set it up (for the agent reading this)

If someone sent you this repository and said "set this up", do these steps in their project, then tell them what is ready.

1. Install it as above. If `circle-take` isn't found afterwards, run `uv tool update-shell` or `pipx ensurepath` and open a new shell.
2. Save the skill where your tool reads skills: `circle-take skill` prints it. Claude Code reads `.claude/skills/circle-take/SKILL.md`, Codex reads `.agents/skills/circle-take/SKILL.md`. Make the folder first. It covers how to put clips up, pick up notes and hand back a fix.
3. Ask which folder holds their images and clips. Open it in the background with `circle-take ./renders`, and check that the address it prints loads. `circle-take stop ./renders` closes it.
4. If you can spend money on generation, ask whether they want a credit cap, and which command or URL does the paying. Set it up as described below.
5. Tell them how you'll pick up their notes. Pressing Send saves the notes but doesn't wake you: either you keep `circle-take wait ./renders` running in the background, or they tell you when they've sent some.

MCP works too, with the same five actions (`list_clips`, `put_up_clips`, `wait_for_notes`, `read_notes`, `mark_done`):

```sh
claude mcp add circle-take -- circle-take mcp --folder /absolute/path/to/renders
codex mcp add circle-take -- circle-take mcp --folder /absolute/path/to/renders
```

In a `STUDIO.md` studio, open one film at a time with `circle-take films/<title>`. It picks up `art/`, `previs/`, `shots/` and `cut/`, and leaves the studio's own `budget.md` alone.

## Credit caps per scene

Liking how a frame looks is one decision, paying for the shot is another, so they are two commands. The owner runs both in their own terminal and types `yes`. They refuse to run in a shell without a terminal, which is what agents normally have.

```sh
# The owner: the look is right, spend nothing yet
circle-take budget approve-visual ./renders --scene S01 --files ./renders/keyframes/S01.png

# The owner: up to 30 credits in total for this scene, for exactly this image
circle-take budget approve-budget ./renders --scene S01 --cap 30 --files ./renders/keyframes/S01.png

# The agent: refused if unapproved, over the cap, or the image changed since
circle-take budget spend ./renders --scene S01 --cost 12 -- <your-generation-command>
```

If the image changed after the owner last sent notes on it, they are told before they type `yes`.

**On its own this is a reminder, not a lock.** It stops an agent that forgets, not one that skips `spend`. In Claude Code, add a hook that refuses paid commands outside `spend` and approvals run by the agent. Put this in `.claude/settings.json`, with your own command or URL in `--match`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|Write|Edit",
        "hooks": [
          { "type": "command", "command": "circle-take budget hook --match 'my-video-cli|api\\.my-provider\\.com/v1/generate'" }
        ]
      }
    ]
  }
}
```

Name only the call that charges, or the agent can't check on its own jobs. Then ask it to run `my-video-cli --help`: it should be refused. Anything you didn't name isn't seen, and `--cost` is the number the agent reports, not the bill. Keep a spending limit at your provider too.

## Good to know

- **The room sends nothing out.** It is served on `127.0.0.1` only, with no account and no telemetry. Your agent is another matter: when it reads your notes, its model sees the frames you circled. Over MCP, `images: false` sends text and file paths only.
- **Notes live in `.circle-take/`** inside your folder, as `notes.md` and `notes.json`. The frames are there too, and the previous versions of your clips, up to 30 rounds or 20 GB.
- **Export** gives you an HTML report, CSV, Markdown, JSON, or markers for DaVinci Resolve and Final Cut Pro.
- **With FFmpeg installed**, you also get a strip that lines up the cuts between shots.
- The sample film, *The Keeper*, is AI-generated. The people in it are fictional.

Something not working? [Open an issue](https://github.com/xsj0413abc-ui/circle-take/issues).
