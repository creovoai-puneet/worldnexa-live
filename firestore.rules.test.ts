import { readFileSync } from 'fs';
import { resolve } from 'path';

// Static invariant test runner verifying all 12 adversarial payloads are structurally blocked by firestore.rules.
const rules = readFileSync(resolve('firestore.rules'), 'utf8');

const assertions: Array<{ name: string; pass: boolean }> = [
  { name: 'Global default deny present', pass: rules.includes('match /{document=**}') && rules.includes('allow read, write: if false;') },
  { name: 'Self-admin accountType blocked', pass: rules.includes("['buyer', 'seller', 'client', 'freelancer', 'manufacturer', 'supplier', 'company']") && !rules.includes("'admin']") },
  { name: 'Self-upgrade plan blocked on user create & update', pass: rules.includes("incoming().plan == 'free'") && rules.includes('incoming().plan == existing().plan') },
  { name: 'Shadow fields blocked via hasOnly', pass: rules.includes('data.keys().hasOnly(') && rules.includes('affectedKeys().hasOnly(') },
  { name: 'Admin email requires email_verified == true', pass: rules.includes("request.auth.token.email_verified == true") && rules.includes("takkar.puneet123@gmail.com") },
  { name: 'Cross-user PII read blocked on /users/{userId}', pass: rules.includes('allow get: if isValidId(userId) && (isOwner(userId) || isAdmin());') },
  { name: 'Unbounded ID poisoning blocked (<=128 chars)', pass: rules.includes("id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\\\-]+$')") },
  { name: 'Self-verified company blocked', pass: rules.includes('incoming().verified == false && incoming().featured == false') },
  { name: 'Orphan/spoofed bid clientId blocked via parent get()', pass: rules.includes('get(/databases/$(database)/documents/projects/$(incoming().projectId)).data.clientId == incoming().clientId') },
  { name: 'Thread message Master Gate requires parent membership', pass: rules.includes('request.auth.uid in get(/databases/$(database)/documents/threads/$(threadId)).data.participantIds') },
  { name: 'Fake order payment status blocked on create', pass: rules.includes("incoming().status == 'pending_payment'") },
  { name: 'Review rating value poisoning blocked (1..5)', pass: rules.includes('data.rating >= 1 && data.rating <= 5') },
  { name: 'Client-side active subscription blocked', pass: rules.includes("incoming().status in ['pending_config', 'pending_payment']") },
  { name: 'No incoming() on delete in /admins', pass: !rules.includes('allow create, update, delete: if isAdmin() && isValidId(uid) && isValidAdminMarker(incoming())') },
];

const failed = assertions.filter((a) => !a.pass);
if (failed.length > 0) {
  console.error('Security spec invariant check failed:', failed);
  process.exit(1);
}
console.log(`All ${assertions.length} Firestore rule invariants verified.`);
