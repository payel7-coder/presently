import test from 'node:test';
import assert from 'node:assert/strict';
import { BTEB_CURRICULUM_2022_SUBJECTS } from '../data/btebCurriculum';
import {
  applyQuickMaxMarksToDrafts,
  buildContinuousConfigId,
  calculateContinuousAssessmentScore,
  calculateContinuousLedgerSummaryStats,
  calculateCourseworkAssignmentSummaryStats,
  computeSyncedComponentScores,
  ContinuousStudentDraft,
  getBtebContinuousMarkDistribution,
  getDefaultContinuousAssessmentConfig,
  isMarkSnapshotOutdated,
  normalizeComponentPercentage,
  resolveLetterGrade,
  validateComponentScoreInput,
  validateContinuousAssessmentConfig,
} from './continuousAssessmentLogic';
import {
  AttendanceRecord,
  AttendanceSession,
  CourseworkAssignment,
  Student,
  StudentAssignmentEvaluation,
  StudentContinuousAssessmentMark,
  StudentMidExamMark,
} from '../types/attendance';

test('getBtebContinuousMarkDistribution distinguishes Theory-only, Practical-only, and Combined BTEB 2022 subjects', () => {
  const ed = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '21011')!;
  const edDist = getBtebContinuousMarkDistribution(ed);
  assert.equal(edDist.category, 'practical_only');
  assert.equal(edDist.theoryContinuousMax, 0);
  assert.equal(edDist.practicalContinuousMax, 50);
  assert.deepEqual(edDist.supportedTypes, ['PC']);

  const bangla = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '25711')!;
  const banglaDist = getBtebContinuousMarkDistribution(bangla);
  assert.equal(banglaDist.category, 'theory_only');
  assert.equal(banglaDist.theoryContinuousMax, 40);
  assert.equal(banglaDist.practicalContinuousMax, 0);
  assert.deepEqual(banglaDist.supportedTypes, ['TC']);

  const math1 = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '25911')!;
  const math1Dist = getBtebContinuousMarkDistribution(math1);
  assert.equal(math1Dist.category, 'combined');
  assert.equal(math1Dist.theoryContinuousMax, 60);
  assert.equal(math1Dist.practicalContinuousMax, 25);
  assert.deepEqual(math1Dist.supportedTypes, ['TC', 'PC']);

  const web1 = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '28544')!;
  const web1Dist = getBtebContinuousMarkDistribution(web1);
  assert.equal(web1Dist.category, 'combined');
  assert.equal(web1Dist.theoryContinuousMax, 20);
  assert.equal(web1Dist.practicalContinuousMax, 50);

  const dsa = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '28542')!;
  const dsaDist = getBtebContinuousMarkDistribution(dsa);
  assert.equal(dsaDist.theoryContinuousMax, 40);
  assert.equal(dsaDist.practicalContinuousMax, 25);
});

test('calculateContinuousAssessmentScore reproduces exact weighted percentage & scaled T.C marks (79% of 25 = 19.75)', () => {
  const math1 = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '25911')!;
  const config = getDefaultContinuousAssessmentConfig({
    subject: math1,
    semester: '1st',
    assessmentType: 'TC',
  });
  config.maxContinuousMarks = 25;
  config.components = {
    attendance: { enabled: true, weight: 10, maxMarks: 100 },
    assignments: { enabled: true, weight: 20, maxMarks: 100 },
    midExam: { enabled: true, weight: 30, maxMarks: 100 },
    project: { enabled: true, weight: 40, maxMarks: 100 },
  };

  const result = calculateContinuousAssessmentScore({
    config,
    scores: {
      attendance: { obtained: 90, max: 100 },
      assignments: { obtained: 80, max: 100 },
      midExam: { obtained: 70, max: 100 },
      project: { obtained: 85, max: 100 },
    },
  });

  assert.equal(result.breakdown.attendance.contributionPct, 9);
  assert.equal(result.breakdown.assignments.contributionPct, 16);
  assert.equal(result.breakdown.midExam.contributionPct, 21);
  assert.equal(result.breakdown.project.contributionPct, 34);
  assert.equal(result.totalPercentage, 80);
  assert.equal(result.finalMarks, 20);

  // Fractional percentage scaling check: 79% of 25 = 19.75 marks
  const result79 = calculateContinuousAssessmentScore({
    config,
    scores: {
      attendance: { obtained: 90, max: 100 },
      assignments: { obtained: 80, max: 100 },
      midExam: { obtained: 70, max: 100 },
      project: { obtained: 82.5, max: 100 },
    },
  });
  assert.equal(result79.totalPercentage, 79);
  assert.equal(result79.finalMarks, 19.75);
});

test('calculateContinuousAssessmentScore normalizes raw non-100 component marks before applying weights', () => {
  const dsa = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '28542')!;
  const config = getDefaultContinuousAssessmentConfig({
    subject: dsa,
    semester: '4th',
    assessmentType: 'TC',
  });
  config.maxContinuousMarks = 25;
  config.components = {
    attendance: { enabled: true, weight: 10, maxMarks: 10 },
    assignments: { enabled: true, weight: 20, maxMarks: 20 },
    midExam: { enabled: true, weight: 30, maxMarks: 30 },
    project: { enabled: true, weight: 40, maxMarks: 40 },
  };

  // 9/10 = 90%, 16/20 = 80%, 21/30 = 70%, 33/40 = 82.5% -> 79% -> 19.75 marks
  const result = calculateContinuousAssessmentScore({
    config,
    scores: {
      attendance: { obtained: 9, max: 10 },
      assignments: { obtained: 16, max: 20 },
      midExam: { obtained: 21, max: 30 },
      project: { obtained: 33, max: 40 },
    },
  });

  assert.equal(result.totalPercentage, 79);
  assert.equal(result.finalMarks, 19.75);
});

test('optional Project component can be disabled cleanly when remaining components sum to 100%', () => {
  const bangla = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '25711')!;
  const config = getDefaultContinuousAssessmentConfig({
    subject: bangla,
    semester: '1st',
    assessmentType: 'TC',
  });
  config.maxContinuousMarks = 40;
  config.components = {
    attendance: { enabled: true, weight: 20, maxMarks: 100 },
    assignments: { enabled: true, weight: 30, maxMarks: 100 },
    midExam: { enabled: true, weight: 50, maxMarks: 100 },
    project: { enabled: false, weight: 40, maxMarks: 100 }, // Disabled should be ignored
  };

  const validation = validateContinuousAssessmentConfig(config);
  assert.equal(validation.valid, true);
  assert.equal(validation.activeWeightTotal, 100);
  assert.equal(validation.enabledCount, 3);

  const result = calculateContinuousAssessmentScore({
    config,
    scores: {
      attendance: { obtained: 100, max: 100 },
      assignments: { obtained: 80, max: 100 },
      midExam: { obtained: 60, max: 100 },
      project: { obtained: 95, max: 100 }, // Should contribute 0 when disabled
    },
  });

  // 100*0.2 + 80*0.3 + 60*0.5 = 20 + 24 + 30 = 74% -> 74% of 40 = 29.6
  assert.equal(result.breakdown.project.contributionPct, 0);
  assert.equal(result.totalPercentage, 74);
  assert.equal(result.finalMarks, 29.6);
});

test('validateContinuousAssessmentConfig enforces 100% total weight and positive limits', () => {
  const math1 = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '25911')!;
  const config = getDefaultContinuousAssessmentConfig({
    subject: math1,
    semester: '1st',
    assessmentType: 'TC',
  });

  config.components.project.weight = 35; // total = 95%
  const under = validateContinuousAssessmentConfig(config);
  assert.equal(under.valid, false);
  assert.equal(under.activeWeightTotal, 95);

  config.components.project.weight = 45; // total = 105%
  const over = validateContinuousAssessmentConfig(config);
  assert.equal(over.valid, false);
  assert.equal(over.activeWeightTotal, 105);

  config.components.project.weight = 40;
  config.maxContinuousMarks = 0;
  const zeroMax = validateContinuousAssessmentConfig(config);
  assert.equal(zeroMax.valid, false);

  assert.equal(validateComponentScoreInput(-1, 20, 'Mid Exam').valid, false);
  assert.equal(validateComponentScoreInput(25, 20, 'Mid Exam').valid, false);
  assert.equal(validateComponentScoreInput(18, 20, 'Mid Exam').valid, true);
  assert.equal(normalizeComponentPercentage(25, 20), 100);
});

test('configurations are isolated subject-wise, semester-wise, and T.C vs P.C independently', () => {
  const idTcSem1 = buildContinuousConfigId('1st', 'bteb-25911', 'TC');
  const idPcSem1 = buildContinuousConfigId('1st', 'bteb-25911', 'PC');
  const idTcSem2 = buildContinuousConfigId('2nd', 'bteb-25911', 'TC');
  const idTcOther = buildContinuousConfigId('1st', 'bteb-25912', 'TC');

  assert.notEqual(idTcSem1, idPcSem1);
  assert.notEqual(idTcSem1, idTcSem2);
  assert.notEqual(idTcSem1, idTcOther);

  const math1 = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '25911')!;
  const activeConfig = getDefaultContinuousAssessmentConfig({
    subject: math1,
    semester: '1st',
    assessmentType: 'TC',
  });
  assert.equal(activeConfig.components.midExam.maxMarks, 30);

  const activePcConfig = getDefaultContinuousAssessmentConfig({
    subject: math1,
    semester: '1st',
    assessmentType: 'PC',
  });
  assert.equal(activePcConfig.components.midExam.maxMarks, 30);
  const savedMarkWithOldRule: StudentContinuousAssessmentMark = {
    id: 'm1',
    semester: '1st',
    subjectId: math1.id,
    subjectCode: math1.code,
    classId: 'class-cst-1',
    studentId: 'stu-1',
    assessmentType: 'TC',
    attendanceScore: 90,
    attendanceMax: 100,
    assignmentsScore: 80,
    assignmentsMax: 100,
    midExamScore: 70,
    midExamMax: 100,
    projectScore: 85,
    projectMax: 100,
    totalPercentage: 79,
    finalMarks: 47.4,
    maxContinuousMarks: 60,
    configSnapshot: {
      maxContinuousMarks: 60,
      components: {
        ...activeConfig.components,
        attendance: { enabled: true, weight: 20, maxMarks: 100 },
        project: { enabled: true, weight: 30, maxMarks: 100 },
      },
    },
    updatedAt: '2026-10-01T00:00:00Z',
  };

  assert.equal(isMarkSnapshotOutdated(savedMarkWithOldRule, activeConfig), true);
});

test('computeSyncedComponentScores accurately pulls part-specific Attendance % and Assignment %', () => {
  const students: Student[] = [
    {
      id: 's1',
      rollNumber: '101',
      name: 'Nafis Rahman',
      email: 'n@bteb.edu.bd',
      gender: 'Male',
      classId: 'class-cst-1',
      status: 'active',
    },
  ];
  const sessions: AttendanceSession[] = [
    {
      id: 'ses-t1',
      subjectId: 'bteb-25911',
      classId: 'class-cst-1',
      teacherId: 't1',
      part: 'theory',
      date: '2026-11-01',
      totalStudents: 1,
      presentCount: 1,
      absentCount: 0,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '2026-11-01T09:00:00Z',
      isSubmitted: true,
    },
    {
      id: 'ses-t2',
      subjectId: 'bteb-25911',
      classId: 'class-cst-1',
      teacherId: 't1',
      part: 'theory',
      date: '2026-11-02',
      totalStudents: 1,
      presentCount: 0,
      absentCount: 1,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '2026-11-02T09:00:00Z',
      isSubmitted: true,
    },
    {
      // Practical session must NOT bleed into T.C attendance sync!
      id: 'ses-p1',
      subjectId: 'bteb-25911',
      classId: 'class-cst-1',
      teacherId: 't1',
      part: 'practical',
      date: '2026-11-02',
      totalStudents: 1,
      presentCount: 1,
      absentCount: 0,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '2026-11-02T11:00:00Z',
      isSubmitted: true,
    },
  ];
  const records: AttendanceRecord[] = [
    { id: 'r1', sessionId: 'ses-t1', studentId: 's1', status: 'present', markedAt: '2026-11-01' },
    { id: 'r2', sessionId: 'ses-t2', studentId: 's1', status: 'absent', markedAt: '2026-11-02' },
    { id: 'r3', sessionId: 'ses-p1', studentId: 's1', status: 'present', markedAt: '2026-11-02' },
  ];
  const coursework: CourseworkAssignment[] = [
    {
      id: 'cw-1',
      title: 'Matrices Problem Set',
      subjectId: 'bteb-25911',
      classId: 'class-cst-1',
      part: 'theory',
      teacherId: 't1',
      assignedDate: '2026-11-01',
      dueDate: '2026-11-05',
      maxMarks: 20,
      createdAt: '2026-11-01',
    },
  ];
  const evals: StudentAssignmentEvaluation[] = [
    {
      id: 'ev-1',
      courseworkId: 'cw-1',
      studentId: 's1',
      subjectId: 'bteb-25911',
      classId: 'class-cst-1',
      part: 'theory',
      status: 'graded',
      marksObtained: 16,
    },
  ];

  const syncedTC = computeSyncedComponentScores({
    students,
    subjectId: 'bteb-25911',
    assessmentType: 'TC',
    sessions,
    records,
    courseworkAssignments: coursework,
    studentEvaluations: evals,
  });

  assert.equal(syncedTC.s1.attendancePct, 50);
  assert.equal(syncedTC.s1.attendanceSessionsCount, 2);
  assert.equal(syncedTC.s1.assignmentsPct, 80); // 16 / 20 = 80%
  assert.equal(syncedTC.s1.gradedAssignmentsCount, 1);

  const syncedPC = computeSyncedComponentScores({
    students,
    subjectId: 'bteb-25911',
    assessmentType: 'PC',
    sessions,
    records,
    courseworkAssignments: coursework,
    studentEvaluations: evals,
  });

  assert.equal(syncedPC.s1.attendancePct, 100);
  assert.equal(syncedPC.s1.attendanceSessionsCount, 1);
  assert.equal(syncedPC.s1.assignmentsPct, null);
});

test('applyQuickMaxMarksToDrafts sets full max marks and updates max scales cleanly in one click', () => {
  const math1 = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '25911')!;
  const config = getDefaultContinuousAssessmentConfig({
    subject: math1,
    semester: '1st',
    assessmentType: 'TC',
  });
  config.components.project.enabled = false;
  config.components.attendance.weight = 20;
  config.components.assignments.weight = 30;
  config.components.midExam.weight = 50; // midExam.maxMarks = 30

  const initialDrafts: Record<string, ContinuousStudentDraft> = {
    s1: {
      attendanceScore: '85',
      attendanceMax: '100',
      assignmentsScore: '16',
      assignmentsMax: '20',
      midExamScore: '0',
      midExamMax: '30',
      projectScore: '0',
      projectMax: '100',
    },
    s2: {
      attendanceScore: '70',
      attendanceMax: '100',
      assignmentsScore: '12',
      assignmentsMax: '20',
      midExamScore: '10',
      midExamMax: '30',
      projectScore: '0',
      projectMax: '100',
    },
  };

  // 1. Disabled component rejected safely
  const disabledRes = applyQuickMaxMarksToDrafts({
    targetStudentIds: ['s1', 's2'],
    allStudentIds: ['s1', 's2'],
    currentDrafts: initialDrafts,
    config,
    target: 'project',
    mode: 'fill_max_scores',
  });
  assert.equal(disabledRes.valid, false);

  // 2. Single component full max marks ('midExam') preserves attendance & assignments
  const midRes = applyQuickMaxMarksToDrafts({
    targetStudentIds: ['s1', 's2'],
    allStudentIds: ['s1', 's2'],
    currentDrafts: initialDrafts,
    config,
    target: 'midExam',
    mode: 'fill_max_scores',
  });
  assert.equal(midRes.valid, true);
  assert.equal(midRes.updatedStudentCount, 2);
  assert.deepEqual(midRes.targetKeys, ['midExam']);
  assert.equal(midRes.drafts.s1.midExamScore, '30');
  assert.equal(midRes.drafts.s1.midExamMax, '30');
  assert.equal(midRes.drafts.s1.attendanceScore, '85');
  assert.equal(midRes.drafts.s2.midExamScore, '30');
  assert.equal(midRes.drafts.s2.assignmentsScore, '12');

  // 3. All enabled components full max marks for subset of students
  const allRes = applyQuickMaxMarksToDrafts({
    targetStudentIds: ['s1'],
    allStudentIds: ['s1', 's2'],
    currentDrafts: initialDrafts,
    config,
    target: 'all',
    mode: 'fill_max_scores',
  });
  assert.equal(allRes.valid, true);
  assert.equal(allRes.updatedStudentCount, 1);
  assert.deepEqual(allRes.targetKeys, ['attendance', 'assignments', 'midExam']);
  assert.equal(allRes.drafts.s1.attendanceScore, '100');
  assert.equal(allRes.drafts.s1.assignmentsScore, '20');
  assert.equal(allRes.drafts.s1.midExamScore, '30');
  assert.equal(allRes.drafts.s1.projectScore, '0'); // disabled untouched
  assert.equal(allRes.drafts.s2.midExamScore, '10'); // non-target student untouched

  // 4. Update max scale clamps higher obtained marks safely
  const scaleRes = applyQuickMaxMarksToDrafts({
    targetStudentIds: ['s1', 's2'],
    allStudentIds: ['s1', 's2'],
    currentDrafts: midRes.drafts,
    config,
    target: 'midExam',
    mode: 'apply_max_scale',
    customMaxScale: 20,
  });
  assert.equal(scaleRes.valid, true);
  assert.equal(scaleRes.drafts.s1.midExamMax, '20');
  assert.equal(scaleRes.drafts.s1.midExamScore, '20'); // clamped from 30 -> 20
});

test('calculateContinuousLedgerSummaryStats and calculateCourseworkAssignmentSummaryStats compute submissions, averages, and 10-band A+ to F distribution accurately', () => {
  assert.equal(resolveLetterGrade(92), 'A+');
  assert.equal(resolveLetterGrade(80), 'A+');
  assert.equal(resolveLetterGrade(79.5), 'A');
  assert.equal(resolveLetterGrade(75), 'A');
  assert.equal(resolveLetterGrade(72), 'A-');
  assert.equal(resolveLetterGrade(68), 'B+');
  assert.equal(resolveLetterGrade(62), 'B');
  assert.equal(resolveLetterGrade(56), 'B-');
  assert.equal(resolveLetterGrade(51), 'C+');
  assert.equal(resolveLetterGrade(47), 'C');
  assert.equal(resolveLetterGrade(42), 'D');
  assert.equal(resolveLetterGrade(39.9), 'F');
  assert.equal(resolveLetterGrade(32), 'F');

  const math1 = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '25911')!;
  const config = getDefaultContinuousAssessmentConfig({
    subject: math1,
    semester: '1st',
    assessmentType: 'TC',
  });
  config.maxContinuousMarks = 60;

  const students: Student[] = [
    { id: 's1', rollNumber: '101', name: 'Nafis', email: 's1@edu', gender: 'Male', classId: 'c1', status: 'active' },
    { id: 's2', rollNumber: '102', name: 'Sadia', email: 's2@edu', gender: 'Female', classId: 'c1', status: 'active' },
    { id: 's3', rollNumber: '103', name: 'Mahmud', email: 's3@edu', gender: 'Male', classId: 'c1', status: 'active' },
    { id: 's4', rollNumber: '104', name: 'Farhana', email: 's4@edu', gender: 'Female', classId: 'c1', status: 'active' },
  ];

  // s1 = 90% (A+), s2 = 75% (A), s3 = 60% (B), s4 = 0 untouched/pending
  const drafts: Record<string, ContinuousStudentDraft> = {
    s1: { attendanceScore: '90', attendanceMax: '100', assignmentsScore: '90', assignmentsMax: '100', midExamScore: '27', midExamMax: '30', projectScore: '90', projectMax: '100' },
    s2: { attendanceScore: '75', attendanceMax: '100', assignmentsScore: '75', assignmentsMax: '100', midExamScore: '22.5', midExamMax: '30', projectScore: '75', projectMax: '100' },
    s3: { attendanceScore: '60', attendanceMax: '100', assignmentsScore: '60', assignmentsMax: '100', midExamScore: '18', midExamMax: '30', projectScore: '60', projectMax: '100' },
    s4: { attendanceScore: '0', attendanceMax: '100', assignmentsScore: '0', assignmentsMax: '100', midExamScore: '0', midExamMax: '30', projectScore: '0', projectMax: '100' },
  };

  const calculations: Record<string, ReturnType<typeof calculateContinuousAssessmentScore>> = {};
  students.forEach(s => {
    calculations[s.id] = calculateContinuousAssessmentScore({
      config,
      scores: {
        attendance: { obtained: Number(drafts[s.id].attendanceScore), max: 100 },
        assignments: { obtained: Number(drafts[s.id].assignmentsScore), max: 100 },
        midExam: { obtained: Number(drafts[s.id].midExamScore), max: 30 },
        project: { obtained: Number(drafts[s.id].projectScore), max: 100 },
      },
    });
  });

  const ledgerStats = calculateContinuousLedgerSummaryStats({
    scopeLabel: '25911 · T.C',
    students,
    config,
    drafts,
    calculations,
    savedStudentIds: new Set(['s1']),
  });

  assert.equal(ledgerStats.totalStudents, 4);
  assert.equal(ledgerStats.submittedCount, 3);
  assert.equal(ledgerStats.pendingCount, 1);
  assert.equal(ledgerStats.submissionRate, 75);
  assert.equal(ledgerStats.averagePercentage, 75); // (90 + 75 + 60) / 3 = 75
  assert.equal(ledgerStats.averageMarks, 45); // 75% of 60 = 45
  assert.equal(ledgerStats.highestMarks, 54);
  assert.equal(ledgerStats.lowestMarks, 36);
  assert.deepEqual(
    ledgerStats.gradeDistribution.map(g => ({ grade: g.grade, count: g.count })),
    [
      { grade: 'A+', count: 1 },
      { grade: 'A', count: 1 },
      { grade: 'A-', count: 0 },
      { grade: 'B+', count: 0 },
      { grade: 'B', count: 1 },
      { grade: 'B-', count: 0 },
      { grade: 'C+', count: 0 },
      { grade: 'C', count: 0 },
      { grade: 'D', count: 0 },
      { grade: 'F', count: 0 },
    ]
  );

  const cw: CourseworkAssignment = {
    id: 'cw-1',
    title: 'Problem Set 1',
    subjectId: 'bteb-25911',
    classId: 'c1',
    part: 'theory',
    teacherId: 't1',
    assignedDate: '2026-11-01',
    dueDate: '2026-11-10',
    maxMarks: 20,
    createdAt: '',
  };
  const evals: StudentAssignmentEvaluation[] = [
    { id: 'e1', courseworkId: 'cw-1', studentId: 's1', subjectId: 'bteb-25911', classId: 'c1', part: 'theory', status: 'graded', marksObtained: 18 }, // 90% -> A+
    { id: 'e2', courseworkId: 'cw-1', studentId: 's2', subjectId: 'bteb-25911', classId: 'c1', part: 'theory', status: 'submitted' }, // submitted, ungraded
    { id: 'e3', courseworkId: 'cw-1', studentId: 's3', subjectId: 'bteb-25911', classId: 'c1', part: 'theory', status: 'missing', marksObtained: 0 }, // 0% -> F
  ];
  const cwStats = calculateCourseworkAssignmentSummaryStats({
    coursework: cw,
    students,
    evaluations: evals,
  });
  assert.equal(cwStats.submittedCount, 2); // s1 graded + s2 submitted
  assert.equal(cwStats.evaluatedCount, 2); // s1 graded (18) + s3 missing (0)
  assert.equal(cwStats.averageMarks, 9);
  assert.equal(cwStats.averagePercentage, 45);
  assert.equal(cwStats.gradeDistribution.find(g => g.grade === 'A+')?.count, 1);
  assert.equal(cwStats.gradeDistribution.find(g => g.grade === 'F')?.count, 1);
});

test('computeSyncedComponentScores imports saved Mid Exam marks per subject part and semester without cross-bleeding', () => {
  const students: Student[] = [
    { id: 's1', rollNumber: '101', name: 'Nafis', email: 's1@edu', gender: 'Male', classId: 'c1', status: 'active' },
    { id: 's2', rollNumber: '102', name: 'Sadia', email: 's2@edu', gender: 'Female', classId: 'c1', status: 'active' },
  ];
  const midExamMarks: StudentMidExamMark[] = [
    {
      id: 'mid-mark-1st__bteb-25911__theory__s1',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'c1',
      part: 'theory',
      studentId: 's1',
      status: 'present',
      marksObtained: 26,
      fullMarks: 30,
      updatedAt: '2026-11-20',
    },
    {
      id: 'mid-mark-1st__bteb-25911__theory__s2',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'c1',
      part: 'theory',
      studentId: 's2',
      status: 'absent',
      marksObtained: 0,
      fullMarks: 30,
      updatedAt: '2026-11-20',
    },
    {
      // Practical mid exam mark should not bleed into T.C sync
      id: 'mid-mark-1st__bteb-25911__practical__s1',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'c1',
      part: 'practical',
      studentId: 's1',
      status: 'present',
      marksObtained: 19,
      fullMarks: 25,
      updatedAt: '2026-11-20',
    },
  ];

  const syncedTC = computeSyncedComponentScores({
    students,
    subjectId: 'bteb-25911',
    assessmentType: 'TC',
    semester: '1st',
    sessions: [],
    records: [],
    courseworkAssignments: [],
    studentEvaluations: [],
    midExamMarks,
  });

  assert.equal(syncedTC.s1.midExamScore, 26);
  assert.equal(syncedTC.s1.midExamMax, 30);
  assert.equal(syncedTC.s2.midExamScore, 0);
  assert.equal(syncedTC.s2.midExamMax, 30);

  const syncedPC = computeSyncedComponentScores({
    students,
    subjectId: 'bteb-25911',
    assessmentType: 'PC',
    semester: '1st',
    sessions: [],
    records: [],
    courseworkAssignments: [],
    studentEvaluations: [],
    midExamMarks,
  });

  assert.equal(syncedPC.s1.midExamScore, 19);
  assert.equal(syncedPC.s1.midExamMax, 25);
  assert.equal(syncedPC.s2.midExamScore, null);
  assert.equal(syncedPC.s2.midExamMax, null);
});

test('computeSyncedComponentScores sums all Class Test marks and integrates cleanly into Continuous Assessment calculation', () => {
  const math1 = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '25911')!;
  const students: Student[] = [
    { id: 's1', rollNumber: '101', name: 'Nafis', email: 's1@edu', gender: 'Male', classId: 'c1', status: 'active' },
    { id: 's2', rollNumber: '102', name: 'Sadia', email: 's2@edu', gender: 'Female', classId: 'c1', status: 'active' },
  ];

  const classTests = [
    {
      id: 'ct-1',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'c1',
      part: 'theory' as const,
      title: 'Class Test 1',
      testDate: '2026-11-01',
      fullMarks: 20,
      passMarks: 8,
      createdAt: '2026-11-01T10:00:00Z',
      updatedAt: '2026-11-01T10:00:00Z',
    },
    {
      id: 'ct-2',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'c1',
      part: 'theory' as const,
      title: 'Class Test 2',
      testDate: '2026-11-10',
      fullMarks: 20,
      passMarks: 8,
      createdAt: '2026-11-10T10:00:00Z',
      updatedAt: '2026-11-10T10:00:00Z',
    },
  ];

  const classTestMarks = [
    { id: 'm1', classTestId: 'ct-1', semester: '1st', subjectId: 'bteb-25911', subjectCode: '25911', classId: 'c1', part: 'theory' as const, studentId: 's1', status: 'present' as const, marksObtained: 18, fullMarks: 20, updatedAt: '' },
    { id: 'm2', classTestId: 'ct-2', semester: '1st', subjectId: 'bteb-25911', subjectCode: '25911', classId: 'c1', part: 'theory' as const, studentId: 's1', status: 'present' as const, marksObtained: 14, fullMarks: 20, updatedAt: '' },
    { id: 'm3', classTestId: 'ct-1', semester: '1st', subjectId: 'bteb-25911', subjectCode: '25911', classId: 'c1', part: 'theory' as const, studentId: 's2', status: 'absent' as const, marksObtained: 0, fullMarks: 20, updatedAt: '' },
    { id: 'm4', classTestId: 'ct-2', semester: '1st', subjectId: 'bteb-25911', subjectCode: '25911', classId: 'c1', part: 'theory' as const, studentId: 's2', status: 'present' as const, marksObtained: 12, fullMarks: 20, updatedAt: '' },
  ];

  const synced = computeSyncedComponentScores({
    students,
    subjectId: 'bteb-25911',
    assessmentType: 'TC',
    semester: '1st',
    sessions: [],
    records: [],
    courseworkAssignments: [],
    studentEvaluations: [],
    classTests,
    classTestMarks,
  });

  // s1 = 18 + 14 = 32 / 40; s2 = 0 + 12 = 12 / 40
  assert.equal(synced.s1.classTestScore, 32);
  assert.equal(synced.s1.classTestMax, 40);
  assert.equal(synced.s1.classTestCount, 2);
  assert.equal(synced.s2.classTestScore, 12);
  assert.equal(synced.s2.classTestMax, 40);

  const configWithCt = getDefaultContinuousAssessmentConfig({
    subject: math1,
    semester: '1st',
    assessmentType: 'TC',
    classTestDefault: { enabled: true, maxMarks: 40 },
  });
  assert.equal(validateContinuousAssessmentConfig(configWithCt).valid, true);
  assert.equal(configWithCt.components.classTest?.enabled, true);
  assert.equal(configWithCt.components.classTest?.weight, 15);
  assert.equal(configWithCt.components.classTest?.maxMarks, 40);

  // Check backwards-compatible old mark vs disabled CT config
  const oldSnapshotWithoutCt: StudentContinuousAssessmentMark = {
    id: 'old-m1',
    semester: '1st',
    subjectId: math1.id,
    subjectCode: math1.code,
    classId: 'c1',
    studentId: 's1',
    assessmentType: 'TC',
    attendanceScore: 90,
    attendanceMax: 100,
    assignmentsScore: 80,
    assignmentsMax: 100,
    midExamScore: 24,
    midExamMax: 30,
    projectScore: 85,
    projectMax: 100,
    totalPercentage: 85,
    finalMarks: 51,
    maxContinuousMarks: 60,
    configSnapshot: {
      maxContinuousMarks: 60,
      components: {
        attendance: { enabled: true, weight: 10, maxMarks: 100 },
        assignments: { enabled: true, weight: 20, maxMarks: 100 },
        midExam: { enabled: true, weight: 30, maxMarks: 30 },
        project: { enabled: true, weight: 40, maxMarks: 100 },
      },
    },
    updatedAt: '',
  };
  const defaultDisabledCtConfig = getDefaultContinuousAssessmentConfig({
    subject: math1,
    semester: '1st',
    assessmentType: 'TC',
  });
  assert.equal(isMarkSnapshotOutdated(oldSnapshotWithoutCt, defaultDisabledCtConfig), false);

  const calc = calculateContinuousAssessmentScore({
    config: configWithCt,
    scores: {
      attendance: { obtained: 100, max: 100 }, // 10%
      assignments: { obtained: 80, max: 100 }, // 12% (80% * 15%)
      classTest: { obtained: synced.s1.classTestScore!, max: synced.s1.classTestMax! }, // 32/40 = 80% -> 12%
      midExam: { obtained: 24, max: 30 }, // 80% -> 24%
      project: { obtained: 80, max: 100 }, // 80% -> 24%
    },
  });
  assert.equal(calc.breakdown.classTest.normalizedPct, 80);
  assert.equal(calc.breakdown.classTest.contributionPct, 12);
  assert.equal(calc.totalPercentage, 82);
  assert.equal(calc.finalMarks, 49.2); // 82% of 60 = 49.2
});




