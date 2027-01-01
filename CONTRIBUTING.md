# Local verification & contributing

Use the supplied silent sample for reproducible checks. Keep private renders and reports outside this directory.

```sh
python3 -B -m unittest discover -s tests -v
python3 -B -m circle_take demo "./The Keeper"
```

There is no build step: edit the files and restart the room. The two interface languages are separate files, so change `circle_take/web/viewer.en.js` and `viewer.zh.js` together (same for the `.css`).

Check both interface languages. On a paused clip, step one frame in each direction and circle a detail. Export a report and JSON, send the note and open All notes. Check the frame and crop against the original.

Record browser and operating system versions with a minimal reproduction using neutral filenames. Keep local paths, images and private notes out of issues or pull requests.

Released under the [MIT License](LICENSE).
