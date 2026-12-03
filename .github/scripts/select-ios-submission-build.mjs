import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const sha = /^[a-f0-9]{40}$/i;

export function validateIosBuildId(value) {
  if (typeof value !== 'string' || !uuid.test(value)) {
    throw new Error('Set ios_build_id to the UUID of the finished iOS production build you intend to submit.');
  }
  return value.toLowerCase();
}

/** Check only recorded metadata; this does not certify the artifact's contents or release readiness. */
export function selectIosSubmissionBuild(build, { buildId, commit, projectId }) {
  const id = validateIosBuildId(buildId);
  if (typeof commit !== 'string' || !sha.test(commit)) {
    throw new Error('Cannot verify the checkout source commit. Run this workflow from a complete Git checkout.');
  }
  if (typeof projectId !== 'string' || !uuid.test(projectId)) {
    throw new Error('The checkout has no valid EAS project ID. Check app.json expo.extra.eas.projectId.');
  }
  if (!build || typeof build !== 'object' || Array.isArray(build)) {
    throw new Error('The selected build is unavailable. Check ios_build_id and access to its EAS build record.');
  }
  if (typeof build.id !== 'string' || build.id.toLowerCase() !== id) {
    throw new Error('The build response does not match the selected ID. Check ios_build_id and fetch that build again.');
  }
  if (typeof build.app?.id !== 'string' || build.app.id.toLowerCase() !== projectId.toLowerCase()) {
    throw new Error('The selected build belongs to a different or unknown EAS project. Select a build from this app.');
  }
  if (build.platform !== 'IOS') throw new Error('Select an iOS build; this build is not recorded as iOS.');
  if (build.buildProfile !== 'production') throw new Error('Select a build made with the production build profile.');
  if (build.status !== 'FINISHED') throw new Error('The selected build is not finished. Wait for it to finish successfully or select another build.');
  if (build.distribution !== 'STORE') throw new Error('Select an App Store distribution build; this is not recorded as a store build.');
  if (build.isForIosSimulator !== false) throw new Error('Select a device build explicitly recorded as non-simulator.');
  if (typeof build.gitCommitHash !== 'string' || !sha.test(build.gitCommitHash)) {
    throw new Error('The build has no complete recorded source commit. Create a production build from a committed checkout before submitting.');
  }
  if (build.gitCommitHash.toLowerCase() !== commit.toLowerCase()) {
    throw new Error(`The selected build does not match checkout source commit ${commit}. Select a build from this commit, or run the workflow on the build's recorded commit.`);
  }
  const artifactUrl = build.artifacts?.buildUrl;
  let artifact;
  try { artifact = typeof artifactUrl === 'string' ? new URL(artifactUrl) : null; } catch { artifact = null; }
  if (!artifact || artifact.protocol !== 'https:' || !artifact.hostname || artifact.username || artifact.password ||
      artifact.hash || /[\x00-\x20\x7f\\]/.test(artifactUrl)) {
    throw new Error('The selected build has no usable HTTPS build artifact. Check the finished build on expo.dev or make a new production build.');
  }
  return { id, artifactUrl };
}

function main(args) {
  if (args[0] === '--check-id' && args.length === 2) {
    validateIosBuildId(args[1]);
    return;
  }
  if (args.length !== 4) throw new Error('Use --check-id ID, or provide the build metadata file, selected ID, checkout commit and EAS project ID.');
  const [file, buildId, commit, projectId] = args;
  validateIosBuildId(buildId);
  let build;
  try { build = JSON.parse(readFileSync(file, 'utf8')); } catch {
    throw new Error('Could not read the selected build metadata. Fetch that build again with eas build:view --json.');
  }
  const selected = selectIosSubmissionBuild(build, { buildId, commit, projectId });
  // Workflow redirects this to a temporary file. Never log the signed artifact URL.
  process.stdout.write(`${selected.id} ${selected.artifactUrl}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(process.argv.slice(2)); } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
