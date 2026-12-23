/**
 * What state.ts needs only for an open SD card: tidying the names of a catalog, the health check, running a repair,
 * naming a folder from its tags. Loaded when a card opens (cardWork() in state.ts), not with the app: on a phone and
 * without an SD card nobody needs it, and it is a third of the start script (messung-web.md, M5).
 */
export { tidyFolder } from '../core/library/tidy';
export { checkHealth } from '../core/tonuino/health';
export { doneSteps, executePlan, touchedFolders } from '../core/tonuino/repair';
export { discoverFolder } from '../features/box/discover';
