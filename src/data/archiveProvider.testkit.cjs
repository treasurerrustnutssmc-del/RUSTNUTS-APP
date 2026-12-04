// Actual React provider trees on a synthetic DOM. Only session, SDK reads, storage and platform I/O are replaced.
const {
  Buffer
} = require('node:buffer');
const React = require('react'),
  {
    createRoot
  } = require('react-dom/client'),
  {
    flushSync
  } = require('react-dom');
const {
    randomUUID,
    createHash
  } = require('node:crypto'),
  {
    readFileSync
  } = require('node:fs'),
  {
    join
  } = require('node:path');
const win = {
    HTMLIFrameElement: class {}
  },
  doc = Object.assign(new EventTarget(), {
    nodeType: 9,
    defaultView: win,
    activeElement: null
  });
const container = () => Object.assign(new EventTarget(), {
  ownerDocument: doc,
  nodeType: 1,
  tagName: 'DIV',
  namespaceURI: 'http://www.w3.org/1999/xhtml'
});
Object.assign(doc, {
  documentElement: container()
});
Object.assign(globalThis, {
  window: win,
  location: new URL('https://demo.invalid/')
});
const substitute = (name, exports) => {
  const id = require.resolve(name);
  require.cache[id] = {
    id,
    filename: id,
    loaded: true,
    exports
  };
};
const bytes = new Uint8Array(readFileSync(join(require('node:path').dirname(require.resolve('./archiveProvider.testkit.cjs')), 'fixtures/maintenanceAttachments/receipt-baseline.jpg')));
const now = new Date('2026-12-04T02:00:00Z'),
  id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const {
    buildDemoData
  } = require('./demoData'),
  {
    createLiveSessionIdentity
  } = require('./liveSessionIdentity');
let activeSDK, activeRemote;
const getter = () => activeSDK;
substitute('react-native', {
  Platform: {
    OS: 'web',
    select: v => v.web ?? v.default
  },
  AppState: {
    currentState: 'active',
    addEventListener: () => ({
      remove() {}
    })
  }
});
substitute('expo-crypto', {
  randomUUID,
  CryptoDigestAlgorithm: {
    SHA256: 'sha256'
  },
  digestStringAsync: async (_, v) => createHash('sha256').update(v).digest('hex')
});
substitute('./config', {
  SUPABASE_URL: 'https://synthetic.invalid',
  SUPABASE_PUBLISHABLE_KEY: 'local-test'
});
substitute('./supabase', {
  supabase: getter,
  accountAuthStorage: () => getter().storageIdentity,
  friendlyError: e => e
});
substitute('./reviewMode', {
  demoSession: {
    now: () => activeRemote?.seedSession.now() ?? now
  },
  liveDataOn: () => true,
  appMode: {
    onSwitch: fn => { const listeners=activeRemote?.modeListeners;listeners?.add(fn);return ()=>listeners?.delete(fn); }
  }
});
substitute('./chat/demoMedia', {
  DEMO_MEDIA: {
    'demo/twisties.jpg': {
      uri: '/assets/twisties.jpg'
    }
  }
});
for (const path of ['./chat/media', 'expo-file-system', '@react-native-async-storage/async-storage', './clearChatNotifications']) substitute(path, {});
substitute('./albumExportFiles', {
  createAlbumExportFiles: () => ({
    openBytes: async (t,guard,signal) => {
      if(activeRemote?.platformBytes)return require('./albumExportFiles.web').createAlbumExportFiles().openBytes(t,guard,signal);
      let read = false;
      return {
        original: t.original,
        expectedBytes: t.original.bytes,
        contentType: t.original.contentType,
        read: async () => {
          if (read) {
            if (activeRemote?.eof) await activeRemote.eof();
            return null;
          }
          read = true;
          return t.kind === 'demo-web-file' ? new Uint8Array(await t.file.arrayBuffer()) : bytes;
        },
        abort() {},
        async close() {}
      };
    }
  })
});
const {
    ClubContext
  } = require('./clubContext'),
  {
    useChat
  } = require('./chat/chatContext'),
  {
    useSocial
  } = require('./social/socialContext');
let demoStore;
const receipts = require('./chat/homeSafeDemo');
substitute('./chat/homeSafeDemo', {
  ...receipts,
  createHomeSafeDemoReceipts: (...args) => demoStore = receipts.createHomeSafeDemoReceipts(...args)
});
const {
  DemoChatProvider
} = require('./chat/DemoChatProvider');
const {
  DemoSocialProvider
} = require('./social/DemoSocialProvider');
const {
  DemoHomeSafeLifetime,
  LiveHomeSafeLifetime,
  createDemoHomeSafeLifetime,
  createLiveHomeSafeLifetime
} = require('./homeSafeLifetime');
const {
  DemoGuestPassSource,
  createDemoGuestPassSource
} = require('./demoGuestPassSource');
const {
  AlbumExportLocalContent,
  createAlbumExportLocalContent
} = require('./albumExportLocalContent');
const {
    GalleryRegistryContext
  } = require('./chat/useGallerySessions'),
  {
    createGalleryRegistryHub
  } = require('../domain/gallerySubmission');
const {
  GalleryRemovalHubContext,
  createGalleryRemovalHub
} = require('./galleryRemovalContext');
const {
    LendingHubProvider
  } = require('./lending/LendingHub'),
  {
    LostPropertyHubProvider
  } = require('./lostPropertyHub');
const {
  createPlanSubmissions
} = require('./social/informalPlansApi');
const tick = () => new Promise(resolve => setImmediate(resolve));
function server() {
  const club = buildDemoData(now),
    owner = {
      ...club.members.find(m => m.id === 'm-spanner'),
      id: id(1)
    },
    keeper = {
      ...club.members.find(m => m.id === 'm-rusty'),
      id: id(2)
    };
  club.members.push(owner, keeper);
  club.positions.push(...club.positions.filter(p => p.memberId === 'm-rusty').map(p => ({
    ...p,
    id: randomUUID(),
    memberId: keeper.id
  })));
  const ride = {
    ...club.rides[0],
    id: id(3)
  };
  club.rides.push(ride);
  const history = [{
    id: id(4),
    title: 'Older entry',
    happenedOn: '2025-01-03',
    archivedAt: null
  }];
  const gallery = [null, ride.id].map((rideId, i) => ({
    id: id(5 + i),
    uploadedBy: owner.id,
    kind: 'photo',
    rideId,
    path: 'gallery/' + owner.id + '/photo' + i + '.jpg',
    caption: 'Archive photo ' + i,
    createdAt: now.toISOString(),
    removedAt: null
  }));
  const state = {
    owner,
    keeper,
    modeListeners:new Set(),
    reported:new Map(),
    byteAt:[],
    versions:new Map(),
    club,
    ride,
    history,
    gallery,
    historyError: null,
    ordinaryOverride: undefined,
    objectMissing: false,
    eof: null,
    sign: null,
    signed: 0,
    version: 'v1',
    calls: [],
    bodyOverride: undefined,
    after: null,
    before: null,
    blocks: []
  };
  state.seedSession = require('./demoSession').createDemoSession(
    fn => state.modeListeners.add(fn),
    () => state.readSeedClock?.() ?? now
  );
  const store = require('./archiveRepositoryDemo').createDemoArchiveStore(randomUUID);
  const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json',
      ...headers
    }
  });
  const mediaType = (photo) => state.contentTypes?.get(photo.id) ?? (photo.kind === 'video' ? 'video/mp4' : 'image/jpeg');
  state.fetch = async (url, init) => {
    const u = new URL(String(url)),
      route = u.pathname.split('/').at(-1),
      headers = new Headers(init.headers),
      token = headers.get('authorization')?.slice(7);
    if(!token && init.method==='GET' && u.pathname.includes('/object/sign/') && u.searchParams.get('token')==='synthetic'){
      state.byteGets=(state.byteGets ?? 0)+1;state.byteAt.push(state.calls.length);
      const photo=(state.albumRows??gallery).find(g=>u.pathname.endsWith('/'+g.path));
      if(!photo)throw Error('Unexpected synthetic byte route');
      const data=state.originals?.get(photo.id) ?? bytes;
      return new Response(data,{headers:{etag:'"test"','content-length':String(data.length),'content-type':mediaType(photo)}});
    }
    const subject = token && JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub,
      me = club.members.find(m => m.id === subject);
    if (!me) return json(null, 401);
    state.calls.push({
      route,
      storageSign:u.pathname.includes('/object/sign/'),
      storageInfo:u.pathname.includes('/object/info/'),
      subject,
      token
    });
    if (state.before) await state.before(route,init.body ? JSON.parse(init.body) : {},u);
    const finish = async result => {
      if (state.after) await state.after(route);
      return result;
    };
    if (route === 'club_history') {
      if (state.historyError) return json({
        code: state.historyError
      }, 404);
      const offset=Number(u.searchParams.get('offset')),size=Number(u.searchParams.get('limit'));
      const selected=history.filter(h=>!h.archivedAt).sort((a,b)=>a.id.localeCompare(b.id)),page=selected.slice(offset,offset+size);
      return json(page.map(h => ({
        id: h.id,
        title: h.title,
        happened_on: h.happenedOn,
        precision: 'day',
        story: null,
        added_by: null,
        archived_at: null
      })), 200, {
        'content-range': (page.length ? offset+'-'+(offset+page.length-1) : '*')+'/'+selected.length
      });
    }
    if (route === 'members') return json(u.searchParams.get('select')?.includes('road_name') ? [{
      id: subject,
      road_name: me.roadName,
      full_name: me.fullName
    }] : [{
      id: subject,
      approval: me.approval,
      status: me.status
    }]);
    if (route === 'rides') return json([{
      id: ride.id,
      title: ride.title,
      starts_at: ride.startsAt
    }]);
    if (route === 'conversations') return json([{
      id: id(7),
      kind: 'ride',
      ride_id: ride.id
    }]);
    const args = init.body ? JSON.parse(init.body) : {};
    if (route === 'club_photos_search') return json({
      items: state.albumRows ?? [],
      total: state.albumRows?.length ?? 0,
      next_cursor: null
    });
    if (route === 'bookmark_source_media') {
      if (state.albumRows) return json(state.albumRows.find(r => r.id === args.p_target && r.gallery === (args.p_kind === 'gallery_media')) ?? null);
      if (state.ordinaryOverride !== undefined) return json(state.ordinaryOverride);
      const g = gallery.find(g => g.id === args.p_target && !g.removedAt);
      if(state.reported.get(me.id)?.includes(g?.id))return json(null);
      if (g && state.blocks.some(b => b.blockerId === me.id && b.blockedId === g.uploadedBy || b.blockedId === me.id && b.blockerId === g.uploadedBy)) return json(null);
      return json(g ? {
        id: g.id,
        gallery: true,
        kind: g.kind,
        path: g.path,
        author_id: g.uploadedBy,
        ride_id: g.rideId,
        caption: g.caption,
        created_at: g.createdAt,
        position: 0,
        message_id: null,
        conversation_id: null
      } : null);
    }
    if (u.pathname.includes('/object/info/')) {
      if (state.objectMissing) return json({
        statusCode: '404',
        code: 'NoSuchKey'
      }, 404);
      const g = (state.albumRows ?? gallery).find(g => u.pathname.endsWith('/' + g.path));
      return json({
        id: g.id,
        name: g.path,
        bucket_id: 'chat-media',
        size: (state.originals?.get(g.id) ?? bytes).length,
        content_type: mediaType(g),
        version: state.versions.get(g.id) ?? state.version,
        etag: '"test"'
      });
    }
    if (u.pathname.includes('/object/sign/')) {
      state.signed++;
      if (state.sign) await state.sign();
      return finish(json({
        signedURL: u.pathname.replace('/storage/v1', '') + '?token=synthetic'
      }));
    }
    if (route.startsWith('archive_')) {
      if(state.failure && route==='archive_save') return json(state.failure.body,state.failure.status);
      if (state.bodyOverride !== undefined) return new Response(state.bodyOverride, {
        status: 200
      });
      const backend = store.bind(() => [{
        gallery,
        blocks: state.blocks,
        reportedGalleryIds: state.reported.get(me.id) ?? []
      }, club, me], () => history, () => '2026-12-04');
      try {
        return finish(json(await backend.call(route, args, new AbortController().signal)));
      } catch {
        return json({
          code: '22023',message:'Invalid archive change'
        }, 400);
      }
    }
    throw Error('Unexpected synthetic route ' + route);
  };
  return state;
}
function mount(mode, remote) {
  const demo = mode === 'demo',
    club = demo ? buildDemoData(now) : remote.club;
  const knowledgeShelfSource = require('./knowledgeShelf/controller').createUnavailableKnowledgeSource();
  activeRemote = remote;
  if (demo) club.members = club.members.map(m => ({
    ...m,
    postingRulesAcceptedOn: '2026-12-04'
  }));
  let me = demo ? club.members.find(m => m.id === 'm-spanner') : remote.owner,
    session = id(80),
    seq = 0;
  let inactive = false;
  const identity = createLiveSessionIdentity(),
    storageIdentity = {
      sessionIdentity: identity,
      capture: () => () => {},
      assertBearer() {}
    };
  const token = () => [JSON.stringify({
    alg: 'RS256'
  }), JSON.stringify({
    sub: me.id,
    session_id: session,
    seq
  }), 'sig'].map(v => Buffer.from(v).toString('base64url')).join('.');
  const sdk = {
    storageIdentity,
    auth: {
      getSession: async () => ({
        data: {
          session: {
            user: {
              id: me.id
            },
            access_token: token()
          }
        },
        error: remote?.authFailure ?? null
      }),
      onAuthStateChange: () => ({
        data: {
          subscription: {
            unsubscribe() {}
          }
        }
      })
    },
    rpc: async name => {if(name==='archive_history_entry')await remote?.historyWrite?.();return {data:[],error:null};},
    from: () => {
      const q = new Proxy({
        then: r => Promise.resolve({
          data: [],
          error: null,
          count: 0
        }).then(r)
      }, {
        get(t, k) {
          return k in t ? t[k] : () => q;
        }
      });
      return q;
    },
    channel: () => ({
      on() {
        return this;
      },
      subscribe() {
        return this;
      }
    }),
    removeChannel() {}
  };
  activeSDK = sdk;
  function bindLive(path, name) {
    const ts = require('typescript'),
      file = require.resolve(path),
      real = require('node:module').createRequire(file);
    const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React
      }
    }).outputText;
    const exports = {};
    new Function('require', 'exports', compiled)(n => n === '../supabase' ? {
      supabase: () => sdk,
      accountAuthStorage: () => storageIdentity,
      friendlyError: e => e
    } : real(n), exports);
    return exports[name];
  }
  const Social = demo ? DemoSocialProvider : bindLive('./social/LiveSocialProvider', 'LiveSocialProvider');
  const Chat = demo ? DemoChatProvider : bindLive('./chat/LiveChatProvider', 'LiveChatProvider');
  const lifetime = demo ? createDemoHomeSafeLifetime(me, club.members) : createLiveHomeSafeLifetime(identity);
  const disconnect = demo ? () => {} : lifetime.connectSessionIdentity();
  function publish() {
    if (demo) lifetime.select(me.id);else {
      identity.observe(me.id, session);
      lifetime.publishDirectory(club.members, me.id);
      lifetime.session(me.id);
    }
  }
  publish();
  const album = createAlbumExportLocalContent(club),
    accepted = createDemoGuestPassSource(club),
    hub = createGalleryRemovalHub(),
    registry = createGalleryRegistryHub(),
    submissions = createPlanSubmissions();
  const root = createRoot(container()),
    el = React.createElement;
  let chat, social;
  function Probe() {
    const c = useChat(),
      s = useSocial();
    React.useLayoutEffect(() => {
      chat = c;
      social = s;
    });
    return null;
  }
  function render() {
    activeSDK = sdk;
    album.publish(club);
    accepted.publish(club);
    let tree = el(Social, {
      submissions
    }, el(Probe));
    tree = el(Chat, null, tree);
    for (const [c, v] of [[GalleryRemovalHubContext, hub], [GalleryRegistryContext, registry], [demo ? DemoHomeSafeLifetime : LiveHomeSafeLifetime, lifetime], [ClubContext, {
      data: club,
      me,
      knowledgeShelfSource,
      today: '2026-12-04'
    }], [DemoGuestPassSource, accepted], [AlbumExportLocalContent, album.capture]]) tree = el(c.Provider, {
      value: v
    }, tree);
    flushSync(() => root.render(el(LendingHubProvider, null, el(LostPropertyHubProvider, null, tree))));
  }
  render();
  return {
    get store() {
      return demoStore;
    },
    get chat() {
      activeSDK = sdk;
      return chat;
    },
    get social() {
      activeSDK = sdk;
      return social;
    },
    club,
    owner: me,
    render,
    async settle() {
      await tick();
      await tick();
      flushSync(() => {});
    },
    modeSwitch(){for(const fn of remote.modeListeners) fn();},
    erase(id=me.id){lifetime.erase(id);},
    select(id) {
      me = club.members.find(m => m.id === id);
      publish();
      render();
    },
    rotate() {
      seq++;
    },
    drift() { const previous=session;session=randomUUID();return ()=>{session=previous;}; },
    renew() {
      session = randomUUID();
      publish();
      render();
    },
    close() {
      if (!inactive) {
        inactive = true;
        flushSync(() => root.unmount());
        disconnect();
      }
    }
  };
}
module.exports = {
  mount,
  server,
  bytes,
  id
};
