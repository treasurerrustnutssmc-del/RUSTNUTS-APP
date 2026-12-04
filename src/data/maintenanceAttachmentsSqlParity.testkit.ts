import type { ParityCase, ParityFixture } from './parityFixture.testkit';
import { maintenanceAttachmentsParityDigest, maintenanceAttachmentsParityPdf } from './maintenanceAttachmentsParity.testkit';

type Ports = { id(kind: string, key: string): string; q(value: unknown): string; today: string; ownerApproval: string };
type CallPorts = Pick<Ports, 'id' | 'q'>;
const book = "current_setting('parity.attachment.book')::uuid";
const entry = "current_setting('parity.attachment.entry')::uuid";
const revisions = "current_setting('parity.attachment.list')::jsonb";

export function maintenanceAttachmentsCaseSetup(c: ParityCase, { id, q, today, ownerApproval }: Ports): string[] {
  const owner = String(c.owner ?? 'spanner'), bike = id('attachment-bike', 'parity');
  const rows = [
    `update public.members set approval='approved' where id=${id('m', owner)};`,
    `select set_config('request.jwt.claim.sub',${id('m', owner)}::text,true);`,
    `insert into public.bikes(id,member_id,make,model) values(${bike},${id('m', owner)},'Synthetic','Receipt bike');`,
    'set local role authenticated;',
    `select set_config('parity.attachment.book',public.open_bike_maintenance(${bike})->>'id',true);`,
    `select set_config('parity.attachment.entry',public.record_bike_maintenance(${book},${id('attachment-request', 'work')},jsonb_build_object('performed_on',${q(today)},'kind','service','summary','Synthetic receipt service','odometer_km',null,'parts','','notes',''))->>'entry_id',true);`,
    `select set_config('parity.attachment.seed','null',true);`,
  ];
  if (c.seedAttachment) rows.push(
    `select set_config('parity.attachment.seed',pg_temp.maintenance_attachment_publish(pg_temp.maintenance_attachment_intent(${book},${entry},${id('attachment-request', 'seed')},2,1))::text,true);`);
  if (c.archived) rows.push(`select public.remove_bike(${bike});`);
  rows.push(`select set_config('parity.attachment.list',public.bike_maintenance_attachments(${book},${entry})::text,true);`, 'reset role;',
    `update public.members set approval=${q(ownerApproval)} where id=${id('m', owner)};`);
  if (c.actorApproval && c.as) rows.push(`update public.members set approval=${q(c.actorApproval)} where id=${id('m', c.as)};`);
  return rows;
}

export function maintenanceAttachmentsCaseCall(c: ParityCase, { id, q }: CallPorts): string {
  return `pg_temp.maintenance_attachment_case(${q(JSON.stringify(c))}::jsonb,${book},${entry},${id('attachment-request', 'action')},current_setting('parity.attachment.seed')::jsonb,(${revisions}->>'book_revision')::integer,(${revisions}->>'entry_revision')::integer)`;
}

// Only the synthetic Storage metadata write is privileged. All reservations, reads, revisions,
// publication, retries and removals use the actual authenticated RPCs.
export const maintenanceAttachmentsParityFunctions = String.raw`
create function pg_temp.maintenance_attachment_intent(b uuid,e uuid,r uuid,br integer,er integer) returns jsonb language sql as $$
 select jsonb_build_object('request_id',r,'book_id',b,'entry_id',e,'book_revision',br,'entry_revision',er,
  'name','Synthetic receipt.pdf','content_type','application/pdf','byte_size',${maintenanceAttachmentsParityPdf.length},'sha256','${maintenanceAttachmentsParityDigest}');
$$;
create function pg_temp.maintenance_attachment_fixture_object(r uuid) returns void language plpgsql security definer set search_path='' as $$
declare a public.bike_maintenance_attachments;begin
 select * into a from public.bike_maintenance_attachments where owner_id=auth.uid() and request_id=r and state='pending';
 if not found then raise exception 'Synthetic reservation missing';end if;
 insert into storage.objects(bucket_id,name,metadata,user_metadata) values('maintenance-attachments',a.object_path,
  jsonb_build_object('size',a.byte_size,'mimetype',a.content_type),
  jsonb_build_object('attachment_id',a.id::text,'request_id',a.request_id::text,'owner_id',a.owner_id::text,'sha256',a.sha256,'intent_fingerprint',a.intent_fingerprint));
end$$;
create function pg_temp.maintenance_attachment_publish(i jsonb) returns jsonb language plpgsql as $$
declare result jsonb;begin
 result:=public.reserve_bike_maintenance_attachment(i);
 if result->>'state'='pending' then
  perform pg_temp.maintenance_attachment_fixture_object((i->>'request_id')::uuid);
  result:=public.finalize_bike_maintenance_attachment((i->>'request_id')::uuid);
 end if;
 return result;
end$$;
create function pg_temp.maintenance_attachment_case(c jsonb,b uuid,e uuid,request uuid,seed jsonb,br integer,er integer) returns void language plpgsql as $$
declare i jsonb;r jsonb;again jsonb;listing jsonb;reading jsonb;n integer;begin
 i:=pg_temp.maintenance_attachment_intent(b,e,request,br-case when coalesce((c->>'staleBook')::boolean,false) then 1 else 0 end,er);
 if c->>'action'='maintenanceAttachmentRead' then
  reading:=public.bike_maintenance_attachment(b,e,(seed->'attachment'->>'id')::uuid);
  assert reading=jsonb_build_object('owner_id',auth.uid(),'attachment',seed->'attachment'),'Exact private read mismatch';
  assert jsonb_array_length(public.bike_maintenance_attachments(b,e)->'items')=1,'Retained read lost receipt';return;
 elsif c->>'action'='maintenanceAttachmentRemove' then
  r:=public.remove_bike_maintenance_attachment(b,e,(seed->'attachment'->>'id')::uuid,br,er);
  assert r->>'changed'='true' and (r->>'book_revision')::int=br+1 and (r->>'entry_revision')::int=er+1,'Removal revision mismatch';
  assert jsonb_array_length(public.bike_maintenance_attachments(b,e)->'items')=0,'Removal retained receipt';
  assert public.bike_maintenance_attachment_request(b,e,(seed->>'request_id')::uuid)->>'state'='removed','Removal did not consume request';return;
 elsif c->>'action'='maintenanceAttachmentCapacity' then
  for n in 1..3 loop
   r:=public.reserve_bike_maintenance_attachment(i||jsonb_build_object('request_id',md5(request::text||':'||n)::uuid));
   assert r->>'state'='pending','Reservation was not pending';
  end loop;
  assert public.bike_maintenance_attachments(b,e)->>'pending_count'='3','Pending uploads did not occupy three slots';
  perform public.reserve_bike_maintenance_attachment(i);return;
 elsif c->>'action' not in('maintenanceAttachmentAdd','maintenanceAttachmentRetry') then raise exception 'Unknown attachment parity action';end if;
 r:=pg_temp.maintenance_attachment_publish(i);
 assert r->>'state'='saved','Receipt not saved';
 assert (r->>'book_revision')::int=(i->>'book_revision')::int+1 and (r->>'entry_revision')::int=er+1,'Publication incremented wrong revisions';
 if c->>'action'='maintenanceAttachmentRetry' then
  if c->>'erasedResult'='entry' then perform public.remove_bike_maintenance_entry(e,(r->>'entry_revision')::int);
  elsif c->>'erasedResult'='attachment' then perform public.remove_bike_maintenance_attachment(b,e,(r->'attachment'->>'id')::uuid,(r->>'book_revision')::int,(r->>'entry_revision')::int);end if;
  if c->>'changedPayload'='name' then i:=i||'{"name":"Changed receipt.pdf"}';
  elsif c->>'changedPayload'='bookRevision' then i:=i||jsonb_build_object('book_revision',(i->>'book_revision')::int+1);end if;
  again:=pg_temp.maintenance_attachment_publish(i);
  if c->>'erasedResult' is not null then
   assert again=jsonb_build_object('owner_id',auth.uid(),'request_id',request,'state','removed'),'Deleted retry recreated receipt';
   assert public.bike_maintenance_attachment_request(b,e,request)=again,'Removed check mismatch';
  else
   assert again=r,'Exact retry changed original result';listing:=public.bike_maintenance_attachments(b,e);
   assert jsonb_array_length(listing->'items')=1 and listing->>'book_revision'=r->>'book_revision' and listing->>'entry_revision'=r->>'entry_revision','Exact retry duplicated publication or increment';
  end if;
 else
  listing:=public.bike_maintenance_attachments(b,e);
  assert jsonb_array_length(listing->'items')=1 and listing->>'pending_count'='0','Saved list mismatch';
  assert (listing->'items'->0->>'byte_size')::int=${maintenanceAttachmentsParityPdf.length},'Saved canonical size mismatch';
 end if;
end$$;
grant execute on function pg_temp.maintenance_attachment_intent(uuid,uuid,uuid,integer,integer),
 pg_temp.maintenance_attachment_fixture_object(uuid),pg_temp.maintenance_attachment_publish(jsonb),
 pg_temp.maintenance_attachment_case(jsonb,uuid,uuid,uuid,jsonb,integer,integer) to authenticated;
`;

/** Bounded native-PG probe using the very same setup/call helpers as scripts/parity-sql.mts. */
export function maintenanceAttachmentsLocalSql(cases: ParityCase[], members: ParityFixture['members'], today: string): string {
  const q = (value: unknown) => `'${String(value).replace(/'/g, "''")}'`;
  const id = (kind: string, key: string) => `md5(${q(`maintenance-attachment-local:${kind}:${key}`)})::uuid`;
  const lines = ['\\set ON_ERROR_STOP 1', 'set client_min_messages=warning;', 'set plpgsql.check_asserts=on;', maintenanceAttachmentsParityFunctions];
  for (const c of cases) {
    lines.push('begin;');
    const keys = new Set([String(c.owner ?? 'spanner'), ...(c.as ? [c.as] : [])]);
    for (const key of keys) {
      const m = members.find(row => row.key === key); if (!m) throw Error(`Missing parity member ${key}`);
      lines.push(`insert into auth.users(id,email,email_confirmed_at) values(${id('m', key)},${q(`receipt-parity-${key}@example.invalid`)},now());`,
        `insert into public.members(id,chapter_id,full_name,status,approval) values(${id('m', key)},(select id from public.chapters where slug=${q(m.chapter)}),${q(m.name)},${q(m.status)},${q(m.approval)});`);
    }
    lines.push(...maintenanceAttachmentsCaseSetup(c, { id, q, today, ownerApproval: members.find(m => m.key === String(c.owner ?? 'spanner'))!.approval }),
      `select set_config('request.jwt.claim.sub',${c.as ? `${id('m', c.as)}::text` : "''"},true);`, 'set local role authenticated;',
      'do $parity$ begin begin', `perform ${maintenanceAttachmentsCaseCall(c, { id, q })};`, 'exception when others then');
    if (c.allowed) lines.push(`raise exception 'PARITY % unexpectedly refused: %',${q(c.name)},sqlerrm;`);
    else lines.push(`if sqlerrm<>${q(c.refusal)} then raise exception 'PARITY % refusal mismatch: %',${q(c.name)},sqlerrm;end if;return;`);
    lines.push('end;');
    if (!c.allowed) lines.push(`raise exception 'PARITY % unexpectedly allowed',${q(c.name)};`);
    lines.push('end $parity$;', 'rollback;', `\\echo ${q(`PASS ${c.name}`)}`);
  }
  lines.push(`\\echo '${cases.length} attachment SQL parity cases passed'`);
  return lines.join('\n');
}
