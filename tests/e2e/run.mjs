/**
 * All browser checks of the Paket mode in one go (see lib.mjs for how to
 * start them). Exits with 1 when one check failed.
 */
import { boxtest } from './boxtest.mjs';
import { checkMistakes } from './check-mistakes.mjs';
import { directMode } from './direct-mode.mjs';
import { dropFlow } from './drop.mjs';
import { failed, launch } from './lib.mjs';
import { firmware } from './firmware.mjs';
import { folderLoudness } from './folder-loudness.mjs';
import { handheld } from './handheld.mjs';
import { handheldQuer } from './handheld-quer.mjs';
import { hoerspiel } from './hoerspiel.mjs';
import { loetplan } from './loetplan.mjs';
import { loetplanAlle } from './loetplan-alle.mjs';
import { loetplanHandy } from './loetplan-handy.mjs';
import { memoryMode } from './memory-mode.mjs';
import { mergedFeatures } from './merged-features.mjs';
import { packageFlow } from './package-flow.mjs';
import { packageGuards } from './package-guards.mjs';
import { pageEdges } from './page-edges.mjs';
import { player } from './player.mjs';
import { remember } from './remember.mjs';
import { allScreens } from './screens.mjs';
import { serialFake } from './serial-fake.mjs';
import { stickerAhead } from './sticker-ahead.mjs';
import { stickerMove } from './sticker-move.mjs';
import { swapFolders } from './swap-folders.mjs';
import { waitingPackage } from './waiting-package.mjs';
import { workshopPackage } from './workshop-package.mjs';
import { stickerZoom } from './sticker-zoom.mjs';

const flows = [packageFlow, checkMistakes, waitingPackage, workshopPackage, loetplan, loetplanHandy, loetplanAlle, firmware, boxtest, dropFlow, memoryMode, mergedFeatures, packageGuards, swapFolders, serialFake, directMode, folderLoudness, stickerMove, stickerAhead, stickerZoom, player, hoerspiel, remember, handheld, handheldQuer, pageEdges, allScreens];

const browser = await launch();
try {
  // E2E_ONLY=packageFlow,player runs only those.
  const only = process.env.E2E_ONLY?.split(',').filter(Boolean);
  for (const flow of only ? flows.filter((f) => only.includes(f.name)) : flows) {
    try {
      await flow(browser);
    } catch (e) {
      console.log(`  FAIL ${flow.name} stopped: ${e instanceof Error ? e.message.split('\n').slice(0, 3).join(' | ') : String(e)}`);
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
const n = failed();
console.log(n || process.exitCode ? `\n${n} check(s) failed.` : '\nAll checks passed.');
process.exit(n || process.exitCode ? 1 : 0);
