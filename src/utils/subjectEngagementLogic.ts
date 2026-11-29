import {
  AttendanceSession,
  ClassGroup,
  Student,
  Subject,
  SubjectAssignment,
  SubjectPart,
} from '../types/attendance';
import { calculateSessionSummary } from './attendanceLogic';

export type SubjectEngagementStatus = 'low' | 'moderate' | 'strong' | 'no_data';
export type SubjectEngagementSortMode = 'lowest_first' | 'subject_code';

export interface TeacherAssignedCourse {
  subject: Subject;
  classGroup: ClassGroup;
  assignment: SubjectAssignment;
}

export interface SubjectEngagementPoint {
  key: string;
  assignmentId: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  part: SubjectPart;
  partLabel: 'Theory' | 'Practical';
  shortPartLabel: 'Th' | 'Pr';
  chartLabel: string;
  barValueLabel: string;
  classId: string;
  className: string;
  section: string;
  enrolledCount: number;
  sessionsCount: number;
  averageAttendanceRate: number;
  totalPresent: number;
  totalAbsent: number;
  totalLate: number;
  totalExcused: number;
  status: SubjectEngagementStatus;
}

export interface SubjectEngagementSummary {
  points: SubjectEngagementPoint[];
  recordedCount: number;
  pendingCount: number;
  lowEngagementCount: number;
  moderateCount: number;
  strongCount: number;
  overallAverageRate: number;
  lowEngagementPoints: SubjectEngagementPoint[];
  threshold: number;
}

export const DEFAULT_ENGAGEMENT_THRESHOLD = 75;

export function classifySubjectEngagement(
  averageAttendanceRate: number,
  sessionsCount: number,
  threshold: number = DEFAULT_ENGAGEMENT_THRESHOLD
): SubjectEngagementStatus {
  if (sessionsCount <= 0) return 'no_data';
  if (averageAttendanceRate < threshold) return 'low';
  if (averageAttendanceRate < 85) return 'moderate';
  return 'strong';
}

export function sortSubjectEngagementPoints(
  points: SubjectEngagementPoint[],
  sortMode: SubjectEngagementSortMode
): SubjectEngagementPoint[] {
  const copy = [...points];
  if (sortMode === 'subject_code') {
    return copy.sort((a, b) => {
      const codeCmp = a.subjectCode.localeCompare(b.subjectCode, undefined, { numeric: true });
      if (codeCmp !== 0) return codeCmp;
      if (a.part !== b.part) return a.part === 'theory' ? -1 : 1;
      return a.className.localeCompare(b.className);
    });
  }

  return copy.sort((a, b) => {
    const aHasData = a.sessionsCount > 0;
    const bHasData = b.sessionsCount > 0;
    if (aHasData !== bHasData) return aHasData ? -1 : 1;

    if (aHasData && bHasData && a.averageAttendanceRate !== b.averageAttendanceRate) {
      return a.averageAttendanceRate - b.averageAttendanceRate;
    }

    const codeCmp = a.subjectCode.localeCompare(b.subjectCode, undefined, { numeric: true });
    if (codeCmp !== 0) return codeCmp;
    if (a.part !== b.part) return a.part === 'theory' ? -1 : 1;
    return a.className.localeCompare(b.className);
  });
}

export function buildSubjectEngagementSummary(params: {
  assignments: TeacherAssignedCourse[];
  sessions: AttendanceSession[];
  students?: Student[];
  threshold?: number;
  sortMode?: SubjectEngagementSortMode;
}): SubjectEngagementSummary {
  const {
    assignments,
    sessions,
    students = [],
    threshold = DEFAULT_ENGAGEMENT_THRESHOLD,
    sortMode = 'lowest_first',
  } = params;

  const studentCountByClass = new Map<string, number>();
  for (const stu of students) {
    if (stu.status === 'inactive') continue;
    studentCountByClass.set(stu.classId, (studentCountByClass.get(stu.classId) || 0) + 1);
  }

  const matchedSessionIds = new Set<string>();
  const matchedSessions: AttendanceSession[] = [];

  const rawPoints: SubjectEngagementPoint[] = assignments.map(({ subject, classGroup, assignment }) => {
    const part: SubjectPart = assignment.part || 'theory';
    const partLabel = part === 'practical' ? 'Practical' : 'Theory';
    const shortPartLabel = part === 'practical' ? 'Pr' : 'Th';

    const partSessions = sessions.filter(
      s =>
        s.subjectId === subject.id &&
        (s.part || 'theory') === part &&
        (!s.classId || s.classId === classGroup.id)
    );

    for (const s of partSessions) {
      if (!matchedSessionIds.has(s.id)) {
        matchedSessionIds.add(s.id);
        matchedSessions.push(s);
      }
    }

    const summary = calculateSessionSummary(partSessions);
    const status = classifySubjectEngagement(summary.averageAttendanceRate, summary.totalSessions, threshold);

    return {
      key: assignment.id || `${subject.id}::${part}::${classGroup.id}`,
      assignmentId: assignment.id,
      subjectId: subject.id,
      subjectCode: subject.code,
      subjectName: subject.name,
      part,
      partLabel,
      shortPartLabel,
      chartLabel: `${subject.code} · ${shortPartLabel}`,
      barValueLabel: summary.totalSessions > 0 ? `${summary.averageAttendanceRate}%` : '—',
      classId: classGroup.id,
      className: classGroup.name,
      section: classGroup.section,
      enrolledCount: studentCountByClass.get(classGroup.id) || 0,
      sessionsCount: summary.totalSessions,
      averageAttendanceRate: summary.averageAttendanceRate,
      totalPresent: summary.totalPresent,
      totalAbsent: summary.totalAbsent,
      totalLate: summary.totalLate,
      totalExcused: summary.totalExcused,
      status,
    };
  });

  const sortedPoints = sortSubjectEngagementPoints(rawPoints, sortMode);
  const recordedPoints = sortedPoints.filter(p => p.sessionsCount > 0);
  const lowEngagementPoints = sortSubjectEngagementPoints(
    recordedPoints.filter(p => p.status === 'low'),
    'lowest_first'
  );
  const overallSummary = calculateSessionSummary(matchedSessions);

  return {
    points: sortedPoints,
    recordedCount: recordedPoints.length,
    pendingCount: sortedPoints.length - recordedPoints.length,
    lowEngagementCount: lowEngagementPoints.length,
    moderateCount: recordedPoints.filter(p => p.status === 'moderate').length,
    strongCount: recordedPoints.filter(p => p.status === 'strong').length,
    overallAverageRate: overallSummary.averageAttendanceRate,
    lowEngagementPoints,
    threshold,
  };
}
