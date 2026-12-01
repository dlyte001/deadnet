PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS devices (
  device_id     TEXT PRIMARY KEY,
  username      TEXT NOT NULL CHECK (length(username) BETWEEN 1 AND 32),
  token_hash    TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  registered_at TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS channels (
  channel_id  TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 64),
  description TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  is_default  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS memberships (
  channel_id     TEXT NOT NULL REFERENCES channels(channel_id) ON DELETE CASCADE,
  device_id     TEXT NOT NULL REFERENCES devices(device_id) ON DELETE CASCADE,
  joined_at      TEXT NOT NULL,
  join_watermark INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (channel_id, device_id)
);

CREATE TABLE IF NOT EXISTS stream_state (
  stream_id    TEXT PRIMARY KEY,
  next_sequence INTEGER NOT NULL CHECK (next_sequence >= 1) DEFAULT 1,
  updated_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id               TEXT PRIMARY KEY,
  stream_id        TEXT NOT NULL,
  kind             TEXT NOT NULL CHECK (kind IN ('channel', 'dm', 'sos')),
  sender_id        TEXT NOT NULL REFERENCES devices(device_id),
  sender_username  TEXT NOT NULL,
  content          TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 2000),
  severity         TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical', 'life-threatening', 'unknown')),
  client_timestamp TEXT NOT NULL,
  server_timestamp TEXT NOT NULL,
  sequence_number  INTEGER NOT NULL CHECK (sequence_number >= 1),
  UNIQUE (stream_id, sequence_number)
);

CREATE INDEX IF NOT EXISTS idx_messages_stream_seq ON messages(stream_id, sequence_number);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages(sender_id);

CREATE TABLE IF NOT EXISTS delivery_records (
  message_id       TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  stream_id       TEXT NOT NULL,
  recipient_id     TEXT NOT NULL REFERENCES devices(device_id),
  kind             TEXT NOT NULL DEFAULT 'device' CHECK (kind = 'device'),
  acknowledged_at  TEXT,
  PRIMARY KEY (message_id, recipient_id, kind)
);

CREATE INDEX IF NOT EXISTS idx_delivery_recipient ON delivery_records(recipient_id, acknowledged_at);
CREATE INDEX IF NOT EXISTS idx_delivery_stream ON delivery_records(stream_id);

CREATE TABLE IF NOT EXISTS dm_members (
  stream_id TEXT NOT NULL,
  device_id TEXT NOT NULL REFERENCES devices(device_id) ON DELETE CASCADE,
  PRIMARY KEY (stream_id, device_id)
);

CREATE TABLE IF NOT EXISTS sos_broadcasts (
  broadcast_id    TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  sender_id       TEXT NOT NULL REFERENCES devices(device_id),
  content         TEXT NOT NULL,
  severity        TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical', 'life-threatening')),
  manual_severity TEXT CHECK (manual_severity IS NULL OR manual_severity IN ('info', 'warning', 'critical', 'life-threatening')),
  classification  TEXT NOT NULL DEFAULT '{}',
  sequence_number INTEGER NOT NULL,
  server_timestamp TEXT NOT NULL,
  client_timestamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sos_sequence ON sos_broadcasts(sequence_number);

CREATE TABLE IF NOT EXISTS sos_acknowledgements (
  broadcast_id    TEXT NOT NULL REFERENCES sos_broadcasts(broadcast_id) ON DELETE CASCADE,
  acknowledged_by TEXT NOT NULL REFERENCES devices(device_id),
  acknowledged_at TEXT NOT NULL,
  PRIMARY KEY (broadcast_id, acknowledged_by)
);
