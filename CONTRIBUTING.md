# Contributing

Issues help most. Say what you did, what you expected, and your browser and system. The sample film (`circle-take demo`) is the easiest way to show a problem. Please keep private clips, paths and notes out of it.

Pull requests are welcome, with one thing to know: this repository is built from the tool we use ourselves. `circle_take/web/viewer.*` and `circle_take/ext/` are generated, so we redo changes to those by hand at the source, and they ship with the next version. Everything else can be changed here as it is.

Run the tests before you send it:

```sh
python3 -B -m unittest discover -s tests
```
