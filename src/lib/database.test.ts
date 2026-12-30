import { describe, expect, it } from 'vitest';
import {
  createTable, emptyDatabase, executeQuery, exportDatabaseJson, importDatabaseJson,
  loadDatabase, parseColumnSpec, saveDatabase, type LocalDatabase,
} from './database';

function seeded(): LocalDatabase {
  const created = createTable(emptyDatabase(), 'pengguna', [
    { name: 'nama', type: 'text' },
    { name: 'umur', type: 'number' },
    { name: 'aktif', type: 'boolean' },
  ]);
  if (!created.ok) throw new Error(created.error);
  let db = created.db;
  for (const sql of [
    "INSERT INTO pengguna (nama, umur, aktif) VALUES ('Ana', 30, true)",
    "INSERT INTO pengguna (nama, umur, aktif) VALUES ('Budi', 25, false)",
    "INSERT INTO pengguna (nama, umur, aktif) VALUES ('Citra O''Neil', 41, true)",
  ]) {
    const result = executeQuery(db, sql);
    if (!result.ok) throw new Error(result.error);
    db = result.db;
  }
  return db;
}

describe('database lokal (bukan SQLite)', () => {
  it('CREATE + INSERT + SELECT WHERE/ORDER/LIMIT', () => {
    const db = seeded();
    const result = executeQuery(db, 'SELECT nama, umur FROM pengguna WHERE aktif = true AND umur >= 30 ORDER BY umur DESC LIMIT 1');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows).toEqual([{ nama: "Citra O'Neil", umur: 41 }]);
      expect(result.columns).toEqual(['nama', 'umur']);
    }
    const all = executeQuery(db, 'SELECT * FROM pengguna');
    expect(all.ok && all.rows.length === 3).toBe(true);
    const like = executeQuery(db, "SELECT nama FROM pengguna WHERE nama LIKE 'a%'");
    expect(like.ok && like.rows).toEqual([{ nama: 'Ana' }]);
  });

  it('CREATE TABLE lewat query', () => {
    const result = executeQuery(emptyDatabase(), 'CREATE TABLE catatan (judul text, skor number)');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.db.tables[0]?.name).toBe('catatan');
    expect(executeQuery(emptyDatabase(), 'CREATE TABLE x (judul varchar)').ok).toBe(false);
  });

  it('UPDATE dan DELETE dengan WHERE; db asal tidak berubah', () => {
    const db = seeded();
    const updated = executeQuery(db, 'UPDATE pengguna SET umur = 26, aktif = true WHERE nama = \'Budi\'');
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.affected).toBe(1);
      const check = executeQuery(updated.db, "SELECT umur FROM pengguna WHERE nama = 'Budi'");
      expect(check.ok && check.rows).toEqual([{ umur: 26 }]);
    }
    // Immutability: original still has Budi 25.
    const original = executeQuery(db, "SELECT umur FROM pengguna WHERE nama = 'Budi'");
    expect(original.ok && original.rows).toEqual([{ umur: 25 }]);

    const deleted = executeQuery(db, 'DELETE FROM pengguna WHERE aktif = false');
    expect(deleted.ok && deleted.affected === 1).toBe(true);
  });

  it('validasi tipe dan kesalahan query', () => {
    const db = seeded();
    expect(executeQuery(db, "INSERT INTO pengguna (nama, umur) VALUES ('Dodi', 'tiga')").ok).toBe(false);
    expect(executeQuery(db, 'SELECT * FROM tidak_ada').ok).toBe(false);
    expect(executeQuery(db, 'SELECT kolom_hantu FROM pengguna').ok).toBe(false);
    expect(executeQuery(db, 'SELECT * FROM pengguna JOIN lain').ok).toBe(false);
    expect(executeQuery(db, 'DROP TABLE pengguna').ok).toBe(false);
    expect(executeQuery(db, '').ok).toBe(false);
    expect(executeQuery(db, "SELECT * FROM pengguna WHERE nama = 'tidak ditutup").ok).toBe(false);
    expect(executeQuery(db, 'INSERT INTO pengguna (nama) VALUES (\'A\', \'B\')').ok).toBe(false);
    expect(executeQuery(db, 'SELECT * FROM pengguna LIMIT -1').ok).toBe(false);
  });

  it('edge: NULL, kolom tak diisi, tabel duplikat', () => {
    const db = seeded();
    const inserted = executeQuery(db, "INSERT INTO pengguna (nama) VALUES ('Eka')");
    expect(inserted.ok).toBe(true);
    if (inserted.ok) {
      const nulls = executeQuery(inserted.db, 'SELECT nama FROM pengguna WHERE umur = NULL');
      expect(nulls.ok && nulls.rows).toEqual([{ nama: 'Eka' }]);
    }
    expect(createTable(db, 'pengguna', [{ name: 'x', type: 'text' }]).ok).toBe(false);
    expect(parseColumnSpec('nama:text, umur:number')).toEqual({
      ok: true,
      columns: [{ name: 'nama', type: 'text' }, { name: 'umur', type: 'number' }],
    });
    expect(parseColumnSpec('nama:varchar').ok).toBe(false);
  });

  it('persistensi localStorage (injeksi) + impor/ekspor JSON', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
    };
    const db = seeded();
    expect(saveDatabase(storage, db)).toBe(true);
    expect(loadDatabase(storage)).toEqual(db);

    const exported = exportDatabaseJson(db);
    const imported = importDatabaseJson(exported);
    expect(imported.ok && imported.db).toEqual(db);
    expect(importDatabaseJson('{rusak').ok).toBe(false);
    expect(importDatabaseJson('{"version":2,"tables":[]}').ok).toBe(false);
    // Data rusak di storage -> database kosong, tidak crash.
    store.set('rscode.database.v1', '{"version":1,"tables":[{"name":"1x","columns":[],"rows":[]}]}');
    expect(loadDatabase(storage)).toEqual(emptyDatabase());
  });
});
