# Handoff

Last updated 5 December 2026. Version 1.0.3 is the current build for both stores.

## Where things stand

| Store | State |
|---|---|
| Chrome Web Store | 1.0.3 rejected on 6 December for keyword spam (Yellow Argon): both descriptions listed six site names. Fixed in `store\listing.md`; paste the new descriptions into the dashboard and resubmit. The package is unchanged. |
| Firefox Add-ons (AMO) | On hold. Build is ready and linted; not submitted yet. The Firefox screenshots are out of date. |

## Chrome Web Store

Dashboard: <https://chrome.google.com/webstore/devconsole>, item `lehehkokgncjndplpdnakdlbpfplodbc`. Public page: <https://chromewebstore.google.com/detail/lehehkokgncjndplpdnakdlbpfplodbc>.

What was sent with 1.0.3:

- Package `store\sweep-chromium-1.0.3.zip`, from `.\package-chromium.ps1`.
- Screenshots: English localised and global from `store\images\en\` (1-popup, 2-settings, 3-dark); Chinese (Taiwan) localised from `store\images\zh_TW\`. Promo tiles from `store\images\en\`.
- Promo video <https://youtu.be/2YhjdQX-1cw>, unlisted, on the "Vernon" channel (@weehongayden90). It is in the English localised field and the global field; Chinese has none of its own and falls back to the global one.
- The Chinese description now has the sync sentence, so both descriptions match `store\listing.md`.
- Privacy tab: the `storage` justification covers `chrome.storage.sync`; Support URL is the GitHub issues page.

The old promo video (`zHTU9PsyMd4`) is no longer linked from the store and can be removed from YouTube when convenient.

**Rejected 6 December (keyword spam).** Google flagged the "Stay signed in" bullet in the English and Chinese (Taiwan) descriptions for naming Google, GitHub, ChatGPT, Claude, WhatsApp Web and Telegram Web. Both bullets now say "common sign-in sites" instead. To resubmit: on the dashboard's Store listing tab, replace the English and the Chinese (Taiwan) descriptions with the ones in `store\listing.md`, save, and press Submit for review. The same 1.0.3 zip can stay, since the description is not part of the package. The screenshots also show the quick buttons, but Google flagged only the description text.

If it is rejected again, the next most likely question is single purpose (the update check), as noted in `store\listing.md`.

## Firefox Add-ons: what is left

Done:

- `dist\firefox` (1.0.3) passes `npx web-ext@10 lint` with 0 errors. One warning: Firefox for Android 140 ignores `data_collection_permissions`. Harmless for the desktop listing.
- `store\sweep-firefox-1.0.3.zip` built with `web-ext build` (ignored by git; rebuild with `npx web-ext@10 build --source-dir dist\firefox --artifacts-dir store --filename sweep-firefox-1.0.3.zip --overwrite-dest`).
- Listing text is ready in `store\amo-metadata.json` (English and Traditional Chinese, includes sync).

To do:

1. **Redo the 6 Firefox screenshots** in `store\images\firefox\en\` and `zh_TW\`. They date from 19 November and still show the WhatsApp and Telegram quick buttons and the two "Stay signed in" toggles, and have no sync card. Firefox is not installed on this machine. Pending decision:
   - Install Firefox (`winget install Mozilla.Firefox`) and add Firefox support to `tools\make-store-images.js` (recommended: real captures).
   - Or render them in Chrome with Sweep forced into Firefox mode. `IS_FIREFOX` in `src\clean.js` is `typeof api.runtime.getBrowserInfo === 'function'`, so stubbing that before the scripts load switches the UI. The output is Chrome's rendering, not Firefox's.
2. **Submit the listed add-on.** Either:
   - Website: sign in at <https://addons.mozilla.org/developers/>, upload the zip on the submit page, and fill the form from `amo-metadata.json`; or
   - Script: `.\sign-firefox.ps1 -Listed`, which asks for the JWT issuer and secret from <https://addons.mozilla.org/developers/addon/api/key/>.
3. **On the AMO edit page:** upload the new screenshots, set Support website to `https://github.com/weehong-1/sweep/issues`, optionally paste the privacy policy, and check the category is Privacy & Security. Steps are in `store\amo-listing.md`.

The add-on ID `sweep@personal.local` (in `manifest.firefox.json`) becomes permanent with the first listed submission. Change it before submitting if a different ID is wanted.

## Working notes

- Git pushes go to GitHub only, through the `toy.github.com` SSH alias (account weehong-1). The default `github.com` key signs in as an account that cannot push here.
- Commits need the identity passed explicitly, because none is set globally: `git -c user.name="Vernon Wee Hong KOH" -c user.email="261549452+weehong@users.noreply.github.com" commit ...`
- Neither Claude browser can drive the Chrome Web Store dashboard: Claude in Chrome is blocked there (Chrome blocks every extension on the store), and since 6 December the desktop app's built-in browser refuses to load `chrome.google.com` at all ("only works in a full browser"). Dashboard changes have to be made by hand.
- Store images and the promo video are regenerated from the current build with `.\tools\make-store-images.ps1` and `.\tools\make-promo-video.ps1`. A new video has to be uploaded to YouTube again and its link updated in the dashboard.
