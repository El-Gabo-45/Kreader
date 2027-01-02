import initSqlJs from "sql.js";
import sqlWasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { strToU8, zipSync } from "fflate";

const BASIC_MODEL_ID = 1700000000001;
const DEFAULT_DECK_ID = 1;
const KREADER_DECK_ID = 1700000000002;
const DECK_CONFIG_ID = 1;
const DECK_NAME = "Kreader::Vocabulary";

let sqlPromise;

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function answerFor(card) {
  return [
    card.definition && `<div>${escapeHtml(card.definition)}</div>`,
    card.usage && `<div>${escapeHtml(card.usage)}</div>`,
    card.book && `<small>${escapeHtml(card.book)}</small>`,
  ]
    .filter(Boolean)
    .join("<br>");
}

function checksumFallback(value) {
  let hash = 2166136261;
  for (const character of value) {
    hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
  }
  return hash >>> 0;
}

async function hashFront(value, cryptoApi) {
  if (!cryptoApi?.subtle) {
    return {
      checksum: checksumFallback(value),
      guid: `kreader-${checksumFallback(value).toString(16)}`,
    };
  }

  const digest = new Uint8Array(
    await cryptoApi.subtle.digest("SHA-1", new TextEncoder().encode(value)),
  );
  const checksum = new DataView(digest.buffer).getUint32(0, false);
  const guid = `kreader-${[...digest.subarray(0, 10)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")}`;
  return { checksum, guid };
}

async function loadSql() {
  sqlPromise ??= initSqlJs({ locateFile: () => sqlWasmUrl });
  return sqlPromise;
}

function basicNotetype(modifiedAt) {
  return {
    id: BASIC_MODEL_ID,
    name: "Kreader Basic",
    type: 0,
    mod: modifiedAt,
    usn: -1,
    sortf: 0,
    did: KREADER_DECK_ID,
    tmpls: [
      {
        name: "Card 1",
        ord: 0,
        qfmt: "{{Front}}",
        afmt: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}",
        bqfmt: "",
        bafmt: "",
        did: null,
        bfont: "",
        bsize: 0,
      },
    ],
    flds: ["Front", "Back"].map((name, ord) => ({
      name,
      ord,
      sticky: false,
      rtl: false,
      font: "Arial",
      size: 20,
      description: "",
      plainText: false,
      collapsed: false,
      excludeFromSearch: false,
      preventDeletion: false,
    })),
    css: ".card { font-family: arial; font-size: 20px; text-align: center; color: black; background-color: white; }",
    latexPre: "",
    latexPost: "",
    latexsvg: false,
    req: [[0, "all", [0]]],
  };
}

function normalDeck(id, name, modifiedAt) {
  return {
    id,
    mod: modifiedAt,
    name,
    usn: -1,
    lrnToday: [0, 0],
    revToday: [0, 0],
    newToday: [0, 0],
    timeToday: [0, 0],
    collapsed: false,
    browserCollapsed: false,
    desc: "",
    dyn: 0,
    conf: DECK_CONFIG_ID,
    extendNew: 0,
    extendRev: 0,
  };
}

function defaultDeckConfig(modifiedAt) {
  return {
    id: DECK_CONFIG_ID,
    mod: modifiedAt,
    name: "Default",
    usn: -1,
    maxTaken: 60,
    autoplay: true,
    timer: 0,
    replayq: true,
    new: {
      bury: false,
      delays: [1, 10],
      initialFactor: 2500,
      ints: [1, 4, 0],
      order: 1,
      perDay: 20,
    },
    rev: {
      bury: false,
      ease4: 1.3,
      ivlFct: 1,
      maxIvl: 36500,
      perDay: 200,
      hardFactor: 1.2,
    },
    lapse: {
      delays: [10],
      leechAction: 1,
      leechFails: 8,
      minInt: 1,
      mult: 0,
    },
    dyn: false,
  };
}

function createDatabase(SQL, cards, modifiedAt, idBase) {
  const db = new SQL.Database();
  db.exec(`
    PRAGMA page_size = 512;
    PRAGMA journal_mode = DELETE;
    CREATE TABLE col (
      id integer PRIMARY KEY, crt integer NOT NULL, mod integer NOT NULL,
      scm integer NOT NULL, ver integer NOT NULL, dty integer NOT NULL,
      usn integer NOT NULL, ls integer NOT NULL, conf text NOT NULL,
      models text NOT NULL, decks text NOT NULL, dconf text NOT NULL, tags text NOT NULL
    );
    CREATE TABLE notes (
      id integer PRIMARY KEY, guid text NOT NULL, mid integer NOT NULL,
      mod integer NOT NULL, usn integer NOT NULL, tags text NOT NULL,
      flds text NOT NULL, sfld integer NOT NULL, csum integer NOT NULL,
      flags integer NOT NULL, data text NOT NULL
    );
    CREATE TABLE cards (
      id integer PRIMARY KEY, nid integer NOT NULL, did integer NOT NULL,
      ord integer NOT NULL, mod integer NOT NULL, usn integer NOT NULL,
      type integer NOT NULL, queue integer NOT NULL, due integer NOT NULL,
      ivl integer NOT NULL, factor integer NOT NULL, reps integer NOT NULL,
      lapses integer NOT NULL, left integer NOT NULL, odue integer NOT NULL,
      odid integer NOT NULL, flags integer NOT NULL, data text NOT NULL
    );
    CREATE TABLE revlog (
      id integer PRIMARY KEY, cid integer NOT NULL, usn integer NOT NULL,
      ease integer NOT NULL, ivl integer NOT NULL, lastIvl integer NOT NULL,
      factor integer NOT NULL, time integer NOT NULL, type integer NOT NULL
    );
    CREATE TABLE graves (usn integer NOT NULL, oid integer NOT NULL, type integer NOT NULL);
    CREATE INDEX ix_notes_usn ON notes (usn);
    CREATE INDEX ix_cards_usn ON cards (usn);
    CREATE INDEX ix_revlog_usn ON revlog (usn);
    CREATE INDEX ix_cards_nid ON cards (nid);
    CREATE INDEX ix_cards_sched ON cards (did, queue, due);
    CREATE INDEX ix_revlog_cid ON revlog (cid);
    CREATE INDEX ix_notes_csum ON notes (csum);
    INSERT INTO col VALUES (1, 0, 0, 0, 11, 0, 0, 0, '{}', '{}', '{}', '{}', '{}');
  `);

  const conf = {
    activeDecks: [KREADER_DECK_ID],
    curDeck: KREADER_DECK_ID,
    newSpread: 0,
    collapseTime: 1200,
    timeLim: 0,
    estTimes: true,
    dueCounts: true,
    curModel: BASIC_MODEL_ID,
    nextPos: cards.length + 1,
    sortType: "noteFld",
    sortBackwards: false,
    addToCur: true,
    dayLearnFirst: false,
    schedVer: 2,
    creationOffset: null,
    sched2021: true,
  };
  const decks = {
    [DEFAULT_DECK_ID]: normalDeck(DEFAULT_DECK_ID, "Default", modifiedAt),
    [KREADER_DECK_ID]: normalDeck(KREADER_DECK_ID, DECK_NAME, modifiedAt),
  };
  const tags = { kreader: { usn: -1, mod: modifiedAt } };
  db.run("UPDATE col SET mod = ?, conf = ?, models = ?, decks = ?, dconf = ?, tags = ?", [
    modifiedAt,
    JSON.stringify(conf),
    JSON.stringify({ [BASIC_MODEL_ID]: basicNotetype(modifiedAt) }),
    JSON.stringify(decks),
    JSON.stringify({ [DECK_CONFIG_ID]: defaultDeckConfig(modifiedAt) }),
    JSON.stringify(tags),
  ]);

  return { db, idBase };
}

export async function buildAnkiApkg(
  cards,
  { SQL, cryptoApi = globalThis.crypto, now = Date.now } = {},
) {
  const entries = (Array.isArray(cards) ? cards : [])
    .map((card) => ({ ...card, word: String(card?.word ?? "").trim() }))
    .filter((card) => card.word);
  if (entries.length === 0) return null;

  const sql = SQL || (await loadSql());
  const modifiedAt = Math.floor(now() / 1000);
  const idBase = Math.floor(now()) * 1000;
  const { db } = createDatabase(sql, entries, modifiedAt, idBase);

  try {
    const insertNote = db.prepare("INSERT INTO notes VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, '')");
    const insertCard = db.prepare(
      "INSERT INTO cards VALUES (?, ?, ?, 0, ?, -1, 0, 0, ?, 0, 2500, 0, 0, 0, 0, 0, 0, '')",
    );

    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const front = escapeHtml(entry.word);
      const back = answerFor(entry);
      const { checksum, guid } = await hashFront(front, cryptoApi);
      const noteId = idBase + index * 2;
      const cardId = noteId + 1;
      insertNote.run([
        noteId,
        guid,
        BASIC_MODEL_ID,
        modifiedAt,
        " kreader ",
        `${front}\x1f${back}`,
        front,
        checksum,
      ]);
      insertCard.run([cardId, noteId, KREADER_DECK_ID, modifiedAt, index + 1]);
    }

    insertNote.free();
    insertCard.free();
    db.exec("PRAGMA journal_mode = DELETE; VACUUM;");

    return zipSync(
      {
        "collection.anki2": db.export(),
        media: strToU8("{}"),
      },
      { level: 6 },
    );
  } finally {
    db.close();
  }
}

export async function downloadAnkiApkg(cards, documentRef = document, urlApi = URL, options = {}) {
  const archive = await buildAnkiApkg(cards, options);
  if (!archive) return false;

  const url = urlApi.createObjectURL(new Blob([archive], { type: "application/zip" }));
  const link = documentRef.createElement("a");
  link.href = url;
  link.download = "Kreader-flashcards.apkg";
  link.hidden = true;
  documentRef.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => urlApi.revokeObjectURL(url), 1000);
  return true;
}
