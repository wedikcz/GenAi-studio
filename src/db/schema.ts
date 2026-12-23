import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const nexusUsers = pgTable('nexus_users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  username: text('username').notNull().unique(),
  email: text('email').notNull(),
  passwordHash: text('password_hash'),
  roles: jsonb('roles').$type<string[]>().notNull().default(['operator']),
  scopes: jsonb('scopes').$type<string[]>().notNull().default(['chat:read', 'chat:write', 'osint:run']),
  isActive: boolean('is_active').notNull().default(true),
  failedAttempts: integer('failed_attempts').notNull().default(0),
  lockedUntil: timestamp('locked_until'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const nexusSigningKeys = pgTable('nexus_signing_keys', {
  kid: text('kid').primaryKey(),
  alg: text('alg').notNull().default('RS256'),
  publicJwk: jsonb('public_jwk').$type<{
    kty: string;
    use: string;
    alg: string;
    kid: string;
    n: string;
    e: string;
  }>().notNull(),
  privateKeyPem: text('private_key_pem').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  retiredAt: timestamp('retired_at'),
});

export const nexusSessions = pgTable('nexus_sessions', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => nexusUsers.id, { onDelete: 'cascade' })
    .notNull(),
  familyId: text('family_id').notNull(),
  refreshTokenHash: text('refresh_token_hash').notNull().unique(),
  userAgent: text('user_agent').notNull().default(''),
  ipAddress: text('ip_address').notNull().default(''),
  used: boolean('used').notNull().default(false),
  revoked: boolean('revoked').notNull().default(false),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at').notNull().defaultNow(),
});

export const nexusWsTickets = pgTable('nexus_ws_tickets', {
  ticketHash: text('ticket_hash').primaryKey(),
  userId: integer('user_id')
    .references(() => nexusUsers.id, { onDelete: 'cascade' })
    .notNull(),
  scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
  consumed: boolean('consumed').notNull().default(false),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const nexusWebhookNonces = pgTable('nexus_webhook_nonces', {
  nonce: text('nonce').primaryKey(),
  receivedAt: timestamp('received_at').notNull().defaultNow(),
});

export const nexusAgentRuns = pgTable('nexus_agent_runs', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => nexusUsers.id, { onDelete: 'cascade' })
    .notNull(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  prompt: text('prompt').notNull(),
  status: text('status').notNull().default('running'),
  output: text('output').notNull().default(''),
  reasoning: text('reasoning').notNull().default(''),
  toolCalls: jsonb('tool_calls').$type<Array<Record<string, unknown>>>().notNull().default([]),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  completedAt: timestamp('completed_at'),
});

export const nexusAuditLogs = pgTable('nexus_audit_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id'),
  action: text('action').notNull(),
  resource: text('resource').notNull().default(''),
  outcome: text('outcome').notNull(),
  detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
  ipAddress: text('ip_address').notNull().default(''),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const nexusProviderConfigs = pgTable('nexus_provider_configs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => nexusUsers.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  brainMode: text('brain_mode').notNull().default('hybrid_cascade'),
  ollamaUrl: text('ollama_url').notNull().default('http://localhost:11434/v1'),
  customEndpointUrl: text('custom_endpoint_url').notNull().default(''),
  defaultModel: text('default_model').notNull().default('qwen3.5:latest'),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const nexusWorkspaceOverrides = pgTable(
  'nexus_workspace_overrides',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => nexusUsers.id, { onDelete: 'cascade' })
      .notNull(),
    filePath: text('file_path').notNull(),
    content: text('content').notNull(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('nexus_workspace_overrides_user_path_idx').on(table.userId, table.filePath),
  ]
);

export const nexusCustomPlugins = pgTable(
  'nexus_custom_plugins',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => nexusUsers.id, { onDelete: 'cascade' })
      .notNull(),
    filePath: text('file_path').notNull(),
    description: text('description').notNull().default(''),
    content: text('content').notNull(),
    executable: boolean('executable').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('nexus_custom_plugins_user_path_idx').on(table.userId, table.filePath),
  ]
);

export const nexusStudioAgents = pgTable('nexus_studio_agents', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => nexusUsers.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  role: text('role').notNull(),
  description: text('description').notNull().default(''),
  systemPrompt: text('system_prompt').notNull(),
  skills: jsonb('skills').$type<string[]>().notNull().default([]),
  rlIterations: integer('rl_iterations').notNull().default(2),
  modelPreference: text('model_preference').notNull().default('auto'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const nexusStudioWorkflows = pgTable('nexus_studio_workflows', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => nexusUsers.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  nodes: jsonb('nodes').$type<Array<Record<string, unknown>>>().notNull().default([]),
  edges: jsonb('edges').$type<Array<Record<string, unknown>>>().notNull().default([]),
  rlEnabled: boolean('rl_enabled').notNull().default(true),
  rlMaxIterations: integer('rl_max_iterations').notNull().default(2),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const nexusStudioRuns = pgTable('nexus_studio_runs', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => nexusUsers.id, { onDelete: 'cascade' })
    .notNull(),
  workflowId: text('workflow_id'),
  workflowName: text('workflow_name').notNull(),
  prompt: text('prompt').notNull(),
  engineLabel: text('engine_label').notNull().default('zero-key'),
  status: text('status').notNull().default('completed'),
  rlScoreInitial: integer('rl_score_initial').notNull().default(0),
  rlScoreFinal: integer('rl_score_final').notNull().default(0),
  steps: jsonb('steps').$type<Array<Record<string, unknown>>>().notNull().default([]),
  artifacts: jsonb('artifacts').$type<Array<Record<string, unknown>>>().notNull().default([]),
  finalAnswer: text('final_answer').notNull().default(''),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  completedAt: timestamp('completed_at'),
});

export const nexusOmniSessions = pgTable('nexus_omni_sessions', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => nexusUsers.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull().default('Nová Omni relace'),
  mode: text('mode').notNull().default('chat'),
  engine: text('engine').notNull().default('gemini-helium'),
  thinkingLevel: text('thinking_level').notNull().default('medium'),
  groundingEnabled: boolean('grounding_enabled').notNull().default(true),
  messages: jsonb('messages').$type<Array<Record<string, unknown>>>().notNull().default([]),
  artifacts: jsonb('artifacts').$type<Array<Record<string, unknown>>>().notNull().default([]),
  multimodalNotes: jsonb('multimodal_notes').$type<Array<Record<string, unknown>>>().notNull().default([]),
  rubricScore: integer('rubric_score').notNull().default(0),
  rubricDetail: jsonb('rubric_detail').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const nexusVideoProjects = pgTable('nexus_video_projects', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => nexusUsers.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  aspectRatio: text('aspect_ratio').notNull().default('9:16'),
  theme: text('theme').notNull().default('obsidian'),
  fps: integer('fps').notNull().default(30),
  durationSec: integer('duration_sec').notNull().default(18),
  scenes: jsonb('scenes').$type<Array<Record<string, unknown>>>().notNull().default([]),
  subtitlesSrt: text('subtitles_srt').notNull().default(''),
  moviepyScript: text('moviepy_script').notNull().default(''),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const nexusHybridMemory = pgTable('nexus_hybrid_memory', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => nexusUsers.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  tags: jsonb('tags').$type<string[]>().notNull().default([]),
  embedding: jsonb('embedding').$type<number[]>().notNull().default([]),
  source: text('source').notNull().default('manual'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const nexusRunTraces = pgTable('nexus_run_traces', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => nexusUsers.id, { onDelete: 'cascade' })
    .notNull(),
  runId: text('run_id').notNull(),
  workflowName: text('workflow_name').notNull(),
  prompt: text('prompt').notNull(),
  totalMs: integer('total_ms').notNull().default(0),
  guardrailFlags: jsonb('guardrail_flags').$type<string[]>().notNull().default([]),
  spans: jsonb('spans').$type<Array<Record<string, unknown>>>().notNull().default([]),
  followUps: jsonb('follow_ups').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const nexusStudioEvolutions = pgTable('nexus_studio_evolutions', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => nexusUsers.id, { onDelete: 'cascade' })
    .notNull(),
  kind: text('kind').notNull(),
  targetId: text('target_id').notNull(),
  title: text('title').notNull(),
  summary: text('summary').notNull().default(''),
  rlScoreBefore: integer('rl_score_before').notNull().default(0),
  rlScoreAfter: integer('rl_score_after').notNull().default(0),
  validationPassed: boolean('validation_passed').notNull().default(true),
  reverted: boolean('reverted').notNull().default(false),
  beforeState: jsonb('before_state').$type<Record<string, unknown>>().notNull().default({}),
  afterState: jsonb('after_state').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

