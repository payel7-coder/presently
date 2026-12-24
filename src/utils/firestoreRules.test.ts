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
  assert.match(usersBlock, /allow get:\s*if\s*isValidId\(userId\)\s*&&\s*\(isAdmin\(\)\s*\|\|\s*isOwner\(userId\)\)/);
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

  // Form fill-up fee configs, CA configs, students, subjects, and classes are strictly admin-written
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

test('firestore.rules prohibits blanket isApprovedUser() reads on student PII, attendance, coursework, and marks', () => {
  const restrictedCollections = [
    'users',
    'teacherScopes',
    'assignments',
    'students',
    'sessions',
    'records',
    'courseworkAssignments',
    'studentEvaluations',
    'formFillupResponsibilities',
    'formFillupFeeConfigs',
    'formFillupRecords',
    'semesterResults',
    'continuousAssessmentConfigs',
    'continuousAssessmentMarks',
    'midExamConfigs',
    'midExamMarks',
    'classTests',
    'classTestMarks',
    'auditLogs',
  ];

  for (const colName of restrictedCollections) {
    const colMatch = new RegExp(`match /${colName}/\\{[^}]+\\} \\{([\\s\\S]*?)\\n\\s{4}\\}`).exec(rulesText);
    assert.ok(colMatch, `Expected match block for /${colName}`);
    const block = colMatch[1];
    assert.equal(
      /allow\s+(?:read|get|list)\s*:\s*if\s*isApprovedUser\(\)/.test(block),
      false,
      `Collection /${colName} must NOT allow blanket isApprovedUser() reads`
    );
  }

  // Only curriculum catalog collections (/classes and /subjects) allow approved-user reads
  for (const catalogCol of ['classes', 'subjects']) {
    const colMatch = new RegExp(`match /${catalogCol}/\\{[^}]+\\} \\{([\\s\\S]*?)\\n\\s{4}\\}`).exec(rulesText);
    assert.ok(colMatch, `Expected match block for /${catalogCol}`);
    assert.match(colMatch[1], /allow read:\s*if\s*isApprovedUser\(\);/);
  }
});

test('firestore.rules enforces teacherScopes projection isolation, part-level scopeKey list rules, and parent session checks', () => {
  // /teacherScopes/{teacherId} is strictly admin-written, owner-readable for approved teachers
  const scopesMatch = /match \/teacherScopes\/\{teacherId\} \{([\s\S]*?)\n\s{4}\}/.exec(rulesText);
  assert.ok(scopesMatch, 'Expected match /teacherScopes/{teacherId} block');
  const scopesBlock = scopesMatch[1];
  assert.match(scopesBlock, /allow get:\s*if\s*isValidId\(teacherId\)\s*&&\s*\(isAdmin\(\)\s*\|\|\s*\(isApprovedTeacher\(\)\s*&&\s*isOwner\(teacherId\)\)\)/);
  assert.match(scopesBlock, /allow list:\s*if\s*isAdmin\(\);/);
  assert.match(scopesBlock, /allow create, update:\s*if\s*isAdmin\(\)/);
  assert.match(scopesBlock, /allow delete:\s*if\s*isAdmin\(\)/);

  // /students list & get restricted to teacherScopeDoc().studentClassIds
  const studentsMatch = /match \/students\/\{studentId\} \{([\s\S]*?)\n\s{4}\}/.exec(rulesText);
  assert.ok(studentsMatch);
  assert.match(studentsMatch[1], /existing\(\)\.classId in teacherScopeDoc\(\)\.studentClassIds/);
  assert.match(studentsMatch[1], /resource\.data\.classId in teacherScopeDoc\(\)\.studentClassIds/);

  // /semesterResults strictly isolates teacher reads to studentClassIds and enforces admin-only writes & GPA/referred mutual exclusivity
  const semResMatch = /match \/semesterResults\/\{resultId\} \{([\s\S]*?)\n\s{4}\}/.exec(rulesText);
  assert.ok(semResMatch, 'Expected match /semesterResults/{resultId} block');
  assert.match(semResMatch[1], /existing\(\)\.classId in teacherScopeDoc\(\)\.studentClassIds/);
  assert.match(semResMatch[1], /resource\.data\.classId in teacherScopeDoc\(\)\.studentClassIds/);
  assert.match(semResMatch[1], /allow create:\s*if\s*isAdmin\(\)/);
  assert.match(semResMatch[1], /allow update:\s*if\s*isAdmin\(\)/);
  assert.match(semResMatch[1], /allow delete:\s*if\s*isAdmin\(\)/);
  assert.match(semResMatch[1], /incoming\(\)\.enteredById\s*==\s*request\.auth\.uid/);
  assert.match(semResMatch[1], /incoming\(\)\.updatedById\s*==\s*request\.auth\.uid/);
  assert.match(rulesText, /data\.status\s*==\s*'passed'\s*&&\s*data\.gpa is number[\s\S]*data\.referredSubjectCodes\.size\(\)\s*==\s*0/);
  assert.match(
    rulesText,
    /data\.status\s*==\s*'referred'\s*&&\s*\(\s*data\.gpa\s*==\s*null\s*\|\|\s*\(\s*data\.gpa is number[\s\S]*!\(data\.semester in data\.referredSemesters\)[\s\S]*data\.referredSubjectCodes\.size\(\)\s*>=\s*1/
  );
  assert.match(rulesText, /data\.publicationSection in \['passed', 'promoted_referred', 'not_promoted'\]/);
  assert.match(rulesText, /referredSemestersCount is int && data\.referredSemestersCount >= 1 && data\.referredSemestersCount <= 8/);
  assert.ok(rulesText.includes('(T|P|T,P)'));

  // /formFillupFeeConfigs and /formFillupRecords list & get restricted to coordinatedClassIds
  for (const ffCol of ['formFillupFeeConfigs', 'formFillupRecords']) {
    const ffMatch = new RegExp(`match /${ffCol}/\\{[^}]+\\} \\{([\\s\\S]*?)\\n\\s{4}\\}`).exec(rulesText);
    assert.ok(ffMatch);
    assert.match(ffMatch[1], /resource\.data\.classId in teacherScopeDoc\(\)\.coordinatedClassIds/);
  }

  // /continuousAssessmentConfigs restricted to subjectPartKeys
  const caCfgMatch = /match \/continuousAssessmentConfigs\/\{configId\} \{([\s\S]*?)\n\s{4}\}/.exec(rulesText);
  assert.ok(caCfgMatch);
  assert.match(caCfgMatch[1], /resource\.data\.scopeKey in teacherScopeDoc\(\)\.subjectPartKeys/);

  // All 9 part-scoped operational collections must enforce resource.data.scopeKey in teacherScopeDoc().partKeys on list
  const partScopedCols = [
    'sessions',
    'records',
    'courseworkAssignments',
    'studentEvaluations',
    'continuousAssessmentMarks',
    'midExamConfigs',
    'midExamMarks',
    'classTests',
    'classTestMarks',
  ];
  for (const colName of partScopedCols) {
    const colMatch = new RegExp(`match /${colName}/\\{[^}]+\\} \\{([\\s\\S]*?)\\n\\s{4}\\}`).exec(rulesText);
    assert.ok(colMatch, `Expected match block for /${colName}`);
    assert.match(
      colMatch[1],
      /allow list:\s*if\s*isAdmin\(\)\s*\n\s*\|\|\s*\(isApprovedTeacher\(\)\s*&&\s*hasTeacherScopeDoc\(\)\s*&&\s*resource\.data\.scopeKey in teacherScopeDoc\(\)\.partKeys\);/,
      `Collection /${colName} must isolate allow list to teacherScopeDoc().partKeys`
    );
  }

  // Attendance records must cross-validate parent session via getAfter on writes
  const recMatch = /match \/records\/\{recordId\} \{([\s\S]*?)\n\s{4}\}/.exec(rulesText);
  assert.ok(recMatch);
  assert.match(recMatch[1], /existsAfter\([^\n]*\/sessions\//);
  assert.match(recMatch[1], /getAfter\([^\n]*\/sessions\//);

  // Session updates must pin subjectId, classId, and partOf
  const sesMatch = /match \/sessions\/\{sessionId\} \{([\s\S]*?)\n\s{4}\}/.exec(rulesText);
  assert.ok(sesMatch);
  assert.match(sesMatch[1], /partOf\(incoming\(\)\)\s*==\s*partOf\(existing\(\)\)/);

  // Coursework deletion must verify active assignment (not just creator uid)
  const cwMatch = /match \/courseworkAssignments\/\{courseworkId\} \{([\s\S]*?)\n\s{4}\}/.exec(rulesText);
  assert.ok(cwMatch);
  const cwDeleteSegment = cwMatch[1].split('allow delete:')[1] || '';
  assert.match(cwDeleteSegment, /isAssignedPartTeacher\(existing\(\)\.subjectId, existing\(\)\.classId, existing\(\)\.part\)/);
  assert.equal(/existing\(\)\.teacherId\s*==\s*request\.auth\.uid/.test(cwDeleteSegment), false);
});

test('public AuthScreen and README do not expose demo credentials or hardcoded passwords', () => {
  const readmeText = fs.readFileSync(path.resolve(process.cwd(), 'README.md'), 'utf8');
  const authScreenText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AuthScreen.tsx'),
    'utf8'
  );

  assert.equal(readmeText.includes('Demo Credentials'), false);
  assert.equal(readmeText.includes('Default Password'), false);
  assert.equal(readmeText.includes('Polytechnic@2022'), false);
  assert.equal(readmeText.includes('payelahmed70@gmail.com'), false);

  assert.equal(authScreenText.includes('payelahmed70@gmail.com'), false);
  assert.equal(authScreenText.includes('Polytechnic@2022'), false);
});

test('firestore.rules validates project assignment options, bounded projectGroups, and optional evaluation groupId', () => {
  assert.match(rulesText, /function isValidProjectGroupsList\(data\)/);
  assert.match(rulesText, /data\.projectGroups\.size\(\) <= 40/);
  assert.match(rulesText, /isScopedStringList\(data\.projectGroups\[0\], 'memberStudentIds', 60, 128\)/);
  assert.match(rulesText, /isOptStr\(data\.projectGroups\[0\], 'projectTitle', 160\)/);
  assert.match(rulesText, /'taskType', 'projectMode', 'markingMode', 'projectGroups'/);
  assert.match(
    rulesText,
    /data\.markingMode != 'group' \|\| \('taskType' in data && data\.taskType == 'project' && 'projectMode' in data && data\.projectMode == 'group'\)/
  );
  assert.match(rulesText, /\(!\('groupId' in data\) \|\| data\.groupId == null \|\| isValidId\(data\.groupId\)\)/);
});

test('firestore.rules validates optional ictFee, 8th semester notice fees, and includeIndustrialAttachment flag', () => {
  assert.match(rulesText, /isOptNumRange\(data, 'ictFee', 0, 100000\)/);
  assert.match(rulesText, /isOptNumRange\(data, 'academicTranscriptFee', 0, 100000\)/);
  assert.match(rulesText, /isOptNumRange\(data, 'certificateFee', 0, 100000\)/);
  assert.match(rulesText, /isOptNumRange\(data, 'industrialAttachmentReportBookFee', 0, 100000\)/);
  assert.match(rulesText, /isOptNumRange\(data, 'industrialAttachmentBoardFee', 0, 100000\)/);
  assert.match(rulesText, /isOptNumRange\(data, 'industrialAttachmentInstituteFee', 0, 100000\)/);
  assert.match(rulesText, /isOptNumRange\(data, 'industrialAttachmentCenterInstituteFee', 0, 100000\)/);
  assert.match(rulesText, /isOptNumRange\(data, 'industrialAttachmentCenterPracticalFee', 0, 100000\)/);
  assert.match(rulesText, /isOptBool\(data, 'includeIndustrialAttachment'\)/);
});

