// Edge Add-ons upload, run by .github/workflows/edge.yml (Actions → Edge Add-ons → Run workflow).
//
//   node scripts/edge.mjs status            # the published version, and whether the API credentials work
//   node scripts/edge.mjs publish 0.2.1     # upload that GitHub release's zip and submit it for review
//
// Like scripts/store.mjs, it uploads the zip attached to the GitHub release, never a fresh build. Unlike Chrome,
// Edge has no keyless sign-in: the API key and client ID are repository secrets (docs/EDGE.md → Updates). The
// certification notes, required with every submission, are read from docs/EDGE.md so they live in one place.
// API: https://learn.microsoft.com/microsoft-edge/extensions/update/api/addons-api-reference (v1.1).
// Zero dependencies, like the other release tooling.
import { appendFileSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const REPO = 'j3ffx/botless';
const CRX_ID = 'kcgkaobomeaadplbcjfbnifppjnncgdi';
const API = 'https://api.addons.microsoftedge.microsoft.com/v1';

const { EDGE_PRODUCT_ID, EDGE_CLIENT_ID, EDGE_API_KEY, EDGE_KEY_EXPIRES } = process.env;
for (const [k, v] of Object.entries({ EDGE_PRODUCT_ID, EDGE_CLIENT_ID, EDGE_API_KEY })) {
  if (!v) fail(`${k} is not set (see docs/EDGE.md → Updates).`);
}
const PRODUCT = `${API}/products/${EDGE_PRODUCT_ID}`;
const auth = { authorization: `ApiKey ${EDGE_API_KEY}`, 'x-clientid': EDGE_CLIENT_ID };

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

function summary(markdown) {
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

/** The public listing's version, or null while nothing is published. Needs no credentials. */
async function publishedVersion() {
  const res = await fetch(`https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/${CRX_ID}`);
  if (res.status === 404) return null;
  if (!res.ok) fail(`listing details: HTTP ${res.status}`);
  return (await res.json()).version ?? null;
}

/** The API has no read-only endpoint, so ask for an operation that doesn't exist: 404 means the key was accepted. */
async function credentialsWork() {
  const res = await fetch(`${PRODUCT}/submissions/operations/${randomUUID()}`, { headers: auth });
  if (res.status === 401 || res.status === 403) return false;
  if (res.status === 404 || res.ok) return true;
  fail(`credentials check: HTTP ${res.status} ${await res.text()}`);
}

/** Days left before the API key expires, from the EDGE_KEY_EXPIRES variable (YYYY-MM-DD, copied from Partner Center). */
function keyDaysLeft() {
  if (!EDGE_KEY_EXPIRES) return null;
  return Math.floor((Date.parse(`${EDGE_KEY_EXPIRES}T00:00:00Z`) - Date.now()) / 86_400_000);
}

/** The operation ID from a 202's Location header (a bare ID, or a URL ending with it). */
function operationId(res) {
  const location = res.headers.get('location');
  if (!location) fail(`no Location header (HTTP ${res.status})`);
  return location.split('/').filter(Boolean).pop();
}

async function waitFor(url, what) {
  for (let i = 0; i < 60; i++) {
    const res = await fetch(url, { headers: auth });
    const text = await res.text();
    if (!res.ok && res.status !== 202) fail(`${what} status: HTTP ${res.status} ${text}`);
    const op = text ? JSON.parse(text) : {};
    if (op.status === 'Succeeded') return op;
    if (op.status === 'Failed') {
      const errors = (op.errors ?? []).map((e) => (typeof e === 'string' ? e : e.message)).join('; ');
      fail(`${what} failed: ${op.errorCode ?? ''} ${op.message ?? ''} ${errors}`.trim());
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  fail(`${what} still in progress after 5 minutes`);
}

function certificationNotes() {
  const doc = readFileSync(new URL('../docs/EDGE.md', import.meta.url), 'utf8');
  const notes = doc.split('## Notes for certification')[1]?.match(/```\n([\s\S]*?)\n```/)?.[1];
  if (!notes) fail('no certification notes in docs/EDGE.md (a ``` block under "## Notes for certification")');
  if (notes.length >= 2000) fail(`the certification notes are ${notes.length} characters; Edge takes under 2,000`);
  return notes;
}

const [command, wanted] = process.argv.slice(2);
const published = await publishedVersion();
const works = await credentialsWork();
const daysLeft = keyDaysLeft();
const keyLine = `API credentials: ${works ? 'OK' : 'REJECTED'}${daysLeft === null ? '' : `, key expires in ${daysLeft} days (${EDGE_KEY_EXPIRES})`}`;

if (command === 'status') {
  summary(`\`\`\`\npublished: ${published ?? 'none (not live yet)'}\n${keyLine}\n\`\`\``);
  if (!works) fail('Edge rejected the API credentials: create new ones in Partner Center (docs/EDGE.md → Updates).');
} else if (command === 'publish') {
  const version = wanted?.replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) fail('usage: publish X.Y.Z');
  console.log(`published: ${published ?? 'none'}\n${keyLine}`);
  if (!works) fail('Edge rejected the API credentials: create new ones in Partner Center (docs/EDGE.md → Updates).');
  if (published === version) {
    summary(`${version} is already published on Edge. Nothing to do.`);
    process.exit(0);
  }
  const notes = certificationNotes();

  const zipUrl = `https://github.com/${REPO}/releases/download/v${version}/botless-${version}.zip`;
  const zip = await fetch(zipUrl);
  if (!zip.ok) fail(`${zipUrl}: HTTP ${zip.status}. Is v${version} released?`);
  const body = Buffer.from(await zip.arrayBuffer());
  console.log(`uploading botless-${version}.zip (${body.length} bytes)`);

  const up = await fetch(`${PRODUCT}/submissions/draft/package`, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/zip' },
    body,
  });
  if (up.status !== 202) fail(`upload: HTTP ${up.status} ${await up.text()}`);
  await waitFor(`${PRODUCT}/submissions/draft/package/operations/${operationId(up)}`, 'upload');

  // Edge refuses this while an earlier submission is still in review (InProgressSubmission): the draft then holds
  // the new zip, but nothing is submitted until this workflow runs again once the review is over.
  const pub = await fetch(`${PRODUCT}/submissions`, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ notes }),
  });
  if (pub.status !== 202) fail(`publish: HTTP ${pub.status} ${await pub.text()}`);
  const op = await waitFor(`${PRODUCT}/submissions/operations/${operationId(pub)}`, 'submission');
  summary(`Submitted ${version} to Edge Add-ons: ${op.message ?? 'in review'}`);
} else {
  fail('usage: node scripts/edge.mjs status | publish X.Y.Z');
}
