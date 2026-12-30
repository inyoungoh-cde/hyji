import Database from "@tauri-apps/plugin-sql";

let opening: Promise<Database> | null = null;

/** One shared open: callers racing at launch must all wait for the
 *  migrations, not get a connection whose tables don't exist yet. */
export function getDb(): Promise<Database> {
  opening ??= Database.load("sqlite:hyji.db")
    .then(async (db) => {
      await runMigrations(db);
      return db;
    })
    .catch((e) => {
      opening = null; // let the next caller retry
      throw e;
    });
  return opening;
}

export async function closeDb(): Promise<void> {
  if (!opening) return;
  const db = await opening;
  // Background work (indexing, location checks) must not reopen the file
  // while it is being replaced; the page reload that follows starts afresh.
  opening = Promise.reject(new Error("The database is closed."));
  opening.catch(() => undefined);
  await db.close();
}

async function runMigrations(db: Database): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
      name TEXT NOT NULL,
      parent_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS papers (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
      project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      sort_order INTEGER DEFAULT 0,
      title TEXT NOT NULL,
      first_author TEXT DEFAULT '',
      authors TEXT DEFAULT '',
      year INTEGER,
      venue TEXT DEFAULT '',
      link TEXT DEFAULT '',
      raw_bibtex TEXT DEFAULT '',
      ref_type TEXT DEFAULT 'article',
      publisher TEXT DEFAULT '',
      edition TEXT DEFAULT '',
      chapter TEXT DEFAULT '',
      pages TEXT DEFAULT '',
      doi TEXT DEFAULT '',
      abstract_text TEXT DEFAULT '',
      status TEXT DEFAULT 'Surveyed' CHECK(status IN ('Surveyed','Fully Reviewed','Revisit Needed')),
      importance TEXT DEFAULT 'Noted' CHECK(importance IN ('Noted','Potentially Relevant','Must-Cite')),
      date_read TEXT DEFAULT (date('now')),
      summary TEXT DEFAULT '',
      differentiation TEXT DEFAULT '',
      questions TEXT DEFAULT '',
      pdf_path TEXT DEFAULT '',
      pdf_storage TEXT DEFAULT 'copy' CHECK(pdf_storage IN ('copy','link')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS annotations (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
      paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('highlight','memo')),
      page INTEGER NOT NULL,
      rects_json TEXT DEFAULT '[]',
      selected_text TEXT DEFAULT '',
      color TEXT DEFAULT '#ffd166',
      memo_text TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS note_links (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
      paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
      annotation_id TEXT NOT NULL REFERENCES annotations(id) ON DELETE CASCADE,
      note_field TEXT NOT NULL CHECK(note_field IN ('summary','differentiation','questions')),
      bullet_index INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS keywords (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
      paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
      keyword TEXT NOT NULL,
      source TEXT DEFAULT 'auto' CHECK(source IN ('auto','manual'))
    );
  `);

  // 3.6 — what a PDF (or a project's PDF folder) is, independent of its path:
  // file-system id + content fingerprint. See lib/relocate.ts.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS file_identity (
      kind TEXT NOT NULL CHECK(kind IN ('paper','project')),
      owner_id TEXT NOT NULL,
      volume TEXT NOT NULL,
      file_id TEXT NOT NULL,
      size INTEGER NOT NULL,
      mtime INTEGER NOT NULL,
      fingerprint TEXT NOT NULL,
      PRIMARY KEY (kind, owner_id)
    );
  `);

  // Indexes
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_papers_project ON papers(project_id);`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_annotations_paper ON annotations(paper_id);`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_keywords_paper ON keywords(paper_id);`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_keywords_keyword ON keywords(keyword);`);

  // Migrations: add columns if missing in existing DBs
  const migrations = [
    `ALTER TABLE papers ADD COLUMN sort_order INTEGER DEFAULT 0`,
    `ALTER TABLE annotations ADD COLUMN rects_json TEXT DEFAULT '[]'`,
    `ALTER TABLE annotations ADD COLUMN memo_text TEXT DEFAULT ''`,
    `ALTER TABLE projects ADD COLUMN folder_path TEXT DEFAULT ''`,
    `ALTER TABLE papers ADD COLUMN link TEXT DEFAULT ''`,
    // v0.1.7 — reference types
    `ALTER TABLE papers ADD COLUMN ref_type TEXT DEFAULT 'article'`,
    `ALTER TABLE papers ADD COLUMN publisher TEXT DEFAULT ''`,
    `ALTER TABLE papers ADD COLUMN edition TEXT DEFAULT ''`,
    `ALTER TABLE papers ADD COLUMN chapter TEXT DEFAULT ''`,
    `ALTER TABLE papers ADD COLUMN pages TEXT DEFAULT ''`,
    `ALTER TABLE papers ADD COLUMN doi TEXT DEFAULT ''`,
    `ALTER TABLE papers ADD COLUMN abstract_text TEXT DEFAULT ''`,
    // Deduplicate keywords then enforce uniqueness to prevent race-condition duplicates
    `DELETE FROM keywords WHERE id NOT IN (SELECT MIN(id) FROM keywords GROUP BY paper_id, keyword)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_keywords_unique ON keywords(paper_id, keyword)`,
    // v1.0.3 — text-markup styles (highlight fill / underline / strikeout).
    // A new column instead of new 'type' values: the CHECK constraint on
    // type is baked into existing DBs and can't be altered in place.
    `ALTER TABLE annotations ADD COLUMN style TEXT DEFAULT 'fill'`,
  ];
  for (const sql of migrations) {
    try {
      await db.execute(sql);
    } catch {
      // column/index already exists or no-op — safe to ignore
    }
  }

  // v2.8 — Level × Revisit replaces Status × Importance. The old columns stay
  // (their CHECK constraints are baked into existing DBs and are harmless);
  // the one-time data carry-over runs exactly when `level` is first added,
  // which also covers a database restored from a pre-2.8 backup.
  //   importance  Noted → Noted, Potentially Relevant → Relevant, Must-Cite → Core
  //   status      Revisit Needed → revisit = 1 (Surveyed / Fully Reviewed fold into the level)
  let levelAdded = false;
  try {
    await db.execute(`ALTER TABLE papers ADD COLUMN level TEXT DEFAULT 'Noted'`);
    levelAdded = true;
  } catch { /* already migrated */ }
  try {
    await db.execute(`ALTER TABLE papers ADD COLUMN revisit INTEGER DEFAULT 0`);
  } catch { /* already migrated */ }
  if (levelAdded) {
    await db.execute(`
      UPDATE papers SET
        level = CASE importance
          WHEN 'Must-Cite' THEN 'Core'
          WHEN 'Potentially Relevant' THEN 'Relevant'
          ELSE 'Noted' END,
        revisit = CASE WHEN status = 'Revisit Needed' THEN 1 ELSE 0 END
    `);
  }
}
