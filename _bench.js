import { createDictionaryStore } from "/features/dictionary/dictionaryStore.js";
import { createDictionaryService } from "/features/dictionary/dictionaryService.js";

const DB_NAME = `kreader-bench-${Date.now()}`;

async function deleteDb() {
  await new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = resolve;
    req.onerror = resolve;
    req.onblocked = resolve;
  });
}

function makeEntries(count, id) {
  const out = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const term = `palabra${i}`;
    out[i] = {
      id: `${id}:${i}`,
      dictionaryId: id,
      term,
      reading: term,
      definitions: [`Definición de prueba para ${term}`],
      tags: [],
      definitionTags: [],
      rules: [],
      score: 0,
      sequence: i,
      sourceIndex: i,
    };
  }
  return out;
}

async function putLegacy(store, count, id = "dict-legacy") {
  const entries = makeEntries(count, id);
  const meta = {
    id,
    title: "Bench legacy",
    format: "json",
    sourceLanguage: "es",
    targetLanguage: "es",
    entryCount: count,
    kanjiCount: 0,
    enabled: true,
    importedAt: 1,
  };
  const t0 = performance.now();
  await store.putDictionaryData(meta, entries, []);
  const writeMs = performance.now() - t0;
  return { meta, writeMs };
}

async function timed(fn) {
  const t0 = performance.now();
  const value = await fn();
  return { ms: Math.round((performance.now() - t0) * 10) / 10, value };
}

async function run() {
  const out = document.getElementById("out");
  const log = (line) => {
    out.textContent += `\n${line}`;
    console.log(line);
  };
  log(`start db=${DB_NAME}`);
  const store = createDictionaryStore({ indexedDB, databaseName: DB_NAME });
  const service = createDictionaryService({ store });
  const count = Number(new URLSearchParams(location.search).get("n")) || 200000;
  log("store-ready");
  const { writeMs } = await putLegacy(store, count);
  log(`entries=${count} writeMs=${writeMs}`);

  // First lookup on an old dictionary before background migration.
  {
    const t = await timed(() => service.lookup("palabra12345"));
    log(`first_legacy_scan_exact ms=${t.ms} results=${t.value.results.length}`);
  }
  {
    const t = await timed(() => service.lookup("palabra99999"));
    log(`second_legacy_scan_exact ms=${t.ms} results=${t.value.results.length}`);
  }
  {
    store.close();
    const store2 = createDictionaryStore({ indexedDB, databaseName: DB_NAME });
    const service2 = createDictionaryService({ store: store2 });
    const t = await timed(() => service2.lookup("palabra12345"));
    log(`cold_page_legacy_scan_exact ms=${t.ms} results=${t.value.results.length}`);
    const pre = await timed(() => service2.prewarm());
    log(`cold_page_prewarm_migrate ms=${pre.ms}`);
    const t2 = await timed(() => service2.lookup("palabra12345"));
    log(`post_migration_exact ms=${t2.ms} results=${t2.value.results.length}`);
    const t3 = await timed(() => service2.lookup("palabra1234"));
    log(`post_migration_prefix ms=${t3.ms} results=${t3.value.results.length}`);
    const t4 = await timed(() => service2.lookup("labra12345"));
    log(`post_migration_contains ms=${t4.ms} results=${t4.value.results.length}`);
    const t5 = await timed(() => store2.getEntries("dict-legacy"));
    log(`post_migration_getEntries_ms=${t5.ms} entries=${t5.value.length}`);
    store2.close();
  }
  log("DONE");
}

run().catch((error) => {
  document.getElementById("out").textContent += `\nERROR ${error?.stack || error}`;
});
