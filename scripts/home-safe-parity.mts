// Test-only bridge: shared cases exercise the real public Home safe RPCs.
import type { ParityCase } from '../src/data/parityFixture.testkit';

type Ports = { id: (kind: string, key: string) => string; q: (value: unknown) => string };
const key = "md5('home-safe:parity')::uuid";
const declared = "current_setting('parity.home_safe_declared')::timestamptz";
const targets = "current_setting('parity.home_safe_targets')::uuid[]";
const first = "current_setting('parity.home_safe_first')::jsonb";
const submitted = "current_setting('parity.home_safe_result')::jsonb";
const brokenChat = "current_setting('parity.home_safe_broken')::uuid";

export function homeSafeCaseSetup(c: ParityCase, { id, q }: Ports): string[] {
  const sender = id('m', 'spanner'), target = id('m', 'torque');
  const seeded = c.action === 'homeSafeRetry' || c.action === 'homeSafeCheck';
  const recipients = Array.isArray(c.recipients) ? c.recipients.map(String) : ['torque', 'gravel'];
  const rows = [
    'delete from public.conversations;',
    'delete from public.member_blocks;',
    `select set_config('parity.home_safe_declared',(date_trunc('millisecond',clock_timestamp()) + ${Number(c.offsetSeconds ?? 0)} * interval '1 second')::text,true);`,
    `select set_config('parity.home_safe_targets',array[${recipients.map(recipient => id('m', recipient)).join(',')}]::uuid[]::text,true);`,
    "select set_config('parity.home_safe_first','null',true);",
    "select set_config('parity.home_safe_target_index','-1',true);",
  ];
  if (seeded) rows.push(
    `select set_config('request.jwt.claim.sub',${sender}::text,true);`,
    'set local role authenticated;',
    `select set_config('parity.home_safe_first',public.send_home_safe(${key},${targets},${declared})::text,true);`,
    'reset role;',
    `select pg_temp.home_safe_assert_saved(${first},${key},${declared},${targets},${sender});`,
    `select set_config('parity.home_safe_target_index',(select (ordinality-1)::text from jsonb_array_elements(current_setting('parity.home_safe_first')::jsonb->'items') with ordinality where value->>'recipient_id'=${target}::text),true);`,
  );
  if (c.actorApproval && c.as) rows.push(`update public.members set approval=${q(c.actorApproval)} where id=${id('m', c.as)};`);
  if (c.rulesNotAgreed && c.as) rows.push(`update public.members set posting_rules_accepted_on=null where id=${id('m', c.as)};`);
  if (c.recipientApproval) rows.push(`update public.members set approval=${q(c.recipientApproval)} where id=${target};`);
  if (c.recipientStatus) rows.push(`update public.members set status=${q(c.recipientStatus)} where id=${target};`);
  if (c.block) {
    const actor = seeded ? sender : id('m', c.as!);
    rows.push(`insert into public.member_blocks(blocker_id,blocked_id) values(${c.block === 'sender' ? actor : target},${c.block === 'sender' ? target : actor});`);
  }
  if (c.eraseRecipient) rows.push(
    `select set_config('request.jwt.claim.sub',${target}::text,true);`,
    'set local role authenticated;',
    'select public.delete_my_account();',
    'reset role;',
  );
  if (c.badChat) {
    rows.push(`select set_config('request.jwt.claim.sub',${id('m', c.as!)}::text,true);`,
      'set local role authenticated;',
      `select set_config('parity.home_safe_broken',public.open_direct_chat(${target})::text,true);`,
      'reset role;');
    if (c.badChat !== 'extra') rows.push(`delete from public.conversation_members where conversation_id=${brokenChat} and member_id=${target};`);
    if (c.badChat !== 'missing') rows.push(`insert into public.conversation_members(conversation_id,member_id) values(${brokenChat},${id('m', 'ash')});`);
  }
  if (c.removeSource) {
    const item = "(current_setting('parity.home_safe_first')::jsonb->'items'->current_setting('parity.home_safe_target_index')::integer)";
    if (c.removeSource === 'message') rows.push(
      `select set_config('request.jwt.claim.sub',${sender}::text,true);`,
      'set local role authenticated;',
      `select public.remove_message((${item}->>'message_id')::uuid);`,
      'reset role;',
    );
    else {
      rows.push(`delete from public.conversations where id=(${item}->>'conversation_id')::uuid;`);
      if (c.removeSource === 'reopen') rows.push(
        `select set_config('request.jwt.claim.sub',${sender}::text,true);`,
        'set local role authenticated;',
        `select public.open_direct_chat(${target});`,
        'reset role;',
      );
    }
  }
  rows.push("select set_config('parity.home_safe_before',pg_temp.home_safe_sources()::text,true);");
  return rows;
}

export const homeSafeParityFunctions = String.raw`
create function pg_temp.home_safe_sources() returns jsonb language sql as $$
  select jsonb_build_object(
    'conversations',(select jsonb_agg(to_jsonb(c) order by c.id) from public.conversations c),
    'members',(select jsonb_agg(to_jsonb(cm) order by cm.conversation_id,cm.member_id) from public.conversation_members cm),
    'messages',(select jsonb_agg(to_jsonb(m) order by m.id) from public.messages m),
    'reads',(select jsonb_agg(to_jsonb(r) order by r.conversation_id,r.member_id) from public.chat_reads r),
    'media',(select jsonb_agg(to_jsonb(m) order by m.id) from public.message_media m),
    'reactions',(select jsonb_agg(to_jsonb(r) order by r.message_id,r.member_id,r.emoji) from public.message_reactions r),
    'reports',(select jsonb_agg(to_jsonb(r) order by r.id) from public.message_reports r),
    'blocks',(select jsonb_agg(to_jsonb(b) order by b.blocker_id,b.blocked_id) from public.member_blocks b),
    'outbox',(select jsonb_agg(to_jsonb(o) order by o.id) from private.push_outbox o),
    'requests',(select jsonb_agg(to_jsonb(r) order by r.owner_id,r.request_id) from private.home_safe_requests r),
    'items',(select jsonb_agg(to_jsonb(i) order by i.owner_id,i.request_id,i.ordinal) from private.home_safe_items i))
$$;

create function pg_temp.home_safe_assert_saved(result jsonb,k uuid,t timestamptz,recipients uuid[],actor uuid)
returns void language plpgsql as $$
declare
  selected uuid[] := array(select recipient from unnest(recipients) recipient order by recipient);
  expected_body text := E'I''m home safe.\nChecked in at ' ||
    to_char(t at time zone 'Australia/Melbourne','HH24:MI "on" DD/MM/YYYY') || ' (Melbourne time).';
  recorded timestamptz;
  peers uuid[];
  expected_items jsonb;
  expected jsonb;
begin
  assert (select count(*) from public.messages)=cardinality(selected), 'Batch did not create one message per selected recipient';
  assert (select count(*) from public.conversations)=cardinality(selected), 'Batch did not create separate private conversations';
  assert not exists(
    select from public.messages m
    join public.conversations c on c.id=m.conversation_id
    where c.kind is distinct from 'direct' or m.author_id is distinct from actor
      or m.body is distinct from expected_body or m.reply_to_id is not null or m.removed_at is not null
      or exists(select from public.message_media media where media.message_id=m.id)
      or (select count(*) from public.conversation_members cm where cm.conversation_id=c.id)<>2
      or not exists(select from public.conversation_members cm where cm.conversation_id=c.id and cm.member_id=actor)
  ), 'Wrong ordinary message audience or fixed body';

  select array_agg(peer.member_id order by peer.member_id),
    jsonb_agg(jsonb_build_object('recipient_id',peer.member_id,'conversation_id',m.conversation_id,
      'message_id',m.id,'outcome','saved') order by peer.member_id)
  into peers,expected_items
  from public.messages m
  join public.conversation_members peer on peer.conversation_id=m.conversation_id and peer.member_id<>actor;
  assert peers is not distinct from selected, 'Private-chat peers must match the selected audience';

  select r.recorded_at into recorded from private.home_safe_requests r
  where r.owner_id=actor and r.request_id=k;
  assert found, 'Saved batch has no stored request';
  expected:=jsonb_build_object(
    'request_id',k,'declared_at',to_char(t at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'recorded_at',to_char(recorded at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'total',cardinality(selected),'items',expected_items);
  assert result is not distinct from expected, 'Saved receipt must refer to exactly the selected audience and ordinary sources';
end $$;

create function pg_temp.home_safe_case(c jsonb) returns void language plpgsql as $$
declare k uuid:=md5('home-safe:parity')::uuid;
  t timestamptz:=current_setting('parity.home_safe_declared')::timestamptz;
  recipients uuid[]:=current_setting('parity.home_safe_targets')::uuid[];
  original jsonb:=current_setting('parity.home_safe_first')::jsonb;
  target integer:=current_setting('parity.home_safe_target_index')::integer;
  result jsonb;
  item jsonb;
  expected jsonb:=original;
begin
  if c->>'action'='homeSafeCheck' then
    result:=public.home_safe_receipt(k);
  else
    if c->>'action'='homeSafeRetry' then
      select array_agg(value order by ordinal desc) into recipients from unnest(recipients) with ordinality as r(value,ordinal);
      if coalesce((c->>'changedIntent')::boolean,false) then t:=t+interval '1 second'; end if;
    end if;
    result:=public.send_home_safe(k,recipients,t);
  end if;
  if c->>'action'='homeSafeSend' then
    perform set_config('parity.home_safe_result',coalesce(result,'null'::jsonb)::text,true);
    return;
  end if;
  if coalesce((c->>'expectMissing')::boolean,false) then
    assert result is null,'Another owner read the receipt';
    return;
  end if;
  if c ? 'expectedOutcome' then
    item:=original->'items'->target;
    assert target>=0 and jsonb_typeof(item)='object', 'Historical scenario needs an actual saved target';
    if c->>'expectedOutcome'='unavailable' then
      item:=jsonb_build_object('recipient_id',null,'conversation_id',null,'message_id',null,'outcome','unavailable');
    else
      assert c->>'expectedOutcome'='removed', 'Unknown historical outcome';
      item:=item || jsonb_build_object('message_id',null,'outcome','removed');
      if c->>'removeSource' in ('conversation','reopen') then
        item:=item || jsonb_build_object('conversation_id',null);
      end if;
    end if;
    expected:=jsonb_set(original,array['items',target::text],item);
  end if;
  assert result is not distinct from expected, 'Historical receipt changed beyond the expected source projection';
end $$;
grant execute on function pg_temp.home_safe_case(jsonb) to authenticated;
`;

// Verify source rows as the fixture owner after the public request ran as authenticated.
export function homeSafeCaseAssertions(c: ParityCase, { id }: Ports): string[] {
  const actor = c.as ? id('m', c.as) : 'null::uuid';
  const assertSaved = `select pg_temp.home_safe_assert_saved(${submitted},${key},${declared},${targets},${actor});`;
  if (c.action === 'homeSafeSend' && c.allowed) return [assertSaved];

  const rows = [`do $$ begin
    assert pg_temp.home_safe_sources() is not distinct from current_setting('parity.home_safe_before')::jsonb,
      'Refusal/check/retry changed ordinary sources or request keys';
  end $$;`];
  if (c.changedIntent) rows.push(
    'set local role authenticated;',
    `do $$ begin
      assert public.home_safe_receipt(${key}) is not distinct from ${first}, 'Collision changed the original receipt';
    end $$;`,
    'reset role;',
  );
  if (c.badChat) {
    const torque = id('m', 'torque');
    rows.push(
      'set local role authenticated;',
      `do $$ begin
        assert public.home_safe_receipt(${key}) is null, 'Refused batch consumed a request key';
      end $$;`,
      'reset role;',
      `delete from public.conversation_members where conversation_id=${brokenChat} and member_id not in (${actor},${torque});`,
      `insert into public.conversation_members(conversation_id,member_id) values(${brokenChat},${torque}) on conflict do nothing;`,
      'set local role authenticated;',
      `select set_config('parity.home_safe_result',public.send_home_safe(${key},${targets},${declared})::text,true);`,
      'reset role;',
      assertSaved,
    );
  }
  return rows;
}
