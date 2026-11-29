import {
  AttendanceRecord,
  AttendanceSession,
  ClassGroup,
  Student,
  Subject,
  SubjectPart,
} from '../types/attendance';
import { calculateStudentAttendanceStats } from './attendanceLogic';

export type OverallAttendanceStandingFilter = 'all' | 'eligible' | 'below_threshold';
export type OverallAttendanceSortMode = 'roll' | 'percentage_asc' | 'percentage_desc' | 'name';
export type OverallAttendanceStanding = 'eligible' | 'below_threshold' | 'no_sessions';

export interface OverallAttendanceListFilters {
  classId?: string; // 'all' or specific classId
  subjectId?: string; // 'all' or specific subjectId
  part?: 'all' | SubjectPart;
  startDate?: string;
  endDate?: string;
  standing?: OverallAttendanceStandingFilter;
  sortBy?: OverallAttendanceSortMode;
  threshold?: number;
}

export interface OverallAttendanceStudentRow {
  studentId: string;
  rollNumber: string;
  registrationNumber: string;
  studentName: string;
  classId: string;
  className: string;
  section: string;
  semester: string;
  totalSessions: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  effectiveAttended: number;
  attendancePercentage: number | null; // null when 0 sessions evaluated
  standing: OverallAttendanceStanding;
  requiredForThreshold: number;
}

export interface OverallAttendanceListResult {
  rows: OverallAttendanceStudentRow[];
  allEvaluatedRows: OverallAttendanceStudentRow[];
  totalStudents: number;
  evaluatedStudentsCount: number;
  eligibleCount: number;
  belowThresholdCount: number;
  noSessionsCount: number;
  averageOverallPercentage: number;
  totalMatchingSessions: number;
  dateScopeLabel: string;
  threshold: number;
}

export const DEFAULT_OVERALL_ATTENDANCE_THRESHOLD = 75;

export function buildOverallAttendanceDateScopeLabel(filters: OverallAttendanceListFilters): string {
  if (filters.startDate && filters.endDate) {
    return filters.startDate === filters.endDate
      ? filters.startDate
      : `${filters.startDate} to ${filters.endDate}`;
  }
  if (filters.startDate) return `From ${filters.startDate}`;
  if (filters.endDate) return `Until ${filters.endDate}`;
  return 'All Recorded Dates';
}

export function buildOverallAttendanceList(params: {
  subjects: Subject[];
  classes: ClassGroup[];
  students: Student[];
  sessions: AttendanceSession[];
  records: AttendanceRecord[];
  filters?: OverallAttendanceListFilters;
}): OverallAttendanceListResult {
  const { subjects, classes, students, sessions, records, filters = {} } = params;
  const threshold = filters.threshold ?? DEFAULT_OVERALL_ATTENDANCE_THRESHOLD;
  const classFilter = filters.classId || 'all';
  const subjectFilter = filters.subjectId || 'all';
  const partFilter = filters.part || 'all';
  const standingFilter: OverallAttendanceStandingFilter = filters.standing || 'all';
  const sortBy: OverallAttendanceSortMode = filters.sortBy || 'roll';

  const classMap = new Map(classes.map(c => [c.id, c]));
  const subjectMap = new Map(subjects.map(s => [s.id, s]));
  const selectedSubject = subjectFilter !== 'all' ? subjectMap.get(subjectFilter) : undefined;

  // 1. Filter sessions by subject, part, class, and date range
  const matchingSessions = sessions.filter(s => {
    if (subjectFilter !== 'all' && s.subjectId !== subjectFilter) return false;
    if (classFilter !== 'all' && s.classId !== classFilter) return false;
    if (partFilter !== 'all' && (s.part || 'theory') !== partFilter) return false;
    if (filters.startDate && s.date < filters.startDate) return false;
    if (filters.endDate && s.date > filters.endDate) return false;
    return true;
  });

  // 2. Determine target active students matching class & subject class scope
  const targetStudents = students.filter(stu => {
    if (stu.status === 'inactive') return false;
    if (classFilter !== 'all' && stu.classId !== classFilter) return false;
    if (selectedSubject && stu.classId !== selectedSubject.classId) return false;
    return true;
  });

  // Group matching sessions by classId for fast accurate per-student evaluation
  const sessionsByClass = new Map<string, AttendanceSession[]>();
  for (const sess of matchingSessions) {
    const arr = sessionsByClass.get(sess.classId);
    if (arr) {
      arr.push(sess);
    } else {
      sessionsByClass.set(sess.classId, [sess]);
    }
  }

  // 3. Compute overall attendance percentage per student
  const allEvaluatedRows: OverallAttendanceStudentRow[] = targetStudents.map(student => {
    const cls = classMap.get(student.classId);
    const studentClassSessions = sessionsByClass.get(student.classId) || [];
    const stats = calculateStudentAttendanceStats(student, studentClassSessions, records, threshold);

    const hasSessions = stats.totalSessions > 0;
    const effectiveAttended =
      Math.round((stats.present + stats.late * 0.75 + stats.excused) * 100) / 100;
    const percentage = hasSessions ? stats.attendancePercentage : null;

    let standing: OverallAttendanceStanding = 'no_sessions';
    let requiredForThreshold = 0;
    if (hasSessions && percentage !== null) {
      if (percentage < threshold) {
        standing = 'below_threshold';
        const targetRatio = threshold / 100;
        const numerator = targetRatio * stats.totalSessions - effectiveAttended;
        const denominator = 1 - targetRatio;
        requiredForThreshold = denominator > 0 ? Math.max(1, Math.ceil(numerator / denominator)) : 0;
      } else {
        standing = 'eligible';
      }
    }

    return {
      studentId: student.id,
      rollNumber: student.rollNumber,
      registrationNumber: student.registrationNumber || '',
      studentName: student.name,
      classId: student.classId,
      className: cls?.name || 'Class',
      section: cls?.section || '',
      semester: student.semester || cls?.semester || '',
      totalSessions: stats.totalSessions,
      present: stats.present,
      absent: stats.absent,
      late: stats.late,
      excused: stats.excused,
      effectiveAttended,
      attendancePercentage: percentage,
      standing,
      requiredForThreshold,
    };
  });

  // 4. Filter by standing
  const filteredRows = allEvaluatedRows.filter(row => {
    if (standingFilter === 'eligible') return row.standing === 'eligible';
    if (standingFilter === 'below_threshold') return row.standing === 'below_threshold';
    return true;
  });

  // 5. Sort rows deterministically
  const sortedRows = [...filteredRows].sort((a, b) => {
    if (sortBy === 'percentage_asc' || sortBy === 'percentage_desc') {
      const aHas = a.attendancePercentage !== null;
      const bHas = b.attendancePercentage !== null;
      if (aHas !== bHas) return aHas ? -1 : 1;
      if (aHas && bHas && a.attendancePercentage !== b.attendancePercentage) {
        return sortBy === 'percentage_asc'
          ? a.attendancePercentage! - b.attendancePercentage!
          : b.attendancePercentage! - a.attendancePercentage!;
      }
    } else if (sortBy === 'name') {
      const nameCmp = a.studentName.localeCompare(b.studentName);
      if (nameCmp !== 0) return nameCmp;
    }

    const rollCmp = a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true });
    if (rollCmp !== 0) return rollCmp;
    return a.studentName.localeCompare(b.studentName);
  });

  const evaluatedRows = allEvaluatedRows.filter(r => r.attendancePercentage !== null);
  const eligibleCount = evaluatedRows.filter(r => r.standing === 'eligible').length;
  const belowThresholdCount = evaluatedRows.filter(r => r.standing === 'below_threshold').length;
  const noSessionsCount = allEvaluatedRows.length - evaluatedRows.length;

  const averageOverallPercentage =
    evaluatedRows.length > 0
      ? Math.round(
          (evaluatedRows.reduce((sum, r) => sum + (r.attendancePercentage || 0), 0) /
            evaluatedRows.length) *
            10
        ) / 10
      : 0;

  return {
    rows: sortedRows,
    allEvaluatedRows,
    totalStudents: allEvaluatedRows.length,
    evaluatedStudentsCount: evaluatedRows.length,
    eligibleCount,
    belowThresholdCount,
    noSessionsCount,
    averageOverallPercentage,
    totalMatchingSessions: matchingSessions.length,
    dateScopeLabel: buildOverallAttendanceDateScopeLabel(filters),
    threshold,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportOverallAttendanceListToCSV(
  result: OverallAttendanceListResult,
  meta: {
    subjectLabel: string;
    partLabel: string;
    classLabel: string;
  }
): string {
  const lines: string[] = [
    `# Overall Student Attendance Percentage List`,
    `# Subject: ${meta.subjectLabel}`,
    `# Course Part: ${meta.partLabel}`,
    `# Class / Batch: ${meta.classLabel}`,
    `# Date Scope: ${result.dateScopeLabel}`,
    `# Threshold: ${result.threshold}%`,
    [
      '#',
      'Roll Number',
      'Registration Number',
      'Student Name',
      'Class / Semester',
      'Sessions Held',
      'Present',
      'Absent',
      'Late',
      'Excused',
      'Overall Attendance %',
      'Standing',
    ]
      .map(escapeCsvCell)
      .join(','),
  ];

  result.rows.forEach((row, index) => {
    const pctText =
      row.attendancePercentage !== null ? `${row.attendancePercentage}%` : 'No Sessions';
    const standingText =
      row.standing === 'eligible'
        ? `Eligible (>=${result.threshold}%)`
        : row.standing === 'below_threshold'
        ? `Below ${result.threshold}%`
        : 'No Data';

    lines.push(
      [
        index + 1,
        row.rollNumber,
        row.registrationNumber || '-',
        row.studentName,
        row.className,
        row.totalSessions,
        row.present,
        row.absent,
        row.late,
        row.excused,
        pctText,
        standingText,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  return lines.join('\n');
}
