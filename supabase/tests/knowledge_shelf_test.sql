\set ON_ERROR_STOP on
set plpgsql.check_asserts=on;
do $$
begin
  assert to_regprocedure('public.knowledge_shelf_page(jsonb)') is not null, 'Missing knowledge_shelf_page(jsonb)';
  assert to_regprocedure('public.knowledge_shelf_document(uuid,uuid)') is not null, 'Missing exact document RPC';
  assert to_regprocedure('public.knowledge_shelf_command(jsonb)') is not null, 'Missing checked command';
end
$$;

do $$ declare f regprocedure; t regclass; begin
  foreach t in array array['private.knowledge_entries'::regclass,'private.knowledge_receipts'::regclass] loop
    assert (select relrowsecurity from pg_class where oid=t);
    assert not has_table_privilege('anon',t,'select,insert,update,delete') and not has_table_privilege('authenticated',t,'select,insert,update,delete');
  end loop;
  for f in select oid::regprocedure from pg_proc where pronamespace='private'::regnamespace and left(proname,3)='ks_' loop
    assert not has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute'),f::text;
  end loop;
  for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and
    (left(proname,16)='knowledge_shelf_' or proname='content_reports_v2') loop
    assert has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute'),f::text;
    assert (select provolatile='v' and proconfig=array['search_path=""'] from pg_proc where oid=f);
  end loop;
end $$;
set role authenticated;
select ks_fixture.login('owner');
do $$ declare x jsonb; doc jsonb; begin
  x:=public.knowledge_shelf_page('{"scope":"shelf","kind":"document","query":"changenotebronze"}');
  assert x->>'status'='ready',x::text;
  assert jsonb_array_length(x#>'{value,rows}')=2;
  assert x#>>'{value,canReadBoardFiles}'='false';
  assert public.knowledge_shelf_file(ks_fixture.id('file'))='{"status":"unavailable"}';
  assert public.knowledge_shelf_document(ks_fixture.id('procedure'),ks_fixture.id('P2'))='{"status":"unavailable"}';
  doc:=public.knowledge_shelf_document(ks_fixture.id('policy'),ks_fixture.id('P2'));
  assert doc#>>'{value,selected,body}'='bodyonlycobalt' and doc#>>'{value,state}'='in_force',doc::text;
  assert doc#>>'{value,publisher}' is null and doc#>>'{value,canSign}'='true';
  assert jsonb_array_length(doc#>'{value,versions}')=2 and not (doc#>'{value,versions,1}')?'body';
  assert public.knowledge_shelf_command(jsonb_build_object('operation','sign','documentId',ks_fixture.id('policy'),'versionId',ks_fixture.id('P2')))='{"status":"applied"}';
  assert public.knowledge_shelf_document(ks_fixture.id('policy'),ks_fixture.id('P2'))#>>'{value,signStatus}'='signed';
end $$;
select ks_fixture.login('officer');
do $$ declare x jsonb; begin
  x:=public.knowledge_shelf_document(ks_fixture.id('policy'),ks_fixture.id('P1'));
  assert x#>>'{value,state}'='superseded' and x#>>'{value,banner,targetId}'=ks_fixture.id('P2')::text,x::text;
  assert x#>>'{value,publisher,canReview}'='true' and (x#>>'{value,publisher,signed}')::int=1;
  assert public.knowledge_shelf_command(jsonb_build_object('operation','review','documentId',ks_fixture.id('policy'),'versionId',ks_fixture.id('P2')))='{"status":"applied"}';
  assert public.knowledge_shelf_file(ks_fixture.id('file'))#>>'{value,path}'='club/info/sample';
end $$;
reset role;
create table ks_fixture.attempts(k text primary key,entry_id uuid,report_id uuid);
create function ks_fixture.create_entry(k text,who text default 'owner') returns uuid language plpgsql as $$
declare cmd jsonb:=jsonb_build_object('operation','create','requestId',ks_fixture.id('create-'||k),'draft',jsonb_build_object('kind','tip','title',k,'note','Literal %_ note'));
declare got jsonb; eid uuid;
begin
  perform ks_fixture.login(who); set local role authenticated;
  got:=public.knowledge_shelf_command(cmd); assert got='{"status":"applied"}',got::text;
  assert public.knowledge_shelf_command(cmd)=got;
  assert public.knowledge_shelf_command(jsonb_set(cmd,'{draft,title}','"Changed words"'))='{"status":"conflict"}';
  reset role;
  select e.id into strict eid from private.knowledge_entries e where title=k;
  insert into ks_fixture.attempts values(k,eid,null);
  return eid;
end $$;
create function ks_fixture.report_entry(eid uuid,who text) returns uuid language plpgsql as $$
declare got jsonb; rid uuid;
begin
  perform ks_fixture.login(who); set local role authenticated;
  got:=public.knowledge_shelf_command(jsonb_build_object('operation','report','entryId',eid,'expectedRevision',1,'concern','Posting rules concern'));
  assert got='{"status":"applied"}',got::text;
  assert public.knowledge_shelf_entry(eid,1)='{"status":"unavailable"}'; reset role;
  select id into strict rid from public.content_reports where knowledge_target=eid and reporter_id=ks_fixture.id(who) and resolved_at is null;
  return rid;
end $$;
do $$ declare eid uuid; other uuid; r1 uuid; r2 uuid; r3 uuid; r0 uuid:=ks_fixture.id('previous-report'); x jsonb; prior jsonb; begin
  eid:=ks_fixture.create_entry('First contribution'); other:=ks_fixture.create_entry('Unrelated contribution');
  r1:=ks_fixture.report_entry(eid,'reader');r2:=ks_fixture.report_entry(eid,'reporter');r3:=ks_fixture.report_entry(other,'reader');
  insert into public.content_reports(id,kind,target_id,reporter_id,reason,knowledge_revision,outcome,resolved_at)
    values(r0,'knowledge_entry',eid,ks_fixture.id('reporter'),'Posting rules concern',1,'removed',now());
  select to_jsonb(r) into prior from public.content_reports r where id=r3;
  perform ks_fixture.login('officer');set local role authenticated;
  assert public.knowledge_shelf_review_report(r1)#>>'{value,currentRevision}'='1';
  assert jsonb_array_length(public.content_reports())=2 and jsonb_array_length(public.content_reports_v2()#>'{knowledge,rows}')=3;
  assert public.content_reports_v2()->'ordinary'=public.content_reports();
  assert public.knowledge_shelf_command(jsonb_build_object('operation','dismiss','reportId',r1))='{"status":"applied"}';
  assert public.knowledge_shelf_review_report(r2)='{"status":"unavailable"}';
  assert public.knowledge_shelf_command(jsonb_build_object('operation','remove','reportId',r2,'expectedRevision',1))='{"status":"unavailable"}';
  assert public.knowledge_shelf_entry(eid,1)#>>'{value,title}'='First contribution';reset role;
  assert (select count(*)=2 from public.content_reports where id in(r1,r2) and outcome='dismissed' and resolved_at is not null);
  assert (select jsonb_agg(cr.outcome order by ord) from unnest(array[r1,r2,r0,r3]) with ordinality t(rid,ord)
    join public.content_reports cr on cr.id=t.rid)=(select data#>'{boundary_parity,dismissOutcomes}' from ks_fixture.cases);
  assert (select to_jsonb(r)=prior from public.content_reports r where id=r3);
  r1:=ks_fixture.report_entry(eid,'reader');r2:=ks_fixture.report_entry(eid,'reporter');
  perform ks_fixture.login('owner');set local role authenticated;
  x:=public.knowledge_shelf_command(jsonb_build_object('operation','correct','entryId',eid,'expectedRevision',1,'requestId',ks_fixture.id('edit'),
    'explanation','Changed note','draft',jsonb_build_object('kind','tip','title','Updated','note','A new note')));
  assert x='{"status":"applied"}',x::text;
  assert public.knowledge_shelf_entry(eid,1)='{"status":"changed"}';
  assert public.knowledge_shelf_entry(eid,2)#>>'{value,latestExplanation}'='Changed note';
  perform ks_fixture.login('officer');
  assert public.knowledge_shelf_command(jsonb_build_object('operation','remove','reportId',r1,'expectedRevision',1))='{"status":"conflict"}';
  perform ks_fixture.login('owner');
  assert public.knowledge_shelf_command(jsonb_build_object('operation','withdraw','entryId',eid,'expectedRevision',2,'requestId',ks_fixture.id('withdraw')))='{"status":"applied"}';
  perform ks_fixture.login('officer');
  assert public.knowledge_shelf_review_report(r1)='{"status":"unavailable"}' and public.knowledge_shelf_review_report(r2)='{"status":"unavailable"}';
  reset role;
  assert (select num_nonnulls(title,note,explanation,source_label,source_url,source_date,shared_at,corrected_at)=0 and state='withdrawn' from private.knowledge_entries where id=eid);
  assert (select count(*)=2 from public.content_reports where id in(r1,r2) and resolved_at is not null);
  assert (select to_jsonb(r)=prior from public.content_reports r where id=r3);
end $$;
\echo Checked real grants, source reads, sign/review, mixed queue, exact revision and two-reporter dispositions


-- Shared domain vectors bind the date-sensitive row to the day used to create the source.
do $$ declare cases jsonb; v jsonb; want jsonb; got jsonb; base date; bad text; begin
  select data into cases from ks_fixture.cases;
  select seeded_day into base from ks_fixture.dates;
  assert private.club_date()=base,'Fixture crossed a club day during setup; rerun in a fresh database';
  for v in select value from jsonb_array_elements(cases->'drafts') loop
    got:=private.ks_draft(v->'input');
    assert got is not distinct from nullif(v->'expected','null'::jsonb),v->>'name';
  end loop;
  for bad in select jsonb_array_elements_text(cases#>'{reference_destinations,invalid}') loop assert not private.ks_url(bad); end loop;
  for bad in select jsonb_array_elements_text(cases#>'{reference_destinations,valid}') loop assert private.ks_url(bad); end loop;
  perform ks_fixture.login('owner'); set local role authenticated;
  for v in select value from jsonb_array_elements(cases->'search') loop
    got:=public.knowledge_shelf_page(v->'input');
    if v->'expected'='null'::jsonb then assert got='{"status":"unavailable"}',v->>'name';
    else assert got->>'status'='ready' and (got->'value') @> ((v->'expected')-array['limit','cursor']),v->>'name'; end if;
  end loop;
  want:=jsonb_set(cases#>'{document_result_display,rows}','{1,stateCommencesOn}',to_jsonb((base+11)::text));
  got:=public.knowledge_shelf_page('{"scope":"shelf","query":"changenotebronze","kind":"document"}');
  assert got#>'{value,rows}'=want, 'Unexpected public document row keys, state, date or field contents';
  assert public.knowledge_shelf_page('{"scope":"shelf","query":"bodyonlycobalt","kind":"all"}')#>'{value,rows}'='[]';
  assert public.knowledge_shelf_page('{"scope":"shelf","query":"sample.pdf","kind":"board_file"}')#>'{value,rows}'='[]';
  assert public.knowledge_shelf_page('{"scope":"shelf","query":"%_","kind":"tip"}')#>>'{value,rows,0,title}'='Unrelated contribution';
  got:=public.knowledge_shelf_page('{"scope":"shelf","query":"changenotebronze","kind":"document","limit":1}');
  got:=public.knowledge_shelf_page(jsonb_build_object('scope','shelf','query','changenotebronze','kind','document','limit',1,'cursor',got#>>'{value,nextCursor}'));
  assert got#>'{value,rows}'=jsonb_build_array(want->1);
  got:=public.knowledge_shelf_page('{"scope":"shelf","query":"changenotebronze","kind":"document","limit":1}');
  got:=public.knowledge_shelf_page(jsonb_build_object('scope','shelf','query','changenotebronze','kind','document','limit',1,
    'cursor',replace(got#>>'{value,nextCursor}','2026-12-01T10:00:00.000123Z','2026-12-02T06:00:00.000123+20:00')));
  assert got#>'{value,rows}'=jsonb_build_array(want->1),'Literal supported UTC offset lost its microsecond tie';
  reset role;
  for bad in select jsonb_array_elements_text(cases#>'{boundary_parity,outsideUtc}') loop
    assert private.ks_stamp(bad::timestamptz) is null;
  end loop;
end $$;

-- All identities are disposable. All public operations run under the actual client role.
create function ks_fixture.denied(eid uuid,rid uuid) returns void language plpgsql as $$
declare req jsonb; unavailable jsonb:='{"status":"unavailable"}'; draft jsonb:='{"kind":"tip","title":"Denied","note":"Denied words"}'; begin
  assert public.knowledge_shelf_page('{"scope":"shelf","kind":"all","query":""}')=unavailable;
  assert public.knowledge_shelf_page('{"scope":"mine","kind":"all","query":""}')=unavailable;
  assert public.knowledge_shelf_document(ks_fixture.id('policy'),ks_fixture.id('P2'))=unavailable;
  assert public.knowledge_shelf_file(ks_fixture.id('file'))=unavailable;
  assert public.knowledge_shelf_entry(eid,1)=unavailable and public.knowledge_shelf_review_report(rid)=unavailable;
  foreach req in array array[
    jsonb_build_object('operation','create','requestId',ks_fixture.id('denied-create'),'draft',draft),
    jsonb_build_object('operation','correct','requestId',ks_fixture.id('denied-correct'),'entryId',eid,'expectedRevision',1,'draft',draft,'explanation','Denied'),
    jsonb_build_object('operation','withdraw','requestId',ks_fixture.id('denied-withdraw'),'entryId',eid,'expectedRevision',1),
    jsonb_build_object('operation','report','entryId',eid,'expectedRevision',1,'concern','Posting rules concern'),
    jsonb_build_object('operation','remove','reportId',rid,'expectedRevision',1),
    jsonb_build_object('operation','dismiss','reportId',rid),
    jsonb_build_object('operation','sign','documentId',ks_fixture.id('policy'),'versionId',ks_fixture.id('P2')),
    jsonb_build_object('operation','review','documentId',ks_fixture.id('policy'),'versionId',ks_fixture.id('P2'))
  ] loop
    assert public.knowledge_shelf_command(req)=unavailable;
  end loop;
  assert public.content_reports_v2()#>'{knowledge}'='{"status":"unavailable","rows":[]}';
end $$;
do $$ declare claim text; who uuid:=ks_fixture.id('owner'); k text; eid uuid; rid uuid; before_counts jsonb; begin
  select a.entry_id,r.id into strict eid,rid from ks_fixture.attempts a join public.content_reports r on r.knowledge_target=a.entry_id
    where a.k='Unrelated contribution' and r.resolved_at is null;
  select jsonb_build_array((select count(*) from private.knowledge_entries),(select count(*) from private.knowledge_receipts),
    (select count(*) from public.content_reports where resolved_at is null)) into before_counts;
  perform ks_fixture.login('owner'); set local role authenticated;
  foreach claim in array array['','{','{}',jsonb_build_object('sub',who,'session_id','invalid')::text,
    jsonb_build_object('sub',ks_fixture.id('reader'),'session_id',ks_fixture.id('session-owner'))::text,
    jsonb_build_object('sub',who,'session_id',ks_fixture.id('session-reader'))::text] loop
    perform set_config('request.jwt.claims',claim,true); perform ks_fixture.denied(eid,rid);
  end loop;
  perform set_config('request.jwt.claim.sub','bad-uuid',true);perform ks_fixture.denied(eid,rid);reset role;
  perform ks_fixture.login('owner');
  foreach k in array array['pending','declined','suspended','family','anonymous','absent auth','absent member'] loop
    begin
      case k when 'pending','declined','suspended' then update public.members set approval=k::public.approval_state where id=who;
        when 'family' then update public.members set status='family' where id=who;
        when 'anonymous' then update auth.users set is_anonymous=true where id=who;
        when 'absent auth' then perform ks_fixture.login('no-such-identity');
        when 'absent member' then
          insert into auth.users(id) values(ks_fixture.id(k));insert into auth.sessions values(ks_fixture.id('session-'||k),ks_fixture.id(k));perform ks_fixture.login(k);
      end case;
      set local role authenticated;perform ks_fixture.denied(eid,rid);reset role;
      assert jsonb_build_array((select count(*) from private.knowledge_entries),(select count(*) from private.knowledge_receipts),
        (select count(*) from public.content_reports where resolved_at is null))=before_counts;
      raise exception using errcode='KT001',message='Restore synthetic excluded identity';
    exception when sqlstate 'KT001' then null; end;
  end loop;
end $$;
\echo Shared literal search/draft, public row, UTC range, all commands and excluded identities passed


-- Lifecycle checks run as normal authenticated actors, then inspect persisted rows.
do $$ declare erased uuid:=ks_fixture.id('other'); next_entry uuid; own_entry uuid; survivor uuid; old_report uuid; new_report uuid;
  erased_report uuid; resolved_control uuid; method text; baseline jsonb; stamp timestamptz; begin
  perform ks_fixture.login('officer');set local role authenticated;
  begin perform public.delete_my_account();raise exception 'Unexpected officer deletion';
  exception when raise_exception then assert sqlerrm like 'Step down from your seat first%';end;reset role;
  assert exists(select from auth.users where id=ks_fixture.id('officer'));
  foreach method in array array['self','direct'] loop
    begin
      next_entry:=ks_fixture.create_entry('Active erased author','other');
      own_entry:=ks_fixture.create_entry('Terminal erased author','other');
      old_report:=ks_fixture.report_entry(own_entry,'reader');
      perform ks_fixture.login('other');set local role authenticated;
      assert public.knowledge_shelf_command(jsonb_build_object('operation','withdraw','entryId',own_entry,'expectedRevision',1,'requestId',ks_fixture.id('erase-withdraw')))='{"status":"applied"}';reset role;
      new_report:=ks_fixture.report_entry(next_entry,'reader');
      survivor:=ks_fixture.create_entry('Surviving unrelated author');
      erased_report:=ks_fixture.report_entry(survivor,'other');
      resolved_control:=ks_fixture.report_entry(survivor,'reporter');
      -- A past resolver has since stepped down. Preserve bounded disposition on erasure.
      update public.content_reports set resolved_by=erased,resolved_at=now(),outcome='dismissed' where id=resolved_control returning resolved_at into stamp;
      select to_jsonb(r) into baseline from public.content_reports r where id=ks_fixture.id('report-owner');
      if method='self' then perform ks_fixture.login('other');set local role authenticated;perform public.delete_my_account();reset role;
      else delete from auth.users where id=erased; end if;
      assert not exists(select from auth.users where id=erased);
      assert exists(select from public.members where id=erased and account_deleted_on is not null and road_name is null);
      assert not exists(select from private.knowledge_entries where author_id=erased);
      assert not exists(select from private.knowledge_receipts where actor_id=erased or entry_id in(next_entry,own_entry));
      assert not exists(select from public.content_reports where id in(old_report,new_report,erased_report));
      assert exists(select from public.content_reports where id=resolved_control and resolved_by is null and resolved_at=stamp and outcome='dismissed');
      assert exists(select from public.content_reports r where id=ks_fixture.id('report-owner') and to_jsonb(r)=baseline);
      perform ks_fixture.login('owner');set local role authenticated;
      assert public.knowledge_shelf_entry(survivor,1)#>>'{value,title}'='Surviving unrelated author';reset role;
      raise exception using errcode='KT001',message='Restore populated controls';
    exception when sqlstate 'KT001' then null;end;
  end loop;
end $$;
create function ks_fixture.generic_refusal(rid uuid,remove boolean) returns text[] language plpgsql as $$
begin
  begin perform public.resolve_content_report(rid,remove);
  exception when raise_exception then return array[sqlstate,sqlerrm]; end;
  raise exception 'Generic resolver acknowledged a protected or absent fixture report';
end $$;
do $$ declare eid uuid; rid uuid; hidden jsonb:='{"status":"unavailable"}'; dir int; other_id uuid:=ks_fixture.id('owner');
  f regprocedure; max_req uuid:=ks_fixture.id('exhausted'); cmd jsonb; before_row jsonb; begin
  eid:=ks_fixture.create_entry('Permission exercise');rid:=ks_fixture.report_entry(eid,'officer');
  for dir in 1..2 loop
    insert into public.member_blocks(blocker_id,blocked_id) values(case dir when 1 then other_id else ks_fixture.id('officer') end,
      case dir when 1 then ks_fixture.id('officer') else other_id end);
    perform ks_fixture.login('officer');set local role authenticated;
    assert public.knowledge_shelf_entry(eid,2)=hidden;
    assert public.knowledge_shelf_page('{"scope":"shelf","kind":"tip","query":"Permission exercise"}')#>'{value,rows}'='[]';
    assert public.knowledge_shelf_review_report(rid)#>>'{value,state}'='active';
    reset role;delete from public.member_blocks where blocker_id in(other_id,ks_fixture.id('officer')) and blocked_id in(other_id,ks_fixture.id('officer'));
  end loop;
  perform ks_fixture.login('officer');set local role authenticated;
  begin perform public.report_content('knowledge_entry',eid,'Posting rules concern');raise exception 'Generic submit succeeded';
  exception when raise_exception then assert sqlerrm='Use the current contribution to report it.';end;
  for dir in 0..1 loop
    assert ks_fixture.generic_refusal(rid,dir=1)=ks_fixture.generic_refusal(null,dir=1),'Generic disposition must match absent-report semantics';
  end loop;
  begin perform private.ks_ordinary_resolve(rid,false);raise exception 'Unexpected alias access';exception when insufficient_privilege then null;end;
  begin perform public.resolve_content_report_before_lost_property(rid,false);raise exception 'Unexpected alias access';exception when insufficient_privilege then null;end;
  begin perform 1 from private.knowledge_entries;raise exception 'Unexpected table access';exception when insufficient_privilege then null;end;
  reset role;
  update public.members set approval='suspended' where id=other_id;
  perform ks_fixture.login('officer');set local role authenticated;
  assert public.knowledge_shelf_review_report(rid)#>'{value,actions}'='["dismiss"]' and public.knowledge_shelf_review_report(rid)#>>'{value,state}'='entry_unavailable';
  assert public.knowledge_shelf_command(jsonb_build_object('operation','remove','reportId',rid,'expectedRevision',1))=hidden;reset role;
  update public.members set approval='approved',status='family' where id=other_id;
  assert public.knowledge_shelf_review_report(rid)#>>'{value,state}'='entry_unavailable';
  update public.members set status='full' where id=other_id;
  assert public.knowledge_shelf_review_report(rid)#>>'{value,state}'='active';
  update private.knowledge_entries set revision=2147483647,corrected_at=now(),explanation='Exhaustion boundary' where id=eid;
  select to_jsonb(e) into before_row from private.knowledge_entries e where id=eid;
  perform ks_fixture.login('owner');set local role authenticated;
  cmd:=jsonb_build_object('entryId',eid,'expectedRevision',2147483647,'requestId',max_req);
  assert public.knowledge_shelf_command(cmd||'{"operation":"correct","draft":{"kind":"tip","title":"Changed","note":"Updated"},"explanation":"Correction"}')='{"status":"conflict"}';reset role;
  assert (select to_jsonb(e)=before_row from private.knowledge_entries e where id=eid);
  set local role authenticated;assert public.knowledge_shelf_command(cmd||'{"operation":"withdraw"}')='{"status":"applied"}';reset role;
  assert (select revision=2147483647 and state='withdrawn' from private.knowledge_entries where id=eid);
end $$;
\echo Self/direct Auth erasure, resolver detachment, actual grants, block directions, restoration and int32 disposal passed


begin;
do $$ declare v text; x jsonb; original_chapter uuid; east uuid; e uuid; with_title uuid; later uuid; cursor_value text; begin
  select chapter_id into original_chapter from public.members where id=ks_fixture.id('owner');
  select id into east from public.chapters where id<>original_chapter order by id limit 1;
  assert east is not null;
  for v in select jsonb_array_elements_text(data#>'{eligibility,approved}') from ks_fixture.cases loop
    update public.members set status=v::public.member_status where id=ks_fixture.id('other');
    perform ks_fixture.login('other');set local role authenticated;
    assert public.knowledge_shelf_page('{"scope":"shelf","query":"","kind":"all"}')->>'status'='ready',v;
    x:=public.knowledge_shelf_document(ks_fixture.id('policy'),ks_fixture.id('P2'));
    assert x#>>'{value,canSign}'=(v<>'legacy')::text;
    reset role;
  end loop;
  update public.members set status='full',chapter_id=east where id=ks_fixture.id('other');
  insert into public.positions(member_id,chapter_id,role,started_on) values(ks_fixture.id('other'),east,'secretary',private.club_date()-1);
  perform ks_fixture.login('other'); set local role authenticated;
  x:=public.knowledge_shelf_document(ks_fixture.id('policy'),ks_fixture.id('P2'));
  assert x#>>'{value,canSign}'='false' and x#>'{value,publisher}'='null'::jsonb and x#>>'{value,selected,body}'='bodyonlycobalt';
  assert public.knowledge_shelf_file(ks_fixture.id('file'))#>>'{value,folder}'='Club info';reset role;
  insert into public.positions(member_id,role,started_on) values(ks_fixture.id('reader'),'nec_secretary',private.club_date()-1);
  update public.documents set chapter_id=null where id=ks_fixture.id('procedure');
  perform ks_fixture.login('reader');set local role authenticated;
  assert public.knowledge_shelf_document(ks_fixture.id('procedure'),ks_fixture.id('R1'))#>>'{value,publisher,canPublish}'='true';
  assert public.knowledge_shelf_file(ks_fixture.id('file'))#>>'{value,folder}'='Club info';reset role;
  e:=ks_fixture.create_entry('Identical title');
  insert into private.knowledge_entries(author_id,kind,title,note,shared_at)
    select author_id,kind,title,note,shared_at from private.knowledge_entries where id=e returning id into with_title;
  insert into private.knowledge_entries(author_id,kind,title,note,shared_at)
    select ks_fixture.id('reader'),kind,title,note,shared_at+interval '1 microsecond' from private.knowledge_entries where id=e returning id into later;
  delete from auth.sessions where user_id=ks_fixture.id('owner') and id<>ks_fixture.id('S2');
  perform ks_fixture.login('officer');set local role authenticated;
  assert public.knowledge_shelf_entry(e,1)#>>'{value,title}'='Identical title';
  x:=public.knowledge_shelf_page('{"scope":"shelf","query":"Identical title","kind":"tip","limit":1}');
  assert x#>>'{value,rows,0,entryId}'=later::text;
  perform ks_fixture.login('owner','S2');
  x:=public.knowledge_shelf_page('{"scope":"mine","query":"Identical title","kind":"tip","limit":1}');
  assert x#>>'{value,rows,0,entryId}'=least(e,with_title)::text;cursor_value:=x#>>'{value,nextCursor}';
  x:=public.knowledge_shelf_page(jsonb_build_object('scope','mine','query','Identical title','kind','tip','limit',1,'cursor',cursor_value));
  assert x#>>'{value,rows,0,entryId}'=greatest(e,with_title)::text and x#>>'{value,nextCursor}' is null;
  perform ks_fixture.login('reader');
  assert public.knowledge_shelf_page(jsonb_build_object('scope','mine','query','Identical title','kind','tip','limit',1,'cursor',cursor_value))='{"status":"unavailable"}';
  reset role;
end $$;
rollback;
\echo National and chapter rights, signed-on scope, eligible ranks, author lifetime and microsecond/tied owner pagination passed


do $$ declare c record;begin
  assert not exists(select from pg_constraint where conrelid in ('private.knowledge_entries'::regclass,'private.knowledge_receipts'::regclass,
    'public.content_reports'::regclass,'public.documents'::regclass,'public.document_signoffs'::regclass) and condeferrable);
  assert not exists(select from pg_trigger where tgrelid in ('private.knowledge_entries'::regclass,'private.knowledge_receipts'::regclass,
    'public.content_reports'::regclass,'public.documents'::regclass,'public.document_signoffs'::regclass) and tginitdeferred);
  set local role anon;
  begin perform public.knowledge_shelf_page('{}'); raise exception 'Anon called knowledge RPC'; exception when insufficient_privilege then null;end;
  begin perform public.content_reports_v2(); raise exception 'Anon called queue'; exception when insufficient_privilege then null;end;
  reset role;
end $$;


begin;
do $$ declare draft jsonb; replacement jsonb; cmd jsonb; edit jsonb; withdrawal jsonb; eid uuid; x jsonb; digest bytea;
begin
  select data#>'{current_revision_only,original}',data#>'{current_revision_only,replacement}' into draft,replacement from ks_fixture.cases;
  cmd:=jsonb_build_object('operation','create','requestId',ks_fixture.id('reference-create'),'draft',draft);
  perform ks_fixture.login('owner'); set local role authenticated;
  assert public.knowledge_shelf_command(cmd)='{"status":"applied"}';
  assert public.knowledge_shelf_command(jsonb_set(cmd,'{draft}',draft||jsonb_build_object('title','  Same title  ','note','')))='{"status":"applied"}';
  x:=public.knowledge_shelf_page('{"scope":"mine","query":"example manual","kind":"reference"}');
  assert jsonb_array_length(x#>'{value,rows}')=1 and not (x#>'{value,rows,0}')?'url';
  eid:=(x#>>'{value,rows,0,entryId}')::uuid;
  x:=public.knowledge_shelf_entry(eid,1);
  assert x#>>'{value,url}'=draft->>'url' and x#>>'{value,sourceDate}'=draft->>'sourceDate' and x#>>'{value,authorLabel}'='Owner';
  edit:=jsonb_build_object('operation','correct','requestId',ks_fixture.id('reference-correct'),'entryId',eid,'expectedRevision',1,
    'draft',replacement,'explanation','Link moved.');
  assert public.knowledge_shelf_command(edit)='{"status":"applied"}';
  assert public.knowledge_shelf_entry(eid,1)='{"status":"changed"}';
  x:=public.knowledge_shelf_entry(eid,2);
  assert x#>>'{value,url}'=replacement->>'url' and x#>>'{value,sourceDate}' is null and x#>>'{value,latestExplanation}'='Link moved.';
  assert public.knowledge_shelf_page('{"scope":"shelf","query":"new.example.org","kind":"all"}')#>'{value,rows}'='[]';
  assert public.knowledge_shelf_command(jsonb_set(cmd,'{requestId}',to_jsonb(ks_fixture.id('bad-url')))||
    jsonb_build_object('draft',draft||'{"url":"http://example.org"}'))='{"status":"invalid"}';reset role;
  select kr.digest into strict digest from private.knowledge_receipts kr where kr.request_id=ks_fixture.id('reference-create');
  assert length(digest)=32 and (select count(*)=2 from private.knowledge_receipts r where r.entry_id=eid);
  update public.members set posting_rules_accepted_on=null where id=ks_fixture.id('owner');
  set local role authenticated;
  assert public.knowledge_shelf_command(jsonb_set(cmd,'{requestId}',to_jsonb(ks_fixture.id('no-consent-create'))))->>'status'='refused';
  assert public.knowledge_shelf_command(edit||jsonb_build_object('requestId',ks_fixture.id('no-consent-correct'),'expectedRevision',2))->>'status'='refused';
  withdrawal:=jsonb_build_object('operation','withdraw','entryId',eid,'expectedRevision',2,'requestId',ks_fixture.id('reference-withdraw'));
  assert public.knowledge_shelf_command(withdrawal)='{"status":"applied"}';
  assert public.knowledge_shelf_command(withdrawal)='{"status":"applied"}' and public.knowledge_shelf_command(cmd)='{"status":"unavailable"}';
  assert public.knowledge_shelf_entry(eid,null)='{"status":"unavailable"}'; reset role;
  assert (select num_nonnulls(title,note,source_label,source_url,source_date,corrected_at,explanation,shared_at)=0 from private.knowledge_entries where id=eid);
  assert (select count(*)=3 from private.knowledge_receipts r where r.entry_id=eid);
end $$;
rollback;
\echo Actual reference, canonical keyed retry, source-only search, consent and terminal replay passed


-- Only this synthetic member's contribution enters mine. Each shared literal
-- query checks both the result count and the ID of the matching source.
begin;
do $$ declare corpus jsonb; entry uuid; pair jsonb; matches jsonb; c integer:=0; begin
  select data->'ties_and_literal_wildcards' into strict corpus from ks_fixture.cases;
  perform ks_fixture.login('other');set local role authenticated;
  assert public.knowledge_shelf_command(jsonb_build_object('operation','create','requestId',ks_fixture.id('unicode-source'),
    'draft',jsonb_build_object('kind','tip','title','Search fixture','note',corpus->>'text')))='{"status":"applied"}';
  reset role;
  select kr.entry_id into strict entry from private.knowledge_receipts kr where kr.request_id=ks_fixture.id('unicode-source');
  set local role authenticated;
  for pair in select jsonb_array_elements(corpus->'queries') loop
    matches:=public.knowledge_shelf_page(jsonb_build_object('scope','mine','query',pair->>0,'kind','tip'))#>'{value,rows}';
    assert matches is not null and jsonb_array_length(matches)=case when (pair->>1)::boolean then 1 else 0 end
      and (not (pair->>1)::boolean or matches#>>'{0,entryId}'=entry::text),'Shared literal page result differs at case '||(c+1);
    c:=c+1;
  end loop;
  assert c=jsonb_array_length(corpus->'queries');
end $$;
rollback;
\echo Every shared literal search query matched its expected RPC result and exact source


-- Conversion tests run at the identity parser boundary. Use valid source
-- configuration from the stub so failures are attributable to the JSON cast.
begin;
do $$ declare bad text; c record; ordinary jsonb; eid uuid; rid uuid;
begin
  perform ks_fixture.login('officer');
  select a.entry_id,r.id into strict eid,rid from ks_fixture.attempts a join public.content_reports r on r.knowledge_target=a.entry_id
    where a.k='Unrelated contribution' and r.resolved_at is null;
  set local role authenticated;ordinary:=public.content_reports();reset role;
  assert jsonb_array_length(ordinary)=2,'The ordinary officer fixture must have two permitted cards';
  foreach bad in array array['{"fixture":"\u0000"}','{"fixture":1e200000}'] loop
    perform set_config('request.jwt.claims',bad,true);
    select * into c from private.ks_claims();
    assert c.actor is null and c.session_id is null,'Malformed claims produced an identity';
    set local role authenticated;
    perform ks_fixture.denied(eid,rid);
    assert public.content_reports_v2()=jsonb_build_object('ordinary',ordinary,'knowledge','{"status":"unavailable","rows":[]}'::jsonb);
    reset role;
  end loop;
end $$;
rollback;
\echo Claim conversion refusals preserve both permitted ordinary cards across the complete G06 API

-- Retained open and previously disposed fixture IDs both follow the ordinary
-- resolver's absent-target behavior. The baseline UUID is positively absent.
begin;
do $$ declare rid uuid; closed uuid:=ks_fixture.id('previous-report'); absent uuid:=ks_fixture.id('absent-generic-control');
  role_state text;remove boolean; expected text[]; before_rows jsonb;
begin
  select r.id into strict rid from public.content_reports r join ks_fixture.attempts a on a.entry_id=r.knowledge_target
    where a.k='Unrelated contribution' and r.resolved_at is null;
  assert not exists(select from public.content_reports where id=absent);
  assert exists(select from public.content_reports where id=closed and resolved_at is not null);
  select jsonb_agg(to_jsonb(r) order by id) into before_rows from public.content_reports r;
  foreach role_state in array array['active officer','retired session','nonofficer','lost seat','suspended','signed out'] loop
    perform ks_fixture.login('officer');
    case role_state
      when 'retired session' then delete from auth.sessions where id=ks_fixture.id('session-officer');
      when 'nonofficer' then perform ks_fixture.login('owner');
      when 'lost seat' then update public.positions set ended_on=private.club_date(),ended_reason='stepped_down' where member_id=ks_fixture.id('officer');
      when 'suspended' then update public.members set approval='suspended' where id=ks_fixture.id('officer');
      when 'signed out' then perform set_config('request.jwt.claim.sub','',true);perform set_config('request.jwt.claims','',true);
      else null;
    end case;
    set local role authenticated;
    assert public.knowledge_shelf_review_report(rid)->>'status'=case when role_state='active officer' then 'ready' else 'unavailable' end;
    assert public.knowledge_shelf_review_report(closed)='{"status":"unavailable"}';
    foreach remove in array array[false,true] loop
      expected:=ks_fixture.generic_refusal(absent,remove);
      assert ks_fixture.generic_refusal(rid,remove)=expected and ks_fixture.generic_refusal(closed,remove)=expected,
        'Protected references must have the canonical missing outcome for this caller';
    end loop;
    reset role;
    if role_state='retired session' then insert into auth.sessions values(ks_fixture.id('session-officer'),ks_fixture.id('officer')); end if;
    if role_state='lost seat' then update public.positions set ended_on=null,ended_reason=null where member_id=ks_fixture.id('officer'); end if;
    if role_state='suspended' then update public.members set approval='approved' where id=ks_fixture.id('officer'); end if;
  end loop;
  assert before_rows=(select jsonb_agg(to_jsonb(r) order by id) from public.content_reports r);
end $$;
rollback;
\echo Generic remove and dismiss preserve the absent-target outcome in six caller contexts and every report row

-- Separately exercise an ordinary identity reader that takes its UUID from the
-- JSON claims setting. The application stub normally reads a separate subject.
begin;
create or replace function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
do $$ declare bad text; begin
  perform ks_fixture.login('officer');set local role authenticated;
  assert jsonb_array_length(public.content_reports_v2()->'ordinary')=2;
  foreach bad in array array['{"fixture":"\u0000"}','{"fixture":1e200000}'] loop
    perform set_config('request.jwt.claims',bad,true);
    assert public.content_reports_v2()='{"ordinary":[],"knowledge":{"status":"unavailable","rows":[]}}';
  end loop;
end $$;
rollback;

-- A downstream ordinary-content conversion failure with a valid identity must
-- propagate. Translating a whole list/command's data errors would hide it.
begin;
create or replace function public.content_reports() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin raise exception using errcode='22003',message='Synthetic ordinary row conversion';end $$;
do $$ begin
  perform ks_fixture.login('officer');set local role authenticated;
  begin perform public.content_reports_v2();raise exception 'Ordinary source failure was swallowed';
  exception when numeric_value_out_of_range then assert sqlerrm='Synthetic ordinary row conversion';end;
end $$;
rollback;
\echo Legacy identity conversion is bounded and an unrelated ordinary source error propagates
