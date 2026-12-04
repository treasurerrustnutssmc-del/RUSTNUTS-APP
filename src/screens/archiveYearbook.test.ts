import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
type Host = {
  kind: string;
  label?: string;
  disabled?: boolean;
  children?: unknown;
  source?: { uri: string };
};
interface Mounted {
  social: { history: { id: string; story: string }[] };
  inspectButton(
    label: string,
  ):
    | {
        accessibilityRole: string;
        accessibilityState: { disabled: boolean };
        style(state: object): { minHeight?: number }[];
      }
    | undefined;
  captureAction(label: string): () => void;
  selectionLayout(layout: 'together' | 'pages'): void;
  pageReads: string[];
  renameFirst(label: string): void;
  denySecond(): void;
  denySecondOnPage(): void;
  all(): Host[];
  button(s: string): Host | undefined;
  press(s: string, twice?: boolean): Promise<void>;
  year(s: string): Promise<void>;
  decode(values?: { url?: string; width?: number; height?: number }): Promise<void>;
  captureDecoder(): (values?: { url?: string; width?: number; height?: number }) => Promise<void>;
  settle(): Promise<void>;
  change(s: string): Promise<void>;
  before(fn: (step: string) => Promise<void>): void;
  closeHook(fn: () => Promise<void>): void;
  counts(): { photoCalls: number; opened: number; shares: number; disposed: number };
  close(): void;
}
const {
  mount,
}: { mount(os?: string, largePhoto?: boolean, binding?: undefined, width?: number): Promise<Mounted> } =
  createRequire(import.meta.url)('./archiveYearbook.testkit.cjs');
async function compose(f: Mounted) {
  await f.press('Illustrated yearbook');
  await f.press('Select Before the ride');
  await f.press('Prepare yearbook', true);
  assert.ok(f.all().some((p) => p.kind === 'Image'));
  await f.decode();
}
test('ordinary text report and share never read photos; illustrated choice is available only for a valid year', async () => {
  const f = await mount();
  try {
    await f.press('Share PDF', true);
    assert.equal(f.counts().shares, 1);
    assert.equal(f.counts().photoCalls, 0);
    assert.ok(f.button('Illustrated yearbook'));
    await f.year('2018');
    assert.equal(f.button('Illustrated yearbook'), undefined);
    assert.equal(f.counts().photoCalls, 0);
  } finally {
    f.close();
  }
});
test('real demo provider honours accepted in a child layout effect survive the older parent commit', async () => {
  await createRequire(import.meta.url)('./archiveYearbook.testkit.cjs').demoProviderCommit();
});
test('an oversized strictly validated annual report offers refresh and text before any photograph is read', async () => {
  const f = await mount();
  try {
    const entry = f.social.history[0];
    f.social.history = Array.from({ length: 2100 }, (_, i) => ({
      ...entry,
      id: 'annual-' + i,
      story: 'x'.repeat(1000),
    }));
    await f.press('Illustrated yearbook');
    assert.ok(f.all().some((row) => row.kind === 'Notice' && /2 MiB/.test(String(row.children))));
    assert.ok(f.button('Refresh yearbook'));
    assert.ok(f.button('Back to text report'));
    assert.equal(f.button('Prepare yearbook'), undefined);
    assert.equal(f.button('Share PDF'), undefined);
    assert.equal(
      f.all().some((row) => row.kind === 'Image'),
      false,
    );
    assert.deepEqual(f.counts(), { photoCalls: 0, opened: 0, shares: 0, disposed: 0 });
  } finally {
    f.close();
  }
});
for (const platform of ['android', 'web'])
  test(
    'mounted ' + platform + ' yearbook previews the whole figure in the activity then hands off once',
    async () => {
      const f = await mount(platform);
      try {
        await compose(f);
        const labels = f
          .all()
          .map((p) => p.children)
          .filter((x) => typeof x === 'string');
        assert.ok(labels.includes('March ride'));
        assert.ok(labels.includes('Service'));
        assert.ok(labels.includes('Family album') || labels.includes('Source · Family album'));
        await f.press(platform === 'web' ? 'Print / save PDF' : 'Share PDF', true);
        assert.equal(f.counts().shares, 1);
        assert.equal(f.counts().opened, 1);
        assert.equal(f.counts().disposed, 1);
      } finally {
        f.close();
      }
    },
  );
for (const cause of [
  'blur',
  'background',
  'navigation',
  'relogin',
  'mode',
  'revoked',
  'archive',
  'credit',
  'expired',
])
  test('mounted yearbook rechecks ' + cause + ' while the platform waits', async () => {
    const f = await mount();
    try {
      await compose(f);
      f.before(async (step) => {
        if (step === 'share') await f.change(cause);
      });
      await f.press('Share PDF', true);
      await f.settle();
      assert.equal(f.counts().shares, 0);
      assert.equal(f.counts().disposed, 1);
      assert.equal(
        f.all().some((p) => p.kind === 'Image'),
        false,
      );
    } finally {
      f.close();
    }
  });
test('an invoked native sheet owns its file through background, while all displayed images are retired', async () => {
  const f = await mount();
  let close = () => {},
    enter = () => {};
  const started = new Promise<void>((r) => {
    enter = r;
  });
  try {
    await compose(f);
    f.closeHook(async () => {
      enter();
      await new Promise<void>((r) => {
        close = r;
      });
    });
    await f.press('Share PDF');
    await started;
    await f.change('background');
    assert.equal(f.counts().shares, 1);
    assert.equal(f.counts().disposed, 0);
    assert.equal(f.all().filter((p) => p.kind === 'Image').length, 0);
    close();
    await f.settle();
    assert.equal(f.counts().disposed, 1);
  } finally {
    close();
    f.close();
  }
});
test('leaving the illustrated branch while platform preparation waits cannot open a share window', async () => {
  const f = await mount();
  let release = () => {},
    enter = () => {};
  const started = new Promise<void>((r) => {
    enter = r;
  });
  try {
    await compose(f);
    f.before(async (where) => {
      if (where === 'prepare') {
        enter();
        await new Promise<void>((r) => {
          release = r;
        });
      }
    });
    await f.press('Share PDF');
    await started;
    await f.press('Back to text report');
    release();
    await f.settle();
    assert.equal(f.counts().shares, 0);
    assert.ok(f.button('Illustrated yearbook'));
    assert.equal(f.all().filter((p) => p.kind === 'Image').length, 0);
  } finally {
    release();
    f.close();
  }
});
for (const publication of ['local honour', 'local recorder', 'local story'])
  test(
    'accepted ' + publication + ' publication retires the displayed edition before a new action',
    async () => {
      const f = await mount();
      try {
        await compose(f);
        await f.change(publication);
        assert.equal(f.all().filter((p) => p.kind === 'Image').length, 0);
        assert.equal(f.button('Share PDF'), undefined);
        assert.equal(f.counts().shares, 0);
      } finally {
        f.close();
      }
    },
  );

test('a 1600×900 Android original in a 320-wide contained preview can unlock its own exact edition', async () => {
  const f = await mount('android', true);
  try {
    await compose(f);
    await f.press('Share PDF');
    assert.equal(f.counts().shares, 1);
  } finally {
    f.close();
  }
});
test('a different renderer URL with identical dimensions cannot enable the final share', async () => {
  const f = await mount();
  try {
    await f.press('Illustrated yearbook');
    await f.press('Select Before the ride');
    await f.press('Prepare yearbook');
    await f.decode({ url: 'data:image/jpeg;base64,AAAA', width: 10, height: 20 });
    if (f.button('Share PDF') && !f.button('Share PDF')?.disabled) await f.press('Share PDF');
    assert.equal(f.counts().shares, 0);
    assert.equal(
      f.all().some((p) => p.kind === 'Image'),
      false,
    );
  } finally {
    f.close();
  }
});
test('late actual image events from a previous mount cannot bless or clear a new identical slot', async () => {
  const f = await mount();
  try {
    await compose(f);
    const late = f.captureDecoder();
    await f.press('Edit photograph selection');
    await f.press('Prepare yearbook');
    await late();
    await late({ url: 'data:image/jpeg;base64,AAAA' });
    assert.ok(f.button('Share PDF')?.disabled);
    assert.ok(f.all().some((p) => p.kind === 'Image'));
    await f.decode();
    await f.press('Share PDF');
    assert.equal(f.counts().shares, 1);
  } finally {
    f.close();
  }
});
for (const platform of ['android', 'web'])
  for (const same of [false, true]) {
    test(
      'only the prepared action can hand off its own yearbook ' + platform + ' identical=' + same,
      async () => {
        const f = await mount(platform);
        const label = platform === 'web' ? 'Print / save PDF' : 'Share PDF';
        let preparations = 0;
        try {
          f.selectionLayout('together');
          await compose(f);
          const old = f.captureAction(label);
          await f.press('Edit photograph selection');
          if (!same) {
            await f.press('Remove Before the ride');
            await f.press('Select After the ride');
          }
          await f.press('Prepare yearbook');
          await f.decode();
          f.before(async (step) => {
            if (step === 'prepare') preparations++;
          });
          old();
          await f.settle();
          assert.equal(preparations, 0);
          assert.equal(f.counts().shares, 0);
          assert.equal(f.counts().disposed, 0);
          await f.press(label);
          assert.equal(preparations, 1);
          assert.equal(f.counts().shares, 1);
          assert.equal(f.counts().disposed, 1);
        } finally {
          f.close();
        }
      },
    );
  }
test('repeated Select and Remove deliveries preserve the requested selection state', async () => {
  const f = await mount();
  try {
    await f.press('Illustrated yearbook');
    await f.press('Select Before the ride', true);
    const remove = f.captureAction('Remove Before the ride');
    remove();
    remove();
    await f.settle();
    remove();
    await f.settle();
    assert.ok(f.button('Prepare yearbook')?.disabled);
    assert.ok(!f.button('Remove Before the ride'));
    await f.press('Select Before the ride');
    await f.press('Remove Before the ride', true);
    assert.ok(f.button('Prepare yearbook')?.disabled);
  } finally {
    f.close();
  }
});
for (const revoked of ['never', 'before the read', 'during the read'] as const)
  test('Previous freshly reads the page and retains only current choices revoked=' + revoked, async () => {
    const f = await mount();
    try {
      f.selectionLayout('pages');
      await f.press('Illustrated yearbook');
      await f.press('More eligible photographs');
      await f.press('Select After the ride');
      f.renameFirst('Fresh caption');
      if (revoked === 'before the read') f.denySecond();
      if (revoked === 'during the read') f.denySecondOnPage();
      await f.press('Previous photographs');
      if (revoked !== 'never') {
        assert.ok(!f.button('Remove After the ride'));
        assert.ok(!f.button('Select Fresh caption'));
        assert.equal(f.counts().shares, 0);
        if (revoked === 'during the read') assert.deepEqual(f.pageReads, ['first', 'second', 'first']);
      } else {
        assert.ok(f.button('Select Fresh caption'));
        assert.ok(f.button('Remove After the ride'));
        assert.deepEqual(f.pageReads, ['first', 'second', 'first']);
        await f.press('Remove After the ride', true);
        assert.ok(f.button('Prepare yearbook')?.disabled);
      }
    } finally {
      f.close();
    }
  });
for (const width of [320, 390])
  test('illustrated actions use accessible phone controls at ' + width + ' × 844', async () => {
    const f = await mount('android', false, undefined, width);
    try {
      f.selectionLayout('pages');
      await f.press('Illustrated yearbook');
      await f.press('More eligible photographs');
      const previous = f.inspectButton('Previous photographs');
      assert.equal(previous?.accessibilityRole, 'button');
      assert.equal(previous.accessibilityState.disabled, false);
      assert.ok(
        previous
          .style({})
          .flat()
          .some((s) => (s?.minHeight ?? 0) >= 48),
      );
      await f.press('Select After the ride');
      await f.press('Prepare yearbook');
      assert.equal(f.inspectButton('Share PDF')?.accessibilityState.disabled, true);
      await f.decode();
      assert.equal(f.inspectButton('Share PDF')?.accessibilityState.disabled, false);
    } finally {
      f.close();
    }
  });
