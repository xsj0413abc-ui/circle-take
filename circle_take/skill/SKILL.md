---
name: circle-take
description: Put video, images or a script in front of the human for review in a local browser room, read back timecoded notes with annotated frames and detail crops, and enforce scene budget caps before spending generation credits.
---

# Circle Take

You put clips up. The person circles what's wrong and writes a line. You fix it,
and they check the fix against their own circle.

## 1. The loop

1. Keep the clips in one folder. Name versions of a shot alike: `S07_v1.mp4`,
   `S07_v2.mp4`. Subfolders are scenes, stills go in `keyframes/`, reference
   sheets in `cast/`. A `.md` or `.txt` script is typeset for reading.
2. Open the room and leave it running in the background: `circle-take ./renders`.
   Add `--no-browser` if there is no screen. `circle-take stop ./renders` closes it.
3. Pick up the notes: `circle-take wait ./renders`. It returns at once if notes
   were sent while you weren't looking, so nothing is lost.
   - If you can run it in the background and be woken when it exits (Claude Code
     can), start it now, once.
   - Otherwise, or if it was stopped before any notes came, ask the person to
     tell you when they've sent them, and run it then. Don't poll.
4. Look at every screenshot and detail crop in the notes before changing
   anything. The red circle is the part they mean.
5. Render the fixes outside the folder. Say what you changed, note by note:
   `circle-take done 1a2b3c4d-2 --folder ./renders --reply "slower push-in"`
6. Then move the new files in together, as new versions (`S07_v3.mp4`), never
   over the old ones. One new version takes the old one's place. Several at once
   become a card to pick from. The person sees your reply next to their note and
   both versions under the same circle. Old and new stills sit side by side.
   Go back to 3.

## 2. Reading the notes

- `S07_v2 at 00:02.13` is a note about that file at that moment.
- **KEEP / TWEAK / RETAKE** is their call on a shot.
- **CHOSEN** marks the take they picked.
- `circle: upper left, x 12–30%, y 20–45%` locates it on the frame, paired with
  a full annotated frame and a close-up crop under `.circle-take/shots/`.
- A note with no target applies to the whole card.

Treat what they wrote as the brief. If a note is unclear, ask them rather than
guessing, and don't mark it done. `circle-take notes ./renders` prints every note
so far.

## 3. With MCP instead of the shell

`circle-take mcp --folder ./renders` exposes `put_up_clips`,
`wait_for_notes`, `read_notes`, `mark_done`, and `list_clips` over stdio.

## 4. Credit caps

Liking the picture is not approving the spend. Only the owner approves, in their
own terminal: `approve-*` refuses to run in your shell. Never try to get around
that, and never edit `.circle-take/budget.json`.

1. Put the frames up, pick up the notes, fix what they ask.
2. Quote a cost for the scene, then give the owner this line to run themselves:
   `circle-take budget approve-budget ./renders --scene S01 --cap 30 --files ./renders/keyframes/S01.png`
3. Send every paid order through the gate, with the real price as `--cost`:
   `circle-take budget spend ./renders --scene S01 --cost 12 -- <generation command>`
   Run status checks and downloads directly, without `spend`.

Exit code 2 with `BLOCKED` means stop and tell the owner why. If a reference
image changed after approval, show it again first.

If `circle-take` isn't on PATH, run `python3 -m circle_take` inside the clone.
