import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyQuickFillToClassTestDrafts,
  buildClassTestId,
  buildClassTestMarkId,
  calculateClassTestPassMarks,
  calculateClassTestSummaryStats,
  ClassTestDraftEntry,
  exportClassTestMarksToCSV,
  sanitizeClassTestMarksForBatch,
  summarizeStudentClassTestMarks,
  validateClassTestInput,
  validateClassTestStudentScore,
} from './classTestLogic';
import { ClassGroup, ClassTest, Student, StudentClassTestMark, Subject } from '../types/attendance';

const sampleStudents: Student[] = [
  { id: 's1', rollNumber: '101', name: 'Nafis', email: 's1@edu', gender: 'Male', classId: 'c1', status: 'active' },
  { id: 's2', rollNumber: '102', name: 'Sadia', email: 's2@edu', gender: 'Female', classId: 'c1', status: 'active' },
  { id: 's3', rollNumber: '103', name: 'Mahmud', email: 's3@edu', gender: 'Male', classId: 'c1', status: 'active' },
  { id: 's4', rollNumber: '104', name: 'Farhana', email: 's4@edu', gender: 'Female', classId: 'c1', status: 'active' },
];

test('validateClassTestInput and pass marks defaults validate properly', () => {
  assert.equal(calculateClassTestPassMarks(20), 8);
  assert.equal(calculateClassTestPassMarks(15), 6);

  assert.equal(
    validateClassTestInput({
      title: 'Class Test 1',
      testDate: '2026-11-15',
      fullMarks: 20,
      passMarks: 8,
    }).valid,
    true
  );

  assert.equal(
    validateClassTestInput({
      title: '  ',
      testDate: '2026-11-15',
      fullMarks: 20,
      passMarks: 8,
    }).valid,
    false
  );

  assert.equal(
    validateClassTestInput({
      title: 'CT-1',
      testDate: '2026-11-15',
      fullMarks: 20,
      passMarks: 25,
    }).valid,
    false
  );

  assert.equal(
    validateClassTestStudentScore({ status: 'absent', marksObtained: 5, fullMarks: 20 }).valid,
    false
  );
  assert.equal(
    validateClassTestStudentScore({ status: 'present', marksObtained: 22, fullMarks: 20 }).valid,
    false
  );
  assert.equal(
    validateClassTestStudentScore({ status: 'present', marksObtained: 17.5, fullMarks: 20 }).valid,
    true
  );
});

test('applyQuickFillToClassTestDrafts applies marks to present students while keeping absent students at 0', () => {
  const initialDrafts: Record<string, ClassTestDraftEntry> = {
    s1: { status: 'present', marksInput: '', remarks: '' },
    s2: { status: 'absent', marksInput: '0', remarks: 'Sick' },
    s3: { status: 'excused', marksInput: '', remarks: '' },
    s4: { status: 'present', marksInput: '15', remarks: '' },
  };

  const filled = applyQuickFillToClassTestDrafts({
    targetStudentIds: ['s1', 's2', 's3', 's4'],
    allStudentIds: ['s1', 's2', 's3', 's4'],
    currentDrafts: initialDrafts,
    fullMarks: 20,
    mode: 'fill_present',
    targetMarks: 18,
  });

  assert.equal(filled.valid, true);
  assert.equal(filled.updatedCount, 3);
  assert.equal(filled.absentCount, 1);
  assert.equal(filled.drafts.s1.marksInput, '18');
  assert.equal(filled.drafts.s2.marksInput, '0');
  assert.equal(filled.drafts.s3.marksInput, '18');
  assert.equal(filled.drafts.s4.marksInput, '18');

  const markAbsentRes = applyQuickFillToClassTestDrafts({
    targetStudentIds: ['s1', 's2'],
    allStudentIds: ['s1', 's2', 's3', 's4'],
    currentDrafts: initialDrafts,
    fullMarks: 20,
    mode: 'mark_unentered_absent',
  });
  assert.equal(markAbsentRes.valid, true);
  assert.equal(markAbsentRes.drafts.s1.status, 'absent');
  assert.equal(markAbsentRes.drafts.s1.marksInput, '0');
  assert.equal(markAbsentRes.drafts.s3.status, 'excused');
});

test('summarizeStudentClassTestMarks sums all conducted CTs per subject, part, and semester and skips empty future tests', () => {
  const classTests: ClassTest[] = [
    {
      id: buildClassTestId('1st', 'bteb-25911', 'theory', 'ct1'),
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'c1',
      part: 'theory',
      title: 'Class Test 1',
      testDate: '2026-11-01',
      fullMarks: 20,
      passMarks: 8,
      createdAt: '2026-11-01T10:00:00Z',
      updatedAt: '2026-11-01T10:00:00Z',
    },
    {
      id: buildClassTestId('1st', 'bteb-25911', 'theory', 'ct2'),
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'c1',
      part: 'theory',
      title: 'Class Test 2',
      testDate: '2026-11-12',
      fullMarks: 15,
      passMarks: 6,
      createdAt: '2026-11-12T10:00:00Z',
      updatedAt: '2026-11-12T10:00:00Z',
    },
    {
      // Created CT-3 with zero marks yet -> excluded from denominator until graded
      id: buildClassTestId('1st', 'bteb-25911', 'theory', 'ct3'),
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'c1',
      part: 'theory',
      title: 'Class Test 3 (Upcoming)',
      testDate: '2026-11-28',
      fullMarks: 20,
      passMarks: 8,
      createdAt: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-20T10:00:00Z',
    },
    {
      // Practical CT must NOT mix with Theory CT sum
      id: buildClassTestId('1st', 'bteb-25911', 'practical', 'ct-p1'),
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'c1',
      part: 'practical',
      title: 'Lab Quiz 1',
      testDate: '2026-11-05',
      fullMarks: 10,
      passMarks: 4,
      createdAt: '2026-11-05T10:00:00Z',
      updatedAt: '2026-11-05T10:00:00Z',
    },
  ];

  const ct1Id = classTests[0].id;
  const ct2Id = classTests[1].id;
  const ctP1Id = classTests[3].id;

  const marks: StudentClassTestMark[] = [
    { id: buildClassTestMarkId(ct1Id, 's1'), classTestId: ct1Id, semester: '1st', subjectId: 'bteb-25911', subjectCode: '25911', classId: 'c1', part: 'theory', studentId: 's1', status: 'present', marksObtained: 18, fullMarks: 20, updatedAt: '' },
    { id: buildClassTestMarkId(ct2Id, 's1'), classTestId: ct2Id, semester: '1st', subjectId: 'bteb-25911', subjectCode: '25911', classId: 'c1', part: 'theory', studentId: 's1', status: 'present', marksObtained: 14, fullMarks: 15, updatedAt: '' },

    { id: buildClassTestMarkId(ct1Id, 's2'), classTestId: ct1Id, semester: '1st', subjectId: 'bteb-25911', subjectCode: '25911', classId: 'c1', part: 'theory', studentId: 's2', status: 'absent', marksObtained: 0, fullMarks: 20, updatedAt: '' },
    { id: buildClassTestMarkId(ct2Id, 's2'), classTestId: ct2Id, semester: '1st', subjectId: 'bteb-25911', subjectCode: '25911', classId: 'c1', part: 'theory', studentId: 's2', status: 'present', marksObtained: 12, fullMarks: 15, updatedAt: '' },

    { id: buildClassTestMarkId(ctP1Id, 's1'), classTestId: ctP1Id, semester: '1st', subjectId: 'bteb-25911', subjectCode: '25911', classId: 'c1', part: 'practical', studentId: 's1', status: 'present', marksObtained: 9, fullMarks: 10, updatedAt: '' },
  ];

  const theoryAgg = summarizeStudentClassTestMarks({
    classTests,
    classTestMarks: marks,
    students: sampleStudents,
    subjectId: 'bteb-25911',
    part: 'theory',
    semester: '1st',
  });

  assert.equal(theoryAgg.definedTestsCount, 3);
  assert.equal(theoryAgg.activeTestsCount, 2);
  assert.equal(theoryAgg.totalDefinedFullMarks, 55);
  assert.equal(theoryAgg.totalActiveFullMarks, 35); // CT-1 (20) + CT-2 (15)

  assert.equal(theoryAgg.byStudentId.s1.totalObtained, 32); // 18 + 14
  assert.equal(theoryAgg.byStudentId.s1.totalFullMarks, 35);
  assert.equal(theoryAgg.byStudentId.s1.percentage, 91.43);

  assert.equal(theoryAgg.byStudentId.s2.totalObtained, 12); // 0 (absent) + 12
  assert.equal(theoryAgg.byStudentId.s2.totalFullMarks, 35);

  const practicalAgg = summarizeStudentClassTestMarks({
    classTests,
    classTestMarks: marks,
    students: sampleStudents,
    subjectId: 'bteb-25911',
    part: 'practical',
    semester: '1st',
  });
  assert.equal(practicalAgg.activeTestsCount, 1);
  assert.equal(practicalAgg.byStudentId.s1.totalObtained, 9);
  assert.equal(practicalAgg.byStudentId.s1.totalFullMarks, 10);
});

test('calculateClassTestSummaryStats, sanitizeClassTestMarksForBatch, and exportClassTestMarksToCSV work cleanly', () => {
  const drafts: Record<string, ClassTestDraftEntry> = {
    s1: { status: 'present', marksInput: '18', remarks: '' }, // 90% -> A+
    s2: { status: 'present', marksInput: '14', remarks: '' }, // 70% -> A-
    s3: { status: 'absent', marksInput: '0', remarks: 'Sick' }, // 0% -> F
    s4: { status: 'present', marksInput: '', remarks: '' }, // pending
  };

  const stats = calculateClassTestSummaryStats({
    students: sampleStudents,
    drafts,
    fullMarks: 20,
    passMarks: 8,
  });

  assert.equal(stats.enteredCount, 3);
  assert.equal(stats.pendingCount, 1);
  assert.equal(stats.passedCount, 2);
  assert.equal(stats.failedCount, 1);
  assert.equal(stats.averageMarks, 10.67);
  assert.equal(stats.gradeDistribution.find(g => g.grade === 'A+')?.count, 1);
  assert.equal(stats.gradeDistribution.find(g => g.grade === 'A-')?.count, 1);
  assert.equal(stats.gradeDistribution.find(g => g.grade === 'F')?.count, 1);

  const batch = sanitizeClassTestMarksForBatch({
    students: sampleStudents,
    drafts,
    fullMarks: 20,
  });
  assert.equal(batch.valid, true);
  assert.equal(batch.entries.length, 4);

  const subject: Subject = {
    id: 'bteb-25911',
    code: '25911',
    name: 'Mathematics-I',
    description: '',
    color: '',
    classId: 'c1',
    credits: 4,
    semester: '1st',
    curriculum: 'BTEB Probidhan 2022',
    technology: 'CST',
  };
  const classGroup: ClassGroup = {
    id: 'c1',
    name: 'CST 1st Semester',
    section: 'Shift-1',
    department: 'CST',
    semester: '1st',
    academicYear: '2026-2027',
    roomNumber: '101',
    technology: 'CST',
  };
  const ct: ClassTest = {
    id: 'ct-1',
    semester: '1st',
    subjectId: 'bteb-25911',
    subjectCode: '25911',
    classId: 'c1',
    part: 'theory',
    title: 'Class Test 1',
    testDate: '2026-11-10',
    fullMarks: 20,
    passMarks: 8,
    createdAt: '',
    updatedAt: '',
  };

  const csv = exportClassTestMarksToCSV({
    subject,
    classGroup,
    classTest: ct,
    students: sampleStudents,
    drafts,
  });
  assert.ok(csv.includes('Class Test 1'));
  assert.ok(csv.includes('Nafis'));
  assert.ok(csv.includes('ABSENT'));
});
