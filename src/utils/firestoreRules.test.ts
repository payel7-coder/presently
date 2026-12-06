import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

const rulesText = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
  firestore: Record<string, { schema: string }>;
  entities: Record<string, { properties: Record<string, unknown>; required?: string[] }>;
};

test('firestore.rules enforces default-deny and contains zero permissive allow: true wildcards', () => {
  assert.match(
    rulesText,
    /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/,
    'Global catch-all must explicitly deny all unmatched reads and writes'
  );
  assert.equal(
    /allow\s+(?:read|write|get|list|create|update|delete)\s*:\s*if\s+true\b/i.test(rulesText),
    false,
    'No rule may use allow ...: if true'
  );
});

test('firestore.rules covers every collection declared in firebase-blueprint.json', () => {
  const blueprintCollections = Object.keys(blueprint.firestore).map(p =>
    p.replace(/^\//, '').split('/')[0]
  );
  for (const colName of blueprintCollections) {
    assert.ok(
      rulesText.includes(`match /${colName}/{`),
      `Missing match block in firestore.rules for blueprint collection /${colName}`
    );
  }
});

test('firestore.rules prevents unverified email spoofing, self-admin escalation, and peer PII listing', () => {
  // Root email check must require email_verified == true
  assert.match(
    rulesText,
    /request\.auth\.token\.email\s*==\s*'payelahmed70@gmail\.com'\s*&&\s*request\.auth\.token\.email_verified\s*==\s*true/,
    'Root email claim must require email_verified == true'
  );

  // /users collection must restrict list to isAdmin() and isolate get to owner or admin
  const usersSectionMatch = /match \/users\/\{userId\} \{([\s\S]*?)\n\s{4}\}/.exec(rulesText);
  assert.ok(usersSectionMatch, 'Expected match /users/{userId} block');
  const usersBlock = usersSectionMatch[1];
  assert.match(usersBlock, /allow get:\s*if\s*isAdmin\(\)\s*\|\|\s*isOwner\(userId\)/);
  assert.match(usersBlock, /allow list:\s*if\s*isAdmin\(\)/);

  // Self-registration without verified root must lock role == 'teacher' and approvalStatus == 'pending'
  assert.match(usersBlock, /incoming\(\)\.role\s*==\s*'teacher'/);
  assert.match(usersBlock, /incoming\(\)\.approvalStatus\s*==\s*'pending'/);

  // Self-update must restrict affectedKeys to non-privilege profile fields and pin immutable fields
  assert.match(usersBlock, /incoming\(\)\.role\s*==\s*existing\(\)\.role/);
  assert.match(usersBlock, /incoming\(\)\.approvalStatus\s*==\s*existing\(\)\.approvalStatus/);
  assert.match(usersBlock, /request\.resource\.data\.diff\(resource\.data\)\.affectedKeys\(\)\.hasOnly\(/);
});

test('firestore.rules enforces immutable audit logs and object-level assignment/coordinator ownership', () => {
  const auditSectionMatch = /match \/auditLogs\/\{logId\} \{([\s\S]*?)\n\s{4}\}/.exec(rulesText);
  assert.ok(auditSectionMatch, 'Expected match /auditLogs/{logId} block');
  const auditBlock = auditSectionMatch[1];
  assert.match(auditBlock, /allow update, delete:\s*if\s*false;/);
  assert.match(auditBlock, /incoming\(\)\.actorId\s*==\s*request\.auth\.uid/);
  assert.match(auditBlock, /resource\.data\.actorId\s*==\s*request\.auth\.uid/);

  // Form fill-up fee configs and CA configs are strictly admin-written
  for (const adminOnlyCol of ['formFillupFeeConfigs', 'continuousAssessmentConfigs', 'students', 'subjects', 'classes']) {
    const colMatch = new RegExp(`match /${adminOnlyCol}/\\{[^}]+\\} \\{([\\s\\S]*?)\\n\\s{4}\\}`).exec(rulesText);
    assert.ok(colMatch, `Expected match block for /${adminOnlyCol}`);
    assert.match(colMatch[1], /allow (?:create, update|write):\s*if\s*isAdmin\(\)/);
    assert.match(colMatch[1], /allow delete:\s*if\s*isAdmin\(\)/);
  }

  // Form fill-up records must verify admin or ff-resp coordinator
  const ffRecMatch = /match \/formFillupRecords\/\{recordId\} \{([\s\S]*?)\n\s{4}\}/.exec(rulesText);
  assert.ok(ffRecMatch);
  assert.match(ffRecMatch[1], /isFormFillupCoordinator\(/);

  // SVG / insecure http avatars must be rejected by rules
  assert.match(rulesText, /\^https:\/\/\.\*/);
  assert.match(rulesText, /\^data:image\/\(png\|jpeg\|jpg\|webp\|gif\);base64,/);
});
