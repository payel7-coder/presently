import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSemesterResultId,
  canUserManageSemesterResults,
  chunkSemesterResultWrites,
  exportSemesterResultsToCSV,
  extractBaseSubjectCode,
  extractReferredComponent,
  groupReferredSubjectsBySemester,
  parseReferredSubjectCodesInput,
  projectStudentSemesterSummaryWithDraft,
  resolveReferredSubjectDetails,
  SEMESTER_RESULT_FIRESTORE_BATCH_SIZE,
  setReferredCodeComponent,
  summarizeBatchSemesterResults,
  summarizeStudentSemesterResults,
  validateSemesterResultDraft,
} from './semesterResultLogic';
import { Student, StudentSemesterResult, User } from '../types/attendance';

function makeStudent(id: string, roll: string, name: string, classId = 'class-cst-1'): Student {
  return {
    id,
    rollNumber: roll,
    registrationNumber: `15024100${roll.slice(-2)}`,
    name,
    email: `${id}@mist.edu.bd`,
    gender: 'Male',
    classId,
    semester: '1st',
    status: 'active',
  };
}

function makeAdmin(overrides: Partial<User> = {}): User {
  return {
    id: 'admin-1',
    name: 'Root Admin',
    email: 'payelahmed70@gmail.com',
    role: 'admin',
    avatar: '',
    department: 'CST',
    employeeId: 'ROOT-01',
    approvalStatus: 'approved',
    ...overrides,
  };
}

function makeSemResult(
  overrides: Partial<StudentSemesterResult> & { studentId: string; semester: string }
): StudentSemesterResult {
  return {
    id: buildSemesterResultId(overrides.studentId, overrides.semester),
    classId: 'class-cst-4',
    status: 'passed',
    gpa: 3.5,
    referredSubjectCodes: [],
    referredSubjectsCount: 0,
    enteredBy: 'admin@test.edu',
    enteredById: 'admin-1',
    enteredAt: '2026-01-10T00:00:00.000Z',
    updatedBy: 'admin@test.edu',
    updatedById: 'admin-1',
    updatedAt: '2026-01-10T00:00:00.000Z',
    ...overrides,
  };
}

test('parseReferredSubjectCodesInput parses BTEB board PDF/portal notation with (T), (P), (T,P) tags and merges base codes', () => {
  assert.deepEqual(
    parseReferredSubjectCodesInput('{ 25911(T), 25711 (P), 28541(T, P), 25911(p) }'),
    ['25911(T,P)', '25711(P)', '28541(T,P)']
  );
  assert.deepEqual(
    parseReferredSubjectCodesInput('ref_sub: 25911, 25911(T); 25921(t)\n26621[ ]'),
    ['25911(T)', '25921(T)', '26621']
  );
  assert.deepEqual(parseReferredSubjectCodesInput(['28531', ' 28531 ', '25921']), [
    '28531',
    '25921',
  ]);
  assert.deepEqual(parseReferredSubjectCodesInput(''), []);

  assert.equal(extractBaseSubjectCode('25911(T,P)'), '25911');
  assert.equal(extractReferredComponent('25911(P)'), 'P');
  assert.equal(extractReferredComponent('25911'), null);
  assert.equal(setReferredCodeComponent('25911(T)', 'T,P'), '25911(T,P)');
  assert.equal(setReferredCodeComponent('25911(T)', null), '25911');
});

test('resolveReferredSubjectDetails & groupReferredSubjectsBySemester honor BTEB 2022 curriculum exceptions before 4th-digit fallback', () => {
  // 25812 -> 2nd sem (4th digit is 1!), 25811 -> 3rd sem (4th digit is 1!),
  // 26811 -> 2nd sem (4th digit is 1!), 65911 -> 1st sem via 4th-digit legacy fallback
  const details = resolveReferredSubjectDetails(
    ['25911(T)', '25812(P)', '26811(T)', '25811(T,P)', '28541(T)', '65911(T)'],
    '4th'
  );
  assert.deepEqual(
    details.map(d => [d.baseCode, d.semester, d.originSource]),
    [
      ['25911', '1st', 'catalog'],
      ['25812', '2nd', 'catalog'],
      ['26811', '2nd', 'catalog'],
      ['25811', '3rd', 'catalog'],
      ['28541', '4th', 'catalog'],
      ['65911', '1st', 'code_pattern'],
    ]
  );

  const buckets = groupReferredSubjectsBySemester(
    ['28541(T)', '25911(T)', '25921(P)', '25711(P)'],
    '4th'
  );
  assert.deepEqual(
    buckets.map(b => [b.semester, b.items.map(i => i.code)]),
    [
      ['1st', ['25911(T)', '25711(P)']],
      ['2nd', ['25921(P)']],
      ['4th', ['28541(T)']],
    ]
  );
});

test('validateSemesterResultDraft enforces passed GPA rules and rejects referred codes when passed', () => {
  const passedOk = validateSemesterResultDraft({
    studentId: 'stu-1',
    classId: 'class-cst-1',
    semester: '1st',
    status: 'passed',
    gpa: '3.675',
    referredSubjectCodes: [],
    examSession: 'Nov-Dec 2026',
  });
  assert.equal(passedOk.valid, true);
  assert.equal(passedOk.normalized?.id, buildSemesterResultId('stu-1', '1st'));
  assert.equal(passedOk.normalized?.gpa, 3.68);
  assert.deepEqual(passedOk.normalized?.referredSubjectCodes, []);
  assert.equal(passedOk.normalized?.referredSubjectsCount, 0);
  assert.equal(passedOk.normalized?.referredSemestersCount, 0);

  // Reject missing GPA on passed
  assert.equal(
    validateSemesterResultDraft({
      studentId: 'stu-1',
      classId: 'class-cst-1',
      semester: '1st',
      status: 'passed',
      gpa: '',
    }).valid,
    false
  );

  // Reject out-of-range GPA
  assert.equal(
    validateSemesterResultDraft({
      studentId: 'stu-1',
      classId: 'class-cst-1',
      semester: '1st',
      status: 'passed',
      gpa: 4.05,
    }).valid,
    false
  );
  assert.equal(
    validateSemesterResultDraft({
      studentId: 'stu-1',
      classId: 'class-cst-1',
      semester: '1st',
      status: 'passed',
      gpa: -0.25,
    }).valid,
    false
  );

  // Reject referred codes attached to a passed semester
  assert.equal(
    validateSemesterResultDraft({
      studentId: 'stu-1',
      classId: 'class-cst-1',
      semester: '1st',
      status: 'passed',
      gpa: 3.5,
      referredSubjectCodes: ['25911'],
    }).valid,
    false
  );
});

test('validateSemesterResultDraft validates (T)/(P)/(T,P) codes and computes cross-semester count automatically', () => {
  const referredOk = validateSemesterResultDraft({
    studentId: 'stu-2',
    classId: 'class-cst-4',
    semester: '4th',
    status: 'referred',
    gpa: null,
    referredSubjectCodes: '{ 25911(T), 25921(P), 28541(T,P), 25911(T) }',
  });
  assert.equal(referredOk.valid, true);
  assert.equal(referredOk.normalized?.gpa, null);
  assert.deepEqual(referredOk.normalized?.referredSubjectCodes, [
    '25911(T)',
    '25921(P)',
    '28541(T,P)',
  ]);
  assert.equal(referredOk.normalized?.referredSubjectsCount, 3);
  assert.equal(referredOk.normalized?.referredSemestersCount, 3); // 1st, 2nd, 4th

  // Reject referred with numeric GPA unless student passed current sem with prior referred backlog
  assert.equal(
    validateSemesterResultDraft({
      studentId: 'stu-2',
      classId: 'class-cst-1',
      semester: '2nd',
      status: 'referred',
      gpa: 2.75,
      referredSubjectCodes: ['25921'],
    }).valid,
    false
  );

  // Accept BTEB Section 2 partial-pass format: gpa5: 2.28 while gpa4: ref, gpa3: ref (roll 766756)
  const partialPassOk = validateSemesterResultDraft({
    studentId: 'stu-2',
    classId: 'class-cst-5',
    semester: '5th',
    status: 'referred',
    gpa: 2.28,
    allowCurrentSemGpaWithPriorRef: true,
    referredSemesters: ['3rd', '4th'],
    semesterGpas: { '1st': 2.97, '2nd': 2.75, '3rd': 'ref', '4th': 'ref', '5th': 2.28 },
    publicationSection: 'promoted_referred',
    referredSubjectCodes: ['26431(T)', '26442(T)', '26445(T)'],
  });
  assert.equal(partialPassOk.valid, true);
  assert.equal(partialPassOk.normalized?.gpa, 2.28);
  assert.deepEqual(partialPassOk.normalized?.referredSemesters, ['3rd', '4th']);
  assert.equal(partialPassOk.normalized?.referredSemestersCount, 2);
  assert.equal(partialPassOk.normalized?.publicationSection, 'promoted_referred');

  // Reject referred with empty subject codes
  assert.equal(
    validateSemesterResultDraft({
      studentId: 'stu-2',
      classId: 'class-cst-1',
      semester: '2nd',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: [],
    }).valid,
    false
  );

  // Reject formula injection / malformed characters in subject code
  assert.equal(
    validateSemesterResultDraft({
      studentId: 'stu-2',
      classId: 'class-cst-1',
      semester: '2nd',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: ['=CMD()'],
    }).valid,
    false
  );
});

test('summarizeStudentSemesterResults resolves distinct referred semesters from a single cumulative BTEB board result', () => {
  // Admin enters ONLY the published 4th Semester result containing referred subjects from 1st, 2nd, and 4th Sem
  const results: StudentSemesterResult[] = [
    makeSemResult({
      studentId: 'stu-4',
      semester: '4th',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: ['25911(T)', '25711(P)', '25921(T)', '28541(T,P)'],
      referredSubjectsCount: 4,
      referredSemestersCount: 3,
    }),
  ];

  const summary = summarizeStudentSemesterResults('stu-4', results);
  assert.equal(summary.totalRecordedSemesters, 1);
  assert.equal(summary.totalReferredSubjectsCount, 4);
  assert.equal(summary.referredSemestersCount, 3);
  assert.deepEqual(summary.referredSemesterLabels, ['1st', '2nd', '4th']);
  assert.deepEqual(summary.activeReferredSubjectCodes, [
    '25911(T)',
    '25711(P)',
    '25921(T)',
    '28541(T,P)',
  ]);
  assert.equal(summary.overallStanding, 'has_referred');
});

test('summarizeStudentSemesterResults prevents double-counting carried-over subjects and resets active count when cleared by later Passed GPA', () => {
  // Scenario A: 1st Passed, 2nd Referred [25921(T), 26811(P)], 3rd Referred [25921(T), 28531(P)]
  // Under BTEB rules, 3rd sem sheet dropped cleared 26811 and carried over 25921 + added 28531 -> 2 active subjects across 2 semesters (2nd & 3rd)
  const carryOverResults: StudentSemesterResult[] = [
    makeSemResult({
      studentId: 'stu-1',
      semester: '1st',
      status: 'passed',
      gpa: 3.45,
      updatedAt: '2026-01-10T00:00:00.000Z',
    }),
    makeSemResult({
      studentId: 'stu-1',
      semester: '2nd',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: ['25921(T)', '26811(P)'],
      referredSubjectsCount: 2,
      updatedAt: '2026-05-10T00:00:00.000Z',
    }),
    makeSemResult({
      studentId: 'stu-1',
      semester: '3rd',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: ['25921(T)', '28531(P)'],
      referredSubjectsCount: 2,
      updatedAt: '2026-09-10T00:00:00.000Z',
    }),
  ];

  const carrySummary = summarizeStudentSemesterResults('stu-1', carryOverResults);
  assert.equal(carrySummary.totalRecordedSemesters, 3);
  assert.equal(carrySummary.passedSemestersCount, 1);
  assert.equal(carrySummary.historicalReferredSemestersCount, 2);
  assert.equal(carrySummary.totalReferredSubjectsCount, 2);
  assert.equal(carrySummary.referredSemestersCount, 2);
  assert.deepEqual(carrySummary.referredSemesterLabels, ['2nd', '3rd']);
  assert.deepEqual(carrySummary.activeReferredSubjectCodes, ['25921(T)', '28531(P)']);
  assert.equal(carrySummary.averagePassedGpa, 3.45);
  assert.equal(carrySummary.overallStanding, 'has_referred');
  assert.equal(carrySummary.hasClearedPreviousReferred, false);

  // Scenario B: Student clears all referred papers in 4th Semester and gets GPA 3.60 -> 0 active referred!
  const clearedResults = [
    ...carryOverResults,
    makeSemResult({
      studentId: 'stu-1',
      semester: '4th',
      status: 'passed',
      gpa: 3.6,
      updatedAt: '2026-12-10T00:00:00.000Z',
    }),
  ];

  const clearedSummary = summarizeStudentSemesterResults('stu-1', clearedResults);
  assert.equal(clearedSummary.totalRecordedSemesters, 4);
  assert.equal(clearedSummary.passedSemestersCount, 2);
  assert.equal(clearedSummary.historicalReferredSemestersCount, 2);
  assert.equal(clearedSummary.totalReferredSubjectsCount, 0);
  assert.equal(clearedSummary.referredSemestersCount, 0);
  assert.deepEqual(clearedSummary.activeReferredSubjectCodes, []);
  assert.equal(clearedSummary.averagePassedGpa, 3.53);
  assert.equal(clearedSummary.overallStanding, 'all_passed');
  assert.equal(clearedSummary.hasClearedPreviousReferred, true);
});

test('projectStudentSemesterSummaryWithDraft projects live cross-semester referred counts before save', () => {
  const projected = projectStudentSemesterSummaryWithDraft({
    studentId: 'stu-2',
    classId: 'class-cst-4',
    existingResults: [],
    editorSemester: '4th',
    draftStatus: 'referred',
    draftCodes: ['25911(T)', '25921(T)', '28541(P)'],
  });
  assert.equal(projected.totalReferredSubjectsCount, 3);
  assert.equal(projected.referredSemestersCount, 3);
  assert.deepEqual(projected.referredSemesterLabels, ['1st', '2nd', '4th']);

  // Blank GPA in default Passed mode for an unentered 4th semester must NOT overwrite prior 1st sem referred with 0.00 GPA
  const priorHistory: StudentSemesterResult[] = [
    makeSemResult({
      studentId: 'stu-2',
      classId: 'class-cst-4',
      semester: '1st',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: ['25911(T)', '25711(P)'],
      referredSubjectsCount: 2,
      referredSemestersCount: 1,
    }),
  ];

  const untouchedPending = projectStudentSemesterSummaryWithDraft({
    studentId: 'stu-2',
    classId: 'class-cst-4',
    existingResults: priorHistory,
    editorSemester: '4th',
    draftStatus: 'passed',
    draftGpa: '',
    draftCodes: [],
  });
  assert.equal(untouchedPending.averagePassedGpa, null);
  assert.equal(untouchedPending.totalReferredSubjectsCount, 2);
  assert.equal(untouchedPending.referredSemestersCount, 1);

  const clearedOnceGpaTyped = projectStudentSemesterSummaryWithDraft({
    studentId: 'stu-2',
    classId: 'class-cst-4',
    existingResults: priorHistory,
    editorSemester: '4th',
    draftStatus: 'passed',
    draftGpa: '3.55',
    draftCodes: [],
  });
  assert.equal(clearedOnceGpaTyped.averagePassedGpa, 3.55);
  assert.equal(clearedOnceGpaTyped.totalReferredSubjectsCount, 0);
  assert.equal(clearedOnceGpaTyped.referredSemestersCount, 0);
  assert.equal(clearedOnceGpaTyped.hasClearedPreviousReferred, true);
});

test('summarizeBatchSemesterResults aggregates class KPI totals using deduplicated pathway standings', () => {
  const students = [
    makeStudent('stu-1', '740101', 'Nafis'),
    makeStudent('stu-2', '740102', 'Sadia'),
    makeStudent('stu-3', '740103', 'Karim'),
  ];
  const results: StudentSemesterResult[] = [
    makeSemResult({
      studentId: 'stu-1',
      classId: 'class-cst-1',
      semester: '1st',
      status: 'passed',
      gpa: 3.8,
    }),
    makeSemResult({
      studentId: 'stu-2',
      classId: 'class-cst-1',
      semester: '1st',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: ['25911(T)', '25711(P)'],
      referredSubjectsCount: 2,
      referredSemestersCount: 1,
    }),
  ];

  const metrics = summarizeBatchSemesterResults({
    students,
    results,
    targetSemester: '1st',
  });
  assert.equal(metrics.totalStudents, 3);
  assert.equal(metrics.assessedInSemester, 2);
  assert.equal(metrics.passedInSemester, 1);
  assert.equal(metrics.referredInSemester, 1);
  assert.equal(metrics.pendingInSemester, 1);
  assert.equal(metrics.averageGpaInSemester, 3.8);
  assert.equal(metrics.referredSubjectsInSemester, 2);
  assert.equal(metrics.totalReferredSubjectsCumulative, 2);
  assert.equal(metrics.totalReferredSemestersCumulative, 1);
});

test('canUserManageSemesterResults allows only approved admins and rejects teachers/pending users', () => {
  assert.equal(canUserManageSemesterResults(makeAdmin()), true);
  assert.equal(canUserManageSemesterResults(makeAdmin({ approvalStatus: 'pending' })), false);
  assert.equal(
    canUserManageSemesterResults(makeAdmin({ role: 'teacher', approvalStatus: 'approved' })),
    false
  );
  assert.equal(canUserManageSemesterResults(null), false);
});

test('exportSemesterResultsToCSV neutralizes spreadsheet formula injection and outputs pathway breakdown', () => {
  const students = [makeStudent('stu-1', '740101', '=CMD("calc")')];
  const results: StudentSemesterResult[] = [
    makeSemResult({
      studentId: 'stu-1',
      classId: 'class-cst-1',
      semester: '2nd',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: ['25911(T)', '25921(P)'],
      referredSubjectsCount: 2,
      referredSemestersCount: 2,
      remarks: '+SUM(1,1)',
    }),
  ];

  const csv = exportSemesterResultsToCSV({
    students,
    results,
    targetSemester: '2nd',
    batchLabel: '2nd Semester CST',
  });
  assert.ok(csv.includes('"\'=CMD(""calc"")"'));
  assert.ok(csv.includes('"\'+SUM(1,1)"'));
  assert.ok(csv.includes('"N/A (Referred)"'));
  assert.ok(csv.includes('"1st, 2nd: 25911(T), 25921(P)"'));
});

test('chunkSemesterResultWrites caps writeBatch chunks to stay under Firestore 20-lookup rule limit', () => {
  assert.equal(SEMESTER_RESULT_FIRESTORE_BATCH_SIZE <= 4, true);
  const items = Array.from({ length: 15 }, (_, idx) => ({ id: `sem-${idx + 1}` }));
  const chunks = chunkSemesterResultWrites(items);
  assert.equal(chunks.length, 4);
  assert.deepEqual(
    chunks.map(c => c.length),
    [4, 4, 4, 3]
  );
  assert.equal(chunks.flat().length, 15);
  assert.deepEqual(chunkSemesterResultWrites([]), []);
});
