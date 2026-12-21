#!/usr/bin/env node
/**
 * Briefline news auto-update orchestrator.
 *
 * One run = fetch publisher feeds (conditional GET) → if stories changed (or
 * the IST date rolled over, or --force): build the static site → deploy to
 * Firebase Hosting. Safe to call every few minutes from Task Scheduler:
 *   - a lock file prevents overlapping runs (stale locks are reclaimed)
 *   - a SHA-1 of news-archive.json vs. the last deployed hash decides whether
 *     a rebuild/deploy is needed, so a failed deploy is retried next run
 *   - nothing is published when no new story arrived
 *
 * Firebase Hosting (briefline-news.web.app) is the primary, AdSense-reviewed
 * property. The same build is then mirrored to Cloudflare Pages
 * (briefline-news.pages.dev) as a best-effort step: a Cloudflare failure is
 * logged but never fails the run, so the Firebase site stays safe.
 *
 * Usage:
 *   node update-site.mjs            # incremental (deploy only when changed)
 *   node update-site.mjs --force    # always fetch, build and deploy
 *
 * Env:
 *   BRIEFLINE_CF=off                # skip the Cloudflare Pages mirror
 *   BRIEFLINE_CF_PROJECT=<name>     # override the Pages project (default briefline-news)
 *
 * Files: update.lock (transient), update.log, update-status.json,
 *        deploy-state.json, build-summary.json.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const LOCK_FILE = path.join(ROOT, 'update.lock');
const LOG_FILE = path.join(ROOT, 'update.log');
const STATUS_FILE = path.join(ROOT, 'update-status.json');
const DEPLOY_STATE_FILE = path.join(ROOT, 'deploy-state.json');
const BUILD_SUMMARY_FILE = path.join(ROOT, 'build-summary.json');
const ARCHIVE_FILE = path.join(ROOT, 'news-archive.json');
const DIST_INDEX = path.join(ROOT, 'dist', 'index.html');

const LOCK_STALE_MS = 15 * 60 * 1000;
const LOG_MAX_BYTES = 512 * 1024;
const IST_OFFSET_MS = 330 * 60 * 1000;
const FORCE = process.argv.includes('--force');
const CF_PROJECT = process.env.BRIEFLINE_CF_PROJECT || 'briefline-news';
const CF_ENABLED = String(process.env.BRIEFLINE_CF || '').toLowerCase() !== 'off';

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > LOG_MAX_BYTES) {
      const backup = `${LOG_FILE}.1`;
      fs.rmSync(backup, { force: true });
      fs.renameSync(LOG_FILE, backup);
    }
    fs.appendFileSync(LOG_FILE, `${line}\n`);
  } catch {
    // logging must never break the pipeline
  }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function tail(text, lines) {
  return (text || '')
    .trim()
    .split(/\r?\n/)
    .slice(-lines)
    .join('\n');
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function acquireLock() {
  try {
    const raw = fs.readFileSync(LOCK_FILE, 'utf8');
    const info = JSON.parse(raw);
    const ageMs = Date.now() - (Date.parse(info.startedAt) || fs.statSync(LOCK_FILE).mtimeMs);
    if (ageMs < LOCK_STALE_MS && pidAlive(Number(info.pid))) {
      return { ok: false, holder: `pid ${info.pid}, started ${info.startedAt}`, ageSec: Math.round(ageMs / 1000) };
    }
    fs.rmSync(LOCK_FILE, { force: true });
  } catch {
    // no lock (or unreadable) → create one below
  }
  fs.writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  return { ok: true };
}

function run(command, args, { timeoutMs = 300000, env } = {}) {
  const started = Date.now();
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  return {
    ok: !result.error && result.status === 0,
    status: result.status,
    error: result.error,
    output,
    ms: Date.now() - started,
  };
}

function istToday() {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Mirror dist/ to Cloudflare Pages. Best-effort: never throws, never fails the
 * run. Runs through cmd.exe so npx resolves on Windows without a shell.
 */
function deployCloudflare() {
  const started = Date.now();
  if (!CF_ENABLED) {
    return { ok: true, skipped: true, status: 0, output: '', url: '', ms: 0 };
  }
  // Relative "dist" on purpose: cmd.exe + the npx shim mangle quoted absolute
  // paths containing spaces ("Default Project"), so keep the argument bare.
  const command = `npx --yes wrangler pages deploy dist --project-name=${CF_PROJECT} --branch=main --commit-dirty=true`;
  let result;
  try {
    result = spawnSync('cmd.exe', ['/d', '/s', '/c', command], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 240000,
      killSignal: 'SIGKILL',
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', CI: '1' },
    });
  } catch (err) {
    return { ok: false, status: null, error: err, output: '', url: '', ms: Date.now() - started };
  }
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  const url = (output.match(/https:\/\/[a-z0-9-]+\.briefline-news\.pages\.dev/i) || [])[0] || '';
  return {
    ok: !result.error && result.status === 0 && /Deployment complete/i.test(output),
    status: result.status,
    error: result.error,
    output,
    url: url || `https://${CF_PROJECT}.pages.dev`,
    ms: Date.now() - started,
  };
}

function archiveHash() {
  try {
    return crypto.createHash('sha1').update(fs.readFileSync(ARCHIVE_FILE)).digest('hex');
  } catch {
    return '';
  }
}

function writeStatus(status) {
  try {
    fs.writeFileSync(STATUS_FILE, `${JSON.stringify(status, null, 2)}\n`);
  } catch {
    // ignore status write failures
  }
}

function writeDeployState(state) {
  try {
    fs.writeFileSync(DEPLOY_STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
  } catch {
    // ignore state write failures
  }
}

/** Run the Cloudflare mirror and log its output; never throws. */
function runCloudflareMirror() {
  const cf = deployCloudflare();
  if (cf.skipped) {
    log('  cf| skipped (BRIEFLINE_CF=off)');
    return cf;
  }
  for (const line of cf.output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/Uploading|Success! Uploaded|Deployment complete|Deploying|ERROR|error occurred|Authentication/i.test(trimmed)) {
      log(`  cf| ${trimmed}`);
    }
  }
  if (cf.ok) {
    log(`  cf| live at https://${CF_PROJECT}.pages.dev (deployment ${cf.url}; ${Math.round(cf.ms / 1000)}s)`);
  } else {
    log(`WARN: Cloudflare Pages deploy failed (status ${cf.status}${cf.error ? `, ${cf.error.message}` : ''}) — Firebase site is live and unaffected; will retry on the next run`);
    log(tail(cf.output, 10));
  }
  return cf;
}

async function main() {
  const lock = acquireLock();
  if (!lock.ok) {
    log(`skip: another update is already running (${lock.holder}, ${lock.ageSec}s)`);
    return 0;
  }

  const started = Date.now();
  try {
    log(`run start${FORCE ? ' (--force)' : ''} pid=${process.pid}`);

    // 1. Fetch feeds (conditional GET) and update the archive.
    const fetchStep = run(process.execPath, ['fetch-news.mjs'], { timeoutMs: 120000 });
    for (const line of fetchStep.output.split(/\r?\n/).filter(Boolean)) log(`  fetch| ${line}`);
    if (!fetchStep.ok) {
      log(`ERROR: fetch-news failed (status ${fetchStep.status}${fetchStep.error ? `, ${fetchStep.error.message}` : ''}); aborting`);
      writeStatus({ ranAt: new Date().toISOString(), ok: false, stage: 'fetch', error: fetchStep.error?.message || `status ${fetchStep.status}`, ms: Date.now() - started });
      return 1;
    }
    const newItems = Number((fetchStep.output.match(/^NEW_ITEMS=(\d+)\s*$/m) || [])[1] ?? 0);

    // 2. Rebuild + deploy only when stories changed, the IST date rolled over,
    //    or a previous deploy failed.
    const hash = archiveHash();
    const today = istToday();
    const deployed = readJson(DEPLOY_STATE_FILE, {});
    const dateChanged = Boolean(deployed.builtForDate) && deployed.builtForDate !== today;
    const dataChanged = Boolean(hash) && deployed.archiveHash !== hash;
    const needsDeploy = FORCE || !fs.existsSync(DIST_INDEX) || dateChanged || dataChanged;
    if (!needsDeploy) {
      const cfPrevious = deployed.cloudflare || 'pending';
      if (CF_ENABLED && cfPrevious !== 'deployed' && fs.existsSync(DIST_INDEX)) {
        // Firebase is already current; only the Cloudflare mirror is behind
        // (last attempt failed or was interrupted). Retry it by itself.
        log(`no story changes: archive matches deployed version ${deployed.version || '?'} for ${today}; Cloudflare mirror is ${cfPrevious === 'failed' ? 'behind after a failed attempt' : 'not yet synced'} — retrying mirror only`);
        const mirror = runCloudflareMirror();
        const cfState = mirror.ok ? 'deployed' : 'failed';
        writeDeployState({
          ...deployed,
          cloudflare: cfState,
          cloudflareDeployment: mirror.url || '',
          cloudflareAt: new Date().toISOString(),
        });
        writeStatus({
          ranAt: new Date().toISOString(),
          ok: true,
          deployed: false,
          newItems: 0,
          today,
          version: deployed.version || '',
          cloudflare: cfState,
          cloudflareUrl: `https://${CF_PROJECT}.pages.dev`,
          ms: Date.now() - started,
        });
        return 0;
      }
      log(`no changes: NEW_ITEMS=0, archive matches deployed version ${deployed.version || '?'} for ${today} (${Math.round((Date.now() - started) / 1000)}s)`);
      writeStatus({
        ranAt: new Date().toISOString(),
        ok: true,
        deployed: false,
        newItems: 0,
        today,
        version: deployed.version || '',
        cloudflare: cfPrevious,
        cloudflareUrl: `https://${CF_PROJECT}.pages.dev`,
        ms: Date.now() - started,
      });
      return 0;
    }
    log(`changes detected: NEW_ITEMS=${newItems}${FORCE ? ', forced' : ''}${dateChanged ? `, new IST date ${today}` : ''}${dataChanged ? ', archive changed' : ''}`);

    // 3. Build the static site.
    const build = run(process.execPath, ['build-site.mjs'], { timeoutMs: 120000 });
    for (const line of build.output.split(/\r?\n/).filter(Boolean)) log(`  build| ${line}`);
    if (!build.ok) {
      log(`ERROR: build-site failed (status ${build.status}${build.error ? `, ${build.error.message}` : ''})`);
      log(tail(build.output, 20));
      writeStatus({ ranAt: new Date().toISOString(), ok: false, stage: 'build', error: build.error?.message || `status ${build.status}`, ms: Date.now() - started });
      return 1;
    }

    // 4. Deploy to Firebase Hosting (briefline-news).
    const dep = run(process.execPath, ['deploy-firebase.mjs'], { timeoutMs: 300000 });
    for (const line of dep.output.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (/token acquired|site:|created version|uploaded \d+\/\d+|uploaded \d+ blobs|finalized version|released to live|live at|FAILED|ERROR/i.test(trimmed)) {
        log(`  deploy| ${trimmed}`);
      }
    }
    if (!dep.ok) {
      log(`ERROR: deploy-firebase failed (status ${dep.status}${dep.error ? `, ${dep.error.message}` : ''})`);
      log(tail(dep.output, 15));
      writeStatus({ ranAt: new Date().toISOString(), ok: false, stage: 'deploy', error: dep.error?.message || `status ${dep.status}`, ms: Date.now() - started });
      return 1;
    }
    const version = (dep.output.match(/created version ([a-z0-9]+)/i) || [])[1] ?? '';
    const summary = readJson(BUILD_SUMMARY_FILE, {});
    const state = {
      archiveHash: hash,
      version,
      builtForDate: today,
      builtAt: summary.builtAt || '',
      deployedAt: new Date().toISOString(),
      todayStories: summary.todayStories ?? null,
      pastDays: summary.pastDays ?? null,
      pages: summary.pages ?? null,
      files: summary.files ?? null,
      newItems,
      // "pending" until the Cloudflare mirror step below finishes; a crash or
      // failure leaves it retryable on the next run without touching Firebase.
      cloudflare: CF_ENABLED ? 'pending' : 'skipped',
      cloudflareDeployment: '',
      cloudflareAt: '',
    };
    writeDeployState(state);
    log(`DONE: deployed version ${version || '?'} — NEW_ITEMS=${newItems}, ${summary.todayStories ?? '?'} stories today, ${summary.pages ?? '?'} pages, ${summary.files ?? '?'} files, ${Math.round((Date.now() - started) / 1000)}s`);

    // 5. Mirror the same build to Cloudflare Pages. Best-effort only: the
    //    Firebase deploy above already succeeded, so nothing here can take the
    //    live (AdSense-reviewed) site down.
    const cf = runCloudflareMirror();
    state.cloudflare = cf.skipped ? 'skipped' : cf.ok ? 'deployed' : 'failed';
    state.cloudflareDeployment = cf.url || '';
    state.cloudflareAt = new Date().toISOString();
    writeDeployState(state);

    writeStatus({
      ranAt: new Date().toISOString(),
      ok: true,
      deployed: true,
      newItems,
      today,
      version,
      todayStories: summary.todayStories ?? null,
      cloudflare: state.cloudflare,
      cloudflareUrl: `https://${CF_PROJECT}.pages.dev`,
      ms: Date.now() - started,
    });
    return 0;
  } catch (err) {
    log(`ERROR: ${err?.message || err}`);
    writeStatus({ ranAt: new Date().toISOString(), ok: false, stage: 'unexpected', error: err?.message || String(err), ms: Date.now() - started });
    return 1;
  } finally {
    try {
      fs.rmSync(LOCK_FILE, { force: true });
    } catch {
      // ignore
    }
  }
}

process.exitCode = await main();
