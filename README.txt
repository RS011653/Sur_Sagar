SUR-SAGAR (FREE RADIO APP) - VERSION 6
======================================

WHY "RAJA RADIO" WAS STILL SHOWING
----------------------------------
The website (rs011653.github.io/Sur-Sagar) was still serving the OLD files.
Usually this happens because the new files were uploaded INSIDE A SUB-FOLDER
(e.g. Sur-Sagar/sur-sagar/index.html) instead of REPLACING the files at the top
level of the repository. GitHub Pages shows only the top-level index.html.

In this package, all files are at the TOP LEVEL of the ZIP (no folder).

HOW TO UPLOAD CORRECTLY (GitHub)
--------------------------------
1. Extract this ZIP. You will see index.html, app.js, styles.css, manifest.json,
   version.json, service-worker.js, and the icon/favicon files directly.
2. Open your repository "Sur-Sagar" on github.com.
3. If you see a folder named "sur-sagar" or "raja-radio-pwa" in the repository,
   delete it: open the folder -> ⋯ (top-right) -> Delete directory -> Commit changes.
4. On the main page of the repository click Add file -> Upload files.
5. Select ALL the extracted FILES (Ctrl + A inside the extracted folder) and drag them.
   Do NOT drag the folder itself.
6. Click "Commit changes". GitHub replaces the old index.html, app.js etc.
7. Wait 2-5 minutes (GitHub Pages needs time to publish).

HOW TO CONFIRM THE UPLOAD WORKED
--------------------------------
Open:  https://rs011653.github.io/Sur-Sagar/version.json
It must show:  {"app": "Sur-Sagar (Free Radio App)", "version": "6"}
If it shows "404" -> the files are still not at the top level (repeat steps 3-6).
After that, open the site and press Ctrl + F5 once.
The footer at the bottom of the app shows "Version 6".

AUTOMATIC UPDATE (new in v6)
----------------------------
Every time the app opens, it checks version.json on the website. If a newer version
has been uploaded, it clears old saved copies on the phone/PC and reloads once.
Old "Raja Radio" saved copies are deleted automatically.
Your saved stations and volume are kept.

PHONE ICON NAME
---------------
Android usually updates the name of an installed app by itself, but this can take up to a day.
To change it right away: long-press the old "Raja Radio" icon -> Uninstall, then open the site in Chrome
-> "+ Install app". iPhone: delete the old icon and add it again from Safari.
Also rename the browser bookmark: right-click "Raja Radio" bookmark -> Edit -> Sur-Sagar.

FILES
-----
index.html styles.css app.js service-worker.js manifest.json version.json .nojekyll
favicon.ico favicon-32.png apple-touch-icon.png
icon-48/72/96/144/192/256/384/512.png icon-maskable-192.png icon-maskable-512.png
