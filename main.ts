// Ember Maze — Lantern Run: entry packager for the make.fun maze bounty.
//
// Run with Node 22, standard library only:
//   MAKEFUN_OUTPUT_DIR=out node main.ts
// In the grader the output directory is /output. This program copies the
// static game (game/) and the entry screenshots (screenshots/) into the
// output directory, then asks the vendored make.fun library to summarise
// the bundle as dossier.json — the file the judge reads. The copy is a
// plain byte-for-byte tree copy and the dossier contains no timestamps or
// randomness, so repeated runs produce identical output bytes.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const entryRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Caps published for this competition: the dossier text budget, at most
// four screenshots of 256 KiB each, and the game tree limits (993 entries,
// 48 MiB total, paths up to 1000 bytes).
const competitionCaps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTreeIntoOutput(folderName: string): void {
  const source = join(entryRoot, folderName);
  const destination = join(outputDir, folderName);
  mkdirSync(destination, { recursive: true });
  if (existsSync(source)) {
    cpSync(source, destination, { recursive: true });
  }
}

function packageEntry(): void {
  mkdirSync(outputDir, { recursive: true });
  copyTreeIntoOutput('game');
  copyTreeIntoOutput('screenshots');

  let dossierText: string;
  try {
    dossierText = buildDossier(outputDir, competitionCaps);
  } catch (error) {
    if (error instanceof DossierError) {
      console.error('Ember Maze packaging refused: ' + error.message);
      console.error(
        'Check the caps: <=4 screenshots of <=256 KiB, game/ within ' +
          '993 entries and 48 MiB, game/index.html present.'
      );
      process.exitCode = 1;
      return;
    }
    throw error;
  }
  writeFileSync(join(outputDir, 'dossier.json'), dossierText);
  console.log(
    'Ember Maze packaged into ' + outputDir +
      ' (game/, screenshots/, dossier.json ' + dossierText.length + ' bytes).'
  );
}

packageEntry();
