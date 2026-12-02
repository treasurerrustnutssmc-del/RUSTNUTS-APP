import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const { expo } = JSON.parse(readFileSync(join(__dirname, '../app.json'), 'utf8'));

// Usage records already send navigation and error-category counts. Omitting this purpose
// makes the native declaration disagree with docs/store/privacy-answers.md's usage disclosure.
for (const dataType of ['NSPrivacyCollectedDataTypeProductInteraction', 'NSPrivacyCollectedDataTypeOtherDiagnosticData']) {
  test(`${dataType} declares the existing usage analytics purpose`, () => {
    const entry = expo.ios.privacyManifests.NSPrivacyCollectedDataTypes.find(
      (value: { NSPrivacyCollectedDataType: string }) => value.NSPrivacyCollectedDataType === dataType,
    );
    assert.ok(entry, `${dataType} must be declared`);
    assert.ok(
      entry.NSPrivacyCollectedDataTypePurposes.includes('NSPrivacyCollectedDataTypePurposeAnalytics'),
      `${dataType} must disclose Analytics for the existing screen and error counts`,
    );
  });
}
