import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateOverallAttendanceListPDF,
  getOverallAttendancePdfFileName,
} from './pdfOverallAttendanceList';
import {
  AttendanceRecord,
  AttendanceSession,
  ClassGroup,
  Student,
  Subject,
  User,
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
];

const mockTeacher: User = {
  id: 'tch-1',
  name: 'Tanvir Hasan',
  email: 'tanvir@mist.edu.bd',
  role: 'teacher',
  department: 'Computer Science & Technology',
  employeeId: 'FAC-104',
  avatar: '',
};

const mockStudents: Student[] = [
  {
    id: 'stu-1',
    rollNumber: '740101',
    registrationNumber: '1502410011',
    name: 'Nafis Rahman',
    email: '',
    gender: 'Male',
    classId: 'cls-1',
    status: 'active',
  },
  {
    id: 'stu-2',
    rollNumber: '740102',
    registrationNumber: '1502410012',
    name: 'Sadia Afrin',
    email: '',
    gender: 'Female',
    classId: 'cls-1',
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
    date: '2026-11-28',
    totalStudents: 2,
    presentCount: 1,
    absentCount: 1,
    lateCount: 0,
    excusedCount: 0,
    createdAt: '',
    isSubmitted: true,
  },
];

const mockRecords: AttendanceRecord[] = [
  { id: 'r1', sessionId: 's1', studentId: 'stu-1', status: 'present', markedAt: '' },
  { id: 'r2', sessionId: 's1', studentId: 'stu-2', status: 'absent', markedAt: '' },
];

test('generateOverallAttendanceListPDF outputs valid Portrait A4 B&W institutional PDF', () => {
  const doc = generateOverallAttendanceListPDF({
    subjects: mockSubjects,
    classes: mockClasses,
    students: mockStudents,
    sessions: mockSessions,
    records: mockRecords,
    requestedBy: mockTeacher,
    filters: { classId: 'cls-1', sortBy: 'percentage_asc' },
  });

  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  assert.equal(Math.round(w), 210);
  assert.equal(Math.round(h), 297);

  const out = doc.output();
  assert.ok(out.includes('%PDF-'));
  assert.ok(out.includes('Model Institute of Science and Technology'));
  assert.ok(out.includes('OVERALL STUDENT ATTENDANCE PERCENTAGE LIST'));

  const emptyDoc = generateOverallAttendanceListPDF({
    subjects: mockSubjects,
    classes: mockClasses,
    students: mockStudents,
    sessions: mockSessions,
    records: mockRecords,
    requestedBy: mockTeacher,
    filters: { classId: 'cls-1', standing: 'eligible', startDate: '2026-12-10' },
  });
  assert.ok(emptyDoc.output().includes('%PDF-'));
});

test('getOverallAttendancePdfFileName generates descriptive filenames', () => {
  const f1 = getOverallAttendancePdfFileName({
    subjects: mockSubjects,
    classes: mockClasses,
    filters: { subjectId: 'sub-21011', part: 'theory', standing: 'below_threshold' },
  });
  assert.ok(f1.startsWith('BTEB_Overall_Attendance_21011_Engineering_Drawing_Theory_Below75_'));
  assert.ok(f1.endsWith('.pdf'));

  const f2 = getOverallAttendancePdfFileName({
    subjects: mockSubjects,
    classes: mockClasses,
    filters: { classId: 'cls-1' },
  });
  assert.ok(f2.startsWith('BTEB_Overall_Attendance_CST_1st_Semester_'));
});
