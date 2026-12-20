'use strict';

/**
 * Start/stop DynamoDB Local for development and tests.
 *
 * Docker is often unavailable on judge/CI machines, so we use the Java build
 * instead. The first run downloads ~50 MB from AWS.
 */

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const http = require('http');
const https = require('https');

const ROOT = path.resolve(__dirname, '..');
const LOCAL_DIR = path.join(ROOT, '.dynamodb');
const JAR_PATH = path.join(LOCAL_DIR, 'DynamoDBLocal.jar');
const PID_FILE = path.join(LOCAL_DIR, 'dynamodb-local.pid');
const LOG_FILE = path.join(LOCAL_DIR, 'dynamodb-local.log');
const DOWNLOAD_URL = 'https://dynamodb-local.s3.us-west-2.amazonaws.com/dynamodb_local_latest.tar.gz';
const PORT = Number(process.env.DYNAMODB_PORT || 8000);

function ensureDir() {
  fs.mkdirSync(LOCAL_DIR, { recursive: true });
}

function request(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Too many redirects'));
    const client = url.startsWith('https') ? https : http;
    client
      .get(url, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return resolve(request(res.headers.location, redirects + 1));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`Download failed with HTTP ${res.statusCode}`));
        }
        resolve(res);
      })
      .on('error', reject);
  });
}

async function downloadJar() {
  if (fs.existsSync(JAR_PATH)) return;
  ensureDir();
  console.log('[db] Downloading DynamoDB Local (first run only)...');
  const res = await request(DOWNLOAD_URL);
  const tarPath = path.join(LOCAL_DIR, 'dynamodb_local.tar.gz');
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(tarPath);
    res.pipe(out);
    out.on('finish', resolve);
    out.on('error', reject);
  });
  console.log('[db] Extracting...');
  // Windows 10+ ships bsdtar; macOS/Linux have tar too.
  const result = spawnSync('tar', ['-xzf', tarPath, '-C', LOCAL_DIR], { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error('Could not extract DynamoDB Local. Install tar or extract manually into .dynamodb/');
  }
  fs.rmSync(tarPath, { force: true });
  if (!fs.existsSync(path.join(LOCAL_DIR, 'DynamoDBLocal_lib'))) {
    throw new Error('DynamoDB Local extraction looks incomplete (missing DynamoDBLocal_lib).');
  }
}

function isPortOpen(port = PORT) {
  return new Promise((resolve) => {
    const socket = new (require('net').Socket)();
    socket.setTimeout(500);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(false));
    socket.connect(port, '127.0.0.1');
  });
}

function isPidRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForReady(timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await isPortOpen()) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function start({ detached = false } = {}) {
  if (await isPortOpen()) {
    console.log(`[db] DynamoDB Local already listening on ${PORT}.`);
    return;
  }
  await downloadJar();

  const args = [
    `-Djava.library.path=${path.join(LOCAL_DIR, 'DynamoDBLocal_lib')}`,
    '-jar',
    JAR_PATH,
    '-inMemory',
    '-sharedDb',
    '-port',
    String(PORT),
  ];

  if (!detached) {
    // Foreground is the friendly default: logs stay visible and Ctrl+C stops it.
    console.log(`[db] Starting DynamoDB Local on http://localhost:${PORT} (Ctrl+C to stop)...`);
    const child = spawn('java', args, { cwd: LOCAL_DIR, stdio: 'inherit' });
    child.on('exit', (code) => {
      process.exit(code ?? 0);
    });
    return;
  }

  ensureDir();
  console.log('[db] Starting DynamoDB Local in the background...');
  const out = fs.openSync(LOG_FILE, 'a');
  const child = spawn('java', args, {
    cwd: LOCAL_DIR,
    detached: true,
    stdio: ['ignore', out, out],
  });
  child.unref();
  fs.writeFileSync(PID_FILE, String(child.pid));

  if (!(await waitForReady())) {
    throw new Error(`DynamoDB Local did not become ready. See ${LOG_FILE}`);
  }
  console.log(`[db] Ready on http://localhost:${PORT} (pid ${child.pid}).`);
}

async function stop() {
  if (!fs.existsSync(PID_FILE)) {
    console.log('[db] No PID file; nothing to stop.');
    return;
  }
  const pid = Number(fs.readFileSync(PID_FILE, 'utf8'));
  if (pid && isPidRunning(pid)) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(pid), '/F'], { stdio: 'inherit' });
    } else {
      process.kill(pid);
    }
    console.log(`[db] Stopped pid ${pid}.`);
  } else {
    console.log('[db] Process was not running.');
  }
  fs.rmSync(PID_FILE, { force: true });
}

async function ensureRunning() {
  if (await isPortOpen()) return false; // already running
  await start({ detached: true });
  return true;
}

module.exports = { start, stop, ensureRunning, isPortOpen, PORT, LOCAL_DIR };

if (require.main === module) {
  const command = process.argv[2] || 'start';
  if (command === 'stop') {
    stop().catch((error) => {
      console.error('[db]', error.message);
      process.exit(1);
    });
  } else {
    start({ detached: process.argv.includes('--detached') }).catch((error) => {
      console.error('[db]', error.message);
      process.exit(1);
    });
  }
}
