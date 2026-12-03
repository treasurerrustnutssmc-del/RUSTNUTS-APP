/** Shared cases exercise real demo transitions and public RPCs; no production imports this file. */
import assert from 'node:assert/strict';
import type { Block } from '../domain/chat';
import type { GalleryItem } from '../domain/gallery';
import { canReadGalleryItem, type GalleryRemovalStatus } from '../domain/galleryRemoval';
import type { ClubData, Member } from '../domain/types';
import {
  galleryRemovalHistory, galleryRemovalReviewMedia, requestGalleryRemoval, resolveGalleryRemoval,
  takeDownGalleryItem, type GalleryRemovalContext, type GalleryRemovalDemoState,
} from './galleryRemovalDemo';
import type { ParityCase } from './parityFixture.testkit';

const target = '2a000000-0000-4000-8000-000000000001';
const otherTarget = '2a000000-0000-4000-8000-000000000002';
const request = '2a000000-0000-4000-8000-000000000003';
const otherRequest = '2a000000-0000-4000-8000-000000000004';
const report = '2a000000-0000-4000-8000-000000000005';
const siblingReport = '2a000000-0000-4000-8000-000000000006';
const newReport = '2a000000-0000-4000-8000-000000000007';
const now = '2026-12-03T00:00:00.000Z';
const later = '2026-12-03T00:01:00.000Z';
const reason = 'Please look';
const paddedReason = '\u00a0 Please look \u3000';
const ownerOf = (c: ParityCase) => String(c.owner ?? 'gravel');
const reporterOf = (c: ParityCase) => String(c.action === 'galleryRemovalRetry' ? c.as : c.reporter ?? 'spanner');
const seeded = (c: ParityCase) => c.action !== 'galleryRemovalRequest';

function assertStatus(status: GalleryRemovalStatus, outcome: GalleryRemovalStatus['outcome']) {
  assert.deepEqual(Object.keys(status).sort(), ['createdAt', 'id', 'outcome', 'reason', 'resolvedAt', 'targetId']);
  assert.equal(status.targetId, target);
  assert.equal(status.reason, reason);
  assert.equal(status.outcome, outcome);
  assert.equal(status.resolvedAt === null, outcome === null);
  assert.ok(status.id && Number.isFinite(Date.parse(status.createdAt)));
}

/** Null means the real operation, including its state/visibility assertions, succeeded. */
export async function galleryRemovalParityAnswer(c: ParityCase, data: ClubData): Promise<string | null> {
  const owner = ownerOf(c), reporter = reporterOf(c);
  const source: GalleryItem = {
    id: target, uploadedBy: c.nullUploader ? null : owner, rideId: null,
    kind: c.kind === 'video' ? 'video' : 'photo', path: `gallery/${owner}/parity.jpg`,
    posterPath: c.kind === 'video' ? `gallery/${owner}/parity-poster.jpg` : null,
    width: 1280, height: 720, durationMs: c.kind === 'video' ? 1000 : null,
    caption: 'Synthetic gallery parity', websiteOk: false, websiteDeclinedAt: null,
    onWebsite: false, createdAt: now, removedAt: null,
  };
  const initialContext = (key: string | null): GalleryRemovalContext => ({
    me: data.members.find(member => member.id === key) ?? null,
    authExists: key !== null, positions: data.positions, crew: [], blocks: [],
  });
  let state: GalleryRemovalDemoState = { gallery: [source], reports: [] };
  const input = { targetId: target, clientRef: request, reason: paddedReason };
  if (seeded(c)) state = requestGalleryRemoval(initialContext(reporter), state, input, report, now).state;
  if (c.sibling) state = requestGalleryRemoval(initialContext('rusty'), state, { ...input, clientRef: otherRequest }, siblingReport, now).state;
  if (c.takenDown) state = takeDownGalleryItem(initialContext(owner), state, target, later);
  if (c.closed) state = resolveGalleryRemoval(initialContext('torque'), state, report, false, later).state;
  if (c.removed) state = { ...state, gallery: state.gallery.map(item => ({ ...item, removedAt: later })) };
  if (c.missing) state = { ...state, gallery: [] };
  const priorReceipt = seeded(c) ? galleryRemovalHistory(initialContext(reporter), state).items[0] : null;

  // Changes happen after the original request, so retries must check today's actor again.
  const members = data.members.map(member => member.id === c.as ? {
    ...member,
    ...(c.actorApproval ? { approval: c.actorApproval as Member['approval'] } : {}),
    ...(c.actorStatus ? { status: c.actorStatus as Member['status'] } : {}),
  } : member);
  const blocks: Block[] = c.block && c.as ? [{
    blockerId: c.block === 'owner' ? owner : c.as,
    blockedId: c.block === 'owner' ? c.as : owner,
  }] : [];
  const context = (key: string | null): GalleryRemovalContext => ({
    ...initialContext(key), me: members.find(member => member.id === key) ?? null, blocks,
  });
  const current = context(c.as);
  const read = (ctx: GalleryRemovalContext) => canReadGalleryItem(ctx.me, state.gallery.find(item => item.id === target),
    ctx.blocks, state.reports.filter(row => row.reporterId === ctx.me?.id && row.resolvedAt === null), ctx.authExists);

  try {
    if (c.action === 'galleryRemovalRequest' || c.action === 'galleryRemovalRetry') {
      const result = requestGalleryRemoval(current, state, {
        targetId: c.changedTarget ? otherTarget : target,
        clientRef: c.differentKey ? otherRequest : request,
        reason: c.changedReason ? 'Changed reason' : c.action === 'galleryRemovalRetry' ? reason : paddedReason,
      }, newReport, later);
      assertStatus(result.status, c.takenDown ? 'removed' : null);
      if (seeded(c)) {
        assert.deepEqual(result.status, priorReceipt, 'A retry must preserve the entire current receipt');
        assert.deepEqual(result.state, state, 'A retry must not create or change any report/source');
      } else {
        assert.equal(result.state.reports.length, 1);
      }
      state = result.state;
      assert.deepEqual(galleryRemovalHistory(current, state), { items: [result.status], nextCursor: null });
      assert.equal(read(current), false, 'An open request or removal hides the normal gallery source');
    } else if (c.action === 'galleryRemovalHistory') {
      const page = galleryRemovalHistory(current, state);
      assert.equal(page.items.length, Number(c.expectedCount));
      assert.equal(page.nextCursor, null);
      for (const status of page.items) assertStatus(status, c.takenDown ? 'removed' : null);
      if (page.items.length) assert.deepEqual(page.items, [priorReceipt]);
    } else if (c.action === 'galleryRemovalResolve') {
      const remove = c.remove === true;
      const result = resolveGalleryRemoval(current, state, report, remove, later);
      state = result.state;
      const outcome = remove || c.missing || c.removed ? 'removed' : 'dismissed';
      assertStatus(result.status, outcome);
      const receipts = (c.sibling ? [reporter, 'rusty'] : [reporter]).map(key => {
        const page = galleryRemovalHistory(context(key), state);
        assert.equal(page.items.length, 1);
        assertStatus(page.items[0], outcome);
        return page.items[0];
      });
      assert.equal(read(current), outcome === 'dismissed');
      assert.equal(galleryRemovalReviewMedia(current, state, report), null);
      if (c.retry) {
        const repeated = resolveGalleryRemoval(current, state, report, c.retry === 'conflict' ? !remove : remove, now);
        assert.deepEqual(repeated, { state, status: result.status }, 'Repeating a resolution must preserve its original time and effects');
        assert.deepEqual((c.sibling ? [reporter, 'rusty'] : [reporter]).map(key => galleryRemovalHistory(context(key), state).items[0]), receipts);
      }
    } else if (c.action === 'galleryRemovalReview') {
      const media = galleryRemovalReviewMedia(current, state, c.wrongReport ? otherTarget : report);
      assert.equal(media !== null, c.expectedVisible);
      if (media) {
        assert.equal(media.id, target);
        assert.equal(read(current), false, 'Only report review can bypass this reviewer\'s normal hide/block');
      }
    } else if (c.action === 'galleryRemovalRead') {
      assert.equal(read(current), c.expectedVisible);
    } else {
      throw new Error(`Unknown gallery parity action: ${String(c.action)}`);
    }
    return null;
  } catch (error) {
    if (error instanceof assert.AssertionError || !(error instanceof Error)) throw error;
    return error.message;
  }
}

type Ports = { id: (kind: string, key: string) => string; q: (value: unknown) => string };

/** Fixture setup runs before the shared runner selects the case's final authenticated actor. */
export function galleryRemovalCaseSetup(c: ParityCase, { id, q }: Ports): string[] {
  const owner = ownerOf(c), reporter = reporterOf(c);
  const video = c.kind === 'video';
  const rows = [
    'set local plpgsql.check_asserts = on;',
    `select set_config('parity.gallery.receipt','',true),set_config('parity.gallery.sibling','',true);`,
    `insert into public.gallery_items(id,uploaded_by,kind,path,poster_path,width,height,duration_ms,caption,website_ok)
      values('${target}',${c.nullUploader ? 'null' : id('m', owner)},${q(video ? 'video' : 'photo')},
      'gallery/'||${id('m', owner)}::text||'/gallery-parity.jpg',${video ? `'gallery/'||${id('m', owner)}::text||'/gallery-parity-poster.jpg'` : 'null'},
      1280,720,${video ? '1000' : 'null'},'Synthetic gallery parity',false);`,
  ];
  const as = (key: string) => `select set_config('request.jwt.claim.sub',${id('m', key)}::text,true);`;
  if (seeded(c)) rows.push(as(reporter),
    `select set_config('parity.gallery.receipt',public.request_gallery_removal('${target}',${q(paddedReason)},'${request}')::text,true);`);
  if (c.sibling) rows.push(as('rusty'),
    `select set_config('parity.gallery.sibling',public.request_gallery_removal('${target}',${q(paddedReason)},'${otherRequest}')::text,true);`);
  if (c.takenDown) rows.push(as(owner), `select public.remove_gallery_item('${target}');`);
  if (c.closed) rows.push(as('torque'),
    `select public.resolve_content_report((current_setting('parity.gallery.receipt')::jsonb->>'id')::uuid,false);`);
  if (c.removed) rows.push(`update public.gallery_items set removed_at=clock_timestamp() where id='${target}';`);
  if (c.missing) rows.push(`delete from public.gallery_items where id='${target}';`);
  if (seeded(c)) rows.push(as(reporter),
    `select set_config('parity.gallery.receipt',(select r::text from jsonb_array_elements(public.my_gallery_removal_requests()->'items') r
      where r->>'id'=current_setting('parity.gallery.receipt')::jsonb->>'id'),true);`);
  if (c.actorApproval && c.as) rows.push(`update public.members set approval=${q(c.actorApproval)} where id=${id('m', c.as)};`);
  if (c.actorStatus && c.as) rows.push(`update public.members set status=${q(c.actorStatus)} where id=${id('m', c.as)};`);
  if (c.block && c.as) rows.push(`insert into public.member_blocks(blocker_id,blocked_id)
    values(${id('m', c.block === 'owner' ? owner : c.as)},${id('m', c.block === 'owner' ? c.as : owner)}) on conflict do nothing;`);
  return rows;
}

export function galleryRemovalCaseCall(c: ParityCase, { id, q }: Ports): string {
  return `pg_temp.gallery_removal_case(${q(JSON.stringify(c))}::jsonb,${id('m', reporterOf(c))},${id('m', 'rusty')})`;
}

/** Temporary invoker helpers only. Actor switching below is fixture observation through real RPCs. */
export const galleryRemovalParityFunctions = `
create function pg_temp.gallery_removal_assert_status(s jsonb,expected_outcome text) returns void language plpgsql as $$
begin
  assert s is not null,'Gallery receipt missing';
  assert (select array_agg(k order by k) from jsonb_object_keys(s) k)=array['created_at','id','outcome','reason','resolved_at','target_id'],
    'Gallery receipt field whitelist differs';
  assert (s->>'id')::uuid is not null and (s->>'created_at')::timestamptz is not null,'Gallery receipt identity/time missing';
  assert s->>'target_id'='${target}' and s->>'reason'='${reason}','Gallery receipt target/reason differs';
  assert s->>'outcome' is not distinct from expected_outcome,'Gallery outcome differs';
  assert (s->>'resolved_at' is null)=(expected_outcome is null),'Gallery resolution time differs';
end $$;

create function pg_temp.gallery_removal_status_as(p_member uuid,p_report uuid) returns jsonb language plpgsql as $$
declare original_actor text:=current_setting('request.jwt.claim.sub',true);s jsonb;
begin
  perform set_config('request.jwt.claim.sub',p_member::text,true);
  select r into s from jsonb_array_elements(public.my_gallery_removal_requests()->'items') r where r->>'id'=p_report::text;
  perform set_config('request.jwt.claim.sub',coalesce(original_actor,''),true);
  return s;
exception when others then
  perform set_config('request.jwt.claim.sub',coalesce(original_actor,''),true);
  raise;
end $$;

create function pg_temp.gallery_removal_case(c jsonb,reporter uuid,sibling uuid) returns void language plpgsql as $$
declare
  prior_receipt jsonb:=nullif(current_setting('parity.gallery.receipt',true),'')::jsonb;
  prior_sibling jsonb:=nullif(current_setting('parity.gallery.sibling',true),'')::jsonb;
  report_id uuid:=(prior_receipt->>'id')::uuid;
  s jsonb;page jsonb;media jsonb;sibling_status jsonb;
  remove boolean:=coalesce((c->>'remove')::boolean,false);
  expected_outcome text;
begin
  if c->>'action' in ('galleryRemovalRequest','galleryRemovalRetry') then
    s:=public.request_gallery_removal(
      case when coalesce((c->>'changedTarget')::boolean,false) then '${otherTarget}'::uuid else '${target}'::uuid end,
      case when coalesce((c->>'changedReason')::boolean,false) then 'Changed reason'
        when c->>'action'='galleryRemovalRetry' then '${reason}' else '${paddedReason}' end,
      case when coalesce((c->>'differentKey')::boolean,false) then '${otherRequest}'::uuid else '${request}'::uuid end);
    perform pg_temp.gallery_removal_assert_status(s,case when coalesce((c->>'takenDown')::boolean,false) then 'removed' else null end);
    if c->>'action'='galleryRemovalRetry' then assert s=prior_receipt,'Gallery retry changed its receipt';end if;
    page:=public.my_gallery_removal_requests();
    assert page=jsonb_build_object('items',jsonb_build_array(s),'nextCursor',null),'Gallery retry created duplicate or changed history';
    assert public.bookmark_source_media('gallery_media','${target}') is null,'Requested gallery source remains normally readable';
  elsif c->>'action'='galleryRemovalHistory' then
    page:=public.my_gallery_removal_requests();
    assert jsonb_array_length(page->'items')=(c->>'expectedCount')::int,'Gallery history leaked or lost a receipt';
    assert page->'nextCursor'='null'::jsonb,'Gallery history cursor differs';
    for s in select value from jsonb_array_elements(page->'items') loop
      perform pg_temp.gallery_removal_assert_status(s,case when coalesce((c->>'takenDown')::boolean,false) then 'removed' else null end);
      assert s=prior_receipt,'Gallery history changed its receipt';
    end loop;
  elsif c->>'action'='galleryRemovalResolve' then
    perform public.resolve_content_report(report_id,remove);
    expected_outcome:=case when remove or coalesce((c->>'missing')::boolean,false) or coalesce((c->>'removed')::boolean,false) then 'removed' else 'dismissed' end;
    s:=pg_temp.gallery_removal_status_as(reporter,report_id);
    perform pg_temp.gallery_removal_assert_status(s,expected_outcome);
    if coalesce((c->>'sibling')::boolean,false) then
      sibling_status:=pg_temp.gallery_removal_status_as(sibling,(prior_sibling->>'id')::uuid);
      perform pg_temp.gallery_removal_assert_status(sibling_status,expected_outcome);
    end if;
    assert (public.bookmark_source_media('gallery_media','${target}') is not null)=(expected_outcome='dismissed'),
      'Gallery resolution left the wrong normal visibility';
    assert public.gallery_report_media(report_id) is null,'Closed gallery report still grants review media';
    if c ? 'retry' then
      perform public.resolve_content_report(report_id,case when c->>'retry'='conflict' then not remove else remove end);
      assert pg_temp.gallery_removal_status_as(reporter,report_id)=s,'Repeated gallery resolution changed its receipt';
      if coalesce((c->>'sibling')::boolean,false) then
        assert pg_temp.gallery_removal_status_as(sibling,(prior_sibling->>'id')::uuid)=sibling_status,'Repeated gallery resolution changed sibling history';
      end if;
    end if;
  elsif c->>'action'='galleryRemovalReview' then
    media:=public.gallery_report_media(case when coalesce((c->>'wrongReport')::boolean,false) then '${otherTarget}'::uuid else report_id end);
    assert (media is not null)=(c->>'expectedVisible')::boolean,'Gallery report media visibility differs';
    if media is not null then
      assert media->>'id'='${target}','Gallery review returned another source';
      assert public.bookmark_source_media('gallery_media','${target}') is null,'Report review incorrectly widened normal gallery access';
    end if;
  elsif c->>'action'='galleryRemovalRead' then
    media:=public.bookmark_source_media('gallery_media','${target}');
    assert (media is not null)=(c->>'expectedVisible')::boolean,'Normal gallery source visibility differs';
    if media is not null then assert media->>'id'='${target}','Normal gallery read returned another source';end if;
  else
    raise exception 'Unknown gallery parity action: %',c->>'action';
  end if;
end $$;
grant execute on function pg_temp.gallery_removal_assert_status(jsonb,text),pg_temp.gallery_removal_status_as(uuid,uuid),
  pg_temp.gallery_removal_case(jsonb,uuid,uuid) to authenticated;
`;
