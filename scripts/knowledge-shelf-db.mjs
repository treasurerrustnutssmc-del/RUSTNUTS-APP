// G06 contracts run on a new local cluster or the canonical runner's own Unix socket.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import legacy from '../src/data/knowledgeShelf/legacy628da104.testkit.cjs';
import { runConcurrency } from './test-knowledge-shelf-concurrency.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const { values } = parseArgs({ options: { phase: { type: 'string', default: 'sql' }, 'cluster-dir': { type: 'string' } } });
assert.ok(['sql','provider','mounted'].includes(values.phase), 'Unknown knowledge shelf test phase');
const bin = process.env.PGBIN || (process.platform === 'win32'
  ? join(homedir(), '.codex', 'tmp', 'rustnuts-pg-checks', 'pgsql', 'bin')
  : spawnSync('pg_config', ['--bindir'], { encoding: 'utf8' }).stdout?.trim());
assert.ok(bin && existsSync(join(bin, process.platform === 'win32' ? 'initdb.exe' : 'initdb')), 'Set PGBIN to the local PostgreSQL bin directory');
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('PG')));
Object.assign(env, { PGCLIENTENCODING: 'UTF8', PGUSER: 'postgres', PGOPTIONS: '-c plpgsql.check_asserts=on -c timezone=UTC -c client_min_messages=error', PGCONNECT_TIMEOUT: '5' });
function run(tool, args, input) {
  const r = spawnSync(join(bin, tool), args, { env, input, cwd: root, encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 ** 2, windowsHide: true });
  if (r.error || r.status !== 0) throw Error(tool + ' failed: ' + (r.error?.message || r.stderr || r.stdout));
  return r.stdout.trim();
}
function sql(database, statement, args = []) {
  return run('psql', ['-qXAtw', '-v', 'ON_ERROR_STOP=1', '-d', database, ...args, '-f', '-'], statement);
}
const sha = value => createHash('sha256').update(value).digest('hex');
const slot = '20271101410000_knowledge_shelf.sql';
const files = readdirSync(join(root, 'supabase', 'migrations')).filter(f => f.endsWith('.sql')).sort();
const before = files.filter(f => f < slot);
assert.equal(before.length, 166);
assert.equal(before.at(-1), '20271101400000_club_asset_work_index.sql');
assert.ok(files.includes(slot));
function manifest(names) {
  return sha(names.map(f => sha(readFileSync(join(root, 'supabase', 'migrations', f))) + '  ' + f + '\n').join(''));
}
assert.equal(manifest(before), '8d6cf2148dced50f84138cc2219d95d547fc7e5ffce20019b6bc170a82cfa8ee');
const include = p => "\\i '" + join(root, p).replaceAll('\\','/').replaceAll("'","''") + "'\n";
const migrations = names => names.map(f => include('supabase/migrations/' + f)).join('');
const fixture = name => include('supabase/tests/' + name + '.sql');
const cases = JSON.parse(readFileSync(join(root, 'supabase/tests/knowledge_shelf_cases.json'), 'utf8'));
const literal = text => "'" + String(text).replaceAll("'", "''") + "'";
const json = value => literal(JSON.stringify(value)) + '::jsonb';

function rpcBridge(db, who, session = null, before = ()=>'') {
  function asActor(statement, operation) {
    return sql(db, 'begin; '+(operation?before(operation):'')+'select ks_fixture.login(' + literal(who) + ',' + (session ? literal(session) : 'null') +
      '); set local role authenticated; ' + statement+' commit;');
  }
  return {
    read(name) {
      assert.ok(['content_reports','my_open_reports','content_reports_v2'].includes(name));
      return JSON.parse(asActor('select public.' + name + '();'));
    },
    resolveContentReport(id, remove) {
      assert.match(id, /^[0-9a-f-]{36}$/);
      asActor('select public.resolve_content_report(' + literal(id) + ',' + Boolean(remove) + ');');
    },
    knowledgeCommand(request) {
      return JSON.parse(asActor('select public.knowledge_shelf_command(' + json(request) + ');',request.operation));
    },
    document(id,version) {
      return JSON.parse(asActor('select public.knowledge_shelf_document(' + literal(id) + ',' + literal(version) + ');','document'));
    },
    file(id) {
      return JSON.parse(asActor('select public.knowledge_shelf_file(' + literal(id) + ');'));
    },
    entry(id,revision) {
      assert.ok(revision===null||Number.isInteger(revision));
      return JSON.parse(asActor('select public.knowledge_shelf_entry(' + literal(id) + ',' + (revision??'null') + ');'));
    },
    review(id) {
      return JSON.parse(asActor('select public.knowledge_shelf_review_report(' + literal(id) + ');'));
    },
    page(request) {
      return JSON.parse(asActor('select public.knowledge_shelf_page(' + json(request) + ');'));
    },
  };
}

// Each transition has its own positive control and restores the original fixture before the next probe.
function reporterAuthorityCases(db) {
  const read = () => rpcBridge(db,'reader').read('my_open_reports').sort((a,b) =>
    a.kind.localeCompare(b.kind) || a.target_id.localeCompare(b.target_id));
  const positive = read();
  assert.deepEqual(positive.map(r => r.kind), ['message','profile','profile']);
  assert.equal(sql(db,"delete from auth.sessions where id=ks_fixture.id('session-reader') returning user_id=ks_fixture.id('reader');"),'t');
  let retired, ineligible;
  try { retired = read(); }
  finally { sql(db,"insert into auth.sessions(id,user_id) values(ks_fixture.id('session-reader'),ks_fixture.id('reader'));"); }
  assert.deepEqual(read(),positive);
  assert.equal(sql(db,"update public.members set approval='suspended' where id=ks_fixture.id('reader') and approval='approved' returning true;"),'t');
  try { ineligible = read(); }
  finally { sql(db,"update public.members set approval='approved' where id=ks_fixture.id('reader');"); }
  assert.deepEqual(read(),positive);
  for(const refs of [positive,retired,ineligible]) for(const row of refs) {
    assert.deepEqual(Object.keys(row).sort(),['kind','target_id']);
    assert.ok(row.kind==='message' || row.kind==='profile');
  }
  return {positive,retired,ineligible};
}

function legacyClient(db,predecessor) {
  const officer = rpcBridge(db,'officer'), member = rpcBridge(db,'reader');
  const members = JSON.parse(sql(db, "select jsonb_agg(jsonb_build_object('id',id,'roadName',road_name,'fullName',full_name)) from public.members where road_name is not null;"));
  const ordinary = officer.read('content_reports'), mine = member.read('my_open_reports'), mixed = officer.read('content_reports_v2');
  const reporterStates = reporterAuthorityCases(db);
  assert.equal(sql(db,"select exists(select from public.content_reports where kind='knowledge_entry' and reporter_id=ks_fixture.id('reader') and resolved_at is null);"),'t');
  if (predecessor) assert.deepEqual(reporterStates,predecessor.reporterStates);
  assert.deepEqual(mixed.ordinary,ordinary);
  assert.deepEqual(mine.map(r => r.kind).sort(), ['message','profile','profile']);
  assert.equal(mine.find(r => r.kind === 'message').target_id,sql(db,"select ks_fixture.id('ordinary-message');"));
  if(predecessor) {
    assert.deepEqual(ordinary,predecessor.ordinary);
    assert.deepEqual(mine,predecessor.mine);
  }
  assert.ok(mixed.knowledge.rows.length);
  for (const row of mixed.knowledge.rows) assert.deepEqual(Object.keys(row).sort(), ['concern','createdAt','id','kind','reportedRevision']);
  const {cards,failures} = legacy.renderLegacy(ordinary,{members},officer);
  function walk(node) {
    if (Array.isArray(node)) return node.flatMap(walk);
    if (!node || typeof node !== 'object') return [node];
    return [node,...walk(node.props.children)];
  }
  assert.equal(cards.length,2);
  for (const [i, who] of ['other','owner'].entries()) {
    const nodes = walk(cards[i]), texts = nodes.filter(n => typeof n === 'string').join('');
    assert.equal(cards[i].key, sql(db,"select ks_fixture.id('report-" + who + "');"));
    const name = who==='other' ? 'Other' : 'Owner';
    for (const part of ['Profile','01/12/2026',name+'’s profile','Snapshot '+who,'Reported by Reader', 'Reason '+who]) assert.ok(texts.includes(part),part);
    assert.ok(!texts.includes('Former member'));
  }
  return (async () => {
    await walk(cards[0]).find(n => n?.props?.label==='Leave it up').props.onPress();
    assert.deepEqual(failures,[]);
    assert.equal(officer.read('content_reports').length,1);
    sql(db,"update public.content_reports set resolved_at=null,resolved_by=null,outcome=null where id=ks_fixture.id('report-other');");
    assert.deepEqual(officer.read('content_reports_v2'),mixed);
    sql(db,"delete from auth.sessions where id=ks_fixture.id('session-officer');");
    assert.deepEqual(officer.read('content_reports_v2'),{ordinary,knowledge:{status:'unavailable',rows:[]}});
    sql(db,"insert into auth.sessions values(ks_fixture.id('session-officer'),ks_fixture.id('officer'));");
    const retired = rpcBridge(db,'officer','missing-session');
    assert.deepEqual(retired.read('content_reports'),ordinary);
    sql(db,"update public.positions set ended_on=private.club_date(),ended_reason='stepped_down' where member_id=ks_fixture.id('officer');");
    assert.deepEqual(officer.read('content_reports'),[]);
    assert.deepEqual(officer.read('content_reports_v2'),{ordinary:[],knowledge:{status:'unavailable',rows:[]}});
    sql(db,"update public.positions set ended_on=null,ended_reason=null where member_id=ks_fixture.id('officer');");
    assert.deepEqual(officer.read('content_reports_v2'),mixed);
    assert.deepEqual(member.read('content_reports_v2'),{ordinary:[],knowledge:{status:'unavailable',rows:[]}});
    console.log(db + ': frozen 628da104 decoder and both ordinary cards, current and missing session, positive authenticated moderation and identical restored queue');
    return {ordinary,mine,mixed,members,officer,member,predecessor,reporterStates};
  })();
}

// All mounted writes and fixture transitions use an independent copy of the restored history.
async function mountedHistory(database, baseBridge, clock=false) {
  const db=database+'_mounted';
  assert.ok(/^knowledge_shelf_(fresh|upgrade|clock)_mounted$/.test(db));
  sql('postgres','create database '+db+' template '+database+';');
  try {
    const id=k=>sql(db,'select ks_fixture.id('+literal(k)+');');
    const docIds={policy:id('policy'),procedure:id('procedure'),p1:id('P1'),p2:id('P2'),p3:id('commencing'),r1:id('R1')};
    const cut=day=>day==='D0'?'9000000000000000000':'1';
    let armed=null, withdrawal=null;
    function before(op) {
      if (!armed || armed.op!==op) return '';
      if(--armed.left===0)armed=null;
      return "do $mounted$ begin perform setval('ks_fixture.cutoff',9000000000000000000); "+
        "perform set_config('ks_fixture.mounted_rollover','armed',true); end $mounted$; ";
    }
    if(clock) {
      sql(db,`insert into public.document_versions(id,document_id,number,label,body,approving_body,approved_on,commences_on)
        values(ks_fixture.id('commencing'),ks_fixture.id('policy'),3,'P3','Next version','chapter_board','2026-12-03','2026-12-05');
        alter function private.ks_day() rename to ks_prior_mounted_day;
        create function private.ks_day() returns boolean language plpgsql volatile set search_path='' as $mounted$
        begin
          if current_setting('ks_fixture.mounted_rollover',true)='armed' then
            if current_setting('ks_fixture.mounted_seen',true)='yes' then
              perform setval('ks_fixture.cutoff',(extract(epoch from clock_timestamp())*1000000)::bigint);
            else perform set_config('ks_fixture.mounted_seen','yes',true); end if;
          end if;
          return private.ks_prior_mounted_day();
        end $mounted$;
        revoke all on function private.ks_day() from public,anon,authenticated;`);
    }
    const owner=rpcBridge(db,'owner',null,before),officer=rpcBridge(db,'officer',null,before),member=rpcBridge(db,'reader',null,before);
    const members=JSON.parse(sql(db,`select jsonb_agg(jsonb_build_object('id',m.id,'roadName',m.road_name,'fullName',m.full_name,
      'fixtureRole',k,'sessionId',ks_fixture.id('session-'||k))) from unnest(array['owner','reader','officer','reporter','other']) k
      join public.members m on m.id=ks_fixture.id(k);`));
    const temporary=async(change,restore,work)=>{sql(db,change);try{return await work();}finally{sql(db,restore);}};
    const methods={
      prepareWithdrawal(){
        assert.equal(withdrawal,null);
        const requestId=id('mounted-new-target');
        assert.equal(owner.knowledgeCommand({operation:'create',requestId,draft:{kind:'tip',title:'Two report fixture',note:'Current synthetic tip'}}).status,'applied');
        const entryId=sql(db,'select entry_id from private.knowledge_receipts where request_id='+literal(requestId)+';');
        const unrelatedReportId=officer.read('content_reports_v2').knowledge.rows[0].id;
        for(const reporter of [officer,member])assert.equal(reporter.knowledgeCommand({operation:'report',entryId,expectedRevision:1,concern:'Posting rules concern'}).status,'applied');
        const reportIds=JSON.parse(sql(db,'select jsonb_agg(id order by id) from public.content_reports where knowledge_target='+literal(entryId)+' and resolved_at is null;'));
        assert.equal(reportIds.length,2);return withdrawal={entryId,revision:1,reportIds,unrelatedReportId};
      },
      withSuspendedMember(who,work){
        assert.ok(['owner','reader'].includes(who)); const k=literal(id(who));
        return temporary("update public.members set approval='suspended' where id="+k,"update public.members set approval='approved' where id="+k,work);
      },
      withOfficerSeatEnded(work){
        const where=" where member_id=ks_fixture.id('officer')";
        return temporary("update public.positions set ended_on=private.club_date(),ended_reason='stepped_down'"+where,
          "update public.positions set ended_on=null,ended_reason=null"+where,work);
      },
      withOwnerOfficerBlock(work){
        const condition="blocker_id=ks_fixture.id('owner') and blocked_id=ks_fixture.id('officer')";
        if(sql(db,'select exists(select from public.member_blocks where '+condition+');')==='t')return work();
        return temporary("insert into public.member_blocks(blocker_id,blocked_id) values(ks_fixture.id('owner'),ks_fixture.id('officer'))",
          'delete from public.member_blocks where '+condition,work);
      },
      documentIds:docIds,
      setDay(day){assert.ok(clock && ['D0','D1'].includes(day));sql(db,"select setval('ks_fixture.cutoff',"+cut(day)+');');},
      armRollover(op,count=1){assert.ok(clock && ['document','sign','review'].includes(op) && [1,2].includes(count));armed={op,left:count};},
      documentEvidence(){return JSON.parse(sql(db,`select jsonb_build_object(
        'readerP2Signs',(select count(*) from public.document_signoffs where version_id=ks_fixture.id('P2') and member_id=ks_fixture.id('reader')),
        'readerP3Signs',(select count(*) from public.document_signoffs where version_id=ks_fixture.id('commencing') and member_id=ks_fixture.id('reader')),
        'reviewedOn',(select reviewed_on from public.documents where id=ks_fixture.id('policy')));`));},
    };
    const harness=(await import('../src/screens/knowledgeShelfMounted.testkit.cjs')).default;
    const bridge={...baseBridge,owner,member,officer,members,mounted:methods};
    if(clock) await harness.runKnowledgeShelfMountedClock(bridge);
    else {
      await harness.runKnowledgeShelfMounted(bridge);
      assert.ok(withdrawal);
      const k=literal(withdrawal.entryId);
      assert.equal(sql(db,"select state from private.knowledge_entries where id="+k+';'),'withdrawn');
      assert.equal(sql(db,"select count(*) from public.content_reports where knowledge_target="+k+" and resolved_at is not null and outcome='removed';"),'2');
      assert.equal(sql(db,'select count(*) from private.knowledge_receipts where entry_id='+k+';'),'2');
      assert.ok(officer.read('content_reports_v2').knowledge.rows.some(r=>r.id===withdrawal.unrelatedReportId));
    }
  } finally {sql('postgres','drop database '+db+';');}
}

function checkPredecessor(db) {
  const names = ['can_act_on_content_report','club_date','content_report_target','content_report_target_before_lost_property',
    'content_reports','delete_my_account','mark_document_reviewed','my_open_reports','report_content',
    'report_content_before_lost_property','resolve_content_report','resolve_content_report_before_lost_property','sign_document'];
  const functions = JSON.parse(sql(db, `select jsonb_agg(jsonb_build_array(n.nspname,p.proname,
    pg_get_function_identity_arguments(p.oid), pg_get_functiondef(p.oid),p.proacl::text,p.proconfig,p.provolatile,
    p.prosecdef,pg_get_userbyid(p.proowner)) order by n.nspname,p.proname)
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','private') and p.proname in (${names.map(n => "'" + n + "'").join(',')});`));
  for (const row of functions) row[3] = row[3].replaceAll('\r\n','\n');
  assert.equal(sha(JSON.stringify(functions)), 'd2bbee7cac7131444081d2d2fb69407c7f4b18891ada86015b044cf1e29c121d', 'Predecessor function definitions or privileges differ');
  const constraints = JSON.parse(sql(db, `select jsonb_agg(jsonb_build_array(conname,pg_get_constraintdef(oid)) order by conname)
    from pg_constraint where conrelid='public.content_reports'::regclass;`));
  assert.equal(sha(JSON.stringify(constraints)), '76a271160588384407dace0dad910c845efe449c38f3f07746ca0745b27aa61f', 'Ordinary report constraints differ');
  const hooks = JSON.parse(sql(db, `select jsonb_agg(jsonb_build_array(n.nspname||'.'||c.relname,t.tgenabled,t.tgisinternal,
    t.tgdeferrable,t.tginitdeferred,pg_get_triggerdef(t.oid)))
    from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
    where t.tgrelid in ('auth.users'::regclass,'public.members'::regclass)
    and not exists(select from pg_constraint f where f.oid=t.tgconstraint and f.conrelid=to_regclass('auth.sessions'));`));
  for (const row of hooks) row[5] = row[5].replace(/RI_ConstraintTrigger_([ac])_[0-9]+/g, 'RI_$1');
  assert.equal(sha(JSON.stringify(hooks.sort())), '0bd1233d1e908372db2a468cb8b0705ad7e775c5ef7290b0100229bc71aa8cf3', 'Identity triggers or timing differ');
  console.log(db + ': matched 13 function definitions/ACLs, 7 report constraints and ' + hooks.length + ' identity triggers');
}

function originalAccess(db) {
  return sql(db,`select jsonb_build_object('bucket',(select to_jsonb(b) from storage.buckets b where b.id='board-files'),
    'relations',(select jsonb_object_agg(c.oid::regclass::text,jsonb_build_array(c.relacl,c.relrowsecurity))
      from pg_class c where c.oid in ('public.documents'::regclass,'public.document_versions'::regclass,'public.document_signoffs'::regclass,
        'public.board_files'::regclass,'storage.objects'::regclass,'public.content_reports'::regclass)),
    'policies',(select jsonb_agg(to_jsonb(p) order by p.policyname) from pg_policies p where p.tablename='board_files' or p.policyname like 'board_files_%'),
    'functions',(select jsonb_object_agg(p.oid::regprocedure::text,jsonb_build_array(p.proacl,p.prosecdef,p.proconfig)) from pg_proc p where
      p.proname in ('my_open_reports','content_reports','report_content','resolve_content_report','club_documents','document_body','sign_document',
      'mark_document_reviewed','is_board_folder','board_folder_writer','is_any_board','club_asset_operator_on','delete_my_account')));`);
}

async function unusedPort() {
  const socket = createServer();
  await new Promise((yes, no) => socket.once('error', no).listen(0, '127.0.0.1', yes));
  const port = socket.address().port;
  await new Promise((yes, no) => socket.close(e => e ? no(e) : yes()));
  return String(port);
}
let work, data, started = false;
const canonical = values['cluster-dir'];
const marker = canonical ? process.env.G06_TEST_CLUSTER_MARKER : 'g06-fixture-' + randomBytes(16).toString('hex');

function startOwnedServer(marked) {
  const socket = process.platform === 'win32' ? '' : " -k '" + work.replaceAll("'","''") + "'";
  const options = '-h 127.0.0.1 -p ' + env.PGPORT + socket +
    (marked ? ' -c cluster_name=' + marker : ' -c default_transaction_read_only=on');
  // On Windows the postmaster inherits pg_ctl pipe handles. Send this launch to a file.
  const ctl = join(work, 'launch.log');
  const fd = openSync(ctl, 'w');
  let launch;
  try {
    launch = spawnSync(join(bin, 'pg_ctl'), ['-D',data,'-l',join(work,'server.log'),'-o',options,'-w','start'],
      {env,stdio:['ignore',fd,fd],timeout:60000,windowsHide:true});
  } finally { closeSync(fd); }
  assert.equal(launch.status,0,launch.error?.message || readFileSync(ctl,'utf8'));
  started = true;
}

function createPrefix() {
  assert.equal(realpathSync(sql('postgres','show data_directory;')),realpathSync(data),'Wrong server data directory');
  assert.ok(typeof marker === 'string' && /^g06-fixture-[0-9a-f]{32}$/.test(marker),'Missing or mismatched disposable cluster marker');
  // Verify the server-set marker on the same connection that issues the first
  // mutation. ON_ERROR_STOP prevents CREATE DATABASE after a failed comparison.
  sql('postgres',`do $$ begin
    if not exists(select from pg_catalog.pg_settings where name='cluster_name' and source='command line' and setting=${literal(marker)}) then
      raise exception 'Missing or mismatched disposable cluster marker';
    end if;
  end $$;
  create database knowledge_shelf_prefix;`);
}

function proveUnmarkedRefusal() {
  const databases = () => sql('postgres',"select datname from pg_database order by datname;");
  const before = databases();
  const options = env.PGOPTIONS;
  let refusal;
  try {
    // Even a regressed marker check must leave the negative control untouched.
    env.PGOPTIONS += ' -c default_transaction_read_only=on';
    try { createPrefix(); } catch (error) { refusal = error; }
  } finally { env.PGOPTIONS = options; }
  assert.equal(databases(),before,'Unmarked control changed its database catalogue');
  assert.ok(!before.includes('knowledge_shelf_'));
  assert.match(refusal?.message || '',/Missing or mismatched disposable cluster marker/);
  if (process.platform !== 'win32') {
    // Exercise the real canonical argument path on this brand-new read-only
    // instance. Native Windows PostgreSQL has no equivalent Unix socket.
    const child = spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--cluster-dir',work,'--phase','sql'],{
      cwd:root,encoding:'utf8',timeout:15000,env:{...env,PGBIN:bin,PGHOST:work,G06_TEST_CLUSTER_MARKER:marker},
    });
    if(child.error) throw child.error;
    assert.notEqual(child.status,0);
    assert.match(child.stderr,/Missing or mismatched disposable cluster marker/);
    assert.equal(databases(),before,'Rejected canonical argument changed its unmarked database catalogue');
  }
  console.log('Unmarked local cluster refused before CREATE DATABASE; complete database catalogue unchanged');
}
try {
  if (canonical) {
    work = realpathSync(canonical);
    assert.ok(process.platform !== 'win32' && process.env.PGHOST === work && /^\d+$/.test(process.env.PGPORT || ''), 'Canonical G06 suite needs its isolated Unix socket');
    env.PGHOST = work;
    env.PGPORT = process.env.PGPORT;
    data = realpathSync(join(work, 'data'));
  } else {
    work = realpathSync(mkdtempSync(join(root, '.g06-pg-')));
    data = join(work, 'data');
    env.PGHOST = '127.0.0.1';
    env.PGPORT = await unusedPort();
    env.PGPASSWORD = randomBytes(32).toString('hex');
    const pw = join(work, 'pw');
    writeFileSync(pw, env.PGPASSWORD + '\n', { mode: 0o600 });
    run('initdb', ['-D',data, '-U','postgres','--pwfile',pw,'--auth-host=scram-sha-256','--auth-local=trust','--encoding=UTF8','--no-locale']);
    startOwnedServer(false);
    proveUnmarkedRefusal();
    run('pg_ctl',['-D',data,'-m','fast','-w','stop']);
    started = false;
    startOwnedServer(true);
  }
  createPrefix();
  sql('knowledge_shelf_prefix', fixture('supabase_stub') + migrations(before) + fixture('test_defaults'));
  const regressions = 'knowledge_shelf_regressions';
  sql('postgres', 'create database ' + regressions + ' template knowledge_shelf_prefix;');
  sql(regressions, migrations(files.filter(f => f >= slot)));
  const performance = readFileSync(join(root,'supabase/tests/performance_test.sql'),'utf8');
  sql(regressions, process.platform === 'win32' ? performance.replaceAll('\\o /dev/null','\\o NUL') : performance);
  const acting = readFileSync(join(root,'supabase/tests/acting_test.sql'),'utf8');
  function actingBlock(start, end) {
    const from = acting.indexOf(start), to = acting.indexOf(end,from);
    assert.ok(from !== -1 && to > from, 'Canonical acting catalogue block moved');
    return acting.slice(from,to+end.length);
  }
  const registered = actingBlock('create temp table positions_readers','end $$;');
  const pending = acting.indexOf("where why ~* 'pending'");
  assert.ok(pending > 0);
  const check = acting.slice(acting.lastIndexOf('do $$',pending),acting.indexOf('end $$;',pending)+7);
  sql(regressions, registered+'\n'+check);
  console.log(regressions + ': complete performance suite and both acting catalogue assertions passed');
  sql(regressions,fixture('lost_property_test'));
  console.log(regressions + ': established lost-property and profile moderation delegates passed');
  let freshReporterStates;
  for (const history of ['fresh','upgrade']) {
    const db = 'knowledge_shelf_' + history;
    sql('postgres', 'create database ' + db + ' template knowledge_shelf_prefix;');
    checkPredecessor(db);
    const unicode = JSON.parse(sql(db,`select jsonb_build_object('provider',c.collprovider,'deterministic',c.collisdeterministic,
      'version',pg_collation_actual_version(c.oid),'databaseCollation',d.datcollate,'databaseCType',d.datctype,
      'serverVersion',current_setting('server_version'),'encoding',pg_encoding_to_char(d.encoding))
      from pg_collation c cross join pg_database d where c.oid='pg_catalog."und-x-icu"'::regcollation and d.datname=current_database();`));
    assert.ok(unicode.provider === 'i' && unicode.deterministic && unicode.encoding === 'UTF8');
    if (!canonical) assert.ok(unicode.databaseCType === 'C' && unicode.databaseCollation === 'C');
    console.log(db + ': exact Unicode search uses ICU root ' + JSON.stringify(unicode));
    const oldAccess = originalAccess(db);
    const seed = fixture('knowledge_shelf_upgrade');
    const change = migrations(files.filter(f => f >= slot));
    let predecessor = null;
    if(history === 'upgrade') {
      sql(db,seed);
      predecessor = {ordinary:rpcBridge(db,'officer').read('content_reports'),mine:rpcBridge(db,'reader').read('my_open_reports'),reporterStates:reporterAuthorityCases(db)};
      sql(db,change);
    } else sql(db,change+seed);
    sql(db,fixture('test_defaults'));
    assert.equal(originalAccess(db),oldAccess,'Source grants, board bucket/policies or ordinary routine rights changed');
    console.log(history + ': ' + files.length + ' migrations; SHA256 ' + manifest(files));
    console.log(sql(db, 'create table ks_fixture.cases(data jsonb not null); insert into ks_fixture.cases values(' + json(cases) +
      '); grant select on ks_fixture.cases to authenticated;\n' + fixture('knowledge_shelf_test')));
    const bridge = await legacyClient(db,predecessor);
    if (history === 'fresh') freshReporterStates = bridge.reporterStates;
    else {
      assert.deepEqual(freshReporterStates,predecessor.reporterStates);
      const {positive,retired,ineligible} = predecessor.reporterStates;
      console.log('Legacy reporter references matched the predecessor on fresh and populated histories: ' +
        positive.length+' current, '+retired.length+' after session retirement, '+ineligible.length+' after suspension; both restorations passed.');
    }
    if(values.phase === 'provider' || values.phase === 'mounted') {
      const provider = await import('../src/data/knowledgeShelf/provider.testkit.cjs');
      await provider.default.runKnowledgeShelfProvider(bridge);
      console.log(db + ': mounted LiveClub and LiveSocial decoded SQL through SDK POST, ' +
        bridge.ordinary.length+' ordinary reports and '+bridge.mixed.knowledge.rows.length+' knowledge summaries; document, file and review checks passed.');
    }
    if(values.phase === 'mounted') {
      await mountedHistory(db,bridge);
    }
    await runConcurrency({bin,env,db,sql});
  }
  const clock = 'knowledge_shelf_clock';
  sql('postgres', 'create database ' + clock + ' template knowledge_shelf_prefix;');
  sql(clock, migrations(files.filter(f => f >= slot)) + fixture('knowledge_shelf_upgrade') + fixture('knowledge_shelf_clock') +
    'create table ks_fixture.cases(data jsonb not null); insert into ks_fixture.cases values(' + json(cases) +
    '); grant select on ks_fixture.cases to authenticated;\n' + fixture('knowledge_shelf_test'));
  if(values.phase==='mounted')await mountedHistory(clock,{},true);
  await runConcurrency({bin,env,db:clock,sql,clock:true});
  sql('postgres', 'drop database knowledge_shelf_clock;');
} finally {
  if (!canonical && work) {
    if (started) run('pg_ctl', ['-D',data,'-m','immediate','-w','stop']);
    const target = realpathSync(work);
    assert.equal(dirname(target), realpathSync(root));
    assert.ok(basename(target).startsWith('.g06-pg-'));
    rmSync(target, { recursive: true, force: true });
  }
}
