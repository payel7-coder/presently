import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOverallAttendanceList,
  exportOverallAttendanceListToCSV,
} from './overallAttendanceListLogic';
import {
  AttendanceRecord,
  AttendanceSession,
  ClassGroup,
  Student,
  Subject,
} from '../types/attendance';

const mockClasses: ClassGroup[] = [
  {
    id: 'cls-1',
    name: 'CST 1st Semester',
    section: 'Shift-1 (Day)',
    department: 'Computer Science & Technology',
    semester: '1st',
    academicYear: '2026-2027',
    roomNumber: 'Room 101',
    technology: 'CST (85)',
  },
  {
    id: 'cls-2',
    name: 'CST 3rd Semester',
    section: 'Shift-1 (Day)',
    department: 'Computer Science & Technology',
    semester: '3rd',
    academicYear: '2026-2027',
    roomNumber: 'Room 201',
    technology: 'CST (85)',
  },
];

const mockSubjects: Subject[] = [
  {
    id: 'sub-21011',
    code: '21011',
    name: 'Engineering Drawing',
    description: 'Drawing',
    color: 'emerald',
    classId: 'cls-1',
    credits: 2,
    semester: '1st',
    curriculum: 'BTEB Probidhan 2022',
    technology: 'CST (85)',
  },
  {
    id: 'sub-28531',
    code: '28531',
    name: 'Application Development',
    description: 'App Dev',
    color: 'indigo',
    classId: 'cls-2',
    credits: 3,
    semester: '3rd',
    curriculum: 'BTEB Probidhan 2022',
    technology: 'CST (85)',
  },
];

const mockStudents: Student[] = [
  {
    id: 'stu-10',
    rollNumber: '740110',
    registrationNumber: '1502410010',
    name: 'Zahirul Islam',
    email: 'zahir@student.bteb.edu.bd',
    gender: 'Male',
    classId: 'cls-1',
    status: 'active',
  },
  {
    id: 'stu-02',
    rollNumber: '740102',
    registrationNumber: '1502410002',
    name: 'Ayesha Siddika',
    email: 'ayesha@student.bteb.edu.bd',
    gender: 'Female',
    classId: 'cls-1',
    status: 'active',
  },
  {
    id: 'stu-inactive',
    rollNumber: '740199',
    name: 'Inactive Student',
    email: '',
    gender: 'Male',
    classId: 'cls-1',
    status: 'inactive',
  },
  {
    id: 'stu-c2',
    rollNumber: '621001',
    name: 'Tanha Akter',
    email: '',
    gender: 'Female',
    classId: 'cls-2',
    status: 'active',
  },
];

const mockSessions: AttendanceSession[] = [
  {
    id: 's1',
    subjectId: 'sub-21011',
    classId: 'cls-1',
    teacherId: 'tch-1',
    part: 'theory',
    date: '2026-11-10',
    totalStudents: 2,
    presentCount: 1,
    absentCount: 1,
    lateCount: 0,
    excusedCount: 0,
    createdAt: '',
    isSubmitted: true,
  },
  {
    id: 's2',
    subjectId: 'sub-21011',
    classId: 'cls-1',
    teacherId: 'tch-1',
    part: 'practical',
    date: '2026-11-12',
    totalStudents: 2,
    presentCount: 1,
    absentCount: 0,
    lateCount: 1,
    excusedCount: 0,
    createdAt: '',
    isSubmitted: true,
  },
  {
    id: 's3',
    subjectId: 'sub-28531',
    classId: 'cls-2',
    teacherId: 'tch-1',
    part: 'theory',
    date: '2026-11-12',
    totalStudents: 1,
    presentCount: 1,
    absentCount: 0,
    lateCount: 0,
    excusedCount: 0,
    createdAt: '',
    isSubmitted: true,
  },
];

const mockRecords: AttendanceRecord[] = [
  // stu-10: s1 absent, s2 late (0.75) => 0.75 / 2 = 37.5% (below 75%)
  { id: 'r1', sessionId: 's1', studentId: 'stu-10', status: 'absent', markedAt: '' },
  { id: 'r2', sessionId: 's2', studentId: 'stu-10', status: 'late', markedAt: '' },
  // stu-02: s1 present, s2 present => 100% (eligible)
  { id: 'r3', sessionId: 's1', studentId: 'stu-02', status: 'present', markedAt: '' },
  { id: 'r4', sessionId: 's2', studentId: 'stu-02', status: 'present', markedAt: '' },
  // stu-c2 in cls-2: s3 present => 100%
  { id: 'r5', sessionId: 's3', studentId: 'stu-c2', status: 'present', markedAt: '' },
];

test('buildOverallAttendanceList computes overall percentages, excludes inactive students, and sorts accurately', () => {
  const res = buildOverallAttendanceList({
    subjects: mockSubjects,
    classes: mockClasses,
    students: mockStudents,
    sessions: mockSessions,
    records: mockRecords,
    filters: { classId: 'cls-1', sortBy: 'roll' },
  });

  // Inactive student excluded
  assert.equal(res.totalStudents, 2);
  assert.equal(res.evaluatedStudentsCount, 2);
  assert.equal(res.eligibleCount, 1);
  assert.equal(res.belowThresholdCount, 1);
  assert.equal(res.averageOverallPercentage, 68.8); // (100 + 37.5) / 2 = 68.75 -> 68.8

  // Roll sorted: 740102 before 740110
  assert.deepEqual(
    res.rows.map(r => [r.rollNumber, r.attendancePercentage, r.standing]),
    [
      ['740102', 100, 'eligible'],
      ['740110', 37.5, 'below_threshold'],
    ]
  );

  // Standing filter below_threshold
  const atRisk = buildOverallAttendanceList({
    subjects: mockSubjects,
    classes: mockClasses,
    students: mockStudents,
    sessions: mockSessions,
    records: mockRecords,
    filters: { standing: 'below_threshold' },
  });
  assert.equal(atRisk.rows.length, 1);
  assert.equal(atRisk.rows[0].studentId, 'stu-10');
  assert.ok(atRisk.rows[0].requiredForThreshold > 0);
});

test('buildOverallAttendanceList filters by subject, part, and date range cleanly', () => {
  const pracOnly = buildOverallAttendanceList({
    subjects: mockSubjects,
    classes: mockClasses,
    students: mockStudents,
    sessions: mockSessions,
    records: mockRecords,
    filters: { subjectId: 'sub-21011', part: 'practical', sortBy: 'percentage_asc' },
  });

  // In sub-21011 practical: stu-10 had 1 late (75%), stu-02 had 1 present (100%)
  assert.equal(pracOnly.rows.length, 2);
  assert.deepEqual(
    pracOnly.rows.map(r => [r.rollNumber, r.attendancePercentage, r.standing]),
    [
      ['740110', 75, 'eligible'],
      ['740102', 100, 'eligible'],
    ]
  );

  const emptyDate = buildOverallAttendanceList({
    subjects: mockSubjects,
    classes: mockClasses,
    students: mockStudents,
    sessions: mockSessions,
    records: mockRecords,
    filters: { classId: 'cls-1', startDate: '2026-12-01', endDate: '2026-12-05' },
  });
  assert.equal(emptyDate.evaluatedStudentsCount, 0);
  assert.equal(emptyDate.noSessionsCount, 2);
  assert.equal(emptyDate.rows[0].attendancePercentage, null);
  assert.equal(emptyDate.rows[0].standing, 'no_sessions');
});

test('exportOverallAttendanceListToCSV produces valid CSV rows with headers and percentages', () => {
  const res = buildOverallAttendanceList({
    subjects: mockSubjects,
    classes: mockClasses,
    students: mockStudents,
    sessions: mockSessions,
    records: mockRecords,
    filters: { classId: 'cls-1', sortBy: 'percentage_asc' },
  });

  const csv = exportOverallAttendanceListToCSV(res, {
    subjectLabel: 'All Assigned Subjects',
    partLabel: 'Theory & Practical',
    classLabel: 'CST 1st Semester',
  });

  assert.ok(csv.includes('Roll Number,Registration Number,Student Name'));
  assert.ok(csv.includes('740110,1502410010,Zahirul Islam,CST 1st Semester,2,0,1,1,0,37.5%,Below 75%'));
  assert.ok(csv.includes('740102,1502410002,Ayesha Siddika,CST 1st Semester,2,2,0,0,0,100%,Eligible (>=75%)'));
});
