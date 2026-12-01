// Emberwick: The Last Lantern — a make.fun best-survival-game entry (Node 22,
// standard library only). The game is this directory's game/ folder: plain static
// files a desktop browser loads offline (game/index.html and its ES modules, no
// library, no network request). This program hands it in: it copies game/ and
// screenshots/ from beside this file to /output and writes /output/dossier.json,
// the summary the judge reads, with the vendored make.fun library.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's own caps: game/ at most 993 files and 48 MiB, screenshots at most
// 4 files of 256 KiB each, dossier text at most 160 KiB.
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  const shots = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).sort();
  const gameFiles = readdirSync(join(out, 'game'), { recursive: true });
  console.log(`dossier written: ${shots.length} screenshots, ${gameFiles.length} game entries`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  // List the plain facts a refusal usually comes from, so a local run can fix it.
  try {
    const shots = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.'));
    for (const name of shots) {
      const bytes = statSync(join(out, 'screenshots', name)).size;
      if (bytes > 262144) console.error(`  screenshots/${name} is ${bytes} bytes (max 262144)`);
    }
    if (shots.length > 4) console.error(`  screenshots/ has ${shots.length} files (max 4)`);
  } catch { /* screenshots dir missing: the error above already says so */ }
  process.exitCode = 1;
}
