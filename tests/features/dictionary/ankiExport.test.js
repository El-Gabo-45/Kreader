import initSqlJs from "sql.js";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vite-plus/test";
import { webcrypto } from "node:crypto";
import { buildAnkiApkg } from "../../../features/dictionary/ankiExport.js";

const SQL = await initSqlJs();

describe("Anki APKG export", () => {
  it("creates a legacy Anki package with a SQLite collection and one card per word", async () => {
    const archive = await buildAnkiApkg(
      [
        {
          word: "casa",
          definition: "vivienda",
          usage: "Mi casa está aquí.",
          book: "Lectura 1",
        },
      ],
      { SQL, cryptoApi: webcrypto, now: () => 1_700_000_000_000 },
    );
    const files = unzipSync(archive);
    const databaseBytes = files["collection.anki2"];
    const db = new SQL.Database(databaseBytes);

    expect(Object.keys(files).sort()).toEqual(["collection.anki2", "media"]);
    expect(String.fromCharCode(...databaseBytes.subarray(0, 16))).toBe("SQLite format 3\0");
    expect(strFromU8(files.media)).toBe("{}");
    expect(db.exec("SELECT count(*) FROM notes")[0].values[0][0]).toBe(1);
    expect(db.exec("SELECT count(*) FROM cards")[0].values[0][0]).toBe(1);
    expect(db.exec("SELECT sfld FROM notes")[0].values[0][0]).toBe("casa");
    const decks = JSON.parse(db.exec("SELECT decks FROM col")[0].values[0][0]);
    expect(Object.values(decks).some((deck) => deck.name === "Kreader::Vocabulary")).toBe(true);
    expect(db.exec("SELECT ver FROM col")[0].values[0][0]).toBe(11);
    db.close();
  });

  it("escapes field HTML and skips blank words", async () => {
    const archive = await buildAnkiApkg(
      [{ word: '<script>"hola"</script>', definition: "<img src=x>" }, { word: " " }, null],
      { SQL, cryptoApi: webcrypto, now: () => 1_700_000_000_000 },
    );
    const db = new SQL.Database(unzipSync(archive)["collection.anki2"]);
    const fields = db.exec("SELECT flds FROM notes")[0].values[0][0];

    expect(fields).toContain("&lt;script&gt;&quot;hola&quot;&lt;/script&gt;");
    expect(fields).toContain("&lt;img src=x&gt;");
    expect(db.exec("SELECT count(*) FROM cards")[0].values[0][0]).toBe(1);
    db.close();
  });

  it("returns null when there are no cards to export", async () => {
    await expect(buildAnkiApkg([], { SQL })).resolves.toBeNull();
  });
});
