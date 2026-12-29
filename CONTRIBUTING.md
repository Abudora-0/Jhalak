# Contributing to Jhalak

Thanks for wanting to help. Bug reports are as useful as code.

## Report a bug

[Open an issue](https://github.com/Abudora-0/Jhalak/issues/new) and include:

- the version of Jhalak and of Windows
- what you did, what you expected and what happened
- the exact error text or a screenshot, with personal details removed

## Suggest a change

Open an issue first for anything bigger than a small fix, so nobody spends a weekend on something that does not fit.

## Set up the project

You need Windows, stable Rust, a current Node.js and the WebView2 runtime.

```
npm install
npm run mpv
npm run tauri dev
```

Before you open a pull request, run the checks:

```
npm run check
npm test
```

## Send a pull request

1. Fork the repo and make a branch.
2. Keep to one topic per pull request, and match the style of the code around your change.
3. Say what changed and how you tested it. Add a screenshot if it can be seen.

Fixes to the translations in `translations` are welcome too, especially from native speakers.

By sending a change you agree that it is released under the [PolyForm Noncommercial License 1.0.0](LICENSE). Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).
