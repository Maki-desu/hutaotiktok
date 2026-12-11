import pg from "pg";

const { Pool } = pg;

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS admin_settings (
    id serial PRIMARY KEY,
    logo_url text,
    banner_url text,
    tiktok_profile_url text,
    tiktok_avatar_url text,
    site_title text NOT NULL DEFAULT 'HutaoTik',
    footer_text text NOT NULL DEFAULT 'Powered by Makisensei',
    downloads_enabled boolean NOT NULL DEFAULT true,
    alerts_enabled boolean NOT NULL DEFAULT true,
    history_enabled boolean NOT NULL DEFAULT true,
    showcase_enabled boolean NOT NULL DEFAULT true,
    max_showcase_pins integer NOT NULL DEFAULT 3,
    admin_name text NOT NULL DEFAULT 'Admin',
    youtube_enabled boolean NOT NULL DEFAULT true,
    facebook_enabled boolean NOT NULL DEFAULT true,
    analyze_enabled boolean NOT NULL DEFAULT true,
    unavailable_downloaders text NOT NULL DEFAULT '{}',
    downloader_notes text NOT NULL DEFAULT '{}'
  )`,
  `ALTER TABLE admin_settings
    ADD COLUMN IF NOT EXISTS unavailable_downloaders text NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS downloader_notes text NOT NULL DEFAULT '{}'`,
  `CREATE TABLE IF NOT EXISTS announcements (
    id serial PRIMARY KEY,
    content text NOT NULL,
    color_type text NOT NULL DEFAULT 'info',
    expires_at timestamp,
    is_permanent boolean NOT NULL DEFAULT false,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS monitored_accounts (
    id serial PRIMARY KEY,
    tiktok_url text NOT NULL,
    username text NOT NULL,
    display_name text,
    bio text,
    avatar_url text,
    notifications_enabled boolean NOT NULL DEFAULT true,
    last_checked_at timestamp,
    last_video_id text,
    last_video_count integer,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS post_notifications (
    id serial PRIMARY KEY,
    monitored_account_id integer NOT NULL,
    username text NOT NULL,
    avatar_url text,
    video_id text NOT NULL,
    video_title text NOT NULL,
    thumbnail text,
    video_url text NOT NULL,
    is_read boolean NOT NULL DEFAULT false,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS download_history (
    id serial PRIMARY KEY,
    video_id text NOT NULL,
    title text NOT NULL,
    author text NOT NULL,
    author_username text NOT NULL,
    thumbnail text,
    quality text NOT NULL,
    downloaded_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS showcase_videos (
    id serial PRIMARY KEY,
    tiktok_url text NOT NULL,
    video_id text NOT NULL,
    title text NOT NULL,
    author_username text NOT NULL,
    author_display_name text,
    author_avatar text,
    thumbnail text,
    play_url text NOT NULL,
    is_pinned boolean NOT NULL DEFAULT false,
    pinned_at timestamp,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS app_releases (
    id serial PRIMARY KEY,
    version_code integer NOT NULL UNIQUE,
    version_name text NOT NULL,
    title text NOT NULL DEFAULT '',
    changelog text NOT NULL,
    download_url text,
    file_name text,
    file_size integer,
    sha256 text,
    is_mandatory boolean NOT NULL DEFAULT false,
    show_one_day_notice boolean NOT NULL DEFAULT false,
    min_supported_version_code integer,
    is_active boolean NOT NULL DEFAULT true,
    download_count integer NOT NULL DEFAULT 0,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE app_releases
    ADD COLUMN IF NOT EXISTS show_one_day_notice boolean NOT NULL DEFAULT false`,
  `CREATE TABLE IF NOT EXISTS app_update_devices (
    token text PRIMARY KEY,
    created_at timestamp NOT NULL DEFAULT now(),
    last_seen_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS app_installations (
    install_id text PRIMARY KEY,
    version_code integer NOT NULL,
    version_name text NOT NULL,
    platform text NOT NULL DEFAULT 'android',
    device_model text,
    android_version text,
    apk_sha256 text,
    recognized_version_code integer,
    last_seen_at timestamp NOT NULL DEFAULT now(),
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE app_installations
    ADD COLUMN IF NOT EXISTS apk_sha256 text,
    ADD COLUMN IF NOT EXISTS recognized_version_code integer`,
  `CREATE TABLE IF NOT EXISTS app_update_requests (
    id serial PRIMARY KEY,
    install_id text,
    current_version_code integer,
    current_version_name text,
    target_release_id integer,
    target_version_code integer,
    target_version_name text,
    reason text NOT NULL DEFAULT 'download_unavailable',
    error_message text,
    device_model text,
    android_version text,
    status text NOT NULL DEFAULT 'pending',
    created_at timestamp NOT NULL DEFAULT now(),
    resolved_at timestamp
  )`,
  `CREATE INDEX IF NOT EXISTS app_update_requests_status_created_idx
    ON app_update_requests (status, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS suggestions (
    id serial PRIMARY KEY,
    author_name text NOT NULL DEFAULT 'Anonymous',
    content text NOT NULL,
    image_urls text,
    status text NOT NULL DEFAULT 'reviewing',
    upvotes integer NOT NULL DEFAULT 0,
    admin_note text,
    reviewed_at timestamp,
    archived_at timestamp,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE suggestions
    ADD COLUMN IF NOT EXISTS image_urls text`,
  `CREATE TABLE IF NOT EXISTS suggestion_votes (
    id serial PRIMARY KEY,
    suggestion_id integer NOT NULL REFERENCES suggestions(id) ON DELETE CASCADE,
    voter_id text NOT NULL,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS suggestion_votes_suggestion_voter_idx
    ON suggestion_votes (suggestion_id, voter_id)`,
  `CREATE TABLE IF NOT EXISTS suggestion_comments (
    id serial PRIMARY KEY,
    suggestion_id integer NOT NULL REFERENCES suggestions(id) ON DELETE CASCADE,
    author_name text NOT NULL DEFAULT 'Anonymous',
    content text NOT NULL,
    is_admin boolean NOT NULL DEFAULT false,
    reply_to text,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS suggestion_comments_suggestion_created_idx
    ON suggestion_comments (suggestion_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS custom_push_notifications (
    id serial PRIMARY KEY,
    title text NOT NULL,
    body text NOT NULL,
    accent_type text NOT NULL DEFAULT 'info',
    target_route text NOT NULL DEFAULT '/',
    fcm_delivered_count integer NOT NULL DEFAULT 0,
    fcm_device_count integer NOT NULL DEFAULT 0,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS cloud_broadcasts (
    id text PRIMARY KEY,
    kind text NOT NULL,
    version_name text,
    title text NOT NULL,
    message text NOT NULL,
    accent_type text NOT NULL DEFAULT 'update',
    action_url text,
    send_push boolean NOT NULL DEFAULT true,
    fcm_delivered_count integer NOT NULL DEFAULT 0,
    fcm_device_count integer NOT NULL DEFAULT 0,
    created_at timestamp NOT NULL DEFAULT now()
  )`,
];

async function connectPoolWithSslFallback(connectionString) {
  let explicitSslMode = "";
  try {
    explicitSslMode = (new URL(connectionString).searchParams.get("sslmode") ?? "").toLowerCase();
  } catch {
    /* ignore */
  }
  const preferSsl = explicitSslMode !== "disable";
  const makePool = (useSsl) =>
    new Pool({
      connectionString,
      connectionTimeoutMillis: 15000,
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    });

  let pool = makePool(preferSsl);
  try {
    await pool.query("SELECT 1");
    return pool;
  } catch (err) {
    await pool.end().catch(() => {});
    const msg = err instanceof Error ? err.message : String(err ?? "");
    if (preferSsl && !explicitSslMode && /does not support ssl/i.test(msg)) {
      pool = makePool(false);
      await pool.query("SELECT 1");
      return pool;
    }
    throw err;
  }
}

async function main() {
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl) {
    console.log("[db] DATABASE_URL not set; skipping pre-deploy schema push.");
    return;
  }

  let pool = null;
  try {
    pool = await connectPoolWithSslFallback(dbUrl);
    const client = await pool.connect();
    try {
      for (const statement of SCHEMA_STATEMENTS) {
        await client.query(statement);
      }
    } finally {
      client.release();
    }
    console.log("[db] Database schema ensured successfully.");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? "");
    console.warn(
      `[db] Warning: pre-deploy schema push could not complete (${msg}). Continuing startup so Database Settings API remains reachable.`,
    );
  } finally {
    if (pool) {
      await pool.end().catch(() => {});
    }
  }
}

await main();
