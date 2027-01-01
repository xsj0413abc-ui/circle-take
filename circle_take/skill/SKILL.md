---
name: circle-take
description: Put video, images or a script in front of the human for review in a local browser room, read back timecoded notes with annotated frames and detail crops, and enforce scene budget caps before spending generation credits.
---

# Circle Take

A local review room + scene budget gate. You put clips or keyframes up; the person watches in their browser, compares takes side by side or with a wipe, circles details on the picture, writes notes, and sends. You get the notes as text with timecodes, file paths, annotated full frames, and detail crops.

Requires Python 3.9 or newer (zero third-party runtime dependencies).

## 1. The review loop

1. Put the clips in one folder. Name takes of one shot alike (`S07_v1.mp4`,
   `S07_v2.mp4`, or `shot07_take2.mp4`) so they can be compared. Subfolders are
   scenes. Put stills in `keyframes/` and reference sheets in `cast/`. A `.md`
   or `.txt` script is typeset for reading.
2. Open the room and leave it running in the background (pass `--no-browser` if running headless, `--port PORT` to prefer a port, and `circle-take stop ./renders` to stop it cleanly):
   `circle-take ./renders`
3. Wait until the person sends notes:
   `circle-take wait ./renders --timeout 540`
   Exit code 3 means nothing yet: run it again. Notes sent while you weren't
   waiting come back from the next `wait`, so nothing is lost.
4. Inspect every screenshot and detail crop listed in the notes before changing
   anything. A red circle shows the exact part of the frame they mean.
5. Render revisions as new files (`S07_v3.mp4`) rather than overwriting, so the
   person can compare revisions (`R`).
6. Close each note you handled with one line on what changed:
   `circle-take done 1a2b3c4d-2 --folder ./renders --reply "slower push-in"`

## 2. Reading the notes

`.circle-take/notes.md` (same content as `notes.json`):

- `S07_v2 at 00:02.13` is a note about that file at that moment.
- **KEEP / TWEAK / RETAKE** is their call on a shot.
- **CHOSEN** marks the take they picked.
- `circle: upper left, x 12–30%, y 20–45%` locates it on the frame, paired with
  both a full annotated frame and a close-up crop under `.circle-take/shots/`.
- A note with no target applies to the whole card.

Treat what they wrote as the brief. If a note is unclear, ask them rather than
guessing, and don't mark it done.

## 3. With MCP instead of the shell

`circle-take mcp --folder ./renders` exposes `put_up_clips`,
`wait_for_notes`, `read_notes`, `mark_done`, and `list_clips` over stdio.

## 4. Credit caps

Liking the picture is not approving the spend. Only the owner approves, in their
own terminal: `approve-*` refuses to run in your shell. Never try to get around
that, and never edit `.circle-take/budget.json`.

1. Put the frames up, wait for notes, fix what they ask.
2. Quote a cost for the scene, then give the owner this line to run themselves:
   `circle-take budget approve-budget ./renders --scene S01 --cap 30 --files ./renders/keyframes/S01.png`
3. Send every paid order through the gate, with the real price as `--cost`:
   `circle-take budget spend ./renders --scene S01 --cost 12 -- <generation command>`
   Run status checks and downloads directly, without `spend`.

Exit code 2 with `BLOCKED` means stop and tell the owner why. If a reference
image changed after approval, show it again first.

If `circle-take` isn't on PATH, run `python3 -m circle_take` inside the clone.
