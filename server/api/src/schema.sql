CREATE TABLE IF NOT EXISTS platform_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,name TEXT NOT NULL,password_hash TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('active','suspended')),platform_role TEXT NOT NULL CHECK(platform_role IN ('user','admin')),created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS user_avatars (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,version TEXT NOT NULL,image BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY,name TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('personal','team')),status TEXT NOT NULL CHECK(status IN ('active','suspended')),storage_key TEXT NOT NULL UNIQUE,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS memberships (workspace_id TEXT NOT NULL REFERENCES workspaces(id),user_id TEXT NOT NULL REFERENCES users(id),role TEXT NOT NULL CHECK(role IN ('owner','member')),joined_at INTEGER NOT NULL,PRIMARY KEY(workspace_id,user_id));
CREATE UNIQUE INDEX IF NOT EXISTS one_workspace_owner ON memberships(workspace_id) WHERE role='owner';
CREATE TABLE IF NOT EXISTS account_sessions (id TEXT PRIMARY KEY,token_hash TEXT NOT NULL UNIQUE,user_id TEXT NOT NULL REFERENCES users(id),purpose TEXT NOT NULL CHECK(purpose IN ('account','operator')),name TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invitations (id TEXT PRIMARY KEY,token_hash TEXT NOT NULL UNIQUE,workspace_id TEXT NOT NULL REFERENCES workspaces(id),created_by TEXT NOT NULL REFERENCES users(id),created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,used_at INTEGER,used_by TEXT REFERENCES users(id),revoked_at INTEGER);
CREATE TABLE IF NOT EXISTS account_attempts (bucket TEXT PRIMARY KEY,started_at INTEGER NOT NULL,attempts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS collaboration_groups (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL,
    PRIMARY KEY(workspace_id, conversation_id)
);
CREATE TABLE IF NOT EXISTS collaboration_people (
    workspace_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id),
    joined_at INTEGER NOT NULL,
    PRIMARY KEY(workspace_id, conversation_id, user_id),
    FOREIGN KEY(workspace_id, conversation_id)
        REFERENCES collaboration_groups(workspace_id, conversation_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS collaboration_people_user
    ON collaboration_people(user_id, workspace_id, conversation_id);
CREATE TABLE IF NOT EXISTS collaboration_invitations (
    token_hash TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    recipient_user_id TEXT REFERENCES users(id),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_by TEXT REFERENCES users(id),
    FOREIGN KEY(workspace_id, conversation_id)
        REFERENCES collaboration_groups(workspace_id, conversation_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS collaboration_invitations_group
    ON collaboration_invitations(workspace_id, conversation_id, expires_at);
CREATE TABLE IF NOT EXISTS collaboration_directs (
    first_user_id TEXT NOT NULL REFERENCES users(id),
    second_user_id TEXT NOT NULL REFERENCES users(id),
    workspace_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    CHECK(first_user_id < second_user_id),
    PRIMARY KEY(first_user_id, second_user_id),
    UNIQUE(workspace_id, conversation_id),
    FOREIGN KEY(workspace_id, conversation_id)
        REFERENCES collaboration_groups(workspace_id, conversation_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS human_voice_calls (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    caller_id TEXT NOT NULL REFERENCES users(id),
    callee_id TEXT NOT NULL REFERENCES users(id),
    offer TEXT,
    answer TEXT,
    status TEXT NOT NULL CHECK(status IN ('ringing','connected','ended','declined','missed')),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    answered_at INTEGER,
    ended_at INTEGER,
    CHECK(caller_id <> callee_id),
    FOREIGN KEY(workspace_id, conversation_id)
        REFERENCES collaboration_directs(workspace_id, conversation_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS human_voice_calls_caller ON human_voice_calls(caller_id, expires_at);
CREATE INDEX IF NOT EXISTS human_voice_calls_callee ON human_voice_calls(callee_id, expires_at);
CREATE INDEX IF NOT EXISTS human_voice_calls_active_expiry
    ON human_voice_calls(expires_at) WHERE status IN ('ringing','connected');
CREATE INDEX IF NOT EXISTS human_voice_calls_conversation
    ON human_voice_calls(workspace_id, conversation_id, created_at);
CREATE TABLE IF NOT EXISTS contact_preferences (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    enabled INTEGER NOT NULL CHECK(enabled IN (0,1))
);
CREATE TABLE IF NOT EXISTS user_contacts (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    contact_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    CHECK(owner_id <> contact_id),
    PRIMARY KEY(owner_id,contact_id)
);
CREATE TABLE IF NOT EXISTS website_project_shares (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    project_key TEXT NOT NULL,
    publisher_id TEXT REFERENCES users(id),
    revision TEXT NOT NULL,
    token TEXT UNIQUE,
    visibility TEXT NOT NULL CHECK(visibility IN ('private','invited','team','public')),
    version_id TEXT,
    viewer_ids TEXT NOT NULL,
    PRIMARY KEY(workspace_id,project_key)
);
CREATE TABLE IF NOT EXISTS routine_webhook_keys (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    routine_id TEXT NOT NULL,
    issuer_id TEXT NOT NULL REFERENCES users(id),
    revision TEXT NOT NULL,
    key_digest TEXT,
    target_generation TEXT NOT NULL,
    PRIMARY KEY(workspace_id,routine_id)
);
CREATE TABLE IF NOT EXISTS account_workspace_avatar_themes (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    theme_json TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK(revision > 0),
    PRIMARY KEY(user_id, workspace_id)
);
