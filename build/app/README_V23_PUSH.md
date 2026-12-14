# StoreOps v23 — phone chat notifications

This version adds browser push notification support for new chat messages.

## What is included
- Employee/owner can tap **Enable phone notifications** in Chat.
- The browser push subscription is stored in `push_subscriptions`.
- The service worker displays a notification even when StoreOps is in the background or closed, once the backend trigger is configured.
- A Supabase Edge Function is included at `supabase/functions/send-chat-push/index.ts`.

## Supabase setup required before push works
1. Run `storeops_v23_push_notifications_migration.sql` in Supabase SQL Editor.
2. Deploy the Edge Function `send-chat-push`.
3. Set these Edge Function secrets:
   - `VAPID_PUBLIC_KEY` = the public key in `index.html` (`STOREOPS_VAPID_PUBLIC_KEY`)
   - `VAPID_PRIVATE_KEY` = the private key stored separately in `storeops_vapid_private_key.txt`
   - `VAPID_SUBJECT` = a contact URI such as `mailto:your-email@example.com`
   - `STOREOPS_WEBHOOK_SECRET` = a long random secret you choose
4. Create a Supabase Database Webhook for `public.chat_messages` **INSERT** events pointing to the deployed `send-chat-push` Edge Function URL. Add header `x-storeops-webhook-secret` with the same secret.
5. Users must open StoreOps, go to Chat, and tap **Enable phone notifications**, then allow notifications.

Do not put the VAPID private key into `index.html` or any public website file.
