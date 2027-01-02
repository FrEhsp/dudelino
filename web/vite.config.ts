import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { licenseFilePlugins } from './scripts/licenses.ts';
import { LICENSE_FILE_NAME } from '../src/features/help/licensefile.ts';
import { FONT_NOTICES } from '../src/features/help/notices.ts';
import { entryCount, releaseProblems, sourcesEnabled, type BuildTarget, type ReleaseEnv } from '../src/features/sources/release.ts';

// The licence texts of every bundled package, and of the Rust crates in the desktop app.
const licenses = licenseFilePlugins({ fileName: LICENSE_FILE_NAME, cargoManifest: fileURLToPath(new URL('../src-tauri/Cargo.toml', import.meta.url)), fonts: FONT_NOTICES });

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const ENV_PREFIX = ['VITE_', 'TAURI_ENV_'];

/**
 * The list that comes with the app (sources/snapshot/index-v1.json).
 * SOURCES_SNAPSHOT=off builds without it: an empty list takes its place
 * (sources/snapshot/leer.json), so a build without any list address has no
 * "Entdecken".
 */
function bundledList(): string {
  return process.env.SOURCES_SNAPSHOT === 'off' ? '../sources/snapshot/leer.json' : '../sources/snapshot/index-v1.json';
}

/** Entries of the list that comes with the app. */
function bundledEntries(): number {
  try {
    return entryCount(readFileSync(new URL(bundledList(), import.meta.url), 'utf8'));
  } catch {
    return 0;
  }
}

/**
 * Says whether a production build offers "Entdecken", and stops one that
 * does but lacks the settings it needs.
 * SOURCES_RELEASE_CHECK=off turns the stop into a warning, for test builds
 * only. When SOURCES_RELEASE_CHECK_REPORT names a file, the problems also go
 * there, one per line: the build scripts print them with what to do.
 */
function sourcesReleaseCheck(env: ReleaseEnv, target: BuildTarget, enabled: boolean, localList: boolean): Plugin {
  return {
    name: 'sources-release-check',
    apply: 'build',
    configResolved(config) {
      if (config.build.ssr || config.mode !== 'production') return;
      if (!enabled) {
        config.logger.info('Entdecken: aus (keine Liste dabei und keine Adresse für die Liste gesetzt).');
        return;
      }
      const problems = releaseProblems(env, target, localList);
      if (!problems.length) {
        config.logger.info('Entdecken: an.');
        return;
      }
      const text = `Entdecken: ${problems.join(' ')}`;
      if (process.env.SOURCES_RELEASE_CHECK === 'off') {
        config.logger.warn(`${text} (SOURCES_RELEASE_CHECK=off: nur für Testbuilds)`);
        return;
      }
      const report = process.env.SOURCES_RELEASE_CHECK_REPORT;
      if (report) writeFileSync(report, problems.map((p) => `${p}\n`).join(''));
      throw new Error(`${text} Für einen Testbuild ohne diese Angaben: SOURCES_RELEASE_CHECK=off.`);
    },
  };
}

/** What the web version (vite.bs.config.ts) and the Windows and the Mac app (vite.desk.config.ts) have in common. */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ROOT, ENV_PREFIX);
  // The Tauri CLI sets TAURI_ENV_PLATFORM while it builds or serves the front end for the desktop app.
  const target: BuildTarget = process.env.TAURI_ENV_PLATFORM ? 'desktop' : 'web';
  // The desktop app builds the list of "Entdecken" itself, at most once a day (src/core/sources/local.ts),
  // unless the build names another list (VITE_SOURCES_INDEX_URL, e.g. a preview).
  const localList = target === 'desktop' && !env.VITE_SOURCES_INDEX_URL?.trim();
  // "Entdecken" only with a list to show (src/features/sources/release.ts).
  const bundled = bundledEntries();
  const entdecken = sourcesEnabled(env, target, bundled, localList);
  return {
    plugins: [preact(), licenses.main, sourcesReleaseCheck(env, target, entdecken, localList)],
    publicDir: '../public',
    // Relative paths: the web app runs from any folder of a website (for example example.org/test/), not only from the top.
    base: './',
    clearScreen: false,
    envPrefix: ENV_PREFIX,
    resolve: {
      alias: [{ find: /^(?:\.\.\/)+sources\/snapshot\/index-v1\.json$/, replacement: fileURLToPath(new URL(bundledList(), import.meta.url)) }],
    },
    define: {
      // Only vite.desk.config.ts builds a desktop interface.
      __DESK__: JSON.stringify(''),
      __LOETPLAN__: JSON.stringify(''),
      // What only the desktop app can do stays out of the web build.
      __DESKTOP_BUILD__: JSON.stringify(target === 'desktop'),
      __SOURCES_ENABLED__: JSON.stringify(entdecken),
      // The desktop app builds the list of "Entdecken" itself (see localList above).
      __LOCAL_SOURCES__: JSON.stringify(localList),
      // A list comes with the app: "Entdecken" works from it also without an address for a newer list.
      __SOURCES_BUNDLED__: JSON.stringify(bundled > 0),
    },
    build: {
      target: 'es2022',
      sourcemap: true,
      // The maps carry no source text: they stay small, and the sources hold
      // texts of parts a build leaves out (desktop-only, "Entdecken").
      rolldownOptions: {
        output: {
          sourcemapExcludeSources: true,
          // What the first page needs comes as one file next to the entry; the other pages come as their own files.
          codeSplitting: { groups: [{ name: 'start', tags: ['$initial'] }] },
        },
      },
      chunkSizeWarningLimit: 2000,
    },
    worker: { format: 'es', plugins: licenses.worker, rolldownOptions: { output: { sourcemapExcludeSources: true } } },
  };
});
