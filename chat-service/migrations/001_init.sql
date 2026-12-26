-- NEXUS COLLAB / Finall Chat Microservice — PostgreSQL Schema (v1)
-- Supports: multi-org/workspace isolation, Channels/Chats(DM)/Groups,
-- monotonic per-channel sequence numbers, threads, reactions, read cursors,
-- saved contacts by email ID, and transactional outbox for Kafka publishing.

CREATE TABLE IF NOT EXISTS organizations (
  id         UUID PRIMARY KEY,
  name       TEXT NOT NULL,
  slug       TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workspaces (
  id              UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  slug            TEXT NOT NULL UNIQUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS channels (
  id                TEXT PRIMARY KEY,
  workspace_id      TEXT NOT NULL,
  type              TEXT NOT NULL CHECK (type IN ('public', 'private', 'dm', 'group', 'project_linked')),
  name              TEXT NOT NULL,
  topic             TEXT NOT NULL DEFAULT '',
  linked_project_id TEXT,
  next_sequence     BIGINT NOT NULL DEFAULT 1,
  created_by        TEXT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_channels_workspace ON channels(workspace_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS channel_members (
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT 'member',
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (channel_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_members_user ON channel_members(user_id, channel_id);

CREATE TABLE IF NOT EXISTS messages (
  id                TEXT PRIMARY KEY,
  workspace_id      TEXT NOT NULL,
  channel_id        TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  thread_root_id    TEXT REFERENCES messages(id) ON DELETE SET NULL,
  sender_id         TEXT NOT NULL,
  sender_name       TEXT NOT NULL,
  client_nonce      TEXT,
  body              TEXT NOT NULL,
  priority          TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'urgent')),
  sequence_number   BIGINT NOT NULL,
  linked_entity_type TEXT,
  linked_entity_id   TEXT,
  reply_count       INT NOT NULL DEFAULT 0,
  edited_at         TIMESTAMPTZ,
  deleted_at        TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (channel_id, sequence_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_idempotency
  ON messages(channel_id, sender_id, client_nonce)
  WHERE client_nonce IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_channel_sequence
  ON messages(channel_id, sequence_number DESC);

CREATE INDEX IF NOT EXISTS idx_messages_sender
  ON messages(sender_id, created_at DESC);

CREATE TABLE IF NOT EXISTS message_reactions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  emoji      TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS channel_read_cursors (
  channel_id         TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id            TEXT NOT NULL,
  last_read_sequence BIGINT NOT NULL DEFAULT 0,
  last_read_msg_id   TEXT,
  read_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE IF NOT EXISTS saved_contacts (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  email        TEXT NOT NULL,
  name         TEXT NOT NULL,
  note         TEXT NOT NULL DEFAULT '',
  created_by   TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, email)
);

-- Transactional Outbox: written in the same DB tx as messages/channels.
-- A background publisher drains unpublished rows to Kafka topics.
CREATE TABLE IF NOT EXISTS outbox_events (
  event_id           TEXT PRIMARY KEY,
  topic              TEXT NOT NULL,
  partition_key      TEXT NOT NULL,
  event_type         TEXT NOT NULL,
  event_version      INT NOT NULL DEFAULT 1,
  workspace_id       TEXT NOT NULL,
  channel_id         TEXT,
  aggregate_sequence BIGINT,
  payload            JSONB NOT NULL,
  published_at       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_outbox_unpublished
  ON outbox_events(created_at ASC)
  WHERE published_at IS NULL;
