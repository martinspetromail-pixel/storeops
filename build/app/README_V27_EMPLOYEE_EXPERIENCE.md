# StoreOps v27 — employee experience update

Deploy the entire contents of this folder together, including `storeops-background.png` and `sw.js`. Replace the corresponding files at your current hosting location, then reload the app. Existing service worker caches are rotated to v27.

Employee navigation and task language are shift focused. Tasks can be completed with the existing photo flow or marked as unable to complete with a reason and optional note. The existing v20 migration (`storeops_v20_task_incomplete_migration.sql`) supports those reason fields, and the v26 shift note migration supports handover notes. Apply missing migrations in version order before testing those features.

The task completion flow now displays its confirmation after saving successfully. The background asset is referenced by the app and cached for offline use. Manager task records and analytics remain available.

This static package passed JavaScript syntax checks. Live Supabase, authentication, push notification delivery, camera permissions, and role-specific UI require testing against your deployed instance and accounts.
