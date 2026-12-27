import mysql, { type PoolConnection, type ResultSetHeader } from 'mysql2/promise';
import { config } from './config.ts';
import { databaseTime } from './metrics.ts';

export let pool: mysql.Pool;

const TABLES = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(190) NOT NULL UNIQUE,
    name VARCHAR(60) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('fan','admin') NOT NULL DEFAULT 'fan',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
  )`,
  `CREATE TABLE IF NOT EXISTS matches (
    id VARCHAR(40) PRIMARY KEY,
    title VARCHAR(120) NOT NULL,
    venue VARCHAR(120) NOT NULL,
    teams JSON NOT NULL,
    state JSON NOT NULL,
    running TINYINT(1) NOT NULL DEFAULT 0,
    last_seq INT UNSIGNED NOT NULL DEFAULT 0,
    round_start_seq INT UNSIGNED NOT NULL DEFAULT 0,
    next_ball_at BIGINT NOT NULL DEFAULT 0
  )`,
  // PRIMARY KEY (match_id, seq) is the replay index: rows are stored in exactly the order we read them.
  `CREATE TABLE IF NOT EXISTS balls (
    match_id VARCHAR(40) NOT NULL,
    seq INT UNSIGNED NOT NULL,
    round_no INT UNSIGNED NOT NULL,
    innings TINYINT UNSIGNED NOT NULL,
    over_no TINYINT UNSIGNED NOT NULL,
    ball_in_over TINYINT UNSIGNED NOT NULL,
    legal TINYINT(1) NOT NULL,
    batting_team VARCHAR(60) NOT NULL,
    batter VARCHAR(60) NOT NULL,
    non_striker VARCHAR(60) NOT NULL,
    bowler VARCHAR(60) NOT NULL,
    bat_runs TINYINT UNSIGNED NOT NULL,
    extras TINYINT UNSIGNED NOT NULL,
    extra_type ENUM('wide','noball','bye','legbye') NULL,
    wicket_kind ENUM('bowled','caught','lbw','stumped','run out') NULL,
    player_out VARCHAR(60) NULL,
    fielder VARCHAR(60) NULL,
    shot VARCHAR(60) NOT NULL,
    zone VARCHAR(30) NOT NULL,
    total_runs SMALLINT UNSIGNED NOT NULL,
    total_wickets TINYINT UNSIGNED NOT NULL,
    total_legal SMALLINT UNSIGNED NOT NULL,
    target SMALLINT UNSIGNED NULL,
    commentary VARCHAR(300) NULL,
    ts BIGINT NOT NULL,
    PRIMARY KEY (match_id, seq),
    KEY balls_round (match_id, round_no, seq),
    CONSTRAINT balls_match FOREIGN KEY (match_id) REFERENCES matches(id)
  )`,
  // The UNIQUE key is what guarantees one prediction per fan per over, even under concurrent requests.
  `CREATE TABLE IF NOT EXISTS predictions (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    match_id VARCHAR(40) NOT NULL,
    round_no INT UNSIGNED NOT NULL,
    innings TINYINT UNSIGNED NOT NULL,
    over_no TINYINT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    bucket ENUM('0-5','6-10','11+') NOT NULL,
    actual_runs SMALLINT UNSIGNED NULL,
    points TINYINT UNSIGNED NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY one_per_over (match_id, round_no, innings, over_no, user_id),
    KEY by_user (match_id, user_id, id),
    CONSTRAINT predictions_match FOREIGN KEY (match_id) REFERENCES matches(id),
    CONSTRAINT predictions_user FOREIGN KEY (user_id) REFERENCES users(id)
  )`,
  `CREATE TABLE IF NOT EXISTS chat_messages (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    match_id VARCHAR(40) NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    text VARCHAR(280) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    KEY recent (match_id, id),
    CONSTRAINT chat_match FOREIGN KEY (match_id) REFERENCES matches(id),
    CONSTRAINT chat_user FOREIGN KEY (user_id) REFERENCES users(id)
  )`,
  `CREATE TABLE IF NOT EXISTS commentary_lines (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    situation VARCHAR(80) NOT NULL,
    line VARCHAR(200) NOT NULL,
    UNIQUE KEY no_repeats (situation, line)
  )`,
  `CREATE TABLE IF NOT EXISTS ai_cache (
    kind VARCHAR(20) NOT NULL,
    input_hash CHAR(64) NOT NULL,
    result JSON NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (kind, input_hash)
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    name VARCHAR(40) PRIMARY KEY,
    value JSON NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    match_id VARCHAR(40) NOT NULL,
    endpoint_hash CHAR(64) NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    subscription JSON NOT NULL,
    PRIMARY KEY (match_id, endpoint_hash),
    KEY by_endpoint (endpoint_hash),
    CONSTRAINT push_match FOREIGN KEY (match_id) REFERENCES matches(id),
    CONSTRAINT push_user FOREIGN KEY (user_id) REFERENCES users(id)
  )`,
  // One row per message from a scorer or data feed. The key is what stops a repeated message from counting twice.
  `CREATE TABLE IF NOT EXISTS feed_events (
    match_id VARCHAR(40) NOT NULL,
    event_id VARCHAR(80) NOT NULL,
    seq INT UNSIGNED NOT NULL,
    PRIMARY KEY (match_id, event_id),
    CONSTRAINT feed_match FOREIGN KEY (match_id) REFERENCES matches(id)
  )`,
  `CREATE TABLE IF NOT EXISTS innings_summaries (
    match_id VARCHAR(40) NOT NULL,
    round_no INT UNSIGNED NOT NULL,
    innings TINYINT UNSIGNED NOT NULL,
    body JSON NOT NULL,
    PRIMARY KEY (match_id, round_no, innings),
    CONSTRAINT summaries_match FOREIGN KEY (match_id) REFERENCES matches(id)
  )`,
];

export async function initDb() {
  const url = new URL(config.databaseUrl);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!/^\w+$/.test(database)) throw new Error('DATABASE_URL must end with a plain database name');
  // MySQL 8 logins need either TLS or the server's public key. Asking for the key is only safe where nobody can
  // sit in between: this machine, or a private network (.internal names, as on Railway). Any other host must use TLS with a valid certificate.
  const trusted = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.internal');
  const base = {
    ...(trusted ? { allowPublicKeyRetrieval: true } : { ssl: {} }),
    host: url.hostname, port: Number(url.port || 3306),
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
  };
  const admin = await mysql.createConnection(base);
  await admin.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4`);
  await admin.end();
  pool = mysql.createPool({ ...base, database, connectionLimit: 20, charset: 'utf8mb4', timezone: 'Z' });
  for (const sql of TABLES) await pool.query(sql);
  // Added after the first release, so existing databases need it too.
  for (const sql of ['ALTER TABLE matches ADD COLUMN feed_at BIGINT NOT NULL DEFAULT 0', 'ALTER TABLE balls ADD COLUMN commentary_hi VARCHAR(400) NULL']) {
    await pool.query(sql).catch((e) => { if (e.code !== 'ER_DUP_FIELDNAME') throw e; });
  }
}

async function timed<T>(kind: 'query' | 'transaction', work: () => Promise<T>): Promise<T> {
  const stop = databaseTime.startTimer({ kind });
  try { return await work(); } finally { stop(); }
}
export async function rows<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [r] = await timed('query', () => pool.query(sql, params));
  return r as T[];
}
export async function run(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const [r] = await timed('query', () => pool.query(sql, params));
  return r as ResultSetHeader;
}
export const tx = <T>(work: (c: PoolConnection) => Promise<T>) => timed('transaction', () => transaction(work));
async function transaction<T>(work: (c: PoolConnection) => Promise<T>): Promise<T> {
  const c = await pool.getConnection();
  try {
    await c.beginTransaction();
    const result = await work(c);
    await c.commit();
    return result;
  } catch (e) {
    await c.rollback().catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
export const isDuplicate = (e: unknown) => (e as { code?: string })?.code === 'ER_DUP_ENTRY';
