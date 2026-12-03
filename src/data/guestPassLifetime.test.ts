import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
test('device guest capability session outlives account-scoped provider remounts', () => {
  const source = ts.createSourceFile('App.tsx', readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const parents: string[][] = [];
  const keyed: string[] = [];
  const visit = (node: ts.Node, ancestors: string[]) => {
    if (ts.isJsxElement(node)) {
      const name = node.openingElement.tagName.getText(source);
      if (node.openingElement.attributes.properties.some(attribute => ts.isJsxAttribute(attribute) && attribute.name.getText(source) === 'key')) keyed.push(name);
      if (name === 'GuestEventPassProvider') parents.push(ancestors);
      ts.forEachChild(node, child => visit(child, [...ancestors, name]));
    } else ts.forEachChild(node, child => visit(child, ancestors));
  };
  visit(source, []);
  assert.equal(parents.length, 1);
  const withinClub = parents[0].slice(parents[0].indexOf('ClubProvider') + 1);
  assert.ok(parents[0].includes('ClubProvider'));
  assert.ok(withinClub.includes('MaintenanceCostsLifetimeProvider'));
  assert.ok(withinClub.includes('MaintenanceAttachmentsLifetimeProvider'));
  assert.equal(withinClub.some(name => keyed.includes(name) || name === 'BikeMaintenanceProvider'), false,
    'device passes and exact private retries stay above member-scoped remounting providers');
  assert.equal(keyed.includes('MaintenanceCostsLifetimeProvider'), false, 'the shared app-session lifetime must not remount on account changes');
  assert.equal(keyed.includes('GuestEventPassProvider'), false, 'device passes must not remount on account changes');
});
