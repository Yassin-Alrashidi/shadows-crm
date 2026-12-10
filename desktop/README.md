# Shadows CRM - Windows app

The CRM as its own Windows window: no browser, no address bar, no tabs. It loads the live app
(`https://yassin-alrashidi.github.io/shadows-crm/`), so every update that reaches the web app is
there on the next open. Nothing to reinstall when the app changes.

## What the shell adds

- Its own window, remembers size and position.
- Notifications and the microphone (voice notes) allowed by the shell.
- Links that leave the app open in the default browser.
- A calm "no internet" screen with a retry button instead of Chrome's error page.
- Single instance: opening it again focuses the running window.
- Menu: Reload (Ctrl+R), zoom, back to dashboard, developer tools (F12).

## Build

Needs Node 18+ on Windows (easiest) or Linux/macOS.

```
cd desktop
npm install
npx electron-packager . "Shadows CRM" --platform=win32 --arch=x64 --out=dist --overwrite --icon=build/icon.ico
```

Output: `desktop/dist/Shadows CRM-win32-x64/` - that whole folder is the app. `Shadows CRM.exe`
inside it is the thing to double-click. Zip the folder to hand it to someone.

On Linux without Wine, electron-packager refuses because it wants to write the icon and version
info into the exe. The same result, no Wine needed:

1. Download `electron-v<version>-win32-x64.zip` from https://github.com/electron/electron/releases
2. Unzip it, rename `electron.exe` to `Shadows CRM.exe`.
3. Copy `main.js`, `package.json`, `offline.html`, `icon.png` into `resources/app/` and delete
   `resources/default_app.asar`.
4. Optional icon and version info, with the pure-JS `resedit` package:

```js
import fs from 'fs';
import * as ResEdit from 'resedit';
const p = 'resources/app/../Shadows CRM.exe';
const exe = ResEdit.NtExecutable.from(fs.readFileSync(p));
const res = ResEdit.NtExecutableResource.from(exe);
const ico = ResEdit.Data.IconFile.from(fs.readFileSync('build/icon.ico'));
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, ico.icons.map(i => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
vi.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: 'Shadows CRM', FileDescription: 'Shadows CRM', CompanyName: 'Shadows Media & Advertising' });
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(p, Buffer.from(exe.generate()));
```

The build is around 270 MB unpacked, about 110 MB zipped. Windows SmartScreen will warn on first
run because the exe is not code-signed; "More info" then "Run anyway" opens it.
