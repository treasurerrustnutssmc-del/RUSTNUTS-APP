// The caller's JWT stays pinned to one request. Only service operations see opaque Storage paths.
// eslint-disable-next-line import/no-unresolved -- Deno resolves this pinned npm specifier; scoped types use the installed identical SDK.
import { createClient, isAuthApiError, isAuthSessionMissingError } from 'npm:@supabase/supabase-js@2.118.0';
import { maintenanceAttachmentHandler, MAINTENANCE_ATTACHMENT_BUCKET, MAINTENANCE_ATTACHMENT_CORS,
  MAINTENANCE_ATTACHMENT_MANIFEST_COLUMNS } from './handler.ts';

Deno.serve(async request => {
  try {
    const authorization = request.headers.get('authorization') ?? '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
    const member = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      ...options, global: { headers: { Authorization: authorization } },
    });
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, options);
    return await maintenanceAttachmentHandler(request, {
      userId: async () => {
        const result = await member.auth.getUser(token);
        if (result.error) {
          if (isAuthSessionMissingError(result.error) || isAuthApiError(result.error) && [401, 403].includes(result.error.status)) return null;
          // An unavailable Auth service does not prove that this account changed.
          throw new Error('uncertain');
        }
        return result.data.user?.id ?? null;
      },
      rpc: async (name, args) => { const result = await member.rpc(name, args); return { data: result.data, error: result.error, status: result.status }; },
      manifest: async query => {
        let selected = admin.from('bike_maintenance_attachments').select(MAINTENANCE_ATTACHMENT_MANIFEST_COLUMNS).eq('owner_id', query.ownerId);
        if (query.requestId) selected = selected.eq('request_id', query.requestId);
        else if (query.attachmentId) selected = selected.eq('id', query.attachmentId);
        else throw new Error('invalid');
        const result = await selected.maybeSingle();
        return { data: result.data, error: result.error, status: result.status };
      },
      upload: async (path, bytes, contentType, metadata) => {
        const result = await admin.storage.from(MAINTENANCE_ATTACHMENT_BUCKET).upload(path, new Uint8Array(bytes), {
          contentType, cacheControl: '0', upsert: false, metadata,
        });
        return { error: result.error };
      },
      download: async path => {
        const result = await admin.storage.from(MAINTENANCE_ATTACHMENT_BUCKET).download(path, {}, { cache: 'no-store' }).asStream();
        return { data: result.data, error: result.error };
      },
      digest: async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))), byte => byte.toString(16).padStart(2, '0')).join(''),
    });
  } catch {
    // Never forward SDK messages, object paths, file metadata, tokens or response bodies.
    return Response.json({ error: 'uncertain' }, { status: 503, headers: MAINTENANCE_ATTACHMENT_CORS });
  }
});
