CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  created_at TIMESTAMP DEFAULT NOW()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS content_blocks (
  id SERIAL PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  content TEXT NOT NULL,
  section TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS albums (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  cover_image TEXT NOT NULL,
  release_date TIMESTAMP,
  spotify_url TEXT,
  apple_music_url TEXT,
  description TEXT,
  hidden BOOLEAN DEFAULT FALSE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS tracks (
  id SERIAL PRIMARY KEY,
  album_id INTEGER REFERENCES albums(id),
  title TEXT NOT NULL,
  audio_url TEXT NOT NULL,
  spotify_url TEXT,
  photo_url TEXT,
  duration TEXT,
  play_count INTEGER NOT NULL DEFAULT 0,
  is_single BOOLEAN DEFAULT FALSE,
  is_featured BOOLEAN DEFAULT FALSE,
  hidden BOOLEAN DEFAULT FALSE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS videos (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  youtube_url TEXT NOT NULL,
  thumbnail_url TEXT,
  type TEXT NOT NULL DEFAULT 'clip',
  category TEXT DEFAULT 'music_video',
  is_featured BOOLEAN DEFAULT FALSE,
  hidden BOOLEAN DEFAULT FALSE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  date TIMESTAMP NOT NULL,
  location TEXT NOT NULL,
  venue TEXT,
  ticket_url TEXT,
  type TEXT DEFAULT 'concert',
  hidden BOOLEAN DEFAULT FALSE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS press (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  source TEXT NOT NULL,
  url TEXT NOT NULL,
  snippet TEXT,
  date TIMESTAMP,
  hidden BOOLEAN DEFAULT FALSE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS photos (
  id SERIAL PRIMARY KEY,
  image_url TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT DEFAULT 'concert',
  display_order INTEGER DEFAULT 0,
  hidden BOOLEAN DEFAULT FALSE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS messages (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT,
  message TEXT NOT NULL,
  read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);
--> statement-breakpoint
ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'admin';
--> statement-breakpoint
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW();
--> statement-breakpoint
ALTER TABLE albums ADD COLUMN IF NOT EXISTS release_date TIMESTAMP;
--> statement-breakpoint
ALTER TABLE albums ADD COLUMN IF NOT EXISTS spotify_url TEXT;
--> statement-breakpoint
ALTER TABLE albums ADD COLUMN IF NOT EXISTS apple_music_url TEXT;
--> statement-breakpoint
ALTER TABLE albums ADD COLUMN IF NOT EXISTS description TEXT;
--> statement-breakpoint
ALTER TABLE albums ADD COLUMN IF NOT EXISTS hidden BOOLEAN DEFAULT FALSE;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS album_id INTEGER;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS spotify_url TEXT;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS photo_url TEXT;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS duration TEXT;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS play_count INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS is_single BOOLEAN DEFAULT FALSE;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS is_featured BOOLEAN DEFAULT FALSE;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS hidden BOOLEAN DEFAULT FALSE;
--> statement-breakpoint
ALTER TABLE videos ADD COLUMN IF NOT EXISTS thumbnail_url TEXT;
--> statement-breakpoint
ALTER TABLE videos ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'clip';
--> statement-breakpoint
ALTER TABLE videos ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'music_video';
--> statement-breakpoint
ALTER TABLE videos ADD COLUMN IF NOT EXISTS is_featured BOOLEAN DEFAULT FALSE;
--> statement-breakpoint
ALTER TABLE videos ADD COLUMN IF NOT EXISTS hidden BOOLEAN DEFAULT FALSE;
--> statement-breakpoint
ALTER TABLE events ADD COLUMN IF NOT EXISTS venue TEXT;
--> statement-breakpoint
ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_url TEXT;
--> statement-breakpoint
ALTER TABLE events ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'concert';
--> statement-breakpoint
ALTER TABLE events ADD COLUMN IF NOT EXISTS hidden BOOLEAN DEFAULT FALSE;
--> statement-breakpoint
ALTER TABLE press ADD COLUMN IF NOT EXISTS snippet TEXT;
--> statement-breakpoint
ALTER TABLE press ADD COLUMN IF NOT EXISTS date TIMESTAMP;
--> statement-breakpoint
ALTER TABLE press ADD COLUMN IF NOT EXISTS hidden BOOLEAN DEFAULT FALSE;
--> statement-breakpoint
ALTER TABLE photos ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'concert';
--> statement-breakpoint
ALTER TABLE photos ADD COLUMN IF NOT EXISTS display_order INTEGER DEFAULT 0;
--> statement-breakpoint
ALTER TABLE photos ADD COLUMN IF NOT EXISTS hidden BOOLEAN DEFAULT FALSE;
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN IF NOT EXISTS subject TEXT;
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN IF NOT EXISTS read BOOLEAN DEFAULT FALSE;
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW();
--> statement-breakpoint
UPDATE users SET role = 'admin' WHERE role IS NULL;
--> statement-breakpoint
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'admin';
--> statement-breakpoint
ALTER TABLE users ALTER COLUMN role SET NOT NULL;
--> statement-breakpoint
UPDATE tracks SET play_count = 0 WHERE play_count IS NULL;
--> statement-breakpoint
ALTER TABLE tracks ALTER COLUMN play_count SET DEFAULT 0;
--> statement-breakpoint
ALTER TABLE tracks ALTER COLUMN play_count SET NOT NULL;
--> statement-breakpoint
UPDATE videos SET type = 'clip' WHERE type IS NULL;
--> statement-breakpoint
ALTER TABLE videos ALTER COLUMN type SET DEFAULT 'clip';
--> statement-breakpoint
ALTER TABLE videos ALTER COLUMN type SET NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS users_username_key ON users (username);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS content_blocks_key_key ON content_blocks (key);
--> statement-breakpoint
DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'tracks'::regclass
      AND conname = 'tracks_album_id_albums_id_fk'
  ) THEN
    ALTER TABLE tracks
      ADD CONSTRAINT tracks_album_id_albums_id_fk
      FOREIGN KEY (album_id) REFERENCES albums(id) NOT VALID;
  END IF;
END
$migration$;
