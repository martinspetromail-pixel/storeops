# StoreOps — Phone / PWA setup

This version is optimized for phones and can be installed as a Progressive Web App.

## What was added
- PWA manifest and install metadata
- iPhone/Android home-screen icon support
- Service worker for the app shell and basic offline loading
- Larger touch targets and mobile-friendly forms/modals
- Safe-area support for phones with gesture/navigation areas
- Mobile navigation bar remains available while scrolling
- Existing Supabase login/database configuration is unchanged

## Deploy
Upload the contents of this `release` folder to a static HTTPS host such as Netlify, Vercel, Cloudflare Pages, or GitHub Pages.

The app should be served over HTTPS for PWA installation and service-worker support.
