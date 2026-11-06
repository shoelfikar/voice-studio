CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,          -- pbkdf2-sha256$iterasi$salt$hash
  is_admin INTEGER NOT NULL DEFAULT 0,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  daily_limit INTEGER NOT NULL DEFAULT 10 CHECK (daily_limit >= 0),
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE sessions (
  token_hash BLOB PRIMARY KEY,          -- SHA-256 dari token cookie
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE quota_usage (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,                    -- tanggal UTC
  used INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);
CREATE TABLE voices (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  transcript TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER NOT NULL,
  consent_text TEXT NOT NULL,
  consent_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE library_voices (           -- suara pustaka Fish yang dipilih admin untuk semua anggota
  id TEXT PRIMARY KEY,                  -- ID di Fish
  name TEXT NOT NULL,
  gender TEXT NOT NULL,                 -- female, male, atau kosong
  created_at TEXT NOT NULL
);
CREATE TABLE scripts (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('narasi','dialog')),
  body TEXT NOT NULL,                   -- JSON: teks, atau daftar giliran
  speed REAL NOT NULL DEFAULT 1 CHECK (speed BETWEEN 0.5 AND 2),
  voice TEXT NOT NULL DEFAULT '',       -- suara narasi; suara dialog ada di pembicaranya
  updated_at TEXT NOT NULL
);
CREATE TABLE segments (
  id TEXT PRIMARY KEY,
  script_id TEXT NOT NULL REFERENCES scripts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  text TEXT NOT NULL,
  voice TEXT NOT NULL DEFAULT '',       -- kosong = suara bawaan
  selected_take_id TEXT
);
CREATE TABLE takes (                    -- satu versi audio, sekaligus satu pekerjaan
  id TEXT PRIMARY KEY,
  segment_id TEXT NOT NULL REFERENCES segments(id) ON DELETE CASCADE,
  text TEXT NOT NULL, voice_id TEXT, voice_name TEXT NOT NULL, speed REAL NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('antre','dibuat','selesai','gagal','tertahan')),
  error TEXT NOT NULL DEFAULT '',       -- kode alasan, lihat jobs.go
  quota_day TEXT NOT NULL DEFAULT '',   -- hari UTC jatah yang dipesan, kosong bila sudah dikembalikan
  sample_rate INTEGER, duration_ms INTEGER,
  words TEXT,                           -- JSON [{text,start,end}], NULL bila tidak ada
  created_at TEXT NOT NULL
);
CREATE TABLE transcripts (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, language TEXT NOT NULL DEFAULT 'id',
  edited_text TEXT,                     -- NULL = tampilkan gabungan potongan
  created_at TEXT NOT NULL
);
CREATE TABLE transcript_parts (         -- satu potongan, sekaligus satu pekerjaan
  id TEXT PRIMARY KEY,
  transcript_id TEXT NOT NULL REFERENCES transcripts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('antre','dibuat','selesai','gagal','tertahan')),
  error TEXT NOT NULL DEFAULT '',
  quota_day TEXT NOT NULL DEFAULT '',
  queued_at TEXT NOT NULL DEFAULT '',   -- terakhir kali diantrekan
  start_ms INTEGER NOT NULL DEFAULT 0, duration_ms INTEGER NOT NULL DEFAULT 0,
  text TEXT NOT NULL DEFAULT ''
);
CREATE INDEX takes_status ON takes(status);
CREATE INDEX takes_segment ON takes(segment_id);
CREATE INDEX segments_script ON segments(script_id);
CREATE INDEX transcript_parts_status ON transcript_parts(status);
CREATE INDEX transcript_parts_transcript ON transcript_parts(transcript_id);
