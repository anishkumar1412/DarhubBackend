/**
 * Sends one test push through the same path the delivery worker uses (buildMessage + the FCM provider).
 *
 *   node scripts/send-test-push.js --user 3              every active device of user 3 (DEVICE_TOKEN)
 *   node scripts/send-test-push.js --token <fcm-token>   one raw token, e.g. copied from the app's log
 *   add --dry-run     FCM checks the credentials and the token but delivers nothing
 *   add --title "..." --body "..."   to change the text
 *
 * Always uses FCM (ignores NOTIFICATION_PROVIDER, whose "console" mode would only print). Writes nothing to the
 * database; a real send (no --dry-run) pops a notification on the phone.
 */
import env from '../config/env.js';
import { fcmProvider } from '../services/push/providers/fcm.provider.js';
import { buildMessage, classifyFcmError } from '../services/push/message.js';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null;
};

const userId = value('user');
const rawToken = value('token');
const dryRun = flag('dry-run');
const title = value('title') || 'Darhub test push';
const body = value('body') || `Test notification sent at ${new Date().toLocaleTimeString('en-IN')}`;
const mask = (t) => `${t.slice(0, 12)}...${t.slice(-4)}`;

if ((!userId && !rawToken) || (userId && rawToken)) {
  console.error('Usage: node scripts/send-test-push.js (--user <id> | --token <fcm-token>) [--dry-run] [--title "..."] [--body "..."]');
  process.exit(2);
}
if (!env.FCM_SERVICE_ACCOUNT_JSON && !env.FCM_SERVICE_ACCOUNT_FILE) {
  console.error('FCM is not configured: set FCM_SERVICE_ACCOUNT_JSON (or FCM_SERVICE_ACCOUNT_FILE) in the env file.');
  process.exit(2);
}

let devices;
if (rawToken) {
  devices = [{ id: null, fcm_token: rawToken }];
} else {
  const { default: db } = await import('../models/index.js');
  devices = await db.sequelize.query(
    'SELECT id, fcm_token, platform FROM "DEVICE_TOKEN" WHERE user_id = :userId AND is_active = true ORDER BY id',
    { replacements: { userId: Number(userId) }, type: db.Sequelize.QueryTypes.SELECT },
  );
  await db.sequelize.close();
  if (!devices.length) {
    console.error(`User ${userId} has no active device in DEVICE_TOKEN, so the real flow cannot push to them either.`);
    console.error('The app must register its token first: POST /api/notifications/devices { fcm_token, app: "pilot" } (logged in as that user).');
    console.error('To test FCM itself meanwhile, pass a token from a phone: --token <fcm-token>');
    process.exit(1);
  }
}

const notification = {
  id: `test-${Date.now()}`, type: 'TEST', category: 'work', priority: 'high',
  title, body, data: { test: 'true' }, expires_at: new Date(Date.now() + 3600 * 1000),
};
const messages = devices.map((d) => buildMessage(notification, d));

console.log(`${dryRun ? 'DRY RUN (nothing is delivered)' : 'SENDING'} to ${devices.length} device(s) via FCM...`);
let results;
try {
  results = await fcmProvider.send(messages, { dryRun });
} catch (err) {
  console.error(`FCM call failed before any message was processed: ${err.code || ''} ${err.message}`);
  console.error('Usually a wrong/missing service-account key, the FCM API disabled for the project, or no network.');
  process.exit(1);
}

let failed = 0;
results.forEach((r, i) => {
  const label = `${devices[i].platform || 'device'} ${mask(devices[i].fcm_token)}`;
  if (r.ok) {
    console.log(`  OK     ${label}${dryRun ? '  (token + credentials are valid)' : `  messageId=${r.messageId}`}`);
  } else {
    failed += 1;
    const { kind } = classifyFcmError(r.errorCode, r.errorMessage);
    console.log(`  FAILED ${label}  ${r.errorCode}  [${kind}]  ${r.errorMessage}`);
  }
});
process.exit(failed ? 1 : 0);
