'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const LOGS_DIR = process.env.LOCALCHAT_LOG_DIR || path.join(ROOT, 'logs');
const PID_FILE = path.join(LOGS_DIR, 'localchat.pid');
const LOG_FILE = path.join(LOGS_DIR, 'localchat.log');
const SERVER_FILE = path.join(ROOT, 'backend', 'server.js');
const FRONTEND_INDEX = path.join(ROOT, 'frontend', 'dist', 'index.html');

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';
const DISPLAY_HOST = HOST === '0.0.0.0' || HOST === '::' ? 'localhost' : HOST;
const HTTPS_ENABLED = /^(1|true|yes)$/i.test(process.env.HTTPS || '');
const EFFECTIVE_PORT = HTTPS_ENABLED ? Number(process.env.HTTPS_PORT) || PORT : PORT;
const BASE_URL = `${HTTPS_ENABLED ? 'https' : 'http'}://${DISPLAY_HOST}:${EFFECTIVE_PORT}`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readPid() {
  try {
    const value = Number(fs.readFileSync(PID_FILE, 'utf8').trim());
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function writePid(pid) {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  fs.writeFileSync(PID_FILE, `${pid}\n`, 'utf8');
}

function removePid() {
  try { fs.unlinkSync(PID_FILE); } catch (err) { if (err.code !== 'ENOENT') throw err; }
}

function isAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err.code === 'EPERM') return true; // exists, but this user cannot signal it
    return false;
  }
}

const http = require('node:http');
const https = require('node:https');

function health() {
  // Self-signed certs are expected here, so verification is skipped.
  return new Promise((resolve) => {
    const lib = HTTPS_ENABLED ? https : http;
    const req = lib.get(`${BASE_URL}/api/health`, { rejectUnauthorized: false, timeout: 2000 }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve(null);
        try { resolve(JSON.parse(data)); } catch { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

function printStatus(pid, healthData, startedByDaemon = Boolean(pid)) {
  console.log(`LocalChat daemon status`);
  console.log(`  URL:        ${BASE_URL}`);
  console.log(`  PID:        ${pid || '-'}`);
  console.log(`  Process:    ${pid ? (isAlive(pid) ? 'running' : 'not running') : 'not started'}`);
  console.log(`  Source:     ${startedByDaemon ? 'daemon PID file' : 'responding server (no daemon PID)'}`);
  console.log(`  API health: ${healthData ? 'reachable' : 'unreachable'}`);
  console.log(`  Ollama:     ${healthData ? (healthData.ollamaReachable ? 'reachable' : 'unreachable') : '-'}`);
  if (healthData?.ollamaVersion) console.log(`  Ollama ver: ${healthData.ollamaVersion}`);
  console.log(`  Logs:       ${LOG_FILE}`);
  if (healthData?.error) console.log(`  Error:      ${healthData.error}`);
}

async function start() {
  fs.mkdirSync(LOGS_DIR, { recursive: true });

  const existingPid = readPid();
  if (existingPid && isAlive(existingPid)) {
    printStatus(existingPid, await health(), true);
    return;
  }
  if (existingPid) removePid();

  const alreadyResponding = await health();
  if (alreadyResponding) {
    printStatus(null, alreadyResponding, false);
    console.log('Stop the existing server first, or use the existing instance.');
    return;
  }

  if (!fs.existsSync(FRONTEND_INDEX)) {
    console.error(`Frontend build not found at ${FRONTEND_INDEX}`);
    console.error('Run `npm run build` first, or use `npm run daemon`.');
    process.exitCode = 1;
    return;
  }

  const logFd = fs.openSync(LOG_FILE, 'a');
  let child;
  try {
    child = spawn(process.execPath, [SERVER_FILE], {
      cwd: ROOT,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
      env: { ...process.env, NODE_ENV: 'production' },
    });
    child.unref();
  } finally {
    fs.closeSync(logFd);
  }

  if (!child?.pid) throw new Error('Failed to spawn LocalChat daemon');
  writePid(child.pid);

  console.log(`Started LocalChat daemon (PID ${child.pid})`);
  console.log(`URL:  ${BASE_URL}`);
  console.log(`Logs: ${LOG_FILE}`);

  let ready = false;
  for (let i = 0; i < 150; i++) {   // allow slow disks / network shares to start
    if (!isAlive(child.pid)) break;
    if (await health()) { ready = true; break; }
    await sleep(200);
  }

  if (!ready) {
    console.log('Server is still starting or failed to start; check the log output.');
  } else {
    const healthData = await health();
    if (healthData && !healthData.ollamaReachable) {
      console.log('LocalChat is reachable; Ollama is not reachable yet.');
      if (healthData.error) console.log(healthData.error);
    }
  }
}

async function stop() {
  const pid = readPid();
  if (!pid) {
    const responding = await health();
    if (responding) console.log('LocalChat is responding, but no daemon PID file exists; stop that server in its terminal/service.');
    else console.log('LocalChat daemon is not running.');
    return;
  }

  if (!isAlive(pid)) {
    removePid();
    console.log(`Removed stale PID file; daemon process ${pid} is not running.`);
    return;
  }

  process.kill(pid, 'SIGTERM');

  for (let i = 0; i < 50; i++) {
    if (!isAlive(pid)) break;
    await sleep(100);
  }

  removePid();
  console.log(`Stopped LocalChat daemon (PID ${pid}).`);
  if (isAlive(pid)) console.log('Process still appears alive; inspect it with your system process tools.');
}

async function status() {
  const pid = readPid();
  const healthData = await health();
  printStatus(pid, healthData, Boolean(pid));
}

async function main() {
  const command = process.argv[2] || 'start';

  if (command === 'start') await start();
  else if (command === 'stop') await stop();
  else if (command === 'restart') { await stop(); await start(); }
  else if (command === 'status') await status();
  else {
    console.error('Usage: node scripts/daemon.js [start|stop|restart|status]');
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('LocalChat daemon command failed:', err);
  process.exitCode = 1;
});
