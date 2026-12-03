import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { validateIosBuildId, selectIosSubmissionBuild } from './select-ios-submission-build.mjs';

const id = '11111111-1111-4111-8111-111111111111';
const projectId = '22222222-2222-4222-8222-222222222222';
const commit = 'a'.repeat(40);
const artifactUrl = 'https://example.invalid/artifacts/app.ipa?signature=private-fixture';
const expected = { buildId: id, commit, projectId };
const build = () => ({ id, app: { id: projectId }, platform: 'IOS', buildProfile: 'production',
  status: 'FINISHED', distribution: 'STORE', isForIosSimulator: false,
  artifacts: { buildUrl: artifactUrl }, gitCommitHash: commit });

test('only an explicit UUID selects a build', () => {
  assert.equal(validateIosBuildId(id), id);
  for (const value of [undefined, '', ' ', 'latest', '--help', `${id}\n`, `$(echo hi)`]) {
    assert.throws(() => validateIosBuildId(value), /ios_build_id.*UUID/);
  }
});

test('accepts the selected finished production iOS store build for this exact project and commit', () => {
  assert.deepEqual(selectIosSubmissionBuild(build(), expected), { id, artifactUrl });
});

const failures = [
  ['missing build', () => null, /selected build.*unavailable/],
  ['list response', () => [build()], /selected build.*unavailable/],
  ['wrong build', () => ({ ...build(), id: projectId }), /selected ID/],
  ['wrong project', () => ({ ...build(), app: { id } }), /project/],
  ['missing project', () => ({ ...build(), app: null }), /project/],
  ['Android', () => ({ ...build(), platform: 'ANDROID' }), /iOS/],
  ['preview profile', () => ({ ...build(), buildProfile: 'preview' }), /production/],
  ['running build', () => ({ ...build(), status: 'IN_PROGRESS' }), /finished/],
  ['errored build', () => ({ ...build(), status: 'ERRORED' }), /finished/],
  ['internal build', () => ({ ...build(), distribution: 'INTERNAL' }), /store/],
  ['simulator build', () => ({ ...build(), isForIosSimulator: true }), /simulator/],
  ['unknown simulator status', () => ({ ...build(), isForIosSimulator: undefined }), /simulator/],
  ['missing artifacts', () => ({ ...build(), artifacts: null }), /HTTPS.*artifact/],
  ['missing artifact URL', () => ({ ...build(), artifacts: {} }), /HTTPS.*artifact/],
  ['HTTP artifact', () => ({ ...build(), artifacts: { buildUrl: 'http://example.invalid/app.ipa' } }), /HTTPS.*artifact/],
  ['credential artifact', () => ({ ...build(), artifacts: { buildUrl: 'https://user:password@example.invalid/app.ipa' } }), /HTTPS.*artifact/],
  ['multiline artifact', () => ({ ...build(), artifacts: { buildUrl: `${artifactUrl}\nINJECTED=yes` } }), /HTTPS.*artifact/],
  ['missing source', () => ({ ...build(), gitCommitHash: null }), /recorded source commit/],
  ['short source', () => ({ ...build(), gitCommitHash: commit.slice(0, 7) }), /recorded source commit/],
  ['different source', () => ({ ...build(), gitCommitHash: 'b'.repeat(40) }), /checkout.*commit/],
];
for (const [name, fixture, message] of failures) test(`refuses ${name}`, () => {
  assert.throws(() => selectIosSubmissionBuild(fixture(), expected), message);
});

test('validates expected checkout and project metadata instead of accepting absent comparisons', () => {
  assert.throws(() => selectIosSubmissionBuild(build(), { ...expected, commit: '' }), /checkout.*commit/);
  assert.throws(() => selectIosSubmissionBuild(build(), { ...expected, projectId: '' }), /project/);
});

test('artifact download treats signed URLs literally and reports failures without exposing them', () => {
  const workflow = readFileSync(new URL('../workflows/store-build.yml', import.meta.url), 'utf8');
  const download = workflow.split('\n').find(line => /^\s*curl /.test(line));
  assert.ok(download, 'exercise the real workflow download command');
  const bash = process.platform === 'win32' ? join(process.env.ProgramFiles || 'C:/Program Files', 'Git/bin/bash.exe') : 'bash';
  // No network: the shell function imitates curl's signed-URL diagnostic on a local parse failure.
  const result = spawnSync(bash, ['-c', 'curl() { printf "curl: bad URL %s\\n" "$IPA_URL" >&2; return 3; }\n' + download], {
    encoding: 'utf8', env: { ...process.env, IPA_URL: `${artifactUrl}[`, RUNNER_TEMP: '/unused' },
  });
  assert.equal(result.status, 1, result.error?.message);
  assert.match(result.stdout, /::error::Couldn't download/);
  assert.doesNotMatch(result.stderr + result.stdout, /private-fixture|example.invalid/);
  assert.match(download, /curl --globoff /, 'signed URL punctuation is never curl glob syntax');
});

test('CLI writes only validated fields, refuses invalid JSON safely, and exits nonzero without leaking signed URLs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ios-submission-fixture-'));
  const file = join(dir, 'selected build.json');
  const script = fileURLToPath(new URL('./select-ios-submission-build.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  try {
    const check = run('--check-id', id);
    assert.equal(check.status, 0); assert.equal(check.stdout, '');
    const missing = run('--check-id', '');
    assert.notEqual(missing.status, 0); assert.match(missing.stderr, /ios_build_id/);
    writeFileSync(file, JSON.stringify(build()));
    const good = run(file, id, commit, projectId);
    assert.equal(good.status, 0, good.stderr); assert.equal(good.stdout, `${id} ${artifactUrl}\n`);
    const wrong = run(file, id, 'b'.repeat(40), projectId);
    assert.notEqual(wrong.status, 0); assert.equal(wrong.stdout, '');
    assert.match(wrong.stderr, /::error::.*checkout/);
    assert.doesNotMatch(wrong.stderr, /private-fixture|example.invalid/);
    writeFileSync(file, `${artifactUrl} invalid JSON`);
    const invalid = run(file, id, commit, projectId);
    assert.notEqual(invalid.status, 0); assert.equal(invalid.stdout, '');
    assert.match(invalid.stderr, /read.*build metadata/);
    assert.doesNotMatch(invalid.stderr, /private-fixture|example.invalid/);
  } finally { unlinkSync(file); rmdirSync(dir); }
});
