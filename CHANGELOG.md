# Changes

## 0.2.1

The second round works.

- A fixed shot comes back in the same place. Before, it moved to a card of its own and your notes on it couldn't be checked.
- Each note is checked once, next to the new version, with what the agent said it changed.
- Only new clips bring a card back. Opening the room in another browser no longer makes you start over.
- After Send, the page says whether your agent has picked up the notes, and gives you a line to paste if it hasn't.
- A clip that is still being written stays out of the room. New ones show up by themselves until you touch the page; after that it asks first.
- Recent calls no longer marks your notes as passes. Only a pass gets a circle.
- `budget approve-visual` and `approve-budget` tell you if the image changed after you last sent notes on it, or if you never did.
- Removed: the macOS face helper, `tools/budget_gate.py` (use `circle-take budget`), and the advice to poll for notes.

## 0.2.0

- Full-screen local review room, timeline, side-by-side / wipe take comparisons, and contact-sheet drilldown.
- Source-rate frame stepping, red-pencil circling returning both annotated full frames and detail crops, plus focus-to-mute note input.
- `circle-take budget`: a credit cap per scene, approved by the owner in a terminal and locked to the SHA-256 of the reference images. Optional Claude Code `PreToolUse` hook.
- Review reports, CSV, Markdown, JSON, Resolve marker EDL, and Final Cut marker FCPXML exports.
- Previous-cut snapshots, optional cut detection, and local continuity views.
- Bundled silent sample reel (`The Keeper`) and automated stdlib test suite.
