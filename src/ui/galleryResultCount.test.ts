import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import React from 'react';

const req = createRequire(import.meta.url);
const { createRoot } = req('react-dom/client');
const { flushSync } = req('react-dom');
const windowStub = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: windowStub, activeElement: null });
const container = () => Object.assign(new EventTarget(), {
  nodeType: 1, tagName: 'DIV', ownerDocument: doc, namespaceURI: 'http://www.w3.org/1999/xhtml',
});
Object.assign(globalThis, { window: windowStub });

function stub(name: string, exports: unknown) {
  const id = req.resolve(name);
  req.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}

const platform = { OS: 'ios' };
const app = { currentState: 'active' };
let focused = true;
const navigation = { isFocused: () => focused };
const spoken: string[] = [];
let text: { children?: string; 'aria-live'?: string } = {};
stub('react-native', { Platform: platform, AppState: app,
  AccessibilityInfo: { announceForAccessibility: (message: string) => spoken.push(message) },
  Text: (props: typeof text) => { text = props; return null; },
});
stub('@react-navigation/native', { useIsFocused: () => focused, useNavigation: () => navigation });
stub('../theme', { type: { small: {} } });

for (const os of ['ios', 'android', 'web']) {
  test(`gallery counts on ${os} report settled results, including zero, while the screen is active`, t => {
    const { GalleryResultCount } = req('./GalleryResultCount');
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const root = createRoot(container());
    const render = (key: string, message: string) => flushSync(() =>
      root.render(React.createElement(GalleryResultCount, { message, announcementKey: key })));
    const settle = () => flushSync(() => t.mock.timers.tick(500));
    platform.OS = os; app.currentState = 'active'; focused = true; spoken.length = 0;
    try {
      render('all', '2 photos'); settle();
      render('all', '2 photos'); settle();
      assert.equal(text.children, '2 photos');
      render('2020', '1 photo from 2020');
      render('unknown', 'Unknown year: 0 photos'); settle();
      assert.equal(text.children, 'Unknown year: 0 photos');
      if (os === 'web') {
        assert.equal(text['aria-live'], 'polite');
        assert.deepEqual(spoken, []);
      } else {
        assert.deepEqual(spoken, ['2 photos', 'Unknown year: 0 photos']);
        // The route can lose focus before React commits an updated screen.
        render('old', '2 old results'); focused = false; settle();
        assert.equal(spoken.length, 2);
        focused = true; render('background', '1 background result');
        app.currentState = 'background'; settle();
        assert.equal(spoken.length, 2);
      }
    } finally { flushSync(() => root.unmount()); }
  });
}
