import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateFormFillupBatchTotals,
  calculateStudentFormFillupFee,
  canEditFormFillupFeeConfig,
  countReferredPracticalSubjects,
  countSemesterPracticalSubjects,
  createDefaultFeeConfig,
  deriveFormFillupInputFromSemesterResults,
  doesFormFillupRecordDifferFromOfficialResult,
  exportFormFillupToCSV,
  filterVisibleFormFillupClasses,
  normalizeResultInput,
  validateFeeConfig,
} from './formFillupLogic';
import {
  ClassGroup,
  FormFillupFeeConfig,
  FormFillupResponsibility,
  FormFillupStudentRecord,
  Student,
  StudentSemesterResult,
  User,
} from '../types/attendance';

const sampleConfig: FormFillupFeeConfig = {
  id: 'ff-fee-cls-4',
  semester: '4th',
  classId: 'cls-4',
  examFee: 400,
  referredExamFeePerSubject: 150,
  marksheetFeeRegular: 150,
  marksheetFeeReferredPerSemester: 150,
  centerFeeRegular: 250,
  centerFeeReferredPerSemester: 100,
  practicalFeePerSubject: 100,
  questionFee: 100,
  delayFee: 200,
  ictFee: 0,
  updatedAt: '2026-11-15T00:00:00Z',
};

test('calculateStudentFormFillupFee computes exact Tk total for regular student without delay', () => {
  const breakdown = calculateStudentFormFillupFee(sampleConfig, {
    resultStatus: 'regular',
    referredSubjectsCount: 0,
    referredSemestersCount: 0,
    practicalSubjectsCount: 4,
    applyDelayFee: false,
  });

  assert.equal(breakdown.examFeeAmount, 400);
  assert.equal(breakdown.referredExamFeeAmount, 0);
  assert.equal(breakdown.marksheetRegularAmount, 150);
  assert.equal(breakdown.marksheetReferredAmount, 0);
  assert.equal(breakdown.centerRegularAmount, 250);
  assert.equal(breakdown.centerReferredAmount, 0);
  assert.equal(breakdown.practicalFeeAmount, 400); // 4 * 100
  assert.equal(breakdown.questionFeeAmount, 100);
  assert.equal(breakdown.delayFeeAmount, 0);
  assert.equal(breakdown.totalAmountTk, 1300);
});

test('calculateStudentFormFillupFee computes all 9 fee components for regular + referred student with delay fee', () => {
  const breakdown = calculateStudentFormFillupFee(sampleConfig, {
    resultStatus: 'regular_with_referred',
    referredSubjectsCount: 2,
    referredSemestersCount: 1,
    practicalSubjectsCount: 3,
    applyDelayFee: true,
  });

  assert.equal(breakdown.examFeeAmount, 400);
  assert.equal(breakdown.referredExamFeeAmount, 300); // 2 * 150
  assert.equal(breakdown.marksheetRegularAmount, 150);
  assert.equal(breakdown.marksheetReferredAmount, 150); // 1 * 150
  assert.equal(breakdown.centerRegularAmount, 250);
  assert.equal(breakdown.centerReferredAmount, 100); // 1 * 100
  assert.equal(breakdown.practicalFeeAmount, 300); // 3 * 100
  assert.equal(breakdown.questionFeeAmount, 100);
  assert.equal(breakdown.delayFeeAmount, 200);
  assert.equal(breakdown.totalAmountTk, 1950);
});

test('calculateStudentFormFillupFee excludes regular base fees for referred_only student', () => {
  const breakdown = calculateStudentFormFillupFee(sampleConfig, {
    resultStatus: 'referred_only',
    referredSubjectsCount: 3,
    referredSemestersCount: 2,
    practicalSubjectsCount: 1,
    applyDelayFee: false,
  });

  assert.equal(breakdown.examFeeAmount, 0);
  assert.equal(breakdown.marksheetRegularAmount, 0);
  assert.equal(breakdown.centerRegularAmount, 0);
  assert.equal(breakdown.referredExamFeeAmount, 450); // 3 * 150
  assert.equal(breakdown.marksheetReferredAmount, 300); // 2 * 150
  assert.equal(breakdown.centerReferredAmount, 200); // 2 * 100
  assert.equal(breakdown.practicalFeeAmount, 100); // 1 * 100
  assert.equal(breakdown.questionFeeAmount, 100);
  assert.equal(breakdown.delayFeeAmount, 0);
  assert.equal(breakdown.totalAmountTk, 1150);
});

test('normalizeResultInput auto-upgrades regular with referred subjects and clamps negative counts', () => {
  const normalized = normalizeResultInput({
    resultStatus: 'regular',
    referredSubjectsCount: 2,
    referredSemestersCount: 0,
    practicalSubjectsCount: -3,
    applyDelayFee: true,
  });

  assert.equal(normalized.resultStatus, 'regular_with_referred');
  assert.equal(normalized.referredSubjectsCount, 2);
  assert.equal(normalized.referredSemestersCount, 1);
  assert.equal(normalized.practicalSubjectsCount, 0);
  assert.equal(normalized.applyDelayFee, true);
});

test('validateFeeConfig rejects negative or invalid fee amounts', () => {
  const ok = validateFeeConfig(createDefaultFeeConfig('1st', 'cls-1'));
  assert.equal(ok.valid, true);

  const bad = validateFeeConfig({
    ...sampleConfig,
    delayFee: -50,
  });
  assert.equal(bad.valid, false);
  assert.match(bad.error || '', /Delay Fee/);
});

test('filterVisibleFormFillupClasses restricts teachers strictly to assigned semesters while admins see all', () => {
  const classes: ClassGroup[] = [
    { id: 'cls-1', name: 'CST 1st Semester', section: 'Shift-1', department: 'CST', semester: '1st', academicYear: '2026', roomNumber: '101', technology: '85' },
    { id: 'cls-4', name: 'CST 4th Semester', section: 'Shift-1', department: 'CST', semester: '4th', academicYear: '2026', roomNumber: '401', technology: '85' },
  ];
  const responsibilities: FormFillupResponsibility[] = [
    { id: 'ff-resp-4th-cls-4', semester: '4th', classId: 'cls-4', teacherId: 'tch-1', academicYear: '2026', assignedAt: '2026-11-15' },
  ];
  const teacher: User = {
    id: 'tch-1', name: 'Teacher 1', email: 't1@bteb.edu.bd', role: 'teacher',
    avatar: '', department: 'CST', employeeId: 'E1',
  };
  const admin: User = {
    id: 'adm-1', name: 'Admin', email: 'admin@bteb.edu.bd', role: 'admin',
    avatar: '', department: 'CST', employeeId: 'A1',
  };

  const teacherVisible = filterVisibleFormFillupClasses({ currentUser: teacher, classes, responsibilities });
  assert.equal(teacherVisible.length, 1);
  assert.equal(teacherVisible[0].id, 'cls-4');

  const adminVisible = filterVisibleFormFillupClasses({ currentUser: admin, classes, responsibilities });
  assert.equal(adminVisible.length, 2);
});

test('calculateFormFillupBatchTotals and exportFormFillupToCSV summarize collectible and collected amounts accurately', () => {
  const students: Student[] = [
    { id: 's1', rollNumber: '101', name: 'Alice', email: 'a@s.com', gender: 'Female', classId: 'cls-4', status: 'active' },
    { id: 's2', rollNumber: '102', name: 'Bob', email: 'b@s.com', gender: 'Male', classId: 'cls-4', status: 'active' },
  ];
  const records: FormFillupStudentRecord[] = [
    {
      id: 'ff-rec-cls-4-s1',
      semester: '4th',
      classId: 'cls-4',
      studentId: 's1',
      resultStatus: 'regular',
      referredSubjectsCount: 0,
      referredSemestersCount: 0,
      practicalSubjectsCount: 4,
      applyDelayFee: false,
      calculatedAmountTk: 1300,
      paymentStatus: 'paid',
      updatedAt: '2026-11-15T00:00:00Z',
    },
    {
      id: 'ff-rec-cls-4-s2',
      semester: '4th',
      classId: 'cls-4',
      studentId: 's2',
      resultStatus: 'regular_with_referred',
      referredSubjectsCount: 2,
      referredSemestersCount: 1,
      practicalSubjectsCount: 3,
      applyDelayFee: true,
      resultSummaryNote: 'Ref: 28531, 28532',
      calculatedAmountTk: 1950,
      paymentStatus: 'pending',
      updatedAt: '2026-11-15T00:00:00Z',
    },
  ];

  const totals = calculateFormFillupBatchTotals({
    students,
    records,
    feeConfig: sampleConfig,
    defaultPracticalCount: 4,
  });

  assert.equal(totals.totalStudents, 2);
  assert.equal(totals.regularCount, 1);
  assert.equal(totals.referredCount, 1);
  assert.equal(totals.delayFeeCount, 1);
  assert.equal(totals.paidOrSubmittedCount, 1);
  assert.equal(totals.totalCollectibleTk, 3250);
  assert.equal(totals.totalCollectedTk, 1300);

  const cls: ClassGroup = {
    id: 'cls-4', name: 'CST 4th Semester', section: 'Shift-1', department: 'CST', semester: '4th', academicYear: '2026', roomNumber: '401', technology: '85',
  };
  const csv = exportFormFillupToCSV({ classGroup: cls, students, records, feeConfig: sampleConfig });
  assert.match(csv, /Alice/);
  assert.match(csv, /1300/);
  assert.match(csv, /1950/);
  assert.match(csv, /Ref: 28531, 28532/);
});

test('canEditFormFillupFeeConfig permits only admin users to change examination fee rates', () => {
  const teacher: User = {
    id: 'tch-1', name: 'Teacher 1', email: 't1@bteb.edu.bd', role: 'teacher',
    avatar: '', department: 'CST', employeeId: 'E1',
  };
  const admin: User = {
    id: 'adm-1', name: 'Admin', email: 'admin@bteb.edu.bd', role: 'admin',
    avatar: '', department: 'CST', employeeId: 'A1',
  };

  assert.equal(canEditFormFillupFeeConfig(null), false);
  assert.equal(canEditFormFillupFeeConfig(teacher), false);
  assert.equal(canEditFormFillupFeeConfig(admin), true);
});

const makeSemResult = (
  overrides: Partial<StudentSemesterResult> & Pick<StudentSemesterResult, 'studentId' | 'semester' | 'status'>
): StudentSemesterResult => ({
  id: `semres-${overrides.studentId}-${overrides.semester}`,
  classId: 'cls-4',
  gpa: overrides.status === 'passed' ? 3.5 : null,
  referredSubjectCodes: [],
  referredSubjectsCount: 0,
  referredSemestersCount: 0,
  enteredBy: 'admin@bteb.edu.bd',
  enteredById: 'adm-1',
  enteredAt: '2026-10-01T00:00:00Z',
  updatedBy: 'admin@bteb.edu.bd',
  updatedById: 'adm-1',
  updatedAt: '2026-10-01T00:00:00Z',
  ...overrides,
});

test('countSemesterPracticalSubjects and countReferredPracticalSubjects inspect BTEB curriculum components accurately', () => {
  // 1st semester has 7 subjects, 5 with practical (25711 & 25712 are theory-only)
  assert.equal(countSemesterPracticalSubjects('1st'), 5);
  // 4th semester has 7 subjects, 6 with practical (25831 is theory-only)
  assert.equal(countSemesterPracticalSubjects('4th'), 6);

  assert.equal(countReferredPracticalSubjects(['25911(T)', '25711(P)', '28541(T,P)', '25831']), 2);
});

test('deriveFormFillupInputFromSemesterResults derives regular fee inputs for passed prior semester and detects backlog clearance', () => {
  const results: StudentSemesterResult[] = [
    makeSemResult({
      studentId: 'stu-1',
      semester: '1st',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: ['25911(T)'],
      referredSubjectsCount: 1,
      referredSemestersCount: 1,
    }),
    makeSemResult({
      studentId: 'stu-1',
      semester: '2nd',
      status: 'passed',
      gpa: 3.68,
    }),
  ];

  const derived = deriveFormFillupInputFromSemesterResults({
    studentId: 'stu-1',
    targetSemester: '3rd',
    semesterResults: results,
  });

  assert.equal(derived.sourceStatus, 'passed');
  assert.equal(derived.sourceSemester, '2nd');
  assert.equal(derived.resultStatus, 'regular');
  assert.equal(derived.referredSubjectsCount, 0);
  assert.equal(derived.referredSemestersCount, 0);
  assert.equal(derived.practicalSubjectsCount, 5); // 3rd Sem has 5 practical subjects
  assert.match(derived.resultSummaryNote, /2nd GPA 3\.68/);
  assert.match(derived.resultSummaryNote, /Cleared Backlog/);
});

test('deriveFormFillupInputFromSemesterResults carries cumulative multi-semester referred counts into next semester Form Fill-up fee', () => {
  const results: StudentSemesterResult[] = [
    makeSemResult({
      studentId: 'stu-2',
      semester: '2nd',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: ['25911(T)', '25921(T)'],
      referredSubjectsCount: 2,
      referredSemestersCount: 2,
    }),
    makeSemResult({
      studentId: 'stu-2',
      semester: '3rd',
      status: 'referred',
      gpa: null,
      // Latest 3rd Sem published board sheet lists cumulative referred codes across 1st + 2nd + 3rd
      referredSubjectCodes: ['25911(T)', '25921(T)', '28531(T,P)'],
      referredSubjectsCount: 3,
      referredSemestersCount: 3,
    }),
  ];

  const derived = deriveFormFillupInputFromSemesterResults({
    studentId: 'stu-2',
    targetSemester: '4th',
    semesterResults: results,
  });

  assert.equal(derived.sourceStatus, 'referred');
  assert.equal(derived.sourceSemester, '3rd');
  assert.equal(derived.resultStatus, 'regular_with_referred');
  assert.equal(derived.referredSubjectsCount, 3);
  assert.equal(derived.referredSemestersCount, 3);
  assert.equal(derived.isNonPromotedIrregular, false);
  // 4th Sem has 6 practical subjects + 1 referred practical (28531(T,P)) = 7
  assert.equal(derived.practicalSubjectsCount, 7);
  assert.equal(derived.resultSummaryNote, 'Ref (3rd): 25911(T), 25921(T), 28531(T,P)');

  const fee = calculateStudentFormFillupFee(sampleConfig, {
    ...derived,
    applyDelayFee: false,
  });
  // 400 + (3*150=450) + 150 + (3*150=450) + 250 + (3*100=300) + (7*100=700) + 100 = 2800
  assert.equal(fee.totalAmountTk, 2800);
});

test('deriveFormFillupInputFromSemesterResults switches to referred_only for 4+ referred non-promoted or same-semester retake', () => {
  const nonPromotedResults: StudentSemesterResult[] = [
    makeSemResult({
      studentId: 'stu-3',
      semester: '3rd',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: ['25911(T)', '25921(T)', '28531(T)', '28533(P)'],
      referredSubjectsCount: 4,
      referredSemestersCount: 3,
    }),
  ];

  const irregularDerived = deriveFormFillupInputFromSemesterResults({
    studentId: 'stu-3',
    targetSemester: '4th',
    semesterResults: nonPromotedResults,
  });
  assert.equal(irregularDerived.resultStatus, 'referred_only');
  assert.equal(irregularDerived.isNonPromotedIrregular, true);
  assert.equal(irregularDerived.referredSubjectsCount, 4);
  assert.equal(irregularDerived.referredSemestersCount, 3);
  assert.equal(irregularDerived.practicalSubjectsCount, 1); // only 28533(P)

  const sameSemRetakeResults: StudentSemesterResult[] = [
    makeSemResult({
      studentId: 'stu-4',
      semester: '1st',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: ['25911(T)', '25711(P)'],
      referredSubjectsCount: 2,
      referredSemestersCount: 1,
    }),
  ];

  const retakeDerived = deriveFormFillupInputFromSemesterResults({
    studentId: 'stu-4',
    targetSemester: '1st',
    semesterResults: sameSemRetakeResults,
  });
  assert.equal(retakeDerived.resultStatus, 'referred_only');
  assert.equal(retakeDerived.isSameSemesterRetake, true);
  assert.equal(retakeDerived.referredSubjectsCount, 2);
  assert.equal(retakeDerived.referredSemestersCount, 1);
  assert.equal(retakeDerived.practicalSubjectsCount, 1); // 25711(P)
});

test('doesFormFillupRecordDifferFromOfficialResult ignores practical override on matching standing and flags true result mismatch', () => {
  const derived = deriveFormFillupInputFromSemesterResults({
    studentId: 'stu-2',
    targetSemester: '2nd',
    semesterResults: [
      makeSemResult({
        studentId: 'stu-2',
        semester: '1st',
        status: 'referred',
        gpa: null,
        referredSubjectCodes: ['25911(T)', '25711(P)'],
        referredSubjectsCount: 2,
        referredSemestersCount: 1,
      }),
    ],
  });

  // Matching standing & counts (even with customized practicalSubjectsCount) -> no mismatch
  assert.equal(
    doesFormFillupRecordDifferFromOfficialResult(
      {
        resultStatus: 'regular_with_referred',
        referredSubjectsCount: 2,
        referredSemestersCount: 1,
        practicalSubjectsCount: 4,
        applyDelayFee: false,
      },
      derived
    ),
    false
  );

  // Stale regular draft when official result shows referred -> mismatch detected
  assert.equal(
    doesFormFillupRecordDifferFromOfficialResult(
      {
        resultStatus: 'regular',
        referredSubjectsCount: 0,
        referredSemestersCount: 0,
        practicalSubjectsCount: 6,
        applyDelayFee: false,
      },
      derived
    ),
    true
  );
});

test('calculateFormFillupBatchTotals auto-derives totals from semesterResults when saved formFillupRecords do not yet exist', () => {
  const students: Student[] = [
    { id: 's1', rollNumber: '101', name: 'Passed Student', email: 'p@s.com', gender: 'Male', classId: 'cls-4', status: 'active' },
    { id: 's2', rollNumber: '102', name: 'Referred Student', email: 'r@s.com', gender: 'Female', classId: 'cls-4', status: 'active' },
  ];
  const semesterResults: StudentSemesterResult[] = [
    makeSemResult({ studentId: 's1', semester: '3rd', status: 'passed', gpa: 3.80 }),
    makeSemResult({
      studentId: 's2',
      semester: '3rd',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: ['28531(T)', '28532(P)'],
      referredSubjectsCount: 2,
      referredSemestersCount: 1,
    }),
  ];

  const summary = calculateFormFillupBatchTotals({
    students,
    records: [],
    feeConfig: sampleConfig,
    semesterResults,
  });

  // s1: 400 + 150 + 250 + 6*100 + 100 = 1500
  // s2: 400 + 2*150 + 150 + 150 + 250 + 100 + 7*100 + 100 = 2150
  assert.equal(summary.regularCount, 1);
  assert.equal(summary.referredCount, 1);
  assert.equal(summary.totalCollectibleTk, 3650);
});

test('deriveFormFillupInputFromSemesterResults honors Section 2 promoted_referred even with 4+ cumulative backlog and partial-pass GPA', () => {
  // Real BTEB PDF 5th Sem Roll 766759 (4 cumulative ref_sub) & Roll 666843 (8 cumulative ref_sub) were promoted in Section 2
  const promotedMultiBacklog: StudentSemesterResult[] = [
    makeSemResult({
      studentId: 'stu-666843',
      semester: '5th',
      status: 'referred',
      gpa: null,
      referredSubjectCodes: [
        '25841(T)',
        '25931(T)',
        '26731(T)',
        '26742(T)',
        '26752(T)',
        '26753(T)',
        '26853(T)',
        '27044(T)',
      ],
      referredSubjectsCount: 8,
      referredSemestersCount: 3,
      referredSemesters: ['3rd', '4th', '5th'],
      publicationSection: 'promoted_referred',
    }),
  ];

  const derivedPromoted = deriveFormFillupInputFromSemesterResults({
    studentId: 'stu-666843',
    targetSemester: '6th',
    semesterResults: promotedMultiBacklog,
  });
  assert.equal(derivedPromoted.resultStatus, 'regular_with_referred');
  assert.equal(derivedPromoted.isNonPromotedIrregular, false);
  assert.equal(derivedPromoted.referredSubjectsCount, 8);
  assert.equal(derivedPromoted.referredSemestersCount, 3);
  assert.deepEqual(derivedPromoted.referredSemesterLabels, ['3rd', '4th', '5th']);

  // Real BTEB PDF 5th Sem Roll 766756 (gpa5: 2.28 with gpa4: ref, gpa3: ref)
  const partialPassResults: StudentSemesterResult[] = [
    makeSemResult({
      studentId: 'stu-766756',
      semester: '5th',
      status: 'referred',
      gpa: 2.28,
      referredSubjectCodes: ['26431(T)', '26442(T)', '26445(T)'],
      referredSubjectsCount: 3,
      referredSemestersCount: 2,
      referredSemesters: ['3rd', '4th'],
      semesterGpas: { '1st': 2.97, '2nd': 2.75, '3rd': 'ref', '4th': 'ref', '5th': 2.28 },
      publicationSection: 'promoted_referred',
    }),
  ];

  const derivedPartial = deriveFormFillupInputFromSemesterResults({
    studentId: 'stu-766756',
    targetSemester: '6th',
    semesterResults: partialPassResults,
  });
  assert.equal(derivedPartial.resultStatus, 'regular_with_referred');
  assert.equal(derivedPartial.latestGpa, 2.28);
  assert.equal(derivedPartial.referredSubjectsCount, 3);
  assert.equal(derivedPartial.referredSemestersCount, 2);
  assert.equal(derivedPartial.resultSummaryNote, '5th GPA 2.28 · Ref: 26431(T), 26442(T), 26445(T)');
});

test('8th semester default fee config reproduces official BTEB Dec 2026 notice plus 50 Tk ICT fee (2250 Tk)', () => {
  const cfg = createDefaultFeeConfig('8th', 'class-cst-8');
  assert.equal(cfg.examFee, 700);
  assert.equal(cfg.marksheetFeeRegular, 80);
  assert.equal(cfg.ictFee, 50);
  assert.equal(cfg.academicTranscriptFee, 200);
  assert.equal(cfg.certificateFee, 120);
  assert.equal(cfg.industrialAttachmentReportBookFee, 150);
  assert.equal(cfg.industrialAttachmentBoardFee, 70);
  assert.equal(cfg.industrialAttachmentInstituteFee, 380);
  assert.equal(cfg.industrialAttachmentCenterInstituteFee, 200);
  assert.equal(cfg.industrialAttachmentCenterPracticalFee, 300);

  const b = calculateStudentFormFillupFee(cfg, {
    resultStatus: 'regular',
    referredSubjectsCount: 0,
    referredSemestersCount: 0,
    practicalSubjectsCount: 0,
    applyDelayFee: false,
  });

  assert.equal(b.isEighthSemester, true);
  assert.equal(b.examFeeAmount, 700);
  assert.equal(b.marksheetRegularAmount, 80);
  assert.equal(b.academicTranscriptFeeAmount, 200);
  assert.equal(b.certificateFeeAmount, 120);
  assert.equal(b.industrialAttachmentReportBookAmount, 150);
  assert.equal(b.industrialAttachmentBoardAmount, 70);
  assert.equal(b.industrialAttachmentInstituteAmount, 380);
  assert.equal(b.industrialAttachmentTotalAmount, 600);
  assert.equal(b.industrialAttachmentCenterInstituteAmount, 200);
  assert.equal(b.industrialAttachmentCenterPracticalAmount, 300);
  assert.equal(b.industrialAttachmentCenterTotalAmount, 500);
  assert.equal(b.practicalFeeAmount, 0);
  assert.equal(b.questionFeeAmount, 0);
  assert.equal(b.ictFeeAmount, 50);
  assert.equal(b.delayFeeAmount, 0);
  assert.equal(b.boardShareTk, 1170); // 700 + 80 + 200 + 120 + 70
  assert.equal(b.instituteShareTk, 630); // 380 + 200 + 50 ICT
  assert.equal(b.reportBookShareTk, 150);
  assert.equal(b.centerShareTk, 300);
  assert.equal(b.totalAmountTk, 2250);
  assert.equal(b.boardShareTk + b.instituteShareTk + b.reportBookShareTk + b.centerShareTk, b.totalAmountTk);
});

test('8th semester regular_with_referred and irregular referred_only match notice Section 4(ঢ) and 4(ণ)', () => {
  const cfg = createDefaultFeeConfig('8th', 'class-cst-8');

  // Regular + referred: 2 ref subj, 1 ref sem, 1 practical (1st-7th), delay applied
  const regRef = calculateStudentFormFillupFee(cfg, {
    resultStatus: 'regular_with_referred',
    referredSubjectsCount: 2,
    referredSemestersCount: 1,
    practicalSubjectsCount: 1,
    applyDelayFee: true,
  });
  assert.equal(regRef.examFeeAmount, 700);
  assert.equal(regRef.referredExamFeeAmount, 250); // 2 * 125
  assert.equal(regRef.marksheetRegularAmount, 80);
  assert.equal(regRef.marksheetReferredAmount, 80);
  assert.equal(regRef.academicTranscriptFeeAmount, 200);
  assert.equal(regRef.certificateFeeAmount, 120);
  assert.equal(regRef.industrialAttachmentTotalAmount, 600);
  assert.equal(regRef.industrialAttachmentCenterTotalAmount, 500);
  assert.equal(regRef.centerReferredAmount, 250);
  assert.equal(regRef.practicalFeeAmount, 40);
  assert.equal(regRef.questionFeeAmount, 50);
  assert.equal(regRef.ictFeeAmount, 50);
  assert.equal(regRef.delayFeeAmount, 300);
  assert.equal(regRef.totalAmountTk, 3220);
  assert.equal(
    regRef.boardShareTk + regRef.instituteShareTk + regRef.reportBookShareTk + regRef.centerShareTk,
    regRef.totalAmountTk
  );

  // Irregular referred_only WITHOUT Industrial Attachment (min exam 700, min ref center 600)
  const irregNoIA = calculateStudentFormFillupFee(cfg, {
    resultStatus: 'referred_only',
    referredSubjectsCount: 2, // 2 * 125 = 250 -> minimum 700
    referredSemestersCount: 1, // 1 * 250 = 250 -> minimum 600
    practicalSubjectsCount: 1,
    applyDelayFee: false,
    includeIndustrialAttachment: false,
  });
  assert.equal(irregNoIA.examFeeAmount, 0);
  assert.equal(irregNoIA.referredExamFeeAmount, 700);
  assert.equal(irregNoIA.marksheetReferredAmount, 80);
  assert.equal(irregNoIA.academicTranscriptFeeAmount, 0);
  assert.equal(irregNoIA.certificateFeeAmount, 0);
  assert.equal(irregNoIA.industrialAttachmentTotalAmount, 0);
  assert.equal(irregNoIA.industrialAttachmentCenterTotalAmount, 0);
  assert.equal(irregNoIA.centerReferredAmount, 600);
  assert.equal(irregNoIA.practicalFeeAmount, 40);
  assert.equal(irregNoIA.questionFeeAmount, 50);
  assert.equal(irregNoIA.ictFeeAmount, 50);
  assert.equal(irregNoIA.totalAmountTk, 1520);

  // Irregular referred_only WITH Industrial Attachment (adds 600 + 500 = 1100)
  const irregWithIA = calculateStudentFormFillupFee(cfg, {
    resultStatus: 'referred_only',
    referredSubjectsCount: 2,
    referredSemestersCount: 1,
    practicalSubjectsCount: 1,
    applyDelayFee: false,
    includeIndustrialAttachment: true,
  });
  assert.equal(irregWithIA.industrialAttachmentTotalAmount, 600);
  assert.equal(irregWithIA.industrialAttachmentCenterTotalAmount, 500);
  assert.equal(irregWithIA.totalAmountTk, 2620);
});

test('validateFeeConfig validates optional 8th semester fields and CSV export includes IA & ICT breakdown', () => {
  const cfg = createDefaultFeeConfig('8th', 'class-cst-8');
  assert.equal(validateFeeConfig(cfg).valid, true);
  assert.equal(validateFeeConfig({ ...cfg, ictFee: -5 }).valid, false);
  assert.equal(validateFeeConfig({ ...cfg, certificateFee: -10 }).valid, false);
  assert.equal(validateFeeConfig({ ...cfg, industrialAttachmentBoardFee: -1 }).valid, false);

  const cls8: ClassGroup = {
    id: 'class-cst-8',
    name: 'CST 8th Semester',
    section: 'Shift-1',
    department: 'CST',
    semester: '8th',
    academicYear: '2026',
    roomNumber: '801',
    technology: '85',
  };
  const students: Student[] = [
    { id: 's8-1', rollNumber: '800101', name: 'Rafi Ahmed', email: 'r@s.com', gender: 'Male', classId: 'class-cst-8', status: 'active' },
  ];
  const records: FormFillupStudentRecord[] = [
    {
      id: 'ff-rec-class-cst-8-s8-1',
      semester: '8th',
      classId: 'class-cst-8',
      studentId: 's8-1',
      resultStatus: 'regular',
      referredSubjectsCount: 0,
      referredSemestersCount: 0,
      practicalSubjectsCount: 0,
      applyDelayFee: false,
      calculatedAmountTk: 2250,
      paymentStatus: 'paid',
      updatedAt: '2026-12-21T00:00:00Z',
    },
  ];
  const csv = exportFormFillupToCSV({ classGroup: cls8, students, records, feeConfig: cfg });
  assert.match(csv, /Transcript \(Board\) \(Tk\)/);
  assert.match(csv, /Certificate \(Board\) \(Tk\)/);
  assert.match(csv, /IA Report Book \(Tk\)/);
  assert.match(csv, /IA Board \(Tk\)/);
  assert.match(csv, /IA Institute \(Tk\)/);
  assert.match(csv, /ICT \(Tk\)/);
  assert.match(csv, /2250/);
  assert.match(csv, /1170/);
  assert.match(csv, /630/);
  assert.match(csv, /150/);
  assert.match(csv, /300/);

  const summary = calculateFormFillupBatchTotals({ students, records, feeConfig: cfg });
  assert.equal(summary.totalCollectibleTk, 2250);
  assert.equal(summary.totalBoardShareTk, 1170);
  assert.equal(summary.totalInstituteShareTk, 630);
  assert.equal(summary.totalReportBookShareTk, 150);
  assert.equal(summary.totalCenterShareTk, 300);
});

test('ICT fee defaults to 50 Tk across all semesters (1st–8th) and respects explicit 0 override', () => {
  for (const sem of ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']) {
    const cfg = createDefaultFeeConfig(sem, `cls-${sem}`);
    assert.equal(cfg.ictFee, 50);
    const b = calculateStudentFormFillupFee(cfg, {
      resultStatus: 'regular',
      referredSubjectsCount: 0,
      referredSemestersCount: 0,
      practicalSubjectsCount: 0,
      applyDelayFee: false,
    });
    assert.equal(b.ictFeeAmount, 50);

    // Older saved config doc without ictFee field still resolves 50 Tk
    const { ictFee: _omitted, ...legacyCfg } = cfg;
    const legacyB = calculateStudentFormFillupFee(legacyCfg, {
      resultStatus: 'referred_only',
      referredSubjectsCount: 1,
      referredSemestersCount: 1,
      practicalSubjectsCount: 0,
      applyDelayFee: false,
    });
    assert.equal(legacyB.ictFeeAmount, 50);

    // Explicit 0 override is honored
    const zeroB = calculateStudentFormFillupFee({ ...cfg, ictFee: 0 }, {
      resultStatus: 'regular',
      referredSubjectsCount: 0,
      referredSemestersCount: 0,
      practicalSubjectsCount: 0,
      applyDelayFee: false,
    });
    assert.equal(zeroB.ictFeeAmount, 0);
  }
});
