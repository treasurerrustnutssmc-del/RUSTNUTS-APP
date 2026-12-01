// What the shop-supplier function decides, apart from talking to the database. Chris's Monday Make
// scenario calls it once the weekly purchase order has gone to the supplier; it moves paid shop orders to
// "At the supplier". Tested in src/data/shopSupplier.test.ts.
//
// The call must carry the SHOP_SUPPLIER_SECRET value in an x-supplier-secret header (a missing secret
// refuses every call, like the cron functions). The body is `{ "orders": ["<order id>", ...] }`:
//   - orders left out (or null): every paid order moves;
//   - a list: only those orders move (any that aren't Paid are left as they are);
//   - an empty list: nothing moves. "No orders this week" must never read as "everything".

import { cronCallAllowed } from './cronAuth.ts';

export const SUPPLIER_HEADER = 'x-supplier-secret';
export const MAX_ORDERS = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SupplierDeps {
  /** Moves paid orders (the ones named, or all when null) to At the supplier; returns how many moved. */
  markSent: (orders: string[] | null) => Promise<number>;
}

export interface SupplierCall {
  header: string | null | undefined;
  secret: string | null | undefined;
  body: unknown;
}

export interface SupplierAnswer {
  status: number;
  body: { marked: number } | { error: string };
}

export async function handleShopSupplier(call: SupplierCall, deps: SupplierDeps): Promise<SupplierAnswer> {
  if (!cronCallAllowed(call.header, call.secret)) return { status: 401, body: { error: 'Not allowed.' } };
  const body = call.body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { status: 400, body: { error: 'Send a JSON object, with "orders" if you want only some.' } };
  }
  const named = (body as { orders?: unknown }).orders;
  let orders: string[] | null = null;
  if (named !== undefined && named !== null) {
    if (!Array.isArray(named) || named.length > MAX_ORDERS || !named.every((o) => typeof o === 'string' && UUID.test(o))) {
      return { status: 400, body: { error: `"orders" must be a list of up to ${MAX_ORDERS} order ids.` } };
    }
    if (named.length === 0) return { status: 200, body: { marked: 0 } };
    orders = named as string[];
  }
  try {
    return { status: 200, body: { marked: await deps.markSent(orders) } };
  } catch (e) {
    return { status: 500, body: { error: (e as Error).message } };
  }
}
