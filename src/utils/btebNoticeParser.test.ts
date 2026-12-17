import test from 'node:test';
import assert from 'node:assert/strict';
import {
  expandBtebEntryToSemesterDrafts,
  extractBtebNoticeMetadata,
  formatSemesterGpaSummaryStrip,
  getLatestCompletedExamSemester,
  matchBtebNoticeToBatchStudents,
  parseBtebResultNoticeText,
  parseSingleBtebResultSnippet,
} from './btebNoticeParser';
import {
  summarizeStudentSemesterResults,
  validateSemesterResultDraft,
} from './semesterResultLogic';
import { Student, StudentSemesterResult } from '../types/attendance';

const REAL_BTEB_NOTICE_EXCERPT = `
Bangladesh Technical Education Board
Office of the Controller of Examinations
Agargaon, Sherebangla Nagar, Dhaka-1207
Memo No. 57.17.0000.301.31.001.26.404 NOTICE Date : 10-11-2026
Page 745 of 1079
53033 - Model Institute Of Science And Technology, Gazipur
1 It is to be notified all concerned that roll numbers who have passed in all subjects in the 5th Semester (2022 Regulation) Examination of DIPLOMA IN ENGINEERING, 2025 held in August-September, 2026 are listed below in accordance with the regulation of the board.
862564 (gpa5: 3.64, gpa4: 3.77, gpa3: 4.00,
gpa2: 3.98, gpa1: 3.69)
862572 (gpa5: 3.88, gpa4: 3.83, gpa3: 3.88,
gpa2: 3.74, gpa1: 3.73)
2 It is to be notified all concerned that the following roll numbers of 5th Semester (2022 Regulation) Examination of DIPLOMA IN ENGINEERING, 2025 held in August-September, 2026 have been promoted to the next semester in accordance with the regulation of the board.
666843 { gpa5: ref, gpa4: ref, gpa3: ref, gpa2:
2.25, gpa1: 3.02, ref_sub: 25841(T), 25931(T),
26731(T), 26742(T), 26752(T), 26753(T),
26853(T), 27044(T) }
766756 { gpa5: 2.28, gpa4: ref, gpa3: ref, gpa2:
2.75, gpa1: 2.97, ref_sub: 26431(T), 26442(T),
26445(T) }
766759 { gpa5: ref, gpa4: ref, gpa3: 3.20, gpa2:
3.46, gpa1: 3.33, ref_sub: 26442(T), 26443(T),
26445(T), 26456(T) }
862599 { gpa5: ref, gpa4: ref, gpa3: 3.10, gpa2:
3.15, gpa1: 3.33, ref_sub: 26446(T), 26453(T),
Bangladesh Technical Education Board
Office of the Controller of Examinations
Agargaon, Sherebangla Nagar, Dhaka-1207
Memo No. 57.17.0000.301.31.001.26.404 NOTICE Date : 10-11-2026
Page 746 of 1079
26454(T) }
862652 { gpa5: 3.60, gpa4: 3.19, gpa3: 2.80,
gpa2: 2.65, gpa1: ref, ref_sub: 25911(T) }
862672 { gpa5: 3.70, gpa4: ref, gpa3: ref, gpa2:
ref, gpa1: 3.19, ref_sub: 25921(T), 26731(T),
26845(T) }
862722 { gpa5: ref, gpa4: 3.55, gpa3: 3.17, gpa2:
2.99, gpa1: 3.24, ref_sub: 28567(T) }
`;

test('extractBtebNoticeMetadata parses semester, regulation, exam session, and institute header', () => {
  const meta = extractBtebNoticeMetadata(REAL_BTEB_NOTICE_EXCERPT);
  assert.equal(meta.detectedSemester, '5th');
  assert.equal(meta.detectedRegulation, '2022 Regulation');
  assert.equal(meta.detectedExamSession, '2025 held in August-September, 2026');
  assert.equal(meta.detectedInstitute, '53033 - Model Institute Of Science And Technology, Gazipur');
});

test('parseBtebResultNoticeText accurately parses passed, promoted-referred, partial-pass backlog, and page-break split entries from real BTEB 5th Sem PDF', () => {
  const parsed = parseBtebResultNoticeText(REAL_BTEB_NOTICE_EXCERPT);
  assert.equal(parsed.detectedSemester, '5th');
  assert.equal(parsed.passedCount, 2);
  assert.equal(parsed.referredCount, 7);
  assert.equal(parsed.partialPassBacklogCount, 3);

  const byRoll = new Map(parsed.entries.map(e => [e.rollNumber, e]));

  // Section 1: Passed in all subjects
  const p862564 = byRoll.get('862564')!;
  assert.equal(p862564.status, 'passed');
  assert.equal(p862564.publicationSection, 'passed');
  assert.equal(p862564.gpa, 3.64);
  assert.equal(p862564.referredSubjectsCount, 0);
  assert.equal(p862564.referredSemestersCount, 0);
  assert.deepEqual(p862564.semesterGpas, {
    '1st': 3.69,
    '2nd': 3.98,
    '3rd': 4.0,
    '4th': 3.77,
    '5th': 3.64,
  });

  // Section 2: Heavy cumulative backlog promoted to next semester (8 codes across 3rd, 4th, 5th)
  const r666843 = byRoll.get('666843')!;
  assert.equal(r666843.status, 'referred');
  assert.equal(r666843.publicationSection, 'promoted_referred');
  assert.equal(r666843.gpa, null);
  assert.equal(r666843.hasCurrentSemesterGpaWithPriorRef, false);
  assert.deepEqual(r666843.referredSemesters, ['3rd', '4th', '5th']);
  assert.equal(r666843.referredSemestersCount, 3);
  assert.equal(r666843.referredSubjectsCount, 8);

  // Section 2: Partial pass (earned gpa5: 2.28, while gpa4 & gpa3 remain ref)
  const r766756 = byRoll.get('766756')!;
  assert.equal(r766756.status, 'referred');
  assert.equal(r766756.publicationSection, 'promoted_referred');
  assert.equal(r766756.gpa, 2.28);
  assert.equal(r766756.hasCurrentSemesterGpaWithPriorRef, true);
  assert.deepEqual(r766756.referredSemesters, ['3rd', '4th']);
  assert.equal(r766756.referredSemestersCount, 2);
  assert.deepEqual(r766756.referredSubjectCodes, ['26431(T)', '26442(T)', '26445(T)']);

  // Section 2: Page-break wrapped entry across Page 745 footer -> Page 746 header
  const r862599 = byRoll.get('862599')!;
  assert.equal(r862599.status, 'referred');
  assert.deepEqual(r862599.referredSubjectCodes, ['26446(T)', '26453(T)', '26454(T)']);
  assert.deepEqual(r862599.referredSemesters, ['4th', '5th']);

  // Section 2: Subject code 28567(T) has 4th digit 6, but board notice explicitly marks gpa5: ref ONLY
  const r862722 = byRoll.get('862722')!;
  assert.deepEqual(r862722.referredSemesters, ['5th']);
  assert.equal(r862722.referredSemestersCount, 1);
  assert.deepEqual(r862722.referredSubjectCodes, ['28567(T)']);
});

test('parseSingleBtebResultSnippet supports both roll-prefixed and bare braced/paren lines', () => {
  const withRoll = parseSingleBtebResultSnippet(
    '862652 { gpa5: 3.60, gpa4: 3.19, gpa3: 2.80, gpa2: 2.65, gpa1: ref, ref_sub: 25911(T) }',
    '5th'
  );
  assert.ok(withRoll);
  assert.equal(withRoll.status, 'referred');
  assert.equal(withRoll.gpa, 3.6);
  assert.equal(withRoll.hasCurrentSemesterGpaWithPriorRef, true);
  assert.deepEqual(withRoll.referredSemesters, ['1st']);
  assert.deepEqual(withRoll.referredSubjectCodes, ['25911(T)']);

  const bareBraces = parseSingleBtebResultSnippet(
    '{ gpa5: ref, gpa4: 3.25, gpa3: 2.94, gpa2: 2.72, gpa1: 3.48, ref_sub: 26853(T) }',
    '5th'
  );
  assert.ok(bareBraces);
  assert.equal(bareBraces.status, 'referred');
  assert.equal(bareBraces.gpa, null);
  assert.deepEqual(bareBraces.referredSemesters, ['5th']);

  const barePassed = parseSingleBtebResultSnippet(
    '(gpa5: 3.88, gpa4: 3.83, gpa3: 3.88, gpa2: 3.74, gpa1: 3.73)',
    '5th'
  );
  assert.ok(barePassed);
  assert.equal(barePassed.status, 'passed');
  assert.equal(barePassed.gpa, 3.88);
});

test('matchBtebNoticeToBatchStudents matches active batch students by roll number and summarizes gpa strip', () => {
  const students: Student[] = [
    {
      id: 'stu-1',
      rollNumber: '862564',
      name: 'Nafis',
      email: 'n@mist.edu.bd',
      gender: 'Male',
      classId: 'cls-5',
      semester: '5th',
      status: 'active',
    },
    {
      id: 'stu-2',
      rollNumber: '766756',
      name: 'Hasan',
      email: 'h@mist.edu.bd',
      gender: 'Male',
      classId: 'cls-5',
      semester: '5th',
      status: 'active',
    },
    {
      id: 'stu-3',
      rollNumber: '999999',
      name: 'Missing Roll',
      email: 'm@mist.edu.bd',
      gender: 'Female',
      classId: 'cls-5',
      semester: '5th',
      status: 'active',
    },
  ];

  const report = matchBtebNoticeToBatchStudents({
    noticeText: REAL_BTEB_NOTICE_EXCERPT,
    students,
    classId: 'cls-5',
    targetSemester: '5th',
  });

  assert.equal(report.matched.length, 2);
  assert.equal(report.unmatchedBatchStudents.length, 1);
  assert.equal(report.unmatchedBatchStudents[0].rollNumber, '999999');
  assert.equal(report.otherNoticeRollsCount, 7);

  const matched766756 = report.matched.find(m => m.student.rollNumber === '766756');
  assert.ok(matched766756);
  const strip = formatSemesterGpaSummaryStrip(matched766756.entry.semesterGpas);
  assert.equal(strip, '1st: 2.97 · 2nd: 2.75 · 3rd: Ref · 4th: Ref · 5th: 2.28');
});

test('parseSingleBtebResultSnippet detects 5th semester from gpa5..gpa1 even if UI editor starts on 1st', () => {
  const parsed = parseSingleBtebResultSnippet(
    '862564 (gpa5: 3.64, gpa4: 3.77, gpa3: 4.00, gpa2: 3.98, gpa1: 3.69)',
    '1st'
  );
  assert.ok(parsed);
  assert.equal(parsed.targetSemester, '5th');
  assert.equal(parsed.gpa, 3.64);
  assert.deepEqual(
    Object.keys(parsed.semesterGpas).sort(),
    ['1st', '2nd', '3rd', '4th', '5th']
  );
});

test('expandBtebEntryToSemesterDrafts fills all available semesters and passes strict validation for all BTEB formats', () => {
  const parsedNotice = parseBtebResultNoticeText(REAL_BTEB_NOTICE_EXCERPT);
  const byRoll = new Map(parsedNotice.entries.map(e => [e.rollNumber, e]));

  // 1. All-passed Section 1 entry -> 5 passed semester records
  const passedDrafts = expandBtebEntryToSemesterDrafts({
    studentId: 'stu-1',
    classId: 'cls-5',
    entry: byRoll.get('862564')!,
  });
  assert.deepEqual(
    passedDrafts.map(d => [d.semester, d.status, d.gpa]),
    [
      ['1st', 'passed', 3.69],
      ['2nd', 'passed', 3.98],
      ['3rd', 'passed', 4.0],
      ['4th', 'passed', 3.77],
      ['5th', 'passed', 3.64],
    ]
  );
  for (const draft of passedDrafts) {
    const res = validateSemesterResultDraft(draft);
    assert.equal(res.valid, true, `Failed validation for ${draft.semester}: ${res.error}`);
  }

  // 2. Partial-pass entry 766756 -> 1st/2nd passed, 3rd/4th referred, 5th partial pass (2.28 + 3rd,4th ref)
  const partialDrafts = expandBtebEntryToSemesterDrafts({
    studentId: 'stu-2',
    classId: 'cls-5',
    entry: byRoll.get('766756')!,
  });
  assert.equal(partialDrafts.length, 5);
  assert.equal(partialDrafts[0].semester, '1st');
  assert.equal(partialDrafts[0].status, 'passed');
  assert.equal(partialDrafts[0].gpa, 2.97);
  assert.equal(partialDrafts[1].semester, '2nd');
  assert.equal(partialDrafts[1].status, 'passed');
  assert.equal(partialDrafts[1].gpa, 2.75);
  assert.equal(partialDrafts[2].semester, '3rd');
  assert.equal(partialDrafts[2].status, 'referred');
  assert.equal(partialDrafts[2].gpa, null);
  assert.deepEqual(partialDrafts[2].referredSubjectCodes, ['26431(T)']);
  assert.equal(partialDrafts[3].semester, '4th');
  assert.equal(partialDrafts[3].status, 'referred');
  assert.equal(partialDrafts[3].gpa, null);
  assert.deepEqual(partialDrafts[3].referredSubjectCodes, ['26431(T)', '26442(T)', '26445(T)']);
  assert.equal(partialDrafts[4].semester, '5th');
  assert.equal(partialDrafts[4].status, 'referred');
  assert.equal(partialDrafts[4].gpa, 2.28);
  assert.deepEqual(partialDrafts[4].referredSemesters, ['3rd', '4th']);

  const materialized: StudentSemesterResult[] = partialDrafts.map(d => {
    const v = validateSemesterResultDraft(d);
    assert.equal(v.valid, true, `Failed validation for ${d.semester}: ${v.error}`);
    return {
      ...v.normalized!,
      enteredBy: 'Admin',
      enteredById: 'adm-1',
      enteredAt: '2026-11-10T00:00:00.000Z',
      updatedBy: 'Admin',
      updatedById: 'adm-1',
      updatedAt: '2026-11-10T00:00:00.000Z',
    };
  });
  const summary = summarizeStudentSemesterResults('stu-2', materialized);
  assert.equal(summary.totalRecordedSemesters, 5);
  assert.equal(summary.totalReferredSubjectsCount, 3);
  assert.equal(summary.referredSemestersCount, 2);
  assert.deepEqual(summary.referredSemesterLabels, ['3rd', '4th']);

  // 3. Earlier 1st-sem ref carried through 2nd..5th GPAs (roll 862652)
  const earlierRefDrafts = expandBtebEntryToSemesterDrafts({
    studentId: 'stu-3',
    classId: 'cls-5',
    entry: byRoll.get('862652')!,
  });
  assert.equal(earlierRefDrafts.length, 5);
  assert.equal(earlierRefDrafts[0].status, 'referred');
  assert.equal(earlierRefDrafts[0].gpa, null);
  assert.equal(earlierRefDrafts[1].status, 'referred');
  assert.equal(earlierRefDrafts[1].gpa, 2.65);
  assert.equal(earlierRefDrafts[1].allowCurrentSemGpaWithPriorRef, true);
  for (const draft of earlierRefDrafts) {
    const res = validateSemesterResultDraft(draft);
    assert.equal(res.valid, true, `Failed validation for 862652 ${draft.semester}: ${res.error}`);
  }

  // 4. All other sample rows (666843, 862672, 862722) expand into valid 1st..5th drafts
  for (const roll of ['666843', '766759', '862599', '862672', '862722']) {
    const drafts = expandBtebEntryToSemesterDrafts({
      studentId: `stu-${roll}`,
      classId: 'cls-5',
      entry: byRoll.get(roll)!,
    });
    assert.equal(drafts.length, 5, `Expected 5 drafts for roll ${roll}`);
    for (const draft of drafts) {
      const res = validateSemesterResultDraft(draft);
      assert.equal(res.valid, true, `Failed validation for ${roll} ${draft.semester}: ${res.error}`);
    }
  }
});

test('getLatestCompletedExamSemester maps current batch semester to previous completed board exam semester', () => {
  assert.equal(getLatestCompletedExamSemester('1st'), '1st');
  assert.equal(getLatestCompletedExamSemester('2nd'), '1st');
  assert.equal(getLatestCompletedExamSemester('3rd'), '2nd');
  assert.equal(getLatestCompletedExamSemester('4th'), '3rd');
  assert.equal(getLatestCompletedExamSemester('5th'), '4th');
  assert.equal(getLatestCompletedExamSemester('6th'), '5th');
  assert.equal(getLatestCompletedExamSemester('7th'), '6th');
  assert.equal(getLatestCompletedExamSemester('8th'), '7th');
  assert.equal(getLatestCompletedExamSemester(undefined), '1st');
});

test('maxSemester caps notice and quick-paste import till last completed semester (e.g. 3rd for 4th sem batch)', () => {
  const noticeWithExtra = `
1 It is to be notified all concerned that roll numbers who have passed in all subjects in the 5th Semester (2022 Regulation) Examination are listed below.
862564 (gpa5: 3.64, gpa4: 3.77, gpa3: 4.00, gpa2: 3.98, gpa1: 3.69)
2 It is to be notified all concerned that the following roll numbers have been promoted.
862722 { gpa5: ref, gpa4: 3.55, gpa3: 3.17, gpa2: 2.99, gpa1: 3.24, ref_sub: 28567(T) }
766756 { gpa5: 2.28, gpa4: ref, gpa3: ref, gpa2: 2.75, gpa1: 2.97, ref_sub: 26431(T), 26442(T), 26445(T) }
`;

  const maxSem = getLatestCompletedExamSemester('4th');
  assert.equal(maxSem, '3rd');

  const parsed = parseBtebResultNoticeText(noticeWithExtra, maxSem, undefined, maxSem);
  assert.equal(parsed.detectedSemester, '3rd');
  assert.deepEqual(parsed.skippedFutureSemesters, ['4th', '5th']);

  const byRoll = new Map(parsed.entries.map(e => [e.rollNumber, e]));

  // Passed student capped to 1st..3rd
  const p862564 = byRoll.get('862564')!;
  assert.equal(p862564.targetSemester, '3rd');
  assert.equal(p862564.status, 'passed');
  assert.equal(p862564.gpa, 4.0);
  assert.deepEqual(p862564.semesterGpas, { '1st': 3.69, '2nd': 3.98, '3rd': 4.0 });

  const drafts862564 = expandBtebEntryToSemesterDrafts({
    studentId: 'stu-1',
    classId: 'cls-4',
    entry: p862564,
    maxSemester: maxSem,
  });
  assert.deepEqual(
    drafts862564.map(d => d.semester),
    ['1st', '2nd', '3rd']
  );

  // Student whose only ref was in 5th sem (28567) is passed for 1st..3rd when capped at 3rd
  const r862722 = byRoll.get('862722')!;
  assert.equal(r862722.status, 'passed');
  assert.equal(r862722.gpa, 3.17);
  assert.deepEqual(r862722.referredSubjectCodes, []);

  // Student with 3rd sem ref remains referred at 3rd without 4th/5th codes leaking in
  const r766756 = byRoll.get('766756')!;
  assert.equal(r766756.status, 'referred');
  assert.deepEqual(r766756.referredSemesters, ['3rd']);
  assert.deepEqual(r766756.referredSubjectCodes, ['26431(T)']);

  // Single quick-paste snippet also respects maxSemester='3rd'
  const quick = parseSingleBtebResultSnippet(
    '862564 (gpa5: 3.64, gpa4: 3.77, gpa3: 4.00, gpa2: 3.98, gpa1: 3.69)',
    '3rd',
    undefined,
    '3rd'
  );
  assert.ok(quick);
  assert.equal(quick.targetSemester, '3rd');
  assert.equal(quick.gpa, 4.0);
  assert.deepEqual(Object.keys(quick.semesterGpas).sort(), ['1st', '2nd', '3rd']);
});

