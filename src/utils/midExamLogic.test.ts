import test from 'node:test';
import assert from 'node:assert/strict';
import { BTEB_CURRICULUM_2022_SUBJECTS } from '../data/btebCurriculum';
import {
  applyQuickMidExamMarks,
  buildMidExamConfigId,
  buildMidExamMarkId,
  calculateDefaultPassMarks,
  calculateMidExamSummaryStats,
  canUserAccessMidExamPart,
  DEFAULT_MID_EXAM_FULL_MARKS,
  exportMidExamMarksToCSV,
  filterVisibleSubjectsForMidExam,
  getDefaultMidExamConfig,
  getSupportedMidExamPartsForSubject,
  MidExamDraftEntry,
  sanitizeMidExamMarksForBatch,
  validateMidExamConfigInput,
  validateMidExamStudentScore,
} from './midExamLogic';
import { Student, SubjectAssignment, User } from '../types/attendance';

test('getDefaultMidExamConfig initializes 30 full marks and 12 pass marks per subject and part', () => {
  const math1 = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '25911')!;
  const cfg = getDefaultMidExamConfig({
    subject: math1,
    semester: '1st',
    classId: 'class-cst-1',
    part: 'theory',
    todayDate: '2026-12-01',
  });

  assert.equal(cfg.id, buildMidExamConfigId('1st', math1.id, 'theory'));
  assert.equal(cfg.fullMarks, DEFAULT_MID_EXAM_FULL_MARKS);
  assert.equal(cfg.fullMarks, 30);
  assert.equal(cfg.passMarks, 12);
  assert.equal(cfg.examDate, '2026-12-01');
  assert.equal(calculateDefaultPassMarks(50), 20);
  assert.notEqual(
    buildMidExamConfigId('1st', math1.id, 'theory'),
    buildMidExamConfigId('1st', math1.id, 'practical')
  );
  assert.notEqual(
    buildMidExamMarkId('1st', math1.id, 'theory', 's1'),
    buildMidExamMarkId('1st', math1.id, 'theory', 's2')
  );
});

test('validateMidExamConfigInput and validateMidExamStudentScore enforce bounds and absent rules', () => {
  assert.equal(
    validateMidExamConfigInput({
      examTitle: 'Midterm Exam',
      examDate: '2026-12-01',
      fullMarks: 30,
      passMarks: 12,
    }).valid,
    true
  );
  assert.equal(
    validateMidExamConfigInput({
      examTitle: '',
      examDate: '2026-12-01',
      fullMarks: 30,
      passMarks: 12,
    }).valid,
    false
  );
  assert.equal(
    validateMidExamConfigInput({
      examTitle: 'Midterm',
      examDate: '2026-12-01',
      fullMarks: 30,
      passMarks: 35,
    }).valid,
    false
  );

  assert.equal(
    validateMidExamStudentScore({ status: 'present', marksObtained: 27, fullMarks: 30 }).valid,
    true
  );
  assert.equal(
    validateMidExamStudentScore({ status: 'present', marksObtained: 31, fullMarks: 30 }).valid,
    false
  );
  assert.equal(
    validateMidExamStudentScore({ status: 'present', marksObtained: -1, fullMarks: 30 }).valid,
    false
  );
  assert.equal(
    validateMidExamStudentScore({ status: 'absent', marksObtained: 10, fullMarks: 30 }).valid,
    false
  );
  assert.equal(
    validateMidExamStudentScore({ status: 'absent', marksObtained: 0, fullMarks: 30 }).valid,
    true
  );
});

test('applyQuickMidExamMarks updates present students and marks unentered as absent (0)', () => {
  const initialDrafts: Record<string, MidExamDraftEntry> = {
    s1: { status: 'present', marksInput: '', remarks: '' },
    s2: { status: 'absent', marksInput: '', remarks: 'Sick' },
    s3: { status: 'excused', marksInput: '18', remarks: '' },
  };

  const filled = applyQuickMidExamMarks({
    targetStudentIds: ['s1', 's2', 's3'],
    allStudentIds: ['s1', 's2', 's3'],
    currentDrafts: initialDrafts,
    fullMarks: 30,
    mode: 'fill_present',
    targetMarks: 24,
  });
  assert.equal(filled.valid, true);
  assert.equal(filled.updatedCount, 2); // s1 and s3
  assert.equal(filled.absentCount, 1); // s2 kept at 0
  assert.equal(filled.drafts.s1.marksInput, '24');
  assert.equal(filled.drafts.s2.marksInput, '0');
  assert.equal(filled.drafts.s2.status, 'absent');
  assert.equal(filled.drafts.s3.marksInput, '24');

  const markAbsentRes = applyQuickMidExamMarks({
    targetStudentIds: ['s1', 's2', 's3'],
    allStudentIds: ['s1', 's2', 's3'],
    currentDrafts: {
      s1: { status: 'present', marksInput: '25', remarks: '' },
      s2: { status: 'present', marksInput: '', remarks: '' },
      s3: { status: 'present', marksInput: '', remarks: '' },
    },
    fullMarks: 30,
    mode: 'mark_unentered_absent',
  });
  assert.equal(markAbsentRes.valid, true);
  assert.equal(markAbsentRes.drafts.s1.status, 'present');
  assert.equal(markAbsentRes.drafts.s1.marksInput, '25');
  assert.equal(markAbsentRes.drafts.s2.status, 'absent');
  assert.equal(markAbsentRes.drafts.s2.marksInput, '0');
  assert.equal(markAbsentRes.drafts.s3.status, 'absent');
});

test('calculateMidExamSummaryStats computes attendance, pass rate, average, and grade distribution', () => {
  const students: Student[] = [
    { id: 's1', rollNumber: '101', name: 'Nafis', email: 's1@edu', gender: 'Male', classId: 'c1', status: 'active' },
    { id: 's2', rollNumber: '102', name: 'Sadia', email: 's2@edu', gender: 'Female', classId: 'c1', status: 'active' },
    { id: 's3', rollNumber: '103', name: 'Mahmud', email: 's3@edu', gender: 'Male', classId: 'c1', status: 'active' },
    { id: 's4', rollNumber: '104', name: 'Farhana', email: 's4@edu', gender: 'Female', classId: 'c1', status: 'active' },
  ];

  const drafts: Record<string, MidExamDraftEntry> = {
    s1: { status: 'present', marksInput: '27', remarks: '' }, // 90% -> A+, Pass
    s2: { status: 'present', marksInput: '21', remarks: '' }, // 70% -> A-, Pass
    s3: { status: 'absent', marksInput: '0', remarks: '' }, // 0% -> F, Fail
    s4: { status: 'present', marksInput: '', remarks: '' }, // Pending
  };

  const stats = calculateMidExamSummaryStats({
    students,
    drafts,
    fullMarks: 30,
    passMarks: 12,
  });

  assert.equal(stats.totalStudents, 4);
  assert.equal(stats.presentCount, 3);
  assert.equal(stats.absentCount, 1);
  assert.equal(stats.enteredCount, 3);
  assert.equal(stats.pendingCount, 1);
  assert.equal(stats.passedCount, 2);
  assert.equal(stats.failedCount, 1);
  assert.equal(stats.averageMarks, 16); // (27+21+0)/3
  assert.equal(stats.highestMarks, 27);
  assert.equal(stats.lowestMarks, 0);
  assert.equal(stats.passRate, 66.67);
  assert.deepEqual(
    stats.gradeDistribution.map(g => g.grade),
    ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'D', 'F']
  );
  assert.equal(stats.gradeDistribution.find(g => g.grade === 'A+')?.count, 1);
  assert.equal(stats.gradeDistribution.find(g => g.grade === 'A-')?.count, 1);
  assert.equal(stats.gradeDistribution.find(g => g.grade === 'F')?.count, 1);
});

test('role scoping and CSV/batch sanitization work accurately for Mid Exam', () => {
  const teacher: User = {
    id: 't1',
    name: 'Tanvir',
    email: 't@edu',
    role: 'teacher',
    avatar: '',
    department: 'CST',
    employeeId: 'T1',
  };
  const assignments: SubjectAssignment[] = [
    {
      id: 'a1',
      subjectId: 'bteb-25911',
      teacherId: 't1',
      classId: 'class-cst-1',
      part: 'theory',
      academicYear: '2026-2027',
      assignedAt: '2026-01-01',
    },
  ];
  assert.equal(
    canUserAccessMidExamPart({ user: teacher, subjectId: 'bteb-25911', part: 'theory', assignments }),
    true
  );
  assert.equal(
    canUserAccessMidExamPart({ user: teacher, subjectId: 'bteb-25911', part: 'practical', assignments }),
    false
  );
  const visible = filterVisibleSubjectsForMidExam({
    user: teacher,
    subjects: BTEB_CURRICULUM_2022_SUBJECTS,
    assignments,
  });
  assert.deepEqual(
    visible.map(s => s.code),
    ['25911']
  );

  const ed = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '21011')!;
  assert.deepEqual(getSupportedMidExamPartsForSubject(ed), ['practical']);

  const students: Student[] = [
    { id: 's1', rollNumber: '101', name: 'Nafis', email: 's1@edu', gender: 'Male', classId: 'class-cst-1', status: 'active' },
  ];
  const badBatch = sanitizeMidExamMarksForBatch({
    students,
    drafts: { s1: { status: 'present', marksInput: '35', remarks: '' } },
    fullMarks: 30,
  });
  assert.equal(badBatch.valid, false);

  const goodBatch = sanitizeMidExamMarksForBatch({
    students,
    drafts: { s1: { status: 'present', marksInput: '24', remarks: 'Good' } },
    fullMarks: 30,
  });
  assert.equal(goodBatch.valid, true);
  assert.equal(goodBatch.entries[0].marksObtained, 24);

  const math1 = BTEB_CURRICULUM_2022_SUBJECTS.find(s => s.code === '25911')!;
  const csv = exportMidExamMarksToCSV({
    subject: math1,
    classGroup: {
      id: 'class-cst-1',
      name: 'CST 1st',
      section: 'Shift-1',
      department: 'CST',
      semester: '1st',
      academicYear: '2026-2027',
      roomNumber: '101',
      technology: 'CST',
    },
    config: getDefaultMidExamConfig({
      subject: math1,
      semester: '1st',
      classId: 'class-cst-1',
      part: 'theory',
      todayDate: '2026-12-01',
    }),
    students,
    drafts: { s1: { status: 'present', marksInput: '24', remarks: 'Well done' } },
  });
  assert.ok(csv.includes('Nafis'));
  assert.ok(csv.includes('24,30'));
  assert.ok(csv.includes('PASS'));
});
