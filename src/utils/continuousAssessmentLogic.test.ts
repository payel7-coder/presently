import test from 'node:test';
import assert from 'node:assert/strict';
import { BTEB_CURRICULUM_2022_SUBJECTS } from '../data/btebCurriculum';
import {
  buildContinuousConfigId,
  calculateContinuousAssessmentScore,
  computeSyncedComponentScores,
  getBtebContinuousMarkDistribution,
  getDefaultContinuousAssessmentConfig,
  isMarkSnapshotOutdated,
  normalizeComponentPercentage,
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
