<!--
   - This Source Code Form is subject to the terms of the Mozilla Public
   - License, v. 2.0. If a copy of the MPL was not distributed with this
   - file, You can obtain one at http://mozilla.org/MPL/2.0/.
   -->

# Contributing to the browser

Thanks for your interest. The browser is a small project, so please open an issue
to talk about a change before you spend time on a large pull request.

## Getting started

1. Build the browser as described in the [README](./README.md#building).
2. Make your change in this repository, not in the engine: the browser's own code
   lives in `src/zen/`, changes to Firefox's code are `*.patch` files under
   `src/`, default prefs are in `prefs/*.yaml`, interface text is in
   `locales/en-US/`.
3. Rebuild with `./mach build faster` (in `engine/`) for front-end changes and
   test with a fresh profile.

## Rules

- **Do not rename saved names.** Prefs, file names in the profile, toolbar
  button ids and command ids that are already shipped are read from users'
  profiles. Renaming them loses people's settings unless a migration comes with it.
- **Keep license headers.** Every file keeps its MPL 2.0 header; new files get one.
- **One change per pull request**, with a short description of what you
  changed, why, and how you tested it (screenshots for visual changes).
- Run `npm run lint` and fix new problems in the files you touched.
- Check both tab layouts (tabs on top and the sidebar) for anything that
  touches tabs, the toolbar or Settings.

## License

By contributing you agree that your contribution is licensed under the
[Mozilla Public License 2.0](./LICENSE).
