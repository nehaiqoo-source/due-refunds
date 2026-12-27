import './mail.mjs';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const options = {cwd: root, stdio: 'inherit'};
const children = new Set([
  spawn(process.execPath, ['scripts/connected-local.mjs'], options),
  spawn('python3', ['start.py'], options),
  spawn(process.execPath, ['scripts/local-router.mjs'], options)
]);
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  }
  const timer = setTimeout(() => {
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
  }, 5000);
  Promise.all([...children].map(child => new Promise(resolve => {
    if (child.exitCode !== null || child.signalCode !== null) resolve();
    else {
      child.once('exit', resolve);
      child.once('error', resolve);
    }
  }))).then(() => {
    clearTimeout(timer);
    process.exit(code);
  });
}

for (const child of children) {
  child.on('error', error => {
    console.error(error.message);
    children.delete(child);
    stop(1);
  });
  child.on('exit', (code, signal) => {
    children.delete(child);
    if (!stopping) stop(code || 1);
  });
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
