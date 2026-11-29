import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const uiDir = path.join(rootDir, 'ui');
const releaseDir = path.join(uiDir, 'release');
const exePath = path.join(releaseDir, 'DejaMove 0.1.0.exe');
const stampPath = path.join(releaseDir, '.built-commit');

const APP_SOURCE_PREFIXES = [
  'core/',
  'ui/src/',
  'ui/electron/',
  'ui/public/',
  'ui/build/',
  'ui/package.json',
  'ui/package-lock.json',
  'ui/index.html',
  'ui/vite.config.ts',
];

function matchesAppSource(filePath) {
  return APP_SOURCE_PREFIXES.some((prefix) =>
    prefix.endsWith('/') ? filePath.startsWith(prefix) : filePath === prefix,
  );
}

function parseCliArgs(argv) {
  let force = false;
  let hookName = null;
  const positionals = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') {
      force = true;
    } else if (arg === '--hook' && i + 1 < argv.length) {
      hookName = argv[i + 1];
      i += 1;
    } else {
      positionals.push(arg);
    }
  }

  return {
    force,
    hookName,
    oldRev: positionals[0] ?? null,
    newRev: positionals[1] ?? null,
    flag: positionals[2] ?? null,
  };
}

function gitOutput(args) {
  try {
    return execFileSync('git', args, {
      cwd: rootDir,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

function isMidOperation() {
  const gitDirRaw = gitOutput(['rev-parse', '--git-dir']);
  if (!gitDirRaw) return false;
  const gitDir = path.resolve(rootDir, gitDirRaw);
  return (
    fs.existsSync(path.join(gitDir, 'rebase-merge')) ||
    fs.existsSync(path.join(gitDir, 'rebase-apply')) ||
    fs.existsSync(path.join(gitDir, 'MERGE_HEAD'))
  );
}

function runCommand(cmd, args, { shell = false } = {}) {
  execFileSync(cmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
    shell,
  });
}

function writeStamp(sha) {
  fs.mkdirSync(releaseDir, { recursive: true });
  fs.writeFileSync(stampPath, `${sha}\n`, 'utf-8');
}

function main() {
  if (process.env.DEJAMOVE_SKIP_AUTO_BUILD === '1') {
    return;
  }

  const { force, hookName, oldRev, newRev, flag } = parseCliArgs(process.argv.slice(2));

  if (hookName === 'post-checkout' && flag === '0') {
    return;
  }

  if (isMidOperation()) {
    return;
  }

  const headSha = gitOutput(['rev-parse', 'HEAD']);
  if (!headSha) {
    return;
  }

  const shortSha = headSha.slice(0, 7);
  const exeExists = fs.existsSync(exePath);

  if (!force && exeExists && fs.existsSync(stampPath)) {
    const builtSha = fs.readFileSync(stampPath, 'utf-8').trim();
    if (builtSha === headSha) {
      console.log(`DejaMove 0.1.0.exe is already up to date (${shortSha}).`);
      return;
    }
  }

  let prevRev = null;
  let curRev = null;
  if (hookName === 'post-checkout' && oldRev && newRev && !/^0+$/.test(oldRev)) {
    prevRev = oldRev;
    curRev = newRev;
  } else if (hookName === 'post-merge') {
    const origHead = gitOutput(['rev-parse', '--verify', '--quiet', 'ORIG_HEAD']);
    if (origHead && origHead !== headSha) {
      prevRev = origHead;
      curRev = headSha;
    }
  }

  let changedFiles = [];
  if (!force && exeExists && prevRev && curRev) {
    const diffOut = gitOutput(['diff', '--name-only', prevRev, curRev]);
    if (diffOut !== null) {
      changedFiles = diffOut.split(/\r?\n/).filter(Boolean);
      if (!changedFiles.some(matchesAppSource)) {
        writeStamp(headSha);
        console.log(
          `No app source files changed; DejaMove 0.1.0.exe stays up to date (${shortSha}).`,
        );
        return;
      }
    }
  }

  console.log(`Updating DejaMove 0.1.0.exe for commit ${shortSha}...`);

  try {
    const needsUiInstall =
      !fs.existsSync(path.join(uiDir, 'node_modules')) ||
      changedFiles.some((f) => f === 'ui/package.json' || f === 'ui/package-lock.json');

    if (needsUiInstall) {
      runCommand('npm', ['--prefix', 'ui', 'install'], {
        shell: process.platform === 'win32',
      });
    }

    if (!fs.existsSync(path.join(rootDir, 'core', 'build', 'CMakeCache.txt'))) {
      runCommand('cmake', ['-S', 'core', '-B', 'core/build']);
    }

    runCommand('cmake', [
      '--build',
      'core/build',
      '--config',
      'Release',
      '--target',
      'dejamove-core',
    ]);
    runCommand('npm', ['--prefix', 'ui', 'run', 'package:portable'], {
      shell: process.platform === 'win32',
    });

    writeStamp(headSha);
    console.log(`Updated DejaMove 0.1.0.exe to ${shortSha}.`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.warn(
      "Could not update DejaMove 0.1.0.exe (if DejaMove is running, close it and run 'npm run update:exe').",
    );
    console.warn(detail);
    if (!hookName) {
      process.exit(1);
    }
  }
}

main();
