// send-push: sends what's waiting in the push outbox to members' phones through Expo's push service.
// Runs every minute (see migration 20270201020000_push.sql). Deployed with verify_jwt off, like
// sync-rides: a call can only send what the database has queued, and while the master switch
// (private.app_settings 'push_enabled') is off the database holds everything and nothing is sent.
// With the CRON_SECRET secret set, a call must carry it in an x-cron-secret header too (the scheduled
// calls do, through private.cron_headers(); see migration 20270630000000_cron_secret.sql).

import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { sendAll, type ExpoTicket, type OutboxMessage } from '../_shared/sendPush.ts';
import { CRON_HEADER, cronCallAllowed } from '../_shared/cronAuth.ts';
import { sendChosenDue } from '../_shared/chosenDuePush.ts';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const CHOSEN_CLAIM = 'take_chosen_due_reminders';

Deno.serve(async (req) => {
  if (!cronCallAllowed(req.headers.get(CRON_HEADER), Deno.env.get('CRON_SECRET'))) {
    return Response.json({ error: 'Not allowed.' }, { status: 401 });
  }
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
    global: {
      fetch: (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        // A redirect could replay the mutating claim even with PostgREST retries disabled.
        return fetch(input, url.pathname.endsWith('/rest/v1/rpc/' + CHOSEN_CLAIM) ? { ...init, redirect: 'error' } : init);
      },
    },
  });
  try {
    const result = await sendAll({
      take: async () => {
        const r = await db.rpc('push_take', { p_limit: 500 });
        if (r.error) throw new Error(r.error.message);
        return r.data as { enabled: boolean; messages: OutboxMessage[] };
      },
      post: async (batch) => {
        const res = await fetch(EXPO_PUSH_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(batch),
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) throw new Error(`Expo answered ${res.status}`);
        return ((await res.json()).data ?? []) as ExpoTicket[];
      },
      done: async (sent, failed, dead) => {
        const r = await db.rpc('push_done', { p_sent: sent, p_failed: failed, p_dead_tokens: dead });
        if (r.error) throw new Error(r.error.message);
      },
    });
    if (result.enabled === true) {
      try {
        await sendChosenDue({
          take: async (signal) => {
            const { data, error } = await db.rpc(CHOSEN_CLAIM).abortSignal(signal).retry(false);
            if (error) throw new Error('Reminder claim failed.');
            return data;
          },
          post: async (messages, signal) => {
            const response = await fetch(EXPO_PUSH_URL, {
              method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
              body: JSON.stringify(messages), signal, redirect: 'error',
            });
            if (!response.ok) throw new Error('Reminder post failed.');
            const tickets: unknown = (await response.json())?.data;
            if (!Array.isArray(tickets) || tickets.length !== messages.length || tickets.some(t => t?.status !== 'ok')) {
              throw new Error('Reminder ticket failed.');
            }
          },
          now: Date.now,
        }, AbortSignal.timeout(5_000));
      } catch {
        // A claim or provider request may already have succeeded. Keep the ordinary result and never replay it.
        console.warn('Chosen reminder dispatch failed.');
      }
    }
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
});
