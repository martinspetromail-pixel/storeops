import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY')!;
const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY')!;
const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:storeops@example.com';
const webhookSecret = Deno.env.get('STOREOPS_WEBHOOK_SECRET') || '';

webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
const admin = createClient(supabaseUrl, serviceRoleKey);

Deno.serve(async (req) => {
  if(req.method !== 'POST') return new Response('Method not allowed',{status:405});
  if(webhookSecret && req.headers.get('x-storeops-webhook-secret') !== webhookSecret){
    return new Response('Unauthorized',{status:401});
  }
  try{
    const payload = await req.json();
    const record = payload.record || payload.new_record || {};
    if(!record.channel_id || !record.sender_id) return Response.json({ok:true,skipped:'not a chat insert'});

    const {data:channel} = await admin.from('chat_channels').select('id,name,store_id').eq('id',record.channel_id).maybeSingle();
    const {data:sender} = await admin.from('profiles').select('full_name').eq('id',record.sender_id).maybeSingle();
    if(!channel) return Response.json({ok:true,skipped:'channel not found'});

    let recipientIds:string[]=[];
    if(channel.store_id){
      const {data:people} = await admin.from('profiles').select('id').eq('store_id',channel.store_id).eq('active',true).neq('id',record.sender_id);
      recipientIds=(people||[]).map(p=>p.id);
    } else {
      const {data:people} = await admin.from('profiles').select('id').eq('active',true).neq('id',record.sender_id);
      recipientIds=(people||[]).map(p=>p.id);
    }
    if(!recipientIds.length) return Response.json({ok:true,sent:0});

    const {data:subs} = await admin.from('push_subscriptions').select('id,user_id,endpoint,p256dh,auth,subscription').in('user_id',recipientIds);
    const body = record.message ? String(record.message).slice(0,180) : 'You received a new photo in team chat.';
    let sent=0;
    for(const sub of (subs||[])){
      try{
        await webpush.sendNotification({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}}, JSON.stringify({title:`${sender?.full_name || 'StoreOps'} • ${channel.name || 'Team Chat'}`,body,url:'./',tag:`storeops-chat-${channel.id}`}));
        sent++;
      }catch(err:any){
        const status=err?.statusCode;
        if(status===404 || status===410) await admin.from('push_subscriptions').delete().eq('id',sub.id);
      }
    }
    return Response.json({ok:true,sent});
  }catch(err){
    console.error(err);
    return Response.json({error:String(err?.message||err)},{status:500});
  }
});
