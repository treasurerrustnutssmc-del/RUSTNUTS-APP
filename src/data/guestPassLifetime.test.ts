import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
test('device guest capability session outlives account-scoped provider remounts', () => {
  const source = ts.createSourceFile('App.tsx', readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const parents: string[][] = [];
  const visit = (node: ts.Node, ancestors: string[]) => {
    if (ts.isJsxElement(node)) {
      const name = node.openingElement.tagName.getText(source);
      if (name === 'GuestEventPassProvider') parents.push(ancestors);
      ts.forEachChild(node, child => visit(child, [...ancestors, name]));
    } else ts.forEachChild(node, child => visit(child, ancestors));
  };
  visit(source, []);
  assert.equal(parents.length, 1);
  assert.equal(parents[0].at(-1), 'ClubProvider', 'member Saved/chat sessions remount on persona change; a device pass must survive that');
});
