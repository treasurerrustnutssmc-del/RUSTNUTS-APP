// shop-supplier: Chris's Monday Make scenario calls this once the weekly purchase order has gone to the
// supplier, and the paid club-shop orders in it move to "At the supplier" (public.shop_orders_to_supplier,
// the service role only). Deployed with verify_jwt OFF, like the cron functions: a call is allowed by the
// SHOP_SUPPLIER_SECRET Edge Function secret in an x-supplier-secret header. With no secret set every call is
// refused. Jeff or Chris sets the secret in the dashboard and the same value goes into Make; it never goes
// in the repo. Everything it decides is in ../_shared/shopSupplier.ts, which `npm test` checks.

import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { SUPPLIER_HEADER, handleShopSupplier } from '../_shared/shopSupplier.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return Response.json({ error: 'POST the orders.' }, { status: 405 });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const body = await req.json().catch(() => ({}));
  const answer = await handleShopSupplier(
    { header: req.headers.get(SUPPLIER_HEADER), secret: Deno.env.get('SHOP_SUPPLIER_SECRET'), body },
    {
      markSent: async (orders) => {
        const r = await admin.rpc('shop_orders_to_supplier', { p_orders: orders });
        if (r.error) throw new Error(r.error.message);
        return Number(r.data ?? 0);
      },
    },
  );
  return Response.json(answer.body, { status: answer.status });
});
