import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseStudentCSV,
  generateStudentCSVTemplate,
  calculateStudentAttendanceStats,
  exportAttendanceToCSV,
  isValidAttendanceDate,
  calculateDailyClassTargetProgress,
  validateSubjectPartAssignment,
  getCurrentWeekBounds,
  calculateWeeklyStudentAttendanceSummary,
  getRoleBasedVisibilityScope,
  resolveUserApprovalStatus,
  evaluateLoginAccess,
  getPendingUsers,
  getApprovedTeachers,
  buildInitialRollCallDraft,
  resolveRollCallForSave,
  ROOT_USER_EMAIL,
  isRootUser,
  resolveRegistrationRole,
  canManageAdminRoles,
  validateUserRoleChange,
  getDirectoryUsersSorted,
  canEditAttendanceSession,
  findConflictingSessionOnDate,
  buildSessionEditRoster,
  buildUpdatedSessionPayload,
  buildSingleRecordUpdatePlan,
} from './attendanceLogic';
import { ClassGroup, Student, AttendanceSession, AttendanceRecord, Subject, SubjectAssignment, User } from '../types/attendance';

test('parseStudentCSV successfully parses valid CSV rows', () => {
  const sampleCSV = `Roll Number, Name, Email, Gender, Phone
STU-001, John Doe, john@example.com, Male, 1234567890
STU-002, Jane Smith, jane@example.com, Female, 9876543210`;

  const result = parseStudentCSV(sampleCSV, 'class-1');
  assert.equal(result.errors.length, 0);
  assert.equal(result.validCount, 2);
  assert.equal(result.students[0].name, 'John Doe');
  assert.equal(result.students[0].rollNumber, 'STU-001');
  assert.equal(result.students[0].gender, 'Male');
  assert.equal(result.students[1].name, 'Jane Smith');
  assert.equal(result.students[1].gender, 'Female');
});

test('parseStudentCSV handles quotes with commas inside fields', () => {
  const sampleCSV = `Roll Number, Name, Email, Gender
STU-003, "O'Connor, Liam", liam@example.com, Male`;

  const result = parseStudentCSV(sampleCSV, 'class-1');
  assert.equal(result.errors.length, 0);
  assert.equal(result.validCount, 1);
  assert.equal(result.students[0].name, "O'Connor, Liam");
  assert.equal(result.students[0].rollNumber, 'STU-003');
});

test('parseStudentCSV flags missing required headers and duplicate roll numbers', () => {
  // Missing roll number header
  const invalidHeaderCSV = `Name, Email
Alice, alice@example.com`;
  const invalidResult = parseStudentCSV(invalidHeaderCSV, 'class-1');
  assert.ok(invalidResult.errors.some(e => e.message.includes('Roll Number')));

  // Duplicate roll number in rows
  const duplicateRollCSV = `Roll Number, Name, Email
STU-010, Alice Walker, alice@example.com
STU-010, Bob Walker, bob@example.com`;
  const dupResult = parseStudentCSV(duplicateRollCSV, 'class-1');
  assert.equal(dupResult.validCount, 1);
  assert.ok(dupResult.errors.some(e => e.message.includes('Duplicate Roll Number')));
});

test('parseStudentCSV & generateStudentCSVTemplate support Date of Birth, Father Name, Mother Name, Guardian Phone, Student Email, Session, and Admission Year without Parent Email', () => {
  const template = generateStudentCSVTemplate();
  const headerLine = template.split('\n')[0];
  assert.ok(headerLine.includes('Date of Birth'));
  assert.ok(headerLine.includes('Father Name'));
  assert.ok(headerLine.includes('Mother Name'));
  assert.ok(headerLine.includes('Guardian Phone'));
  assert.ok(headerLine.includes('Student Email'));
  assert.ok(headerLine.includes('Session'));
  assert.ok(headerLine.includes('Admission Year'));
  assert.equal(headerLine.toLowerCase().includes('parent email'), false);

  const parsedTemplate = parseStudentCSV(template, 'class-cst-4');
  assert.equal(parsedTemplate.errors.length, 0);
  assert.equal(parsedTemplate.validCount, 4);
  assert.equal(parsedTemplate.students[0].email, 'naimur.621051@student.bteb.edu.bd');
  assert.equal(parsedTemplate.students[0].dateOfBirth, '2005-03-14');
  assert.equal(parsedTemplate.students[0].fatherName, 'Md. Shafiqur Rahman');
  assert.equal(parsedTemplate.students[0].motherName, 'Salma Begum');
  assert.equal(parsedTemplate.students[0].parentContact, '+880 1811-234567');
  assert.equal(parsedTemplate.students[0].session, '2024-25');
  assert.equal(parsedTemplate.students[0].admissionYear, '2024');
  assert.equal(parsedTemplate.students[2].session, '2023-24');
  assert.equal(parsedTemplate.students[2].admissionYear, '2023');

  // Verify column collision safety & auto-derivation when only Admission Year or only Session is supplied
  const reorderedCSV = `Roll Number,Father Name,Mother Name,Name,Guardian Phone,Phone,Student Email,Date of Birth,Parent Email,Admission Year,Session
621099,Karim Uddin,Hasina Begum,Tariqul Islam,+8801911000111,+8801711000222,tariqul@student.bteb.edu.bd,2004-12-01,oldparent@example.com,2022,
621100,Rahim Uddin,Amena Begum,Farhana Akter,+8801911000333,+8801711000444,farhana@student.bteb.edu.bd,2005-05-01,,,2021-22`;
  const parsedReordered = parseStudentCSV(reorderedCSV, 'class-cst-4');
  assert.equal(parsedReordered.errors.length, 0);
  assert.equal(parsedReordered.validCount, 2);
  assert.equal(parsedReordered.students[0].name, 'Tariqul Islam');
  assert.equal(parsedReordered.students[0].fatherName, 'Karim Uddin');
  assert.equal(parsedReordered.students[0].motherName, 'Hasina Begum');
  assert.equal(parsedReordered.students[0].phone, '+8801711000222');
  assert.equal(parsedReordered.students[0].parentContact, '+8801911000111');
  assert.equal(parsedReordered.students[0].email, 'tariqul@student.bteb.edu.bd');
  assert.equal(parsedReordered.students[0].dateOfBirth, '2004-12-01');
  assert.equal(parsedReordered.students[0].parentEmail, undefined);
  assert.equal(parsedReordered.students[0].session, '2022-23');
  assert.equal(parsedReordered.students[0].admissionYear, '2022');
  assert.equal(parsedReordered.students[1].session, '2021-22');
  assert.equal(parsedReordered.students[1].admissionYear, '2021');
});

test('calculateStudentAttendanceStats computes accurate stats and streak', () => {
  const student: Student = {
    id: 's1',
    name: 'Alice Johnson',
    rollNumber: 'R-101',
    email: 'alice@student.edu',
    gender: 'Female',
    classId: 'c1',
    status: 'active',
  };

  const sessions: AttendanceSession[] = [
    {
      id: 'sess-1',
      subjectId: 'sub-1',
      classId: 'c1',
      teacherId: 't1',
      date: '2026-11-01',
      timeSlot: '09:00 - 10:00 AM',
      totalStudents: 1,
      presentCount: 1,
      absentCount: 0,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '2026-11-01',
      isSubmitted: true,
    },
    {
      id: 'sess-2',
      subjectId: 'sub-1',
      classId: 'c1',
      teacherId: 't1',
      date: '2026-11-02',
      timeSlot: '09:00 - 10:00 AM',
      totalStudents: 1,
      presentCount: 1,
      absentCount: 0,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '2026-11-02',
      isSubmitted: true,
    },
    {
      id: 'sess-3',
      subjectId: 'sub-1',
      classId: 'c1',
      teacherId: 't1',
      date: '2026-11-03',
      timeSlot: '09:00 - 10:00 AM',
      totalStudents: 1,
      presentCount: 0,
      absentCount: 1,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '2026-11-03',
      isSubmitted: true,
    },
    {
      id: 'sess-4',
      subjectId: 'sub-1',
      classId: 'c1',
      teacherId: 't1',
      date: '2026-11-04',
      timeSlot: '09:00 - 10:00 AM',
      totalStudents: 1,
      presentCount: 1,
      absentCount: 0,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '2026-11-04',
      isSubmitted: true,
    },
  ];

  const records: AttendanceRecord[] = [
    { id: 'r1', sessionId: 'sess-1', studentId: 's1', status: 'present', markedAt: '2026-11-01' },
    { id: 'r2', sessionId: 'sess-2', studentId: 's1', status: 'present', markedAt: '2026-11-02' },
    { id: 'r3', sessionId: 'sess-3', studentId: 's1', status: 'absent', markedAt: '2026-11-03' },
    { id: 'r4', sessionId: 'sess-4', studentId: 's1', status: 'present', markedAt: '2026-11-04' },
  ];

  const stats = calculateStudentAttendanceStats(student, sessions, records, 75);
  assert.equal(stats.totalSessions, 4);
  assert.equal(stats.present, 3);
  assert.equal(stats.absent, 1);
  assert.equal(stats.attendancePercentage, 75);
  // Current streak looking from latest date (sess-4 is present, sess-3 was absent -> streak is 1)
  assert.equal(stats.currentStreak, 1);
  assert.equal(stats.isAtRisk, false);
});

test('calculateStudentAttendanceStats identifies at-risk students below 75%', () => {
  const student: Student = {
    id: 's2',
    name: 'Bob Miller',
    rollNumber: 'R-102',
    email: 'bob@student.edu',
    gender: 'Male',
    classId: 'c1',
    status: 'active',
  };

  const sessions: AttendanceSession[] = [
    { id: 'sess-1', subjectId: 'sub-1', classId: 'c1', teacherId: 't1', date: '2026-11-01', timeSlot: '09:00', totalStudents: 1, presentCount: 0, absentCount: 1, lateCount: 0, excusedCount: 0, createdAt: '', isSubmitted: true },
    { id: 'sess-2', subjectId: 'sub-1', classId: 'c1', teacherId: 't1', date: '2026-11-02', timeSlot: '09:00', totalStudents: 1, presentCount: 0, absentCount: 1, lateCount: 0, excusedCount: 0, createdAt: '', isSubmitted: true },
    { id: 'sess-3', subjectId: 'sub-1', classId: 'c1', teacherId: 't1', date: '2026-11-03', timeSlot: '09:00', totalStudents: 1, presentCount: 0, absentCount: 1, lateCount: 0, excusedCount: 0, createdAt: '', isSubmitted: true },
    { id: 'sess-4', subjectId: 'sub-1', classId: 'c1', teacherId: 't1', date: '2026-11-04', timeSlot: '09:00', totalStudents: 1, presentCount: 1, absentCount: 0, lateCount: 0, excusedCount: 0, createdAt: '', isSubmitted: true },
  ];

  const records: AttendanceRecord[] = [
    { id: 'r1', sessionId: 'sess-1', studentId: 's2', status: 'absent', markedAt: '' },
    { id: 'r2', sessionId: 'sess-2', studentId: 's2', status: 'absent', markedAt: '' },
    { id: 'r3', sessionId: 'sess-3', studentId: 's2', status: 'absent', markedAt: '' },
    { id: 'r4', sessionId: 'sess-4', studentId: 's2', status: 'present', markedAt: '' },
  ];

  const stats = calculateStudentAttendanceStats(student, sessions, records, 75);
  assert.equal(stats.attendancePercentage, 25);
  assert.equal(stats.isAtRisk, true);
  assert.ok(stats.requiredForThreshold > 0);
});

test('generateStudentCSVTemplate returns template with headers', () => {
  const template = generateStudentCSVTemplate();
  assert.ok(template.includes('Roll Number,Registration Number,Name'));
  assert.ok(template.includes('Naimur Rahman'));
});

test('exportAttendanceToCSV produces formatted CSV with metadata and summary headers', () => {
  const student: Student = {
    id: 's1',
    name: 'Alice Johnson',
    rollNumber: 'R-101',
    email: 'alice@student.edu',
    gender: 'Female',
    classId: 'c1',
    status: 'active',
  };
  const sessions: AttendanceSession[] = [
    { id: 'sess-1', subjectId: 'sub-1', classId: 'c1', teacherId: 't1', date: '2026-11-01', timeSlot: '09:00 AM', totalStudents: 1, presentCount: 1, absentCount: 0, lateCount: 0, excusedCount: 0, createdAt: '', isSubmitted: true }
  ];
  const records: AttendanceRecord[] = [
    { id: 'r1', sessionId: 'sess-1', studentId: 's1', status: 'present', markedAt: '' }
  ];

  const csv = exportAttendanceToCSV(sessions, [student], records, 'Calculus', 'Grade 10-A');
  assert.ok(csv.includes('# Attendance Report: Calculus - Grade 10-A'));
  assert.ok(csv.includes('"Alice Johnson"'));
  assert.ok(csv.includes('"Present"'));
  assert.ok(csv.includes('"100.0%"'));
});

test('isValidAttendanceDate validates that tomorrow and future dates cannot be selected', () => {
  const today = new Date();
  const todayStr = today.toISOString().split('T')[0];

  // Today is valid
  const todayRes = isValidAttendanceDate(todayStr);
  assert.equal(todayRes.isValid, true);
  assert.equal(todayRes.error, undefined);

  // Past dates are valid
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const yesterdayRes = isValidAttendanceDate(yesterday);
  assert.equal(yesterdayRes.isValid, true);

  const pastDateRes = isValidAttendanceDate('2024-01-15');
  assert.equal(pastDateRes.isValid, true);

  // Tomorrow is invalid
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const tomorrowRes = isValidAttendanceDate(tomorrow);
  assert.equal(tomorrowRes.isValid, false);
  assert.ok(tomorrowRes.error?.includes('future dates'));

  // Distant future is invalid
  const futureRes = isValidAttendanceDate('2099-12-31');
  assert.equal(futureRes.isValid, false);

  // Empty string is invalid
  const emptyRes = isValidAttendanceDate('');
  assert.equal(emptyRes.isValid, false);
});

test('calculateDailyClassTargetProgress accurately computes daily progress, percentage and status', () => {
  const teacherId = 'teacher-1';
  const testDate = '2026-11-10';

  const sampleSessions: AttendanceSession[] = [
    {
      id: 'sess-1',
      subjectId: 'sub-1',
      classId: 'c1',
      teacherId,
      date: testDate,
      totalStudents: 30,
      presentCount: 28,
      absentCount: 2,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '2026-11-10',
      isSubmitted: true,
    },
    {
      id: 'sess-2',
      subjectId: 'sub-2',
      classId: 'c2',
      teacherId,
      date: testDate,
      totalStudents: 25,
      presentCount: 24,
      absentCount: 1,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '2026-11-10',
      isSubmitted: true,
    },
    // Session on different date (should not count)
    {
      id: 'sess-3',
      subjectId: 'sub-1',
      classId: 'c1',
      teacherId,
      date: '2026-11-09',
      totalStudents: 30,
      presentCount: 30,
      absentCount: 0,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '2026-11-09',
      isSubmitted: true,
    },
    // Session by different teacher (should not count)
    {
      id: 'sess-4',
      subjectId: 'sub-3',
      classId: 'c3',
      teacherId: 'teacher-other',
      date: testDate,
      totalStudents: 20,
      presentCount: 20,
      absentCount: 0,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '2026-11-10',
      isSubmitted: true,
    },
    // Unsubmitted session (should not count)
    {
      id: 'sess-5',
      subjectId: 'sub-4',
      classId: 'c4',
      teacherId,
      date: testDate,
      totalStudents: 20,
      presentCount: 0,
      absentCount: 0,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '2026-11-10',
      isSubmitted: false,
    },
  ];

  // Case 1: Target = 4, 2 conducted today -> 50%
  const res1 = calculateDailyClassTargetProgress(4, sampleSessions, teacherId, testDate);
  assert.equal(res1.target, 4);
  assert.equal(res1.conductedCount, 2);
  assert.equal(res1.percentage, 50);
  assert.equal(res1.remaining, 2);
  assert.equal(res1.isCompleted, false);
  assert.equal(res1.status, 'in_progress');
  assert.equal(res1.conductedSessions.length, 2);

  // Case 2: Target = 2, 2 conducted today -> 100% completed
  const res2 = calculateDailyClassTargetProgress(2, sampleSessions, teacherId, testDate);
  assert.equal(res2.percentage, 100);
  assert.equal(res2.remaining, 0);
  assert.equal(res2.isCompleted, true);
  assert.equal(res2.status, 'completed');

  // Case 3: Target = 1, 2 conducted today -> exceeded
  const res3 = calculateDailyClassTargetProgress(1, sampleSessions, teacherId, testDate);
  assert.equal(res3.percentage, 100);
  assert.equal(res3.remaining, 0);
  assert.equal(res3.isCompleted, true);
  assert.equal(res3.status, 'exceeded');

  // Case 4: No sessions conducted on this date
  const res4 = calculateDailyClassTargetProgress(3, sampleSessions, teacherId, '2026-11-08');
  assert.equal(res4.conductedCount, 0);
  assert.equal(res4.percentage, 0);
  assert.equal(res4.remaining, 3);
  assert.equal(res4.isCompleted, false);
  assert.equal(res4.status, 'not_started');

  // Case 5: Target <= 0 defaults to 1
  const res5 = calculateDailyClassTargetProgress(0, sampleSessions, teacherId, testDate);
  assert.equal(res5.target, 1);
  assert.equal(res5.isCompleted, true);
});

test('validateSubjectPartAssignment allows both same-teacher and different-teacher assignments across separate Theory and Practical parts', () => {
  const existingAssignments: SubjectAssignment[] = [
    {
      id: 'asg-1',
      subjectId: 'bteb-28542',
      classId: 'class-cst-4',
      teacherId: 'teacher-a',
      part: 'theory',
      academicYear: '2026-2027',
      assignedAt: '2026-09-01',
    },
  ];

  // Allows the same teacher to also take the Practical part (tracked separately from Theory)
  const sameTeacherPractical = validateSubjectPartAssignment(
    existingAssignments,
    'bteb-28542',
    'class-cst-4',
    'practical',
    'teacher-a'
  );
  assert.equal(sameTeacherPractical.valid, true);

  // Also allows assigning a different teacher to the Practical part
  const diffTeacherPractical = validateSubjectPartAssignment(
    existingAssignments,
    'bteb-28542',
    'class-cst-4',
    'practical',
    'teacher-b'
  );
  assert.equal(diffTeacherPractical.valid, true);

  // Allows reassigning Theory part
  const reassignTheory = validateSubjectPartAssignment(
    existingAssignments,
    'bteb-28542',
    'class-cst-4',
    'theory',
    'teacher-a'
  );
  assert.equal(reassignTheory.valid, true);

  // Reverse direction: Practical exists -> same teacher can also take Theory
  const practicalFirst: SubjectAssignment[] = [
    {
      id: 'asg-2',
      subjectId: 'bteb-28544',
      classId: 'class-cst-4',
      teacherId: 'teacher-b',
      part: 'practical',
      academicYear: '2026-2027',
      assignedAt: '2026-09-01',
    },
  ];
  const sameTeacherTheory = validateSubjectPartAssignment(
    practicalFirst,
    'bteb-28544',
    'class-cst-4',
    'theory',
    'teacher-b'
  );
  assert.equal(sameTeacherTheory.valid, true);

  // Rejects missing required fields
  const missingTeacher = validateSubjectPartAssignment(
    existingAssignments,
    'bteb-28542',
    'class-cst-4',
    'practical',
    ''
  );
  assert.equal(missingTeacher.valid, false);
});

test('getCurrentWeekBounds returns accurate Sunday-Saturday bounds and labels', () => {
  // Friday Nov 13, 2026 -> Sun Nov 8 to Sat Nov 14, 2026
  const bounds1 = getCurrentWeekBounds('2026-11-13');
  assert.equal(bounds1.startDate, '2026-11-08');
  assert.equal(bounds1.endDate, '2026-11-14');
  assert.equal(bounds1.label, 'Nov 8 – Nov 14, 2026');

  // Cross-year boundary: Thursday Jan 1, 2026 -> Sun Dec 28, 2025 to Sat Jan 3, 2026
  const bounds2 = getCurrentWeekBounds('2026-01-01');
  assert.equal(bounds2.startDate, '2025-12-28');
  assert.equal(bounds2.endDate, '2026-01-03');
  assert.equal(bounds2.label, 'Dec 28, 2025 – Jan 3, 2026');
});

test('calculateWeeklyStudentAttendanceSummary computes per-student weekly averages and ignores out-of-week sessions', () => {
  const students: Student[] = [
    { id: 's1', rollNumber: '621001', name: 'Naimur Rahman', email: 'n@s.edu', gender: 'Male', classId: 'c1', status: 'active' },
    { id: 's2', rollNumber: '621002', name: 'Jannatul Ferdous', email: 'j@s.edu', gender: 'Female', classId: 'c1', status: 'active' },
    { id: 's3', rollNumber: '621003', name: 'NoRecords Yet', email: 'x@s.edu', gender: 'Male', classId: 'c2', status: 'active' },
  ];

  const sessions: AttendanceSession[] = [
    // Current week (Nov 8 - Nov 14, 2026) Theory
    { id: 'w-theory', subjectId: 'sub-1', classId: 'c1', teacherId: 't1', part: 'theory', date: '2026-11-10', totalStudents: 2, presentCount: 1, absentCount: 1, lateCount: 0, excusedCount: 0, createdAt: '', isSubmitted: true },
    // Current week Practical
    { id: 'w-practical', subjectId: 'sub-1', classId: 'c1', teacherId: 't1', part: 'practical', date: '2026-11-13', totalStudents: 2, presentCount: 1, absentCount: 0, lateCount: 1, excusedCount: 0, createdAt: '', isSubmitted: true },
    // Prior week (should be ignored!)
    { id: 'old-sess', subjectId: 'sub-1', classId: 'c1', teacherId: 't1', part: 'theory', date: '2026-11-05', totalStudents: 2, presentCount: 0, absentCount: 2, lateCount: 0, excusedCount: 0, createdAt: '', isSubmitted: true },
  ];

  const records: AttendanceRecord[] = [
    // s1: Present (Theory) + Present (Practical) => 100% this week (even though absent in old-sess)
    { id: 'r1', sessionId: 'w-theory', studentId: 's1', status: 'present', markedAt: '' },
    { id: 'r2', sessionId: 'w-practical', studentId: 's1', status: 'present', markedAt: '' },
    { id: 'r3', sessionId: 'old-sess', studentId: 's1', status: 'absent', markedAt: '' },
    // s2: Absent (Theory) + Late (Practical, 0.75) => 0.75 / 2 = 37.5% (at risk)
    { id: 'r4', sessionId: 'w-theory', studentId: 's2', status: 'absent', markedAt: '' },
    { id: 'r5', sessionId: 'w-practical', studentId: 's2', status: 'late', markedAt: '' },
  ];

  const summary = calculateWeeklyStudentAttendanceSummary(students, sessions, records, '2026-11-13');
  assert.equal(summary.weekStart, '2026-11-08');
  assert.equal(summary.weekEnd, '2026-11-14');
  assert.equal(summary.totalWeekSessions, 2);
  assert.equal(summary.studentsWithSessions, 2);
  assert.equal(summary.studentPoints.length, 2);

  assert.equal(summary.studentPoints[0].rollNumber, '621001');
  assert.equal(summary.studentPoints[0].attendancePercentage, 100);
  assert.equal(summary.studentPoints[0].isAtRisk, false);

  assert.equal(summary.studentPoints[1].rollNumber, '621002');
  assert.equal(summary.studentPoints[1].attendancePercentage, 37.5);
  assert.equal(summary.studentPoints[1].isAtRisk, true);

  // Average of 100 and 37.5 = 68.8
  assert.equal(summary.weeklyAveragePercentage, 68.8);

  // Week with zero sessions returns clean empty state
  const emptyWeek = calculateWeeklyStudentAttendanceSummary(students, sessions, records, '2026-10-01');
  assert.equal(emptyWeek.totalWeekSessions, 0);
  assert.equal(emptyWeek.studentPoints.length, 0);
  assert.equal(emptyWeek.weeklyAveragePercentage, 0);
});

test('getRoleBasedVisibilityScope shows all subjects to admin and only assigned subjects/parts to teachers', () => {
  const adminUser: User = {
    id: 'adm-1',
    name: 'Admin',
    email: 'admin@polytechnic.edu.bd',
    role: 'admin',
    department: 'Administration',
    employeeId: 'ADM-01',
    avatar: '',
  };
  const teacherA: User = {
    id: 'tch-a',
    name: 'Teacher A',
    email: 'a@polytechnic.edu.bd',
    role: 'teacher',
    department: 'CST',
    employeeId: 'TCH-01',
    avatar: '',
  };
  const teacherNoAssignments: User = {
    id: 'tch-empty',
    name: 'Teacher Empty',
    email: 'empty@polytechnic.edu.bd',
    role: 'teacher',
    department: 'CST',
    employeeId: 'TCH-02',
    avatar: '',
  };

  const classes: ClassGroup[] = [
    { id: 'c1', name: '1st Semester', section: 'CST', department: 'CST', semester: '1st', academicYear: '2026', roomNumber: '101', technology: 'CST (85)' },
    { id: 'c4', name: '4th Semester', section: 'CST', department: 'CST', semester: '4th', academicYear: '2026', roomNumber: '401', technology: 'CST (85)' },
  ];
  const subjects: Subject[] = [
    { id: 'sub-1', code: '21011', name: 'Engineering Drawing', description: '', color: 'emerald', classId: 'c1', credits: 2, semester: '1st', curriculum: 'BTEB Probidhan 2022', technology: 'CST (85)' },
    { id: 'sub-2', code: '28542', name: 'Data Structure & Algorithm', description: '', color: 'emerald', classId: 'c4', credits: 3, semester: '4th', curriculum: 'BTEB Probidhan 2022', technology: 'CST (85)' },
    { id: 'sub-3', code: '28544', name: 'Microprocessor & Interfacing', description: '', color: 'emerald', classId: 'c4', credits: 3, semester: '4th', curriculum: 'BTEB Probidhan 2022', technology: 'CST (85)' },
  ];
  const assignments: SubjectAssignment[] = [
    { id: 'a1', subjectId: 'sub-2', classId: 'c4', teacherId: 'tch-a', part: 'theory', academicYear: '2026', assignedAt: '2026-09-01' },
    { id: 'a2', subjectId: 'sub-2', classId: 'c4', teacherId: 'tch-b', part: 'practical', academicYear: '2026', assignedAt: '2026-09-01' },
    { id: 'a3', subjectId: 'sub-1', classId: 'c1', teacherId: 'tch-b', part: 'theory', academicYear: '2026', assignedAt: '2026-09-01' },
  ];
  const sessions: AttendanceSession[] = [
    { id: 'sess-a-theory', subjectId: 'sub-2', classId: 'c4', teacherId: 'tch-a', part: 'theory', date: '2026-11-13', totalStudents: 1, presentCount: 1, absentCount: 0, lateCount: 0, excusedCount: 0, createdAt: '', isSubmitted: true },
    { id: 'sess-b-practical', subjectId: 'sub-2', classId: 'c4', teacherId: 'tch-b', part: 'practical', date: '2026-11-13', totalStudents: 1, presentCount: 1, absentCount: 0, lateCount: 0, excusedCount: 0, createdAt: '', isSubmitted: true },
    { id: 'sess-b-sub1', subjectId: 'sub-1', classId: 'c1', teacherId: 'tch-b', part: 'theory', date: '2026-11-13', totalStudents: 1, presentCount: 1, absentCount: 0, lateCount: 0, excusedCount: 0, createdAt: '', isSubmitted: true },
  ];
  const students: Student[] = [
    { id: 'stu-1', rollNumber: '101', name: 'First Sem Student', email: 's1@s.edu', gender: 'Male', classId: 'c1', status: 'active' },
    { id: 'stu-4', rollNumber: '401', name: 'Fourth Sem Student', email: 's4@s.edu', gender: 'Female', classId: 'c4', status: 'active' },
  ];

  // Admin sees everything
  const adminScope = getRoleBasedVisibilityScope({ currentUser: adminUser, subjects, classes, assignments, sessions, students });
  assert.equal(adminScope.visibleSubjects.length, 3);
  assert.equal(adminScope.visibleClasses.length, 2);
  assert.equal(adminScope.visibleSessions.length, 3);
  assert.equal(adminScope.visibleStudents.length, 2);

  // Teacher A sees only sub-2 (and only its Theory sessions, not Teacher B's Practical or sub-1)
  const teacherScope = getRoleBasedVisibilityScope({ currentUser: teacherA, subjects, classes, assignments, sessions, students });
  assert.deepEqual(teacherScope.visibleSubjects.map(s => s.id), ['sub-2']);
  assert.deepEqual(teacherScope.visibleClasses.map(c => c.id), ['c4']);
  assert.deepEqual(teacherScope.visibleSessions.map(s => s.id), ['sess-a-theory']);
  assert.deepEqual(teacherScope.visibleStudents.map(s => s.id), ['stu-4']);

  // Unassigned teacher sees zero subjects/classes/sessions/students
  const emptyScope = getRoleBasedVisibilityScope({ currentUser: teacherNoAssignments, subjects, classes, assignments, sessions, students });
  assert.equal(emptyScope.visibleSubjects.length, 0);
  assert.equal(emptyScope.visibleClasses.length, 0);
  assert.equal(emptyScope.visibleSessions.length, 0);
  assert.equal(emptyScope.visibleStudents.length, 0);
});

test('approval workflow enforces pending/rejected gate while keeping legacy users and primary admin approved', () => {
  const primaryAdmin: User = {
    id: 'adm-main',
    name: 'Engr. Payel Ahmed',
    email: 'payelahmed70@gmail.com',
    role: 'admin',
    department: 'Admin',
    employeeId: 'DIR-01',
    avatar: '',
    approvalStatus: 'pending', // Even if mis-marked, primary admin remains approved
  };
  const legacyTeacher: User = {
    id: 'tch-legacy',
    name: 'Legacy Instructor',
    email: 'legacy@polytechnic.edu.bd',
    role: 'teacher',
    department: 'CST',
    employeeId: 'TCH-01',
    avatar: '',
  };
  const pendingTeacher: User = {
    id: 'tch-pending',
    name: 'New Applicant',
    email: 'applicant@polytechnic.edu.bd',
    role: 'teacher',
    department: 'CST',
    employeeId: 'BTEB-1122',
    avatar: '',
    approvalStatus: 'pending',
    registeredAt: '2026-11-14T10:00:00.000Z',
  };
  const pendingAdmin: User = {
    id: 'adm-pending',
    name: 'Pending Coordinator',
    email: 'coord@polytechnic.edu.bd',
    role: 'admin',
    department: 'CST',
    employeeId: 'ADM-1122',
    avatar: '',
    approvalStatus: 'pending',
    registeredAt: '2026-11-14T12:00:00.000Z',
  };
  const rejectedTeacher: User = {
    id: 'tch-rejected',
    name: 'Declined Applicant',
    email: 'declined@polytechnic.edu.bd',
    role: 'teacher',
    department: 'CST',
    employeeId: 'BTEB-9999',
    avatar: '',
    approvalStatus: 'rejected',
  };
  const approvedTeacher: User = {
    id: 'tch-approved',
    name: 'Approved Instructor',
    email: 'approved@polytechnic.edu.bd',
    role: 'teacher',
    department: 'CST',
    employeeId: 'BTEB-5555',
    avatar: '',
    approvalStatus: 'approved',
  };

  assert.equal(resolveUserApprovalStatus(primaryAdmin), 'approved');
  assert.equal(resolveUserApprovalStatus(legacyTeacher), 'approved');
  assert.equal(resolveUserApprovalStatus(pendingTeacher), 'pending');
  assert.equal(resolveUserApprovalStatus(rejectedTeacher), 'rejected');

  assert.equal(evaluateLoginAccess(primaryAdmin).allowed, true);
  assert.equal(evaluateLoginAccess(legacyTeacher).allowed, true);
  assert.equal(evaluateLoginAccess(approvedTeacher).allowed, true);

  const pendingAccess = evaluateLoginAccess(pendingTeacher);
  assert.equal(pendingAccess.allowed, false);
  assert.equal(pendingAccess.status, 'pending');
  assert.ok(pendingAccess.reason?.toLowerCase().includes('pending administrator approval'));

  const rejectedAccess = evaluateLoginAccess(rejectedTeacher);
  assert.equal(rejectedAccess.allowed, false);
  assert.equal(rejectedAccess.status, 'rejected');
  assert.ok(rejectedAccess.reason?.toLowerCase().includes('declined'));

  const unknownAccess = evaluateLoginAccess(null);
  assert.equal(unknownAccess.allowed, false);

  const allUsers = [primaryAdmin, legacyTeacher, pendingTeacher, pendingAdmin, rejectedTeacher, approvedTeacher];

  // Pending users sorted newest first (pendingAdmin before pendingTeacher)
  const pendingList = getPendingUsers(allUsers);
  assert.deepEqual(pendingList.map(u => u.id), ['adm-pending', 'tch-pending']);

  // Approved teachers exclude pending, rejected, and admins
  const activeTeachers = getApprovedTeachers(allUsers);
  assert.deepEqual(activeTeachers.map(u => u.id), ['tch-legacy', 'tch-approved']);
});

test('buildInitialRollCallDraft starts unmarked for new sessions and preserves saved marks', () => {
  const roster: Student[] = [
    { id: 's1', rollNumber: '101', name: 'Student One', email: 's1@test.edu', gender: 'Male', classId: 'c1', status: 'active' },
    { id: 's2', rollNumber: '102', name: 'Student Two', email: 's2@test.edu', gender: 'Female', classId: 'c1', status: 'active' },
    { id: 's3', rollNumber: '103', name: 'Student Three', email: 's3@test.edu', gender: 'Male', classId: 'c1', status: 'active' },
  ];

  // New session: neither P nor A is marked initially
  const newDraft = buildInitialRollCallDraft(roster);
  assert.equal(newDraft.s1.status, undefined);
  assert.equal(newDraft.s2.status, undefined);
  assert.equal(newDraft.s3.status, undefined);

  // Existing session: saved marks restored, newly added student remains unmarked
  const savedRecords: AttendanceRecord[] = [
    { id: 'r1', sessionId: 'sess-1', studentId: 's1', status: 'present', markedAt: '2026-11-23' },
    { id: 'r2', sessionId: 'sess-1', studentId: 's2', status: 'late', remarks: 'Bus delay', markedAt: '2026-11-23' },
  ];
  const editDraft = buildInitialRollCallDraft(roster, savedRecords);
  assert.equal(editDraft.s1.status, 'present');
  assert.equal(editDraft.s2.status, 'late');
  assert.equal(editDraft.s2.remarks, 'Bus delay');
  assert.equal(editDraft.s3.status, undefined);
});

test('resolveRollCallForSave counts all unmarked and missing students as absent', () => {
  const roster: Student[] = [
    { id: 's1', rollNumber: '101', name: 'Student One', email: 's1@test.edu', gender: 'Male', classId: 'c1', status: 'active' },
    { id: 's2', rollNumber: '102', name: 'Student Two', email: 's2@test.edu', gender: 'Female', classId: 'c1', status: 'active' },
    { id: 's3', rollNumber: '103', name: 'Student Three', email: 's3@test.edu', gender: 'Male', classId: 'c1', status: 'active' },
    { id: 's4', rollNumber: '104', name: 'Student Four', email: 's4@test.edu', gender: 'Female', classId: 'c1', status: 'active' },
    { id: 's5', rollNumber: '105', name: 'Student Five', email: 's5@test.edu', gender: 'Male', classId: 'c1', status: 'active' },
  ];

  const draft = {
    s1: { status: 'present' as const },
    s2: {}, // unmarked -> absent
    s3: { status: 'late' as const, remarks: 'Traffic' },
    s4: { status: undefined, remarks: 'No call' }, // unmarked with note -> absent with note preserved
    // s5 omitted completely -> absent
  };

  const resolved = resolveRollCallForSave(roster, draft);
  assert.equal(resolved.totalStudents, 5);
  assert.equal(resolved.presentCount, 1);
  assert.equal(resolved.absentCount, 3);
  assert.equal(resolved.lateCount, 1);
  assert.equal(resolved.excusedCount, 0);
  assert.equal(resolved.resolvedStatuses.s1.status, 'present');
  assert.equal(resolved.resolvedStatuses.s2.status, 'absent');
  assert.equal(resolved.resolvedStatuses.s3.status, 'late');
  assert.equal(resolved.resolvedStatuses.s4.status, 'absent');
  assert.equal(resolved.resolvedStatuses.s4.remarks, 'No call');
  assert.equal(resolved.resolvedStatuses.s5.status, 'absent');
});

test('resolveRegistrationRole strictly grants admin only to the single Root User and defaults all other registrants to teacher', () => {
  assert.equal(resolveRegistrationRole(ROOT_USER_EMAIL), 'admin');
  assert.equal(resolveRegistrationRole('  PAYELAHMED70@GMAIL.COM  '), 'admin');
  assert.equal(resolveRegistrationRole('teacher@polytechnic.edu.bd'), 'teacher');
  assert.equal(resolveRegistrationRole('admin@polytechnic.edu.bd'), 'teacher');
  assert.equal(resolveRegistrationRole('principal@polytechnic.edu.bd'), 'teacher');
  assert.equal(resolveRegistrationRole(''), 'teacher');
  assert.equal(resolveRegistrationRole(null), 'teacher');
});

test('isRootUser and validateUserRoleChange allow only the single Root User to promote or demote admins', () => {
  const rootUser: User = {
    id: 'root-1',
    name: 'Engr. Payel Ahmed',
    email: ROOT_USER_EMAIL,
    role: 'admin',
    department: 'Administration',
    employeeId: 'DIR-01',
    avatar: '',
    approvalStatus: 'approved',
    firebaseAuthUid: 'fb-root-1',
  };
  const promotedAdmin: User = {
    id: 'adm-2',
    name: 'Promoted Admin',
    email: 'admin.two@polytechnic.edu.bd',
    role: 'admin',
    department: 'CST',
    employeeId: 'BTEB-101',
    avatar: '',
    approvalStatus: 'approved',
  };
  const teacher: User = {
    id: 'tch-1',
    name: 'Faculty Member',
    email: 'faculty@polytechnic.edu.bd',
    role: 'teacher',
    department: 'CST',
    employeeId: 'BTEB-202',
    avatar: '',
    approvalStatus: 'approved',
  };
  const rejectedUser: User = {
    id: 'tch-rej',
    name: 'Declined User',
    email: 'declined@polytechnic.edu.bd',
    role: 'teacher',
    department: 'CST',
    employeeId: 'BTEB-303',
    avatar: '',
    approvalStatus: 'rejected',
  };

  assert.equal(isRootUser(rootUser), true);
  assert.equal(isRootUser(promotedAdmin), false);
  assert.equal(isRootUser(teacher), false);

  assert.equal(canManageAdminRoles(rootUser), true);
  assert.equal(canManageAdminRoles(promotedAdmin), false);
  assert.equal(canManageAdminRoles(teacher), false);

  // Root User can promote an approved teacher to admin
  assert.equal(
    validateUserRoleChange({ actor: rootUser, targetUser: teacher, nextRole: 'admin' }).valid,
    true
  );

  // Root User can demote a non-root admin back to teacher
  assert.equal(
    validateUserRoleChange({ actor: rootUser, targetUser: promotedAdmin, nextRole: 'teacher' }).valid,
    true
  );

  // Root User cannot demote themselves
  const selfDemote = validateUserRoleChange({ actor: rootUser, targetUser: rootUser, nextRole: 'teacher' });
  assert.equal(selfDemote.valid, false);
  assert.ok(selfDemote.error?.toLowerCase().includes('permanent'));

  // Regular (non-root) Admin cannot promote or demote anyone
  const nonRootPromote = validateUserRoleChange({ actor: promotedAdmin, targetUser: teacher, nextRole: 'admin' });
  assert.equal(nonRootPromote.valid, false);
  assert.ok(nonRootPromote.error?.toLowerCase().includes('root user'));

  // Teacher cannot promote anyone
  const teacherPromote = validateUserRoleChange({ actor: teacher, targetUser: teacher, nextRole: 'admin' });
  assert.equal(teacherPromote.valid, false);

  // Rejected user cannot be promoted without approval
  const promoteRejected = validateUserRoleChange({ actor: rootUser, targetUser: rejectedUser, nextRole: 'admin' });
  assert.equal(promoteRejected.valid, false);

  // Directory sorting puts Root User first, then Administrators, then Teachers alphabetically, deduplicating matching emails
  const duplicateRoot: User = { ...rootUser, id: 'root-dup', firebaseAuthUid: undefined };
  const sorted = getDirectoryUsersSorted([teacher, promotedAdmin, rejectedUser, duplicateRoot, rootUser]);
  assert.deepEqual(sorted.map(u => u.id), ['root-1', 'adm-2', 'tch-1']);
});

test('canEditAttendanceSession enforces Admin and assigned Teacher part permissions', () => {
  const admin: User = {
    id: 'adm-1',
    name: 'Admin',
    email: 'admin@polytechnic.edu.bd',
    role: 'admin',
    department: 'Admin',
    employeeId: 'A-1',
    avatar: '',
  };
  const theoryTeacher: User = {
    id: 'tch-1',
    name: 'Theory Teacher',
    email: 't1@polytechnic.edu.bd',
    role: 'teacher',
    department: 'CST',
    employeeId: 'T-1',
    avatar: '',
  };
  const practicalTeacher: User = {
    id: 'tch-2',
    name: 'Practical Teacher',
    email: 't2@polytechnic.edu.bd',
    role: 'teacher',
    department: 'CST',
    employeeId: 'T-2',
    avatar: '',
  };
  const assignments: SubjectAssignment[] = [
    {
      id: 'a1',
      subjectId: 'sub-28542',
      classId: 'c4',
      teacherId: 'tch-1',
      part: 'theory',
      academicYear: '2026',
      assignedAt: '2026-09-01',
    },
    {
      id: 'a2',
      subjectId: 'sub-28542',
      classId: 'c4',
      teacherId: 'tch-2',
      part: 'practical',
      academicYear: '2026',
      assignedAt: '2026-09-01',
    },
  ];
  const theorySession: AttendanceSession = {
    id: 'sess-theory',
    subjectId: 'sub-28542',
    classId: 'c4',
    teacherId: 'tch-1',
    part: 'theory',
    date: '2026-11-20',
    totalStudents: 2,
    presentCount: 2,
    absentCount: 0,
    lateCount: 0,
    excusedCount: 0,
    createdAt: '2026-11-20T09:00:00.000Z',
    isSubmitted: true,
  };

  assert.equal(canEditAttendanceSession(admin, theorySession, assignments), true);
  assert.equal(canEditAttendanceSession(theoryTeacher, theorySession, assignments), true);
  assert.equal(canEditAttendanceSession(practicalTeacher, theorySession, assignments), false);
  assert.equal(canEditAttendanceSession(null, theorySession, assignments), false);
});

test('findConflictingSessionOnDate detects duplicate date collisions while excluding the edited session', () => {
  const sessions: AttendanceSession[] = [
    {
      id: 'sess-1',
      subjectId: 'sub-1',
      classId: 'c1',
      teacherId: 't1',
      part: 'theory',
      date: '2026-11-18',
      totalStudents: 2,
      presentCount: 2,
      absentCount: 0,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '',
      isSubmitted: true,
    },
    {
      id: 'sess-2',
      subjectId: 'sub-1',
      classId: 'c1',
      teacherId: 't1',
      part: 'theory',
      date: '2026-11-19',
      totalStudents: 2,
      presentCount: 1,
      absentCount: 1,
      lateCount: 0,
      excusedCount: 0,
      createdAt: '',
      isSubmitted: true,
    },
  ];

  // Moving sess-2 to 2026-11-18 collides with sess-1
  const conflict = findConflictingSessionOnDate(sessions, {
    subjectId: 'sub-1',
    part: 'theory',
    date: '2026-11-18',
    excludeSessionId: 'sess-2',
  });
  assert.equal(conflict?.id, 'sess-1');

  // Keeping sess-2 on 2026-11-19 does not conflict with itself
  const selfCheck = findConflictingSessionOnDate(sessions, {
    subjectId: 'sub-1',
    part: 'theory',
    date: '2026-11-19',
    excludeSessionId: 'sess-2',
  });
  assert.equal(selfCheck, undefined);

  // Different part (practical) on 2026-11-18 does not conflict with theory
  const otherPart = findConflictingSessionOnDate(sessions, {
    subjectId: 'sub-1',
    part: 'practical',
    date: '2026-11-18',
    excludeSessionId: 'sess-2',
  });
  assert.equal(otherPart, undefined);
});

test('buildUpdatedSessionPayload preserves createdAt/teacherId, updates counts, and includes historical recorded students', () => {
  const s1: Student = { id: 's1', rollNumber: '621001', name: 'One', email: '1@s.edu', gender: 'Male', classId: 'c1', status: 'active' };
  const s2: Student = { id: 's2', rollNumber: '621002', name: 'Two', email: '2@s.edu', gender: 'Female', classId: 'c1', status: 'active' };
  const s3Inactive: Student = { id: 's3', rollNumber: '621003', name: 'Three', email: '3@s.edu', gender: 'Male', classId: 'c1', status: 'inactive' };

  const existingSession: AttendanceSession = {
    id: 'sess-orig',
    subjectId: 'sub-1',
    classId: 'c1',
    teacherId: 'tch-original',
    part: 'theory',
    date: '2026-11-15',
    topic: 'Original Topic',
    totalStudents: 3,
    presentCount: 3,
    absentCount: 0,
    lateCount: 0,
    excusedCount: 0,
    createdAt: '2026-11-15T08:30:00.000Z',
    isSubmitted: true,
  };
  const existingRecords: AttendanceRecord[] = [
    { id: 'rec-sess-orig-s1', sessionId: 'sess-orig', studentId: 's1', status: 'present', markedAt: '2026-11-15T08:30:00.000Z' },
    { id: 'rec-sess-orig-s2', sessionId: 'sess-orig', studentId: 's2', status: 'present', markedAt: '2026-11-15T08:30:00.000Z' },
    { id: 'rec-sess-orig-s3', sessionId: 'sess-orig', studentId: 's3', status: 'present', markedAt: '2026-11-15T08:30:00.000Z' },
  ];

  const editRoster = buildSessionEditRoster([s1, s2], existingRecords, [s1, s2, s3Inactive]);
  assert.deepEqual(editRoster.map(s => s.id), ['s1', 's2', 's3']);

  const payload = buildUpdatedSessionPayload({
    existingSession,
    existingRecords,
    sessionDetails: {
      id: 'sess-orig',
      subjectId: 'sub-1',
      classId: 'c1',
      teacherId: 'admin-editor',
      part: 'theory',
      date: '2026-11-15',
      topic: 'Updated Lecture Topic',
    },
    targetStudents: editRoster,
    draftStatuses: {
      s1: { status: 'absent', remarks: 'Medical leave' },
      s2: { status: 'late', remarks: '10m late' },
      s3: { status: 'present' },
    },
    actor: { email: 'payelahmed70@gmail.com', name: 'Engr. Payel Ahmed' },
    nowIso: '2026-11-24T12:00:00.000Z',
  });

  assert.equal(payload.session.createdAt, '2026-11-15T08:30:00.000Z');
  assert.equal(payload.session.teacherId, 'tch-original');
  assert.equal(payload.session.scopeKey, 'sub-1__c1__theory');
  assert.equal(payload.session.updatedAt, '2026-11-24T12:00:00.000Z');
  assert.equal(payload.session.updatedBy, 'payelahmed70@gmail.com');
  assert.equal(payload.session.topic, 'Updated Lecture Topic');
  assert.equal(payload.session.totalStudents, 3);
  assert.equal(payload.session.presentCount, 1);
  assert.equal(payload.session.absentCount, 1);
  assert.equal(payload.session.lateCount, 1);
  assert.equal(payload.session.excusedCount, 0);

  const recS1 = payload.records.find(r => r.studentId === 's1');
  assert.equal(recS1?.markedAt, '2026-11-15T08:30:00.000Z');
  assert.equal(recS1?.updatedAt, '2026-11-24T12:00:00.000Z');
  assert.equal(recS1?.status, 'absent');
  assert.equal(recS1?.remarks, 'Medical leave');
  assert.equal(recS1?.subjectId, 'sub-1');
  assert.equal(recS1?.classId, 'c1');
  assert.equal(recS1?.part, 'theory');
  assert.equal(recS1?.scopeKey, 'sub-1__c1__theory');
});

test('buildSingleRecordUpdatePlan updates one student status and recalculates session counts accurately', () => {
  const session: AttendanceSession = {
    id: 'sess-1',
    subjectId: 'sub-1',
    classId: 'c1',
    teacherId: 'tch-1',
    part: 'practical',
    date: '2026-11-20',
    totalStudents: 2,
    presentCount: 1,
    absentCount: 1,
    lateCount: 0,
    excusedCount: 0,
    createdAt: '2026-11-20T10:00:00.000Z',
    isSubmitted: true,
  };
  const sessionRecords: AttendanceRecord[] = [
    { id: 'rec-sess-1-s1', sessionId: 'sess-1', studentId: 's1', status: 'present', markedAt: '2026-11-20T10:00:00.000Z' },
    { id: 'rec-sess-1-s2', sessionId: 'sess-1', studentId: 's2', status: 'absent', markedAt: '2026-11-20T10:00:00.000Z' },
  ];

  const { updatedSession, updatedRecord } = buildSingleRecordUpdatePlan({
    session,
    sessionRecords,
    studentId: 's2',
    status: 'excused',
    remarks: 'Approved lab makeup',
    actor: { email: 'tch1@polytechnic.edu.bd', name: 'Teacher One' },
    nowIso: '2026-11-24T14:00:00.000Z',
  });

  assert.equal(updatedRecord.status, 'excused');
  assert.equal(updatedRecord.remarks, 'Approved lab makeup');
  assert.equal(updatedRecord.subjectId, 'sub-1');
  assert.equal(updatedRecord.classId, 'c1');
  assert.equal(updatedRecord.part, 'practical');
  assert.equal(updatedRecord.scopeKey, 'sub-1__c1__practical');
  assert.equal(updatedRecord.markedAt, '2026-11-20T10:00:00.000Z');
  assert.equal(updatedRecord.updatedAt, '2026-11-24T14:00:00.000Z');
  assert.equal(updatedSession.scopeKey, 'sub-1__c1__practical');
  assert.equal(updatedSession.presentCount, 1);
  assert.equal(updatedSession.absentCount, 0);
  assert.equal(updatedSession.excusedCount, 1);
  assert.equal(updatedSession.lateCount, 0);
  assert.equal(updatedSession.updatedAt, '2026-11-24T14:00:00.000Z');
  assert.equal(updatedSession.updatedBy, 'tch1@polytechnic.edu.bd');
});

