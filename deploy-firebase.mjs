/**
 * Deploy ./dist to Firebase Hosting through the Hosting REST API
 * (no firebase-tools required).
 *
 * Auth:
 *   - FIREBASE_ACCESS_TOKEN env var, or
 *   - GCE metadata server when running inside Cloud Run / GCE, or
 *   - gcloud Application Default Credentials (local runs).
 *
 * Flow: create version -> populateFiles (SHA-256 of gzip content) -> upload
 * required gzip blobs -> finalize with cleanUrls config -> release to live.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = process.env.FIREBASE_PROJECT || 'worldatlas-web-2026';
const SITE = process.env.BRIEFLINE_SITE || process.env.FIREBASE_SITE || 'briefline-news';
const DIST = path.resolve(ROOT, 'dist');
const API = 'https://firebasehosting.googleapis.com/v1beta1';

// Hosting rules for the static site.
const CONFIG = {
  cleanUrls: true,
  headers: [
    // HTML must always revalidate so a new briefing appears immediately.
    {
      glob: '**',
      headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' },
    },
    // Versioned assets (CSS/JS/icons carry ?v=<hash> in their URLs).
    {
      glob: '/assets/**',
      headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
    },
    // Machine-readable feeds.
    {
      glob: '/news-feed.json',
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    },
    {
      glob: '/feed.xml',
      headers: { 'Cache-Control': 'public, max-age=300, must-revalidate' },
    },
    {
      glob: '/sitemap.xml',
      headers: { 'Cache-Control': 'public, max-age=1800' },
    },
  ],
};

async function getAuth() {
  if (process.env.FIREBASE_ACCESS_TOKEN) {
    return { token: process.env.FIREBASE_ACCESS_TOKEN.trim(), quotaProject: process.env.FIREBASE_QUOTA_PROJECT || '' };
  }

  const inCloud = Boolean(process.env.K_SERVICE || process.env.CLOUD_RUN_JOB || process.env.GCE_METADATA_HOST || process.env.NEWS_USE_METADATA_AUTH === '1');
  if (inCloud) {
    const host = process.env.GCE_METADATA_HOST || 'metadata.google.internal';
    const res = await fetch(`http://${host}/computeMetadata/v1/instance/service-accounts/default/token`, {
      headers: { 'Metadata-Flavor': 'Google' },
    });
    const body = await res.json();
    if (!res.ok || !body.access_token) throw new Error(`Metadata token error: ${JSON.stringify(body)}`);
    return { token: body.access_token, quotaProject: '' };
  }

  const adcPath =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    path.join(os.homedir(), 'AppData', 'Roaming', 'gcloud', 'application_default_credentials.json');
  if (!fs.existsSync(adcPath)) {
    throw new Error(`No credentials found at ${adcPath}. Run "gcloud auth application-default login" or set FIREBASE_ACCESS_TOKEN.`);
  }
  const adc = JSON.parse(fs.readFileSync(adcPath, 'utf8'));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: adc.refresh_token,
      client_id: adc.client_id,
      client_secret: adc.client_secret,
      scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/userinfo.email',
    }),
  });
  const body = await res.json();
  if (!res.ok || !body.access_token) throw new Error(`OAuth token error: ${JSON.stringify(body)}`);
  return { token: body.access_token, quotaProject: PROJECT };
}

function authHeaders(auth, extra = {}) {
  return {
    Authorization: `Bearer ${auth.token}`,
    ...(auth.quotaProject ? { 'x-goog-user-project': auth.quotaProject } : {}),
    ...extra,
  };
}

async function api(auth, method, url, body) {
  const res = await fetch(url.startsWith('http') ? url : `${API}${url}`, {
    method,
    headers: authHeaders(auth, body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const error = new Error(`${method} ${url} -> HTTP ${res.status}: ${text.slice(0, 800)}`);
    error.status = res.status;
    throw error;
  }
  return json;
}

function collectFiles(dir, base = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...collectFiles(path.join(dir, entry.name), rel));
    else out.push(rel);
  }
  return out;
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    throw new Error(`No static site found at ${DIST}. Run "node build-site.mjs" first.`);
  }

  const auth = await getAuth();
  console.log('[deploy] token acquired');

  const site = await api(auth, 'GET', `/projects/${PROJECT}/sites/${SITE}`);
  console.log(`[deploy] site: ${site.name} (${site.defaultUrl || 'default'})`);

  const version = await api(auth, 'POST', `/projects/${PROJECT}/sites/${SITE}/versions`, {
    status: 'CREATED',
    labels: { 'deployment-tool': 'briefline-static' },
  });
  const versionId = version.name.split('/').pop();
  console.log(`[deploy] created version ${versionId}`);

  // Hash every file exactly like firebase-tools: sha256 hex of gzip(level 9) bytes.
  const relFiles = collectFiles(DIST);
  const filesMap = {};
  const gzipByHash = new Map();
  for (const rel of relFiles) {
    const gz = zlib.gzipSync(fs.readFileSync(path.join(DIST, ...rel.split('/'))), { level: 9 });
    const hash = crypto.createHash('sha256').update(gz).digest('hex');
    filesMap[`/${rel}`] = hash;
    if (!gzipByHash.has(hash)) gzipByHash.set(hash, gz);
  }
  console.log(`[deploy] hashed ${relFiles.length} files (${gzipByHash.size} unique blobs)`);

  const populate = await api(auth, 'POST', `/projects/${PROJECT}/sites/${SITE}/versions/${versionId}:populateFiles`, {
    files: filesMap,
  });
  const uploadUrl = populate.uploadUrl;
  const required = populate.uploadRequiredHashes || [];
  console.log(`[deploy] populateFiles: ${required.length} blobs to upload`);
  if (required.length && !uploadUrl) throw new Error('populateFiles did not return an uploadUrl');

  // Upload required blobs (small concurrency).
  let uploaded = 0;
  const queue = [...required];
  const worker = async () => {
    for (;;) {
      const hash = queue.shift();
      if (!hash) return;
      const gz = gzipByHash.get(hash);
      if (!gz) throw new Error(`Missing local blob for hash ${hash}`);
      const res = await fetch(`${uploadUrl}/${hash}`, {
        method: 'POST',
        headers: authHeaders(auth, { 'Content-Type': 'application/octet-stream' }),
        body: gz,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`upload ${hash} -> HTTP ${res.status}: ${text.slice(0, 400)}`);
      }
      uploaded++;
      if (uploaded % 25 === 0) console.log(`[deploy] uploaded ${uploaded}/${required.length}`);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
  console.log(`[deploy] uploaded ${uploaded} blobs`);

  // Finalize version with Hosting config (cleanUrls + cache headers).
  const finalized = await api(
    auth,
    'PATCH',
    `/projects/${PROJECT}/sites/${SITE}/versions/${versionId}?updateMask=status,config`,
    { status: 'FINALIZED', config: CONFIG },
  );
  console.log(`[deploy] finalized version: status=${finalized.status} files=${finalized.fileCount ?? '?'}`);

  const versionName = `sites/${SITE}/versions/${versionId}`;
  const release = await api(
    auth,
    'POST',
    `/projects/${PROJECT}/sites/${SITE}/channels/live/releases?versionName=${encodeURIComponent(versionName)}`,
    { message: `Briefline static deploy ${new Date().toISOString()}` },
  );
  console.log(`[deploy] released to live channel: ${release.name}`);
  console.log(`[deploy] live at https://${SITE}.web.app`);
}

main().catch((error) => {
  console.error('[deploy] FAILED:', error.message);
  process.exit(1);
});
