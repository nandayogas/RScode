/**
 * Local tabular database + SQL-like query subset (Phase 4).
 *
 * Honest scope: this is NOT SQLite and not a real SQL engine. It is a small
 * typed table store persisted to localStorage with a deliberately limited
 * query language: SELECT ... FROM ... [WHERE col op value [AND ...]]
 * [ORDER BY col ASC|DESC] [LIMIT n], INSERT, UPDATE, DELETE.
 * No JOIN, GROUP BY, subqueries, transactions, or indexes.
 */

export type ColumnType = 'text' | 'number' | 'boolean';
export type CellValue = string | number | boolean | null;

export interface Column {
  name: string;
  type: ColumnType;
}

export interface Table {
  name: string;
  columns: Column[];
  rows: Array<Record<string, CellValue>>;
}

export interface LocalDatabase {
  version: 1;
  tables: Table[];
}

export type QueryResult =
  | {
      ok: true;
      kind: 'select' | 'insert' | 'update' | 'delete' | 'create';
      db: LocalDatabase;
      columns: string[];
      rows: Array<Record<string, CellValue>>;
      affected: number;
      message: string;
    }
  | { ok: false; error: string };

export const DATABASE_KEY = 'rscode.database.v1';
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_TABLES = 50;
const MAX_ROWS_PER_TABLE = 10_000;

export function emptyDatabase(): LocalDatabase {
  return { version: 1, tables: [] };
}

function cloneDb(db: LocalDatabase): LocalDatabase {
  return {
    version: 1,
    tables: db.tables.map((table) => ({
      name: table.name,
      columns: table.columns.map((column) => ({ ...column })),
      rows: table.rows.map((row) => ({ ...row })),
    })),
  };
}

export function validateDatabase(value: unknown): { ok: true; db: LocalDatabase } | { ok: false; error: string } {
  if (!value || typeof value !== 'object') return { ok: false, error: 'Database harus berupa objek JSON.' };
  const candidate = value as Partial<LocalDatabase>;
  if (candidate.version !== 1 || !Array.isArray(candidate.tables)) {
    return { ok: false, error: 'Format database tidak dikenal (butuh {version:1, tables:[...]}).' };
  }
  if (candidate.tables.length > MAX_TABLES) return { ok: false, error: `Maksimal ${MAX_TABLES} tabel.` };
  const names = new Set<string>();
  const tables: Table[] = [];
  for (const raw of candidate.tables) {
    if (!raw || typeof raw !== 'object') return { ok: false, error: 'Setiap tabel harus berupa objek.' };
    const table = raw as Partial<Table>;
    if (typeof table.name !== 'string' || !IDENTIFIER.test(table.name)) {
      return { ok: false, error: `Nama tabel tidak valid: ${String(table.name)}` };
    }
    if (names.has(table.name.toLowerCase())) return { ok: false, error: `Tabel duplikat: ${table.name}` };
    names.add(table.name.toLowerCase());
    if (!Array.isArray(table.columns) || table.columns.length === 0 || table.columns.length > 50) {
      return { ok: false, error: `Tabel ${table.name} harus punya 1-50 kolom.` };
    }
    const columns: Column[] = [];
    const columnNames = new Set<string>();
    for (const rawColumn of table.columns) {
      const column = rawColumn as Partial<Column>;
      if (typeof column.name !== 'string' || !IDENTIFIER.test(column.name)) {
        return { ok: false, error: `Nama kolom tidak valid di tabel ${table.name}: ${String(column.name)}` };
      }
      if (columnNames.has(column.name.toLowerCase())) return { ok: false, error: `Kolom duplikat: ${table.name}.${column.name}` };
      columnNames.add(column.name.toLowerCase());
      if (column.type !== 'text' && column.type !== 'number' && column.type !== 'boolean') {
        return { ok: false, error: `Tipe kolom ${table.name}.${column.name} harus text/number/boolean.` };
      }
      columns.push({ name: column.name, type: column.type });
    }
    if (!Array.isArray(table.rows) || table.rows.length > MAX_ROWS_PER_TABLE) {
      return { ok: false, error: `Rows tabel ${table.name} tidak valid atau melebihi ${MAX_ROWS_PER_TABLE}.` };
    }
    const rows: Array<Record<string, CellValue>> = [];
    for (const rawRow of table.rows) {
      if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
        return { ok: false, error: `Baris di tabel ${table.name} harus berupa objek.` };
      }
      const row: Record<string, CellValue> = {};
      for (const column of columns) {
        const cell = (rawRow as Record<string, unknown>)[column.name];
        const checked = checkCell(column, cell === undefined ? null : cell);
        if (!checked.ok) return { ok: false, error: `Tabel ${table.name}: ${checked.error}` };
        row[column.name] = checked.value;
      }
      rows.push(row);
    }
    tables.push({ name: table.name, columns, rows });
  }
  return { ok: true, db: { version: 1, tables } };
}

function checkCell(column: Column, value: unknown): { ok: true; value: CellValue } | { ok: false; error: string } {
  if (value === null) return { ok: true, value: null };
  if (column.type === 'text' && typeof value === 'string') return { ok: true, value };
  if (column.type === 'number' && typeof value === 'number' && Number.isFinite(value)) return { ok: true, value };
  if (column.type === 'boolean' && typeof value === 'boolean') return { ok: true, value };
  return { ok: false, error: `Kolom ${column.name} bertipe ${column.type}, nilai ${JSON.stringify(value)} tidak cocok.` };
}

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadDatabase(storage: KeyValueStorageLike | null | undefined): LocalDatabase {
  if (!storage) return emptyDatabase();
  try {
    const raw = storage.getItem(DATABASE_KEY);
    if (!raw) return emptyDatabase();
    const validated = validateDatabase(JSON.parse(raw) as unknown);
    return validated.ok ? validated.db : emptyDatabase();
  } catch {
    return emptyDatabase();
  }
}

export function saveDatabase(storage: KeyValueStorageLike, db: LocalDatabase): boolean {
  try {
    storage.setItem(DATABASE_KEY, JSON.stringify(db));
    return true;
  } catch {
    return false;
  }
}

export function exportDatabaseJson(db: LocalDatabase): string {
  return JSON.stringify(db, null, 2);
}

export function importDatabaseJson(text: string): { ok: true; db: LocalDatabase } | { ok: false; error: string } {
  try {
    return validateDatabase(JSON.parse(text) as unknown);
  } catch (caught) {
    return { ok: false, error: `JSON tidak valid: ${caught instanceof Error ? caught.message : String(caught)}` };
  }
}

export function createTable(
  db: LocalDatabase,
  name: string,
  columns: Column[],
): { ok: true; db: LocalDatabase } | { ok: false; error: string } {
  const candidate: LocalDatabase = { version: 1, tables: [...db.tables, { name: name.trim(), columns, rows: [] }] };
  const validated = validateDatabase(candidate);
  return validated.ok ? { ok: true, db: validated.db } : validated;
}

export function dropTable(db: LocalDatabase, name: string): LocalDatabase {
  return { version: 1, tables: db.tables.filter((table) => table.name.toLowerCase() !== name.toLowerCase()) };
}

/** Parse "nama:text, umur:number, aktif:boolean" column spec from the UI. */
export function parseColumnSpec(spec: string): { ok: true; columns: Column[] } | { ok: false; error: string } {
  const columns: Column[] = [];
  for (const part of spec.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, type] = trimmed.split(':').map((piece) => piece.trim());
    if (!name || !IDENTIFIER.test(name)) return { ok: false, error: `Nama kolom tidak valid: ${trimmed}` };
    if (type !== 'text' && type !== 'number' && type !== 'boolean') {
      return { ok: false, error: `Tipe kolom ${name} harus text/number/boolean.` };
    }
    columns.push({ name, type });
  }
  if (columns.length === 0) return { ok: false, error: 'Minimal satu kolom, contoh: nama:text, umur:number' };
  return { ok: true, columns };
}

// ---- SQL-like subset -------------------------------------------------------

type Token =
  | { kind: 'word'; value: string }
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'symbol'; value: string };

function tokenize(sql: string): { ok: true; tokens: Token[] } | { ok: false; error: string } {
  const tokens: Token[] = [];
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i] ?? '';
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "'") {
      let value = '';
      i += 1;
      let closed = false;
      while (i < sql.length) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            value += "'";
            i += 2;
          } else {
            closed = true;
            i += 1;
            break;
          }
        } else {
          value += sql[i];
          i += 1;
        }
      }
      if (!closed) return { ok: false, error: 'String tidak ditutup (kutip tunggal).' };
      tokens.push({ kind: 'string', value });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '-' && /[0-9]/.test(sql[i + 1] ?? ''))) {
      const match = /^-?\d+(?:\.\d+)?/.exec(sql.slice(i));
      if (!match) return { ok: false, error: `Angka tidak valid di posisi ${i + 1}.` };
      tokens.push({ kind: 'number', value: Number(match[0]) });
      i += match[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(sql.slice(i));
      tokens.push({ kind: 'word', value: match?.[0] ?? ch });
      i += (match?.[0] ?? ch).length;
      continue;
    }
    const two = sql.slice(i, i + 2);
    if (['!=', '<>', '>=', '<='].includes(two)) {
      tokens.push({ kind: 'symbol', value: two });
      i += 2;
      continue;
    }
    if ('(),*=<>;'.includes(ch)) {
      tokens.push({ kind: 'symbol', value: ch });
      i += 1;
      continue;
    }
    return { ok: false, error: `Karakter tidak dikenal "${ch}" di posisi ${i + 1}.` };
  }
  return { ok: true, tokens };
}

class Parser {
  private index = 0;
  constructor(private readonly tokens: Token[]) {}

  peek(): Token | undefined {
    return this.tokens[this.index];
  }

  next(): Token | undefined {
    const token = this.tokens[this.index];
    this.index += 1;
    return token;
  }

  atEnd(): boolean {
    const token = this.peek();
    return !token || (token.kind === 'symbol' && token.value === ';');
  }

  expectWord(word: string): string | null {
    const token = this.next();
    if (!token || token.kind !== 'word' || token.value.toUpperCase() !== word) {
      return `Diharapkan kata kunci ${word}.`;
    }
    return null;
  }

  acceptWord(word: string): boolean {
    const token = this.peek();
    if (token?.kind === 'word' && token.value.toUpperCase() === word) {
      this.index += 1;
      return true;
    }
    return false;
  }

  expectSymbol(symbol: string): string | null {
    const token = this.next();
    if (!token || token.kind !== 'symbol' || token.value !== symbol) return `Diharapkan "${symbol}".`;
    return null;
  }

  acceptSymbol(symbol: string): boolean {
    const token = this.peek();
    if (token?.kind === 'symbol' && token.value === symbol) {
      this.index += 1;
      return true;
    }
    return false;
  }

  identifier(): string | null {
    const token = this.next();
    return token?.kind === 'word' ? token.value : null;
  }

  value(): { ok: true; value: CellValue } | { ok: false; error: string } {
    const token = this.next();
    if (!token) return { ok: false, error: 'Nilai hilang.' };
    if (token.kind === 'string' || token.kind === 'number') return { ok: true, value: token.value };
    if (token.kind === 'word') {
      const upper = token.value.toUpperCase();
      if (upper === 'TRUE') return { ok: true, value: true };
      if (upper === 'FALSE') return { ok: true, value: false };
      if (upper === 'NULL') return { ok: true, value: null };
    }
    return { ok: false, error: 'Nilai harus berupa teks \'...\', angka, true, false, atau NULL.' };
  }
}

interface Condition {
  column: string;
  operator: string;
  value: CellValue;
}

function findTable(db: LocalDatabase, name: string): Table | undefined {
  return db.tables.find((table) => table.name.toLowerCase() === name.toLowerCase());
}

function findColumn(table: Table, name: string): Column | undefined {
  return table.columns.find((column) => column.name.toLowerCase() === name.toLowerCase());
}

function parseConditions(parser: Parser, table: Table): { ok: true; conditions: Condition[] } | { ok: false; error: string } {
  const conditions: Condition[] = [];
  for (;;) {
    const columnName = parser.identifier();
    if (!columnName) return { ok: false, error: 'Nama kolom hilang di WHERE.' };
    const column = findColumn(table, columnName);
    if (!column) return { ok: false, error: `Kolom tidak ditemukan: ${table.name}.${columnName}` };
    let operator: string;
    if (parser.acceptWord('LIKE')) {
      operator = 'LIKE';
    } else {
      const token = parser.next();
      if (!token || token.kind !== 'symbol' || !['=', '!=', '<>', '>', '<', '>=', '<='].includes(token.value)) {
        return { ok: false, error: 'Operator WHERE harus =, !=, <>, >, <, >=, <=, atau LIKE.' };
      }
      operator = token.value;
    }
    const parsed = parser.value();
    if (!parsed.ok) return parsed;
    if (operator === 'LIKE' && column.type !== 'text') {
      return { ok: false, error: `LIKE hanya untuk kolom text (${column.name} bertipe ${column.type}).` };
    }
    if (parsed.value !== null) {
      const checked = checkCell(column, parsed.value);
      if (!checked.ok) return { ok: false, error: checked.error };
    }
    conditions.push({ column: column.name, operator, value: parsed.value });
    if (!parser.acceptWord('AND')) break;
  }
  return { ok: true, conditions };
}

function matches(row: Record<string, CellValue>, conditions: Condition[]): boolean {
  return conditions.every(({ column, operator, value }) => {
    const cell = row[column] ?? null;
    if (value === null) return operator === '=' ? cell === null : operator === '!=' || operator === '<>' ? cell !== null : false;
    if (cell === null) return operator === '!=' || operator === '<>';
    switch (operator) {
      case '=': return cell === value;
      case '!=': case '<>': return cell !== value;
      case '>': return cell > value;
      case '<': return cell < value;
      case '>=': return cell >= value;
      case '<=': return cell <= value;
      case 'LIKE': {
        const pattern = String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
        return new RegExp(`^${pattern}$`, 'i').test(String(cell));
      }
      default: return false;
    }
  });
}

function fail(error: string): QueryResult {
  return { ok: false, error };
}

/** Execute one statement of the SQL-like subset. Input db is never mutated. */
export function executeQuery(db: LocalDatabase, sql: string): QueryResult {
  const trimmed = sql.trim();
  if (!trimmed) return fail('Query kosong.');
  if (trimmed.length > 20_000) return fail('Query terlalu panjang (maks 20000 karakter).');
  const tokenized = tokenize(trimmed);
  if (!tokenized.ok) return fail(tokenized.error);
  const parser = new Parser(tokenized.tokens);
  const first = parser.peek();
  if (!first || first.kind !== 'word') return fail('Query harus diawali SELECT, INSERT, UPDATE, DELETE, atau CREATE.');
  const verb = first.value.toUpperCase();
  parser.next();

  if (verb === 'CREATE') {
    const tableError = parser.expectWord('TABLE');
    if (tableError) return fail(tableError);
    const name = parser.identifier();
    if (!name) return fail('Nama tabel hilang setelah CREATE TABLE.');
    const openError = parser.expectSymbol('(');
    if (openError) return fail(openError);
    const columns: Column[] = [];
    for (;;) {
      const columnName = parser.identifier();
      const typeName = parser.identifier();
      if (!columnName || !typeName) return fail('Definisi kolom harus "nama tipe" (text/number/boolean).');
      const type = typeName.toLowerCase();
      if (type !== 'text' && type !== 'number' && type !== 'boolean') {
        return fail(`Tipe kolom ${columnName} harus text/number/boolean, bukan ${typeName}.`);
      }
      columns.push({ name: columnName, type });
      if (!parser.acceptSymbol(',')) break;
    }
    const closeError = parser.expectSymbol(')');
    if (closeError) return fail(closeError);
    if (!parser.atEnd()) return fail('Teks berlebih setelah CREATE TABLE.');
    const created = createTable(db, name, columns);
    if (!created.ok) return fail(created.error);
    return { ok: true, kind: 'create', db: created.db, columns: columns.map((c) => c.name), rows: [], affected: 0, message: `Tabel ${name} dibuat.` };
  }

  if (verb === 'SELECT') {
    let selected: string[] | '*';
    if (parser.acceptSymbol('*')) {
      selected = '*';
    } else {
      selected = [];
      for (;;) {
        const columnName = parser.identifier();
        if (!columnName) return fail('Nama kolom hilang di SELECT.');
        selected.push(columnName);
        if (!parser.acceptSymbol(',')) break;
      }
    }
    const fromError = parser.expectWord('FROM');
    if (fromError) return fail(fromError);
    const tableName = parser.identifier();
    if (!tableName) return fail('Nama tabel hilang setelah FROM.');
    const table = findTable(db, tableName);
    if (!table) return fail(`Tabel tidak ditemukan: ${tableName}`);
    const columns = selected === '*'
      ? table.columns.map((column) => column.name)
      : selected.map((name) => findColumn(table, name)?.name ?? '');
    if (columns.some((name) => !name)) {
      const missing = (selected as string[]).find((name) => !findColumn(table, name));
      return fail(`Kolom tidak ditemukan: ${table.name}.${missing}`);
    }
    let conditions: Condition[] = [];
    if (parser.acceptWord('WHERE')) {
      const parsed = parseConditions(parser, table);
      if (!parsed.ok) return fail(parsed.error);
      conditions = parsed.conditions;
    }
    let orderColumn: string | null = null;
    let descending = false;
    if (parser.acceptWord('ORDER')) {
      const byError = parser.expectWord('BY');
      if (byError) return fail(byError);
      const columnName = parser.identifier();
      if (!columnName) return fail('Nama kolom hilang setelah ORDER BY.');
      const column = findColumn(table, columnName);
      if (!column) return fail(`Kolom tidak ditemukan: ${table.name}.${columnName}`);
      orderColumn = column.name;
      if (parser.acceptWord('DESC')) descending = true;
      else parser.acceptWord('ASC');
    }
    let limit: number | null = null;
    if (parser.acceptWord('LIMIT')) {
      const token = parser.next();
      if (!token || token.kind !== 'number' || !Number.isInteger(token.value) || token.value < 0) {
        return fail('LIMIT harus bilangan bulat >= 0.');
      }
      limit = token.value;
    }
    if (!parser.atEnd()) return fail('Teks berlebih setelah query SELECT (subset ini tidak mendukung JOIN/GROUP BY/dll).');
    let rows = table.rows.filter((row) => matches(row, conditions));
    if (orderColumn) {
      const key = orderColumn;
      rows = [...rows].sort((a, b) => {
        const left = a[key] ?? null;
        const right = b[key] ?? null;
        if (left === right) return 0;
        if (left === null) return -1;
        if (right === null) return 1;
        const compared = left < right ? -1 : 1;
        return descending ? -compared : compared;
      });
    }
    if (limit !== null) rows = rows.slice(0, limit);
    const projected = rows.map((row) => {
      const out: Record<string, CellValue> = {};
      for (const column of columns) out[column] = row[column] ?? null;
      return out;
    });
    return {
      ok: true, kind: 'select', db, columns, rows: projected, affected: projected.length,
      message: `${projected.length} baris dari ${table.name}.`,
    };
  }

  if (verb === 'INSERT') {
    const intoError = parser.expectWord('INTO');
    if (intoError) return fail(intoError);
    const tableName = parser.identifier();
    if (!tableName) return fail('Nama tabel hilang setelah INSERT INTO.');
    const table = findTable(db, tableName);
    if (!table) return fail(`Tabel tidak ditemukan: ${tableName}`);
    let targetColumns = table.columns;
    if (parser.acceptSymbol('(')) {
      targetColumns = [];
      for (;;) {
        const columnName = parser.identifier();
        if (!columnName) return fail('Nama kolom hilang di INSERT.');
        const column = findColumn(table, columnName);
        if (!column) return fail(`Kolom tidak ditemukan: ${table.name}.${columnName}`);
        targetColumns.push(column);
        if (!parser.acceptSymbol(',')) break;
      }
      const closeError = parser.expectSymbol(')');
      if (closeError) return fail(closeError);
    }
    const valuesError = parser.expectWord('VALUES');
    if (valuesError) return fail(valuesError);
    const openError = parser.expectSymbol('(');
    if (openError) return fail(openError);
    const values: CellValue[] = [];
    for (;;) {
      const parsed = parser.value();
      if (!parsed.ok) return fail(parsed.error);
      values.push(parsed.value);
      if (!parser.acceptSymbol(',')) break;
    }
    const closeError = parser.expectSymbol(')');
    if (closeError) return fail(closeError);
    if (!parser.atEnd()) return fail('Teks berlebih setelah INSERT.');
    if (values.length !== targetColumns.length) {
      return fail(`Jumlah nilai (${values.length}) tidak sama dengan jumlah kolom (${targetColumns.length}).`);
    }
    if (table.rows.length >= MAX_ROWS_PER_TABLE) return fail(`Tabel ${table.name} sudah mencapai batas ${MAX_ROWS_PER_TABLE} baris.`);
    const row: Record<string, CellValue> = {};
    for (const column of table.columns) row[column.name] = null;
    for (let i = 0; i < targetColumns.length; i += 1) {
      const column = targetColumns[i] as Column;
      const checked = checkCell(column, values[i] ?? null);
      if (!checked.ok) return fail(checked.error);
      row[column.name] = checked.value;
    }
    const next = cloneDb(db);
    findTable(next, table.name)?.rows.push(row);
    return { ok: true, kind: 'insert', db: next, columns: table.columns.map((c) => c.name), rows: [row], affected: 1, message: `1 baris dimasukkan ke ${table.name}.` };
  }

  if (verb === 'UPDATE') {
    const tableName = parser.identifier();
    if (!tableName) return fail('Nama tabel hilang setelah UPDATE.');
    const table = findTable(db, tableName);
    if (!table) return fail(`Tabel tidak ditemukan: ${tableName}`);
    const setError = parser.expectWord('SET');
    if (setError) return fail(setError);
    const assignments: Array<{ column: Column; value: CellValue }> = [];
    for (;;) {
      const columnName = parser.identifier();
      if (!columnName) return fail('Nama kolom hilang di SET.');
      const column = findColumn(table, columnName);
      if (!column) return fail(`Kolom tidak ditemukan: ${table.name}.${columnName}`);
      const equalError = parser.expectSymbol('=');
      if (equalError) return fail(equalError);
      const parsed = parser.value();
      if (!parsed.ok) return fail(parsed.error);
      const checked = checkCell(column, parsed.value);
      if (!checked.ok) return fail(checked.error);
      assignments.push({ column, value: checked.value });
      if (!parser.acceptSymbol(',')) break;
    }
    let conditions: Condition[] = [];
    if (parser.acceptWord('WHERE')) {
      const parsed = parseConditions(parser, table);
      if (!parsed.ok) return fail(parsed.error);
      conditions = parsed.conditions;
    }
    if (!parser.atEnd()) return fail('Teks berlebih setelah UPDATE.');
    const next = cloneDb(db);
    const target = findTable(next, table.name) as Table;
    let affected = 0;
    for (const row of target.rows) {
      if (matches(row, conditions)) {
        for (const assignment of assignments) row[assignment.column.name] = assignment.value;
        affected += 1;
      }
    }
    return { ok: true, kind: 'update', db: next, columns: table.columns.map((c) => c.name), rows: [], affected, message: `${affected} baris diperbarui di ${table.name}.` };
  }

  if (verb === 'DELETE') {
    const fromError = parser.expectWord('FROM');
    if (fromError) return fail(fromError);
    const tableName = parser.identifier();
    if (!tableName) return fail('Nama tabel hilang setelah DELETE FROM.');
    const table = findTable(db, tableName);
    if (!table) return fail(`Tabel tidak ditemukan: ${tableName}`);
    let conditions: Condition[] = [];
    if (parser.acceptWord('WHERE')) {
      const parsed = parseConditions(parser, table);
      if (!parsed.ok) return fail(parsed.error);
      conditions = parsed.conditions;
    }
    if (!parser.atEnd()) return fail('Teks berlebih setelah DELETE.');
    const next = cloneDb(db);
    const target = findTable(next, table.name) as Table;
    const before = target.rows.length;
    target.rows = target.rows.filter((row) => !matches(row, conditions));
    const affected = before - target.rows.length;
    return { ok: true, kind: 'delete', db: next, columns: table.columns.map((c) => c.name), rows: [], affected, message: `${affected} baris dihapus dari ${table.name}.` };
  }

  return fail(`Perintah ${verb} tidak didukung. Subset: SELECT, INSERT, UPDATE, DELETE, CREATE TABLE.`);
}
