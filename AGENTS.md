# Working on marin-jobs

## Architecture

This is a static, zero-build MarinOS app made from marin-app-template. It uses the MarinOS App Shell installed under `vendor/marinos/`; `platform.shell` in `marin.yml` must match `vendor/marinos/manifest.json`.

## Boundaries

- Keep shell component hosts in the initial HTML and load the deferred shell before the app script. Use app-owned templates for the icon, About, and Accessibility content.
- Keep the primary workflow first inside `main#main` as `#start[data-tab-section]`. Do not add duplicate shell section IDs, navigation markup, or a second shell runtime.
- Do not edit `vendor/marinos/`. Use the shell's installer to adopt an approved release, update `platform.shell`, and re-test. Fix shared defects upstream rather than overriding shell internals in app CSS.
- Preserve the app's fonts, security configuration, reporting contacts, and `.nojekyll` unless a separately scoped task changes them. Do not claim a security or accessibility review just because the shell renders those sections.
- Keep the CSP/referrer meta block static and before resource-loading elements. After a reviewed change to `security.json`, run `python3 scripts/sync-security-meta.py --write`; never inject policies at runtime or claim header-only protection via meta tags.

- Keep the page small. The list draws 100 job classes at a time ("Show more", `PAGE` in `assets/app.js`). Drawing every class with its details made about 28,000 elements. Counts and the CSV and JSON exports use every match, drawn or not.
- The shell draws the cards (`marinCard`), and a job class's page (`?job=` and its class code) and the comparison (`marinRecordPage`); `cardOf`, `jobPageOf` and `COMPARE_FIELDS` in `assets/app.js` say what is on each. Their layout is Marin UI's ("The page of a thing" in its `docs/components.md`): change it there, not here. Do not draw the list again on Back, or the card loses focus.
- Titles show as `row.name` (`displayName` in `assets/job-pay-core.js`). Downloads keep `row.title`, the dataset's own words.

## Outside code

Do not add a library, package, font, GitHub Action, container, outside script or copied code on your own. This goes for people and tools, tests included.

1. Try without it: the browser, Node or Python, the App Shell, Marin UI, or something already on `marin-digital-standards/security/approved-dependencies.json`.
2. If that does not work, stop. Fill in the request form in `marin-digital-standards/security/dependencies.md` and give it to the platform owner.
3. Add it only after the list has it, at the exact version listed.

`.github/workflows/shared-checks.yml` checks every pull request against the list. Never change that file, or hide a file from the check, to make it pass.

## Before finishing

Run `bash scripts/check.sh` and, when Playwright is available, `bash scripts/check.sh --browser`. Do not claim a security or accessibility review that has not happened.

## References

- `marin-app-shell`: component implementation, integration contract, release notes, and installer.
- `marin-ui`: design system consumed through the shell release, not independently synced into this app.
- `marin-digital-standards`: accessibility, content, brand, security, and product-design requirements.
- `marin-skills/marin-app-builder`: scaffolding workflow that must reflect this component-based starter.
