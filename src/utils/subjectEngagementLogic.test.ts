import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSubjectEngagementSummary,
  classifySubjectEngagement,
  sortSubjectEngagementPoints,
  TeacherAssignedCourse,
} from './subjectEngagementLogic';
import { AttendanceSession, ClassGroup, Student, Subject } from '../types/attendance';

function makeClass(id: string, name: string): ClassGroup {
  return {
    id,
    name,
    section: 'Shift-1 (Day)',
    department: 'Computer Science & Technology',
    semester: '1st',
    academicYear: '2026-2027',
    roomNumber: 'Lab-201',
    technology: 'Computer Science & Technology (85)',
  };
}

function makeSubject(id: string, code: string, name: string, classId: string): Subject {
  return {
    id,
    code,
    name,
    description: `${name} syllabus`,
    color: 'emerald',
    classId,
    credits: 3,
    semester: '1st',
    curriculum: 'BTEB Probidhan 2022',
    technology: 'Computer Science & Technology (85)',
  };
}

function makeSession(overrides: Partial<AttendanceSession>): AttendanceSession {
  return {
    id: overrides.id || 'ses-1',
    subjectId: overrides.subjectId || 'sub-1',
    classId: overrides.classId || 'cls-1',
    teacherId: overrides.teacherId || 'tch-1',
    part: overrides.part || 'theory',
    date: overrides.date || '2026-03-01',
    totalStudents: overrides.totalStudents ?? 10,
    presentCount: overrides.presentCount ?? 8,
    absentCount: overrides.absentCount ?? 2,
    lateCount: overrides.lateCount ?? 0,
    excusedCount: overrides.excusedCount ?? 0,
    createdAt: '2026-03-01T09:00:00.000Z',
    isSubmitted: true,
  };
}

test('classifySubjectEngagement separates low, moderate, strong, and no_data cleanly', () => {
  assert.equal(classifySubjectEngagement(0, 0), 'no_data');
  assert.equal(classifySubjectEngagement(68.8, 1), 'low');
  assert.equal(classifySubjectEngagement(74.9, 2), 'low');
  assert.equal(classifySubjectEngagement(75.0, 2), 'moderate');
  assert.equal(classifySubjectEngagement(84.9, 3), 'moderate');
  assert.equal(classifySubjectEngagement(85.0, 3), 'strong');
  assert.equal(classifySubjectEngagement(100, 1), 'strong');
});

test('buildSubjectEngagementSummary aggregates weighted attendance rates and flags low-engagement subjects', () => {
  const cls = makeClass('cls-1', '1st Sem CST');
  const subMath = makeSubject('sub-math', '25911', 'Mathematics-I', cls.id);
  const subDraw = makeSubject('sub-draw', '21011', 'Engineering Drawing', cls.id);
  const subPhys = makeSubject('sub-phys', '25912', 'Physics-I', cls.id);

  const assignments: TeacherAssignedCourse[] = [
    {
      subject: subMath,
      classGroup: cls,
      assignment: {
        id: 'asg-math-th',
        subjectId: subMath.id,
        teacherId: 'tch-1',
        classId: cls.id,
        part: 'theory',
        academicYear: '2026-2027',
        assignedAt: '2026-01-10',
      },
    },
    {
      subject: subDraw,
      classGroup: cls,
      assignment: {
        id: 'asg-draw-th',
        subjectId: subDraw.id,
        teacherId: 'tch-1',
        classId: cls.id,
        part: 'theory',
        academicYear: '2026-2027',
        assignedAt: '2026-01-10',
      },
    },
    {
      subject: subDraw,
      classGroup: cls,
      assignment: {
        id: 'asg-draw-pr',
        subjectId: subDraw.id,
        teacherId: 'tch-1',
        classId: cls.id,
        part: 'practical',
        academicYear: '2026-2027',
        assignedAt: '2026-01-10',
      },
    },
    {
      subject: subPhys,
      classGroup: cls,
      assignment: {
        id: 'asg-phys-th',
        subjectId: subPhys.id,
        teacherId: 'tch-1',
        classId: cls.id,
        part: 'theory',
        academicYear: '2026-2027',
        assignedAt: '2026-01-10',
      },
    },
  ];

  const students: Student[] = [
    { id: 's1', rollNumber: '1', name: 'A', email: '', gender: 'Male', classId: cls.id, status: 'active' },
    { id: 's2', rollNumber: '2', name: 'B', email: '', gender: 'Female', classId: cls.id, status: 'active' },
    { id: 's3', rollNumber: '3', name: 'C', email: '', gender: 'Male', classId: cls.id, status: 'inactive' },
  ];

  const sessions: AttendanceSession[] = [
    // Engineering Drawing Theory: 2 present + 1 late (0.75) + 1 absent out of 4 => 2.75/4 = 68.8% (low)
    makeSession({
      id: 'ses-1',
      subjectId: subDraw.id,
      classId: cls.id,
      part: 'theory',
      totalStudents: 4,
      presentCount: 2,
      absentCount: 1,
      lateCount: 1,
      excusedCount: 0,
    }),
    // Engineering Drawing Practical: 3 present + 1 excused out of 4 => 100% (strong)
    makeSession({
      id: 'ses-2',
      subjectId: subDraw.id,
      classId: cls.id,
      part: 'practical',
      totalStudents: 4,
      presentCount: 3,
      absentCount: 0,
      lateCount: 0,
      excusedCount: 1,
    }),
    // Math Theory across 2 sessions: (8+8)/20 = 80% (moderate)
    makeSession({
      id: 'ses-3',
      subjectId: subMath.id,
      classId: cls.id,
      part: 'theory',
      totalStudents: 10,
      presentCount: 8,
      absentCount: 2,
      lateCount: 0,
      excusedCount: 0,
    }),
    makeSession({
      id: 'ses-4',
      subjectId: subMath.id,
      classId: cls.id,
      part: 'theory',
      totalStudents: 10,
      presentCount: 8,
      absentCount: 2,
      lateCount: 0,
      excusedCount: 0,
    }),
  ];

  const summary = buildSubjectEngagementSummary({
    assignments,
    sessions,
    students,
    sortMode: 'lowest_first',
  });

  assert.equal(summary.recordedCount, 3);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.lowEngagementCount, 1);
  assert.equal(summary.moderateCount, 1);
  assert.equal(summary.strongCount, 1);

  // Lowest first: 21011 Th (68.8%) -> 25911 Th (80%) -> 21011 Pr (100%) -> 25912 Th (no_data)
  assert.deepEqual(
    summary.points.map(p => [p.chartLabel, p.averageAttendanceRate, p.status]),
    [
      ['21011 · Th', 68.8, 'low'],
      ['25911 · Th', 80, 'moderate'],
      ['21011 · Pr', 100, 'strong'],
      ['25912 · Th', 0, 'no_data'],
    ]
  );

  // Inactive student excluded from enrolled count
  assert.equal(summary.points[0].enrolledCount, 2);

  // Low engagement attention list contains only recorded subjects < 75%
  assert.equal(summary.lowEngagementPoints.length, 1);
  assert.equal(summary.lowEngagementPoints[0].assignmentId, 'asg-draw-th');

  // Re-sort by subject_code
  const byCode = sortSubjectEngagementPoints(summary.points, 'subject_code');
  assert.deepEqual(
    byCode.map(p => p.chartLabel),
    ['21011 · Th', '21011 · Pr', '25911 · Th', '25912 · Th']
  );
});

test('buildSubjectEngagementSummary handles empty assignments cleanly', () => {
  const summary = buildSubjectEngagementSummary({
    assignments: [],
    sessions: [],
    students: [],
  });

  assert.equal(summary.points.length, 0);
  assert.equal(summary.recordedCount, 0);
  assert.equal(summary.pendingCount, 0);
  assert.equal(summary.lowEngagementCount, 0);
  assert.equal(summary.overallAverageRate, 0);
});
