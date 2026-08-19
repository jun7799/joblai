/**
 * JobLai 数据层 — node:sqlite（零依赖，Node 22+ --experimental-sqlite）
 * 五张核心表：jobs / greetings / interviews / resumes / funnel_events
 */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export class Store {
  constructor(dbPath) {
    if (!dbPath || dbPath === ':memory:') {
      this.db = new DatabaseSync(dbPath || ':memory:');
    } else {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      this.db = new DatabaseSync(dbPath);
    }
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        url TEXT UNIQUE NOT NULL,
        title TEXT DEFAULT '',
        company TEXT DEFAULT '',
        city TEXT DEFAULT '',
        salary TEXT DEFAULT '',
        salary_min INTEGER,
        salary_max INTEGER,
        exp TEXT DEFAULT '',
        edu TEXT DEFAULT '',
        tags TEXT DEFAULT '',
        score INTEGER DEFAULT 3,
        score_reason TEXT DEFAULT '',
        status TEXT DEFAULT '新发现',
        jd_detail TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        source TEXT DEFAULT 'boss',
        first_seen_at TEXT,
        last_seen_at TEXT,
        greeted_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
      CREATE INDEX IF NOT EXISTS idx_jobs_city ON jobs(city);
      CREATE INDEX IF NOT EXISTS idx_jobs_score ON jobs(score DESC);
      CREATE TABLE IF NOT EXISTS greetings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER REFERENCES jobs(id),
        message TEXT DEFAULT '',
        sent_at TEXT,
        result TEXT DEFAULT '',
        reply_status TEXT DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS interviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER REFERENCES jobs(id),
        round TEXT DEFAULT '',
        interviewer TEXT DEFAULT '',
        transcript TEXT DEFAULT '',
        analysis TEXT DEFAULT '',
        follow_up TEXT DEFAULT '',
        created_at TEXT
      );
      CREATE TABLE IF NOT EXISTS resumes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        path TEXT,
        category TEXT DEFAULT '',
        is_core INTEGER DEFAULT 0,
        created_at TEXT
      );
      CREATE TABLE IF NOT EXISTS funnel_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT,
        payload TEXT DEFAULT '{}',
        created_at TEXT
      );
    `);
    // 增量列迁移（旧库兼容）：收藏
    try { this.db.exec('ALTER TABLE jobs ADD COLUMN favorite INTEGER DEFAULT 0'); } catch {}
    try { this.db.exec('CREATE INDEX IF NOT EXISTS idx_jobs_favorite ON jobs(favorite)'); } catch {}
    this.#prepare();
  }

  #prepare() {
    this.stmts = {
      upsertJob: this.db.prepare(`
        INSERT INTO jobs (url, title, company, city, salary, salary_min, salary_max, exp, edu, tags, score, score_reason, first_seen_at, last_seen_at)
        VALUES (@url, @title, @company, @city, @salary, @salary_min, @salary_max, @exp, @edu, @tags, @score, @score_reason, @now, @now)
        ON CONFLICT(url) DO UPDATE SET
          title=excluded.title, company=excluded.company, city=excluded.city,
          salary=excluded.salary, salary_min=excluded.salary_min, salary_max=excluded.salary_max,
          exp=excluded.exp, edu=excluded.edu, tags=excluded.tags,
          score=excluded.score, score_reason=excluded.score_reason,
          last_seen_at=excluded.last_seen_at
      `),
      getJobByUrl: this.db.prepare('SELECT * FROM jobs WHERE url = ?'),
      getJob: this.db.prepare('SELECT * FROM jobs WHERE id = ?'),
      listJobs: this.db.prepare(`
        SELECT * FROM jobs
        WHERE (@status = '' OR status = @status)
          AND (@city = '' OR city = @city)
          AND (@min_llm = 0 OR llm_score >= @min_llm)
          AND (@pending = 0 OR llm_score IS NULL)
          AND (@fav_only = 0 OR favorite = 1)
          AND (@q = '' OR title LIKE '%' || @q || '%' OR company LIKE '%' || @q || '%')
        ORDER BY
          -- 时间排序降粒度到「天」：同一天内按 AI 分从高到低（时间只分批次，分数定座次）
          CASE WHEN @sort = 'newest' THEN substr(first_seen_at, 1, 10) END DESC,
          (llm_score IS NULL) ASC,
          llm_score DESC,
          CASE WHEN @sort != 'newest' THEN substr(first_seen_at, 1, 10) END DESC,
          score DESC,
          last_seen_at DESC
        LIMIT @limit OFFSET @offset
      `),
      countJobs: this.db.prepare(`
        SELECT COUNT(*) AS n FROM jobs
        WHERE (@status = '' OR status = @status)
          AND (@city = '' OR city = @city)
          AND (@min_llm = 0 OR llm_score >= @min_llm)
          AND (@pending = 0 OR llm_score IS NULL)
          AND (@fav_only = 0 OR favorite = 1)
          AND (@q = '' OR title LIKE '%' || @q || '%' OR company LIKE '%' || @q || '%')
      `),
      toggleFavorite: this.db.prepare('UPDATE jobs SET favorite = 1 - favorite WHERE id = ?'),
      todayNew: this.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE first_seen_at >= @day"),
      stats: this.db.prepare('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status'),
      total: this.db.prepare('SELECT COUNT(*) AS n FROM jobs'),
      insertGreeting: this.db.prepare('INSERT INTO greetings (job_id, message, sent_at, result) VALUES (?, ?, ?, ?)'),
      logEvent: this.db.prepare('INSERT INTO funnel_events (type, payload, created_at) VALUES (?, ?, ?)'),
    };
  }

  now() { return new Date().toISOString(); }

  upsertJob(job) {
    this.stmts.upsertJob.run({ ...job, now: this.now() });
  }

  listJobs({ status = '', city = '', minLlm = 0, pending = 0, q = '', page = 1, pageSize = 50, favOnly = 0, sort = 'newest' } = {}) {
    const filter = { status, city, min_llm: Number(minLlm) || 0, pending: Number(pending) || 0, q, fav_only: Number(favOnly) || 0 };
    // node:sqlite 严格模式：count 语句只收筛选键（不带 limit/offset/sort）
    const total = this.stmts.countJobs.get(filter).n;
    const items = this.stmts.listJobs.all({ ...filter, sort, limit: Number(pageSize) || 50, offset: ((Number(page) || 1) - 1) * (Number(pageSize) || 50) });
    return { total, items };
  }

  toggleFavorite(id) {
    const r = this.stmts.toggleFavorite.run(id);
    return r.changes > 0 ? this.stmts.getJob.get(id).favorite : null;
  }

  todayNew() {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    return this.stmts.todayNew.get({ day: d.toISOString() }).n;
  }

  updateStatus(id, status, notes) {
    const r = this.stmts.updateStatus.run(status, notes ?? null, id);
    this.logEvent('status_change', { id, status });
    return r.changes > 0;
  }

  stats() { return this.stmts.stats.all(); }
  total() { return this.stmts.total.get().n; }
  logEvent(type, payload) { this.stmts.logEvent.run(type, JSON.stringify(payload ?? {}), this.now()); }
  close() { this.db.close(); }
}

export function openStore(config) {
  // __dirname = apps/job-server/src → 上三级 = 项目根
  const ROOT = path.resolve(__dirname, '../../..');
  const dbPath = config?.database?.path
    ? path.resolve(ROOT, config.database.path)
    : path.join(ROOT, 'data/joblai.db');
  return new Store(dbPath);
}
