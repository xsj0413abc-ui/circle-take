# Circle Take

Watch a cut in a local browser screening room, compare takes side by side or with a wipe, circle the part you want changed, and write one line. Your coding agent gets the file, exact timecode, full annotated frame, and a close-up crop—and a separate command keeps a credit cap per scene that only you can approve.

[中文说明](README.zh-CN.md) · v0.2.0 · [MIT License](LICENSE) · Python 3.9+ standard library only (no runtime dependencies; any agent that can run a shell command or an MCP server).

![The Keeper in the review room](docs/screen.jpg)

## Why it exists

Reviewing 50–100 keyframes and multi-take video clips directly inside an AI agent's chat window blows up the LLM context window (forcing constant `/compact` summaries that make the agent forget earlier notes) and makes you scroll up hundreds of lines to match image numbers. Clicking files in an IDE sidebar only opens one image at a time. And writing *"don't spend credits without asking"* in `CLAUDE.md` or `AGENTS.md` eventually gets forgotten in long sessions.

Circle Take moves visual review into a dedicated `127.0.0.1` darkroom HTML server, and adds a command-line credit cap for each scene. The cap is set in the terminal, not in the browser.

## Try the sample

```sh
git clone https://github.com/xsj0413abc-ui/circle-take && cd circle-take
python3 -m circle_take demo "./The Keeper · 5 shots · v1"
```

1. Your browser opens a silent sample film (a 5-shot reel plus 3 takes of shot 8). Press `Space` to play/pause, `,` and `.` to step frame by frame. Drag a red circle on the lighthouse and type *"Dim this light."* (clicking into the note box automatically mutes playback).
2. Open the **S08 human light** card. Compare the three takes side by side (`G`) or with a draggable wipe (`W`) and press `1` / `2` / `3` to pick one. Press `?` for shortcuts on the current card.
3. Open the last image on **keyframes** (a 6-panel contact sheet). Click any panel to zoom in, move with the arrow keys, write per-panel notes, or jump to the full-resolution original and back.
4. Click **Send** (`⌘ Return`, or `Ctrl Enter`) to record the round locally under `.circle-take/`, or **Export** for HTML report, CSV, Markdown, JSON, Resolve marker EDL, or Final Cut marker FCPXML.
5. Switch to **中文** in the top right if preferred. Press `Ctrl+C` in the terminal to stop.

![A wipe between two takes with a red circle](docs/compare.jpg)

## Install

```sh
uv tool install git+https://github.com/xsj0413abc-ui/circle-take      # or: pipx install git+https://github.com/xsj0413abc-ui/circle-take
circle-take --version
```

Needs Python 3.9+. Nothing else is installed. It is not on PyPI, so don't `pip install circle-take` by name. To run from a clone without installing, use `python3 -m circle_take` wherever this page says `circle-take` (on Windows: `git clone https://github.com/xsj0413abc-ui/circle-take`, `cd circle-take`, `py -m circle_take demo --no-browser`).

## Set it up (for the agent reading this)

If someone sent you this repository and said "set this up", do these steps in their project, then tell them what is ready.

1. Install it as above. If `circle-take` isn't found afterwards, run `uv tool update-shell` or `pipx ensurepath` and open a new shell.
2. Save the skill where your tool reads skills: `circle-take skill` prints it. Claude Code reads `.claude/skills/circle-take/SKILL.md`, Codex reads `.agents/skills/circle-take/SKILL.md`. Make the folder first.
3. Ask which folder holds their clips. Name takes `S07_v1.mp4`, `S07_v2.mp4`. Subfolders become scenes.
4. Start the room in the background: `circle-take ./renders --no-browser` (or omit `--no-browser` to open a tab). Read notes with `circle-take wait ./renders --timeout 540`. Stop a background server with `circle-take stop ./renders`.
5. Optional MCP instead of the shell (five tools: `list_clips`, `put_up_clips`, `wait_for_notes`, `read_notes`, `mark_done`):
   ```sh
   claude mcp add circle-take -- circle-take mcp --folder /absolute/path/to/renders
   codex mcp add circle-take -- circle-take mcp --folder /absolute/path/to/renders
   ```
6. If you can spend money on generation, set up the credit cap below. Ask what command or URL does the paying, and put it in `--match`.
7. Check it: `circle-take demo --no-browser` prints a local address. Stop it with Ctrl+C.

### With a `STUDIO.md` studio

Open one film at a time: `circle-take films/<title>`. It picks up `art/`, `previs/`, `shots/` and `cut/`; text files such as `film.md` appear as readable cards. The producer puts work up, runs `circle-take wait films/<title> --json` (or `circle-take notes films/<title> --json`), and logs each note via `STUDIO.md`'s `take-notes` skill. The director sends every paid order through `circle-take budget spend`. The studio's own `budget.md` is left alone; the cap lives in `.circle-take/budget.json`.

## Credit caps per scene

Liking how a frame looks is one decision, paying for the shot is another. They are two commands, and only the owner runs them, in their own terminal. Both ask for a typed `yes` and refuse to run in a shell without a terminal, which is what agents normally have.

```sh
# The owner: the look is right, spend nothing yet
circle-take budget approve-visual ./renders --scene S01 --files ./renders/keyframes/S01.png

# The owner: up to 30 credits in total for this scene, for exactly this image
circle-take budget approve-budget ./renders --scene S01 --cap 30 --files ./renders/keyframes/S01.png

# The agent: refused if unapproved, over the cap, or the image changed since
circle-take budget spend ./renders --scene S01 --cost 12 -- <your-generation-command>
```

`circle-take budget status ./renders` shows caps and the ledger. If a command fails, its credits stay counted, because the provider may have charged.

### Claude Code hook (optional)

Refuses paid commands that skip `spend`, and approvals run by the agent. **It only knows the commands you name**, so replace the `--match` pattern with yours. Name only the call that charges: if the pattern also covers status checks or downloads, the agent can't follow its own job. Put this in `.claude/settings.json`:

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

Then ask the agent to run `my-video-cli --help` directly. It should be refused. If it isn't, the hook isn't loaded.

**What this does not do.** It catches an agent that forgets or guesses. It is not a sandbox. `--cost` is the number the agent reports, not the provider's bill, and a script or MCP tool you didn't name in `--match` isn't seen. Keep a spending limit at your provider too. Other agents get the `spend` check and the terminal-only approval, without the hook.

## Privacy, storage & optional helpers

- **Local-only server**: listens strictly on `127.0.0.1` with host/origin validation, symlink traversal protection, no accounts, and no telemetry. Pass `images: false` over MCP if you want text and local paths without sending frame bytes to a cloud model.
- **Local storage**: `.circle-take/` stores `notes.md`, `notes.json`, annotated full frames + crops (`.circle-take/shots/`, 400 MiB cleanup target), and previous-cut snapshots for revision diffing (`R`, 30 rounds / 20 GiB target). Tune via `CIRCLE_TAKE_FRAMES_CAP`, `CIRCLE_TAKE_KEEP_ROUNDS`, and `CIRCLE_TAKE_KEEP_GB`.
- **Optional local tools**: if `ffmpeg` and `ffprobe` are on `PATH`, Circle Take unlocks a frame-per-shot continuity strip. On macOS 14+ with Apple Command Line Tools, `zsh circle_take/ext/mac/build.sh` compiles an optional local face-comparison helper (never compiled or run automatically).
- **Sample film**: *The Keeper* is AI-generated. The people in it are fictional. It is covered by the same MIT license.
