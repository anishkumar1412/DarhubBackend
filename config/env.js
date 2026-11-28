import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import Joi from 'joi';
import logger from '../utils/logger.js';

// Resolve .env relative to THIS file (config/env.js → project root). ENV_FILE points elsewhere, e.g. a test setup
// against a local database: ENV_FILE=.env.test node server.js
const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);
const envPath    = process.env.ENV_FILE ? path.resolve(process.env.ENV_FILE) : path.resolve(__dirname, '../.env');

dotenv.config({ path: envPath });

// ── Normalize / parse connection strings & credentials ─────────────
const rawDb = process.env.DATABASE_URL || (process.env.DB_HOST && (process.env.DB_HOST.startsWith('postgres://') || process.env.DB_HOST.startsWith('postgresql://')) ? process.env.DB_HOST : null);
if (rawDb) {
  try {
    const parsed = new URL(rawDb);
    process.env.DB_HOST = parsed.hostname;
    if (parsed.port) process.env.DB_PORT = parsed.port;
    if (parsed.username) process.env.DB_USER = decodeURIComponent(parsed.username);
    if (parsed.password) process.env.DB_PASSWORD = decodeURIComponent(parsed.password);
    if (parsed.pathname && parsed.pathname.length > 1) {
      process.env.DB_NAME = parsed.pathname.replace(/^\//, '');
    }
    if (!process.env.DB_DIALECT) process.env.DB_DIALECT = 'postgres';
  } catch (err) {
    // leave as-is if parsing fails
  }
}

// Render internal database hostname check (dpg-xxxx without domain)
if (process.env.DB_HOST && /^dpg-[a-z0-9]+$/i.test(process.env.DB_HOST)) {
  const warningMsg = `⚠️ DB_HOST "${process.env.DB_HOST}" is a Render Internal Database Hostname. From Vercel or outside Render, you must use the Render External Database URL (e.g. dpg-xxx.oregon-postgres.render.com).`;
  console.warn(warningMsg);
}

// Auto-detect base64 or JSON in FCM_SERVICE_ACCOUNT_FILE
if (process.env.FCM_SERVICE_ACCOUNT_FILE && !process.env.FCM_SERVICE_ACCOUNT_JSON) {
  const trimmed = process.env.FCM_SERVICE_ACCOUNT_FILE.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('ewog')) {
    process.env.FCM_SERVICE_ACCOUNT_JSON = trimmed;
    delete process.env.FCM_SERVICE_ACCOUNT_FILE;
  }
}

// Clean up trailing quotes or escaped backslashes in JWT secrets
if (process.env.JWT_REFRESH_SECRET) {
  process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET.replace(/^['"]|['"\\]+$/g, '');
}
if (process.env.JWT_SECRET) {
  process.env.JWT_SECRET = process.env.JWT_SECRET.replace(/^['"]|['"\\]+$/g, '');
}

const envSchema = Joi.object({
  // ── Database ──────────────────────────────────────────────────
  DB_HOST:     Joi.string().required(),
  DB_USER:     Joi.string().required(),
  DB_PASSWORD: Joi.string().allow('').optional(), // allowing empty just in case local dev has no pass
  DB_NAME:     Joi.string().required(),
  DB_PORT:     Joi.number().default(5432),
  DB_DIALECT:  Joi.string().valid('mysql', 'postgres', 'sqlite', 'mariadb', 'mssql').required(),
  DB_SSL:      Joi.boolean().default(true),   // false only for a local database without TLS (tests)

  // ── App ───────────────────────────────────────────────────────
  PORT:     Joi.number().default(5678),
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  // OTPs are returned in API responses while the project is still in development/testing (on Render too).
  // GO-LIVE: set EXPOSE_OTP=false on the server, otherwise anyone can read the codes.
  EXPOSE_OTP: Joi.boolean().default(true),

  // ── JWT ───────────────────────────────────────────────────────
  JWT_SECRET:         Joi.string().required(),
  JWT_REFRESH_SECRET: Joi.string().optional(),

  // ── Admin auth ────────────────────────────────────────────────
  ADMIN_TOKEN_EXPIRY:       Joi.string().default('8h'),
  ADMIN_PANEL_URL:          Joi.string().default('http://localhost:3001'),
  SUPER_ADMIN_EMAIL:        Joi.string().email().optional(),
  SUPER_ADMIN_NAME:         Joi.string().default('Super Admin'),
  // When set, the super admin is seeded already activated with this password (no setup link needed).
  SUPER_ADMIN_PASSWORD:     Joi.string().min(8).optional(),
  ADMIN_SETUP_EXPIRY_HOURS: Joi.number().default(24),
  ADMIN_RESET_EXPIRY_HOURS: Joi.number().default(1),

  // ── Email / SMTP ─────────────────────────────────────────────
  SMTP_HOST:          Joi.string().optional(),
  SMTP_PORT:          Joi.number().default(587),
  SMTP_USER:          Joi.string().optional(),
  SMTP_PASS:          Joi.string().optional(),
  SMTP_SECURE:        Joi.boolean().optional(), // default: true only for port 465
  EMAIL_FROM_ADDRESS: Joi.string().optional(),
  EMAIL_FROM_NAME:    Joi.string().default('DARHUB Admin'),

  // ── Push notifications (FCM), see docs/PUSH_NOTIFICATIONS.md ──
  // fcm = send through Firebase Cloud Messaging; console = print what would be sent (development); none = switched off.
  NOTIFICATION_PROVIDER: Joi.string().valid('fcm', 'console', 'none').optional(),
  // Firebase service-account key: the JSON itself (or base64 of it, handy for Render/Docker env vars), or a file path.
  FCM_SERVICE_ACCOUNT_JSON: Joi.string().optional(),
  FCM_SERVICE_ACCOUNT_FILE: Joi.string().optional(),
  // Run the delivery worker inside this process. Turn off on web instances once a separate worker process exists.
  NOTIFICATION_WORKER_ENABLED: Joi.boolean().default(true),
  NOTIFICATION_POLL_SECONDS:   Joi.number().integer().min(2).max(300).default(10),   // safety-net poll; pushes are also sent right after commit
  NOTIFICATION_BATCH_SIZE:     Joi.number().integer().min(1).max(500).default(200),  // FCM accepts up to 500 messages per batch
  NOTIFICATION_MAX_ATTEMPTS:   Joi.number().integer().min(1).max(20).default(5),     // tries per delivery before it is marked failed
  NOTIFICATION_RETENTION_DAYS: Joi.number().integer().min(7).max(3650).default(90),  // inbox rows older than this are deleted

  // ── OTP / SMS ────────────────────────────────────────────────
  // 'console' prints mobile OTPs to the server log (development only); 'none' = no SMS gateway is connected.
  SMS_PROVIDER:     Joi.string().valid('none', 'console', 'textbee').optional(),
  // TextBee (SMS from your own Android phone, https://textbee.dev). Only needed when SMS_PROVIDER=textbee.
  TEXTBEE_API_KEY:    Joi.string().when('SMS_PROVIDER', { is: 'textbee', then: Joi.required(), otherwise: Joi.optional() }),
  TEXTBEE_BASE_URL:   Joi.string().uri().default('https://api.textbee.dev'),
  TEXTBEE_DEVICE_ID:  Joi.string().optional(),                                  // only if several phones are registered
  TEXTBEE_TIMEOUT_MS: Joi.number().integer().min(1000).max(60000).default(10000),
  SMS_DEFAULT_COUNTRY_CODE: Joi.string().pattern(/^\+\d{1,4}$/).default('+91'), // for 10-digit numbers
  OTP_EXPIRY_SECONDS:          Joi.number().integer().min(60).max(3600).default(180),  // how long a code is valid
  OTP_RESEND_COOLDOWN_SECONDS: Joi.number().integer().min(10).max(600).default(30),    // wait before "Resend" (also the app's countdown)
  OTP_SEND_WINDOW_MINUTES:     Joi.number().integer().min(1).max(1440).default(15),    // window for the two send limits below
  OTP_MAX_SENDS_PER_IP:        Joi.number().integer().min(1).max(1000).default(5),     // codes one network may request per window
  OTP_MAX_SENDS_PER_TARGET:    Joi.number().integer().min(1).max(1000).default(5),     // codes one phone/email may receive per window
  OTP_MAX_VERIFY_ATTEMPTS:     Joi.number().integer().min(1).max(20).default(Number(process.env.MAX_OTP_ATTEMPTS) || 3), // wrong tries per code
  OTP_MAX_FAILED_VERIFIES:     Joi.number().integer().min(1).max(100).default(10),     // wrong tries per phone/email per window -> block
  OTP_BLOCK_MINUTES:           Joi.number().integer().min(1).max(1440).default(15),    // how long that block lasts

  // ── Redis (OTP limits, shared by every server instance) ──────
  // redis://[:password@]host:6379  or  rediss://... for TLS (managed Redis: Render Key Value, Upstash, ElastiCache)
  REDIS_URL: Joi.string().uri({ scheme: ['redis', 'rediss'] }).optional(),
  // Namespace for every key, so several environments (dev / staging / production) can share one Redis safely
  REDIS_KEY_PREFIX: Joi.string().pattern(/^[\w:.-]{1,64}$/).optional(),

  // ── HTTP / platform ──────────────────────────────────────────
  TRUST_PROXY:    Joi.number().integer().min(0).default(1),   // number of reverse proxies in front (Render = 1)
  RATE_LIMIT_MAX: Joi.number().integer().min(10).default(1000), // requests per user/IP per 15 minutes
  CORS_ORIGINS:   Joi.string().allow('').optional(),          // extra allowed browser origins, comma separated
  // The schema is owned by the migrations (npm run db:migrate). These two exist only for throwaway databases (tests):
  DB_SYNC:        Joi.boolean().default(false),               // create missing tables from the models on boot: sync()
  DB_SYNC_ALTER:  Joi.boolean().default(false),               // also rewrite columns of a few models on boot: sync({ alter: true })
  SKIP_MIGRATION_CHECK: Joi.boolean().default(false),         // production only: start even with migrations pending
  // Refuse booking requests without an Idempotency-Key header. Leave off until every app version in use sends one.
  IDEMPOTENCY_KEY_REQUIRED: Joi.boolean().default(false),

  // ── Cloudinary ───────────────────────────────────────────────
  CLOUD_SECRET: Joi.string().optional(),
  CLOUD_KEY:    Joi.string().optional(),
  CLOUD_NAME:   Joi.string().optional(),

  // ── File storage (photos, documents) ─────────────────────────
  // cloudinary (default) or s3. s3 works with real AWS and with Floci (set S3_ENDPOINT). See docs/STORAGE_SETUP.md
  STORAGE_PROVIDER:    Joi.string().valid('cloudinary', 's3').default('cloudinary'),
  S3_BUCKET:           Joi.string().optional(),
  S3_REGION:           Joi.string().optional(),
  S3_ENDPOINT:         Joi.string().uri().allow('').optional(),   // only for Floci/emulators; empty on real AWS
  S3_ACCESS_KEY_ID:    Joi.string().allow('').optional(),         // empty on AWS when the server has an IAM role
  S3_SECRET_ACCESS_KEY: Joi.string().allow('').optional(),
  S3_PUBLIC_BASE_URL:  Joi.string().uri().allow('').optional(),   // CloudFront / custom domain / LAN address of Floci
}).unknown(true); // Allow other variables in .env

const { error, value: envVars } = envSchema.validate(process.env, { abortEarly: false });

export const envConfigError = error ? error.details.map((detail) => detail.message).join(', ') : null;

if (error) {
  const errorMessage = error.details.map((detail) => detail.message).join(', ');
  if (logger && logger.error) {
      logger.error(`❌ Config validation error: ${errorMessage}`);
  } else {
      console.error(`❌ Config validation error: ${errorMessage}`);
  }
  if (!process.env.VERCEL) {
    process.exit(1);
  }
}

const env = {
  // ── Database ──────────────────────────────────────────────────
  DB_HOST:     envVars?.DB_HOST || 'localhost',
  DB_USER:     envVars?.DB_USER || 'postgres',
  DB_PASSWORD: envVars?.DB_PASSWORD || '',
  DB_NAME:     envVars?.DB_NAME || 'postgres',
  DB_PORT:     envVars?.DB_PORT || 5432,
  DB_DIALECT:  envVars?.DB_DIALECT || 'postgres',
  DB_SSL:      envVars?.DB_SSL ?? true,

  // ── App ───────────────────────────────────────────────────────
  PORT:     envVars?.PORT || 5678,
  NODE_ENV: envVars?.NODE_ENV || 'production',

  // ── JWT ───────────────────────────────────────────────────────
  JWT_SECRET:         envVars?.JWT_SECRET || 'jwt_secret_placeholder',
  JWT_REFRESH_SECRET: envVars?.JWT_REFRESH_SECRET,

  // ── Admin auth ────────────────────────────────────────────────
  ADMIN_TOKEN_EXPIRY:       envVars.ADMIN_TOKEN_EXPIRY,
  ADMIN_PANEL_URL:          envVars.ADMIN_PANEL_URL,
  SUPER_ADMIN_EMAIL:        envVars.SUPER_ADMIN_EMAIL,
  SUPER_ADMIN_NAME:         envVars.SUPER_ADMIN_NAME,
  SUPER_ADMIN_PASSWORD:     envVars.SUPER_ADMIN_PASSWORD,
  ADMIN_SETUP_EXPIRY_HOURS: envVars.ADMIN_SETUP_EXPIRY_HOURS,
  ADMIN_RESET_EXPIRY_HOURS: envVars.ADMIN_RESET_EXPIRY_HOURS,

  // ── Email / SMTP ─────────────────────────────────────────────
  SMTP_HOST:          envVars.SMTP_HOST,
  SMTP_PORT:          envVars.SMTP_PORT,
  SMTP_USER:          envVars.SMTP_USER,
  // Gmail shows app passwords as "abcd efgh ijkl mnop"; the spaces are not part of the password
  SMTP_PASS:          /(^|\.)gmail\.com$/i.test(envVars.SMTP_HOST || '') ? envVars.SMTP_PASS?.replace(/\s+/g, '') : envVars.SMTP_PASS,
  SMTP_SECURE:        envVars.SMTP_SECURE ?? envVars.SMTP_PORT === 465,
  EMAIL_FROM_ADDRESS: envVars.EMAIL_FROM_ADDRESS || envVars.SMTP_USER,
  EMAIL_FROM_NAME:    envVars.EMAIL_FROM_NAME,

  // ── Push notifications ───────────────────────────────────────
  FCM_SERVICE_ACCOUNT_JSON: envVars.FCM_SERVICE_ACCOUNT_JSON,
  FCM_SERVICE_ACCOUNT_FILE: envVars.FCM_SERVICE_ACCOUNT_FILE || process.env.GOOGLE_APPLICATION_CREDENTIALS,
  // Default: development prints, production sends through FCM when a key is configured, otherwise stays off
  NOTIFICATION_PROVIDER: envVars.NOTIFICATION_PROVIDER ?? (
    envVars.NODE_ENV === 'production'
      ? (envVars.FCM_SERVICE_ACCOUNT_JSON || envVars.FCM_SERVICE_ACCOUNT_FILE || process.env.GOOGLE_APPLICATION_CREDENTIALS ? 'fcm' : 'none')
      : 'console'
  ),
  NOTIFICATIONS: {
    workerEnabled: envVars.NOTIFICATION_WORKER_ENABLED,
    pollSeconds: envVars.NOTIFICATION_POLL_SECONDS,
    batchSize: envVars.NOTIFICATION_BATCH_SIZE,
    maxAttempts: envVars.NOTIFICATION_MAX_ATTEMPTS,
    retentionDays: envVars.NOTIFICATION_RETENTION_DAYS,
  },

  // ── OTP / SMS ────────────────────────────────────────────────
  SMS_PROVIDER:    envVars.SMS_PROVIDER ?? (envVars.NODE_ENV === 'production' && envVars.EXPOSE_OTP !== true ? 'none' : 'console'),
  TEXTBEE: {
    apiKey: envVars.TEXTBEE_API_KEY,
    baseUrl: envVars.TEXTBEE_BASE_URL,
    deviceId: envVars.TEXTBEE_DEVICE_ID,
    timeoutMs: envVars.TEXTBEE_TIMEOUT_MS,
  },
  SMS_DEFAULT_COUNTRY_CODE: envVars.SMS_DEFAULT_COUNTRY_CODE,
  // NODE_ENV=development, or EXPOSE_OTP=true on any server: the generated OTPs are returned in the API response (no
  // mailbox / SMS gateway needed; delivery is attempted in the background and its failure is ignored).
  // Otherwise (production, test): OTPs are only delivered by email / SMS and never appear in a response.
  EXPOSE_DEV_OTPS: envVars.NODE_ENV === 'development' || envVars.EXPOSE_OTP === true,
  OTP: {
    expirySeconds: envVars.OTP_EXPIRY_SECONDS,
    resendSeconds: envVars.OTP_RESEND_COOLDOWN_SECONDS,
    windowSeconds: envVars.OTP_SEND_WINDOW_MINUTES * 60,
    maxSendsPerIp: envVars.OTP_MAX_SENDS_PER_IP,
    maxSendsPerTarget: envVars.OTP_MAX_SENDS_PER_TARGET,
    maxVerifyAttempts: envVars.OTP_MAX_VERIFY_ATTEMPTS,
    maxFailedVerifies: envVars.OTP_MAX_FAILED_VERIFIES,
    blockSeconds: envVars.OTP_BLOCK_MINUTES * 60,
  },
  REDIS_URL: envVars.REDIS_URL,
  REDIS_KEY_PREFIX: envVars.REDIS_KEY_PREFIX || `darhub:${envVars.NODE_ENV}:`,

  // ── HTTP / platform ──────────────────────────────────────────
  TRUST_PROXY:    envVars.TRUST_PROXY,
  RATE_LIMIT_MAX: envVars.RATE_LIMIT_MAX,
  CORS_ORIGINS:   (envVars.CORS_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean),
  DB_SYNC:        envVars.DB_SYNC,
  DB_SYNC_ALTER:  envVars.DB_SYNC_ALTER,
  SKIP_MIGRATION_CHECK: envVars.SKIP_MIGRATION_CHECK,
  IDEMPOTENCY_KEY_REQUIRED: envVars.IDEMPOTENCY_KEY_REQUIRED,

  // ── Cloudinary ───────────────────────────────────────────────
  CLOUD_SECRET: envVars.CLOUD_SECRET,
  CLOUD_KEY:    envVars.CLOUD_KEY,
  CLOUD_NAME:   envVars.CLOUD_NAME,
  STORAGE_PROVIDER: envVars.STORAGE_PROVIDER,
};

if (env.NODE_ENV === 'production' && env.EXPOSE_DEV_OTPS) {
  logger.warn('[OTP] EXPOSE_OTP is on: verification codes are returned in API responses. Set EXPOSE_OTP=false before going live.');
}

export default env;
