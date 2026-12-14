# StoreOps v28 visual refresh

Replace the deployed files with the full contents of this folder. Keep `storeops-background.png` beside `index.html`. The app uses that image behind a dark navigation shell and on the home screen; inner pages use light, high-contrast work surfaces. The v28 service worker cache refreshes the shell after deployment. Reload the site after uploading.

The employee home adds four quick links for tasks, chat, schedule, and progress. Existing task, manager, authentication, Supabase, notification, and migration logic remains in place. See README_V27_EMPLOYEE_EXPERIENCE.md for the required migrations.

Validated locally: inline JavaScript syntax, asset path presence, ZIP integrity, and responsive CSS rules. A live browser and Supabase account were not available to verify authenticated pages, camera capture, or push delivery.
