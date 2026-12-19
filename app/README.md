# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

## Local development

Install dependencies with Node.js 22 or later, then set `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY` in `app/.env` (see `.env.example`). From `app/`:

```sh
npm install
npm run dev
```

### 1Password `op://` references

If `.env` holds 1Password secret references such as
`VITE_SUPABASE_URL=op://sheet-music/Supabase/url`, a plain `npm run dev` shows a
**blank page**. Vite does not resolve `op://` references — it injects the literal
string, `createClient` rejects it with
`Invalid supabaseUrl: Must be a valid HTTP or HTTPS URL.`, and the app never
mounts (the browser console shows that error and `#root` stays empty).

Resolve the references at run time with the 1Password CLI instead:

```sh
op run --env-file=.env -- npm run dev
```

`op run` sets the resolved values as environment variables, which Vite prefers
over the values in `.env`. Use the same wrapper for the other commands, for
example `op run --env-file=.env -- npm run build`. Running
`op inject -i .env -o .env.local` once also works, but writes the secrets to
`.env.local` in plain text.

## iOS

Install dependencies with Node.js 22 or later, then set `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY` in `app/.env` or the environment. From `app/`, run:

```sh
npm run ios:sync
npm run ios:open
```

If `.env` contains 1Password `op://` references, resolve them during the build
instead of bundling the references into the app:

```sh
op run --env-file=.env -- npm run ios:sync
```

The iOS app loads the deployed GitHub Pages site. Once its offline service worker
has installed, it can also start from the cached app shell without a connection.
Web updates appear without reinstalling; native or Capacitor config changes need a
rebuild. The first launch after switching from the bundled app may require
signing in again because the storage origin differs. Capacitor documents
`server.url` as a live-reload feature, so this is not an officially supported
production setup; only trust the configured site with the native bridge.

In Xcode, select a signing team and a connected device, then build and run the
app. Run the sync command again when Capacitor configuration, native plugins,
or bundled web assets change.
Camera capture requires the updated native camera permission description and a
rebuilt iOS app; the system will ask for camera access on first use.
"Choose from Photos" opens the Apple Photos picker (including iCloud Photos); selected images are combined into one PDF and need no extra permission.
Document scanning uses Apple's native scanner on supported iPhones and iPads.
Rebuild and reinstall the iOS app after adding or changing the native scanner;
the browser and older installations can still capture photos as a PDF.

### Update connected iPhone and iPad

After merging an app update, safely update the local default branch and confirm
that the GitHub Pages deployment has succeeded. Connect and unlock each device,
and ensure it is paired, has Developer Mode enabled, and is provisioned for the
signing team configured in Xcode. From the repository root:

```sh
xcrun devicectl list devices

xcodebuild -project app/ios/App/App.xcodeproj -scheme App \
  -configuration Debug -destination 'generic/platform=iOS' \
  -derivedDataPath "$HOME/Library/Developer/Xcode/DerivedData/SheetMusicDevice" \
  build

xcrun devicectl device install app --device <DEVICE_ID> \
  "$HOME/Library/Developer/Xcode/DerivedData/SheetMusicDevice/Build/Products/Debug-iphoneos/App.app"
```

Replace `<DEVICE_ID>` with the iPhone's identifier from the device list, then
repeat the install command with the iPad's identifier. Installing over the
existing app does not require uninstalling it. If a device is unavailable,
update it when it is connected.

On iOS, YouTube videos open in an in-app player. Its WebView uses the app's
bundle ID as the HTTPS base URL so YouTube receives the required referrer.
Keep that bundle ID in `WKAppBoundDomains` or WebKit blocks the player.
Browser playback continues to use the embedded player in the video feed.

In the library, use the always-visible **Setlists** search field on a piece
to add it to active setlists. Already-added setlists appear as chips, and new
entries are appended.
Setlists and memberships load once when the library opens and refresh when
you return to it. Archived setlists must be restored before they can be edited.
The setlist menu starts collapsed; expand it to select, create or reorder setlists.
In live mode, zoom includes 87.5% between 75% and 100%. Choose **Fit** to show
each whole score page within the available space; choose it again to return to
the previous zoom.
Live mode also shows a dismissible reminder to set iPhone or iPad Auto-Lock to
Never before playing. It does not change the device setting, and reappears the
next time live mode opens.
In Library, open **Filters** and choose a setlist to show only its tunes.
Archived setlists are also available, and the filter combines with search and other filters.
When playing a setlist, linked videos are shown when a tune has no score attached.

YouTube and Spotify link titles are fetched automatically when a tune is opened in
the library. Use the edit icon beside a link to set your own title. If lookup
fails, the provider label remains visible and a title can still be entered
manually. Saved titles are included in shared setlists. A shared page can also
look up missing titles and cache them on that device for offline use; opening a
link or looking up its title contacts the corresponding provider.
Links with “backing track” in their title are grouped separately in the library
and setlists. Use **Move** beside a library link to correct its group; that
choice is saved and shared. Backing tracks with a BPM in their title show a
shorter label while retaining the full title for accessibility. They are sorted
by BPM and then title; tracks without a recognized BPM follow them.
Use **Export PDF** or **Export Markdown** on a setlist to download its ordered
tunes, selected score keys, placeholders and notes without the score files.
When no score is selected, the first score's key is used. PDF pages use rendered
text images to preserve the device's fonts; Markdown notes retain their formatting.
In the iOS app, exports open the share sheet, where you can choose **Save to Files**.
This requires an iOS app build with the file sharing plugin.
**Export scores (ZIP)** bundles the selected score PDF of every tune (first score when none is selected), numbered in setlist order, keeping each file's real type (PDF or image); placeholders are skipped.

Use **Share setlist** to create a link. Anyone with the link can see that setlist's tune names, composer names, YouTube, Spotify and other tune links, selected score keys, and comments, download its selected scores, export the setlist as PDF or Markdown or all its scores as a ZIP (on the **Export** tab), reorder entries (drag the handle or use the arrow keys), add, rename and remove entries, and edit comments without signing in; the rest of the library is not shared. Tune links are collapsed by default; select the link count to show or hide them. Existing share links also expose these composer names and tune links. If no score is selected, the first score and its key are used. Existing share links also grant access to these scores. The link can be forwarded, so share it only with trusted people. Open **Share setlist** and choose **Revoke link** to stop new downloads and access; files already downloaded cannot be revoked. Generating a new link afterward creates a different link.

**History** is available in every setlist and on its shared page. It records entry edits, score selection, name, schedule and archive changes made internally or through a link. Only previously recorded shared edits are available from before this feature; earlier internal changes cannot be recovered. The last 200 changes are kept. Anyone with a share link, including an existing link, can see the recorded history (including earlier comments, names and schedules) and roll the setlist back to before a change, including all later changes to its entries, name, schedule and archive state. A rollback is itself recorded and can be undone. Existing history from before this feature restores entries only. Deleted library tunes cannot be recovered through setlist history. The share dialog shows a QR code and a **Copy link** button. An open shared page checks for changes by others every 15 seconds and shows a notice when it updates. Creating a link requires an internet connection. After a recipient opens the link once while online, the setlist and its scores are saved on that device, so it can be opened and played offline (editing needs a connection).

PDFs and existing image scores open in a full-screen viewer over the library.
Pages and images fit the available width and can be scrolled; use **Library**
(or Escape on a keyboard) to return to the same library view. White margins
that are part of the score remain visible.
The build includes PDF.js WebAssembly decoders for scanned PDF images. Keep the
`pdfjs-wasm` directory alongside the deployed app when hosting the build.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## Offline mode

The app shell is cached by a service worker (production builds), and library data is remembered after each successful load, so the app opens and stays readable without a connection. Everything is read-only offline; changes are refused with a message.

To play a gig offline, open the setlist while online and tap **Save for offline**. This stores every score of the setlist (all alternatives per tune) on the device. **Remove offline copy** frees the space. Saved data is cleared on sign-out. Videos (YouTube) need a connection.

On iOS, service workers require app-bound domains: `WKAppBoundDomains` in `Info.plist` and `limitsNavigationsToAppBoundDomains` in `capacitor.config.ts`. Reinstall the native app after changing them.

**Settings → Offline data → Save everything for offline** caches all library data and downloads every score and teaching material; **Update offline data** fetches only what is new.

Enable **Automatically update offline data on this device** in Settings on each device that should sync. While the app is open and online, it checks at startup, on reconnect, after local changes, and periodically; only missing files are downloaded. The top bar shows remaining file downloads and reports failures. The setting is local to the device and can use mobile data; background downloads while the app is closed are not supported.

Scores and materials are stored as blobs in the WebView's IndexedDB database `sheet-music-offline`, object store `files`. Their storage keys are shown in each saved item's offline storage details; these keys are not filesystem paths. The app shell uses browser Cache Storage. iOS does not expose a stable user-accessible path to these stores. The download icon indicates which files are actually stored on the current device; a library piece can have only some of its scores available.
