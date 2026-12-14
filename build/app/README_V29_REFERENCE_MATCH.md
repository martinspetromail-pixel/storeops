# StoreOps v29 — original reference look

Deploy the entire folder together, replacing `index.html`, `storeops-background.png`, `sw.js`, and the other existing files at the same relative paths. After uploading, reload the site so the v29 service worker cache activates. If a device still shows the previous artwork, close and reopen the installed app or clear that site's cached data.

The background is a cleaned version of the user's original Petro-Canada mockup scene. Interface text and controls are rendered by StoreOps, so navigation, tasks, and buttons remain functional. The desktop home uses the narrow dark sidebar, large white greeting, and four dark shortcut cards over the photo. On phones the navigation moves to the bottom and shortcuts use two columns. Working screens use light panels to keep task and table content readable.

This package preserves the existing Supabase configuration and migrations. Run any missing migrations in version order before using their features; see the earlier README files. Local checks covered JavaScript syntax, background presence, and ZIP integrity. Authenticated flows, camera, notifications, and live Supabase records still require testing on the deployed site.
