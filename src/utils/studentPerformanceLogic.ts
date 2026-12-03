import {
  AttendanceRecord,
  AttendanceSession,
  ClassGroup,
  ClassTest,
  ClassTestAttendanceStatus,
  CourseworkAssignment,
  MidExamAttendanceStatus,
  MidExamConfig,
  Student,
  StudentAssignmentEvaluation,
  StudentClassTestMark,
  StudentContinuousAssessmentMark,
  StudentMidExamMark,
  Subject,
  SubjectAssignment,
  SubjectPart,
  User,
} from '../types/attendance';
import { calculateStudentAttendanceStats } from './attendanceLogic';
import { summarizeStudentClassTestMarks } from './classTestLogic';
import { getBtebContinuousMarkDistribution } from './continuousAssessmentLogic';
import {
  createEmptyGradeCounts,
  GRADE_BANDS,
  GradeBucket,
  GradeDistributionItem,
  resolveLetterGrade,
  round2,
} from './gradingUtils';

export type PerformanceSegment = 'all' | 'top_performers' | 'on_track' | 'at_risk';

export type PerformanceSortKey =
  | 'roll'
  | 'composite'
  | 'attendance'
  | 'assignments'
  | 'classTest'
  | 'midExam'
  | 'continuous';

export interface ScopedSubjectPartOption {
  key: string; // `${subjectId}::${part}`
  subject: Subject;
  part: SubjectPart;
  classGroup?: ClassGroup;
  label: string;
}

export interface StudentClassTestBreakdownItem {
  classTestId: string;
  title: string;
  testDate: string;
  obtained: number | null;
  fullMarks: number;
  status: ClassTestAttendanceStatus | 'pending';
}

export interface StudentSubjectPartPerformance {
  key: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  classId: string;
  className: string;
  semester: string;
  part: SubjectPart;
  sessionsCount: number;
  attendedEffective: number;
  attendancePct: number | null;
  assignmentsTotal: number;
  assignmentsGraded: number;
  assignmentsObtained: number;
  assignmentsMax: number;
  assignmentsPct: number | null;
  classTestsTotal: number;
  classTestsRecorded: number;
  classTestsObtained: number | null;
  classTestsMax: number;
  classTestsPct: number | null;
  classTestsBreakdown: StudentClassTestBreakdownItem[];
  midExamHasData: boolean;
  midExamStatus: MidExamAttendanceStatus | 'pending';
  midExamObtained: number | null;
  midExamFullMarks: number;
  midExamPassMarks: number;
  midExamPassed: boolean | null;
  midExamPct: number | null;
  continuousType: 'TC' | 'PC';
  continuousHasRecord: boolean;
  continuousFinalMarks: number | null;
  continuousMaxMarks: number;
  continuousPct: number | null;
  compositePct: number | null;
  grade: GradeBucket | null;
  evaluatedPillarsCount: number;
}

export interface StudentPerformanceRow {
  student: Student;
  classGroup?: ClassGroup;
  attendancePct: number | null;
  attendedEffective: number;
  totalSessions: number;
  assignmentsPct: number | null;
  assignmentsObtained: number;
  assignmentsMax: number;
  assignmentsGraded: number;
  assignmentsTotal: number;
  classTestsPct: number | null;
  classTestsObtained: number | null;
  classTestsMax: number;
  classTestsRecorded: number;
  classTestsTotal: number;
  midExamPct: number | null;
  midExamObtained: number | null;
  midExamMax: number;
  midExamFailedCount: number;
  continuousPct: number | null;
  continuousObtained: number | null;
  continuousMax: number;
  continuousTypeLabel: string;
  compositePct: number | null;
  grade: GradeBucket | null;
  evaluatedPillarsCount: number;
  segment: Exclude<PerformanceSegment, 'all'> | 'pending';
  riskReasons: string[];
  subjectBreakdowns: StudentSubjectPartPerformance[];
}

export interface ComponentAverageSummary {
  key: 'attendance' | 'assignments' | 'classTest' | 'midExam' | 'continuous';
  label: string;
  shortLabel: string;
  averagePct: number | null;
  evaluatedCount: number;
}

export interface SubjectPerformanceSummaryCard {
  key: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  part: SubjectPart;
  className: string;
  studentsCount: number;
  compositeAvgPct: number | null;
  attendanceAvgPct: number | null;
  atRiskCount: number;
}

export interface StudentPerformanceDashboardSummary {
  scopedSubjectParts: ScopedSubjectPartOption[];
  scopedClasses: ClassGroup[];
  allStudentRows: StudentPerformanceRow[];
  filteredStudentRows: StudentPerformanceRow[];
  kpis: {
    totalStudents: number;
    evaluatedStudentsCount: number;
    classCompositeAvgPct: number | null;
    classCompositeGrade: GradeBucket | null;
    attendanceAvgPct: number | null;
    attendanceCompliantCount: number;
    attendanceEvaluatedCount: number;
    courseworkAndCtAvgPct: number | null;
    atRiskCount: number;
    topPerformersCount: number;
    onTrackCount: number;
  };
  gradeDistribution: GradeDistributionItem[];
  componentAverages: ComponentAverageSummary[];
  subjectSummaries: SubjectPerformanceSummaryCard[];
  topPerformers: StudentPerformanceRow[];
  atRiskStudents: StudentPerformanceRow[];
}

export interface BuildStudentPerformanceParams {
  currentUser: User | null;
  subjects: Subject[];
  classes: ClassGroup[];
  assignments: SubjectAssignment[];
  students: Student[];
  sessions: AttendanceSession[];
  records: AttendanceRecord[];
  courseworkAssignments: CourseworkAssignment[];
  studentEvaluations: StudentAssignmentEvaluation[];
  classTests: ClassTest[];
  classTestMarks: StudentClassTestMark[];
  midExamConfigs: MidExamConfig[];
  midExamMarks: StudentMidExamMark[];
  continuousAssessmentMarks: StudentContinuousAssessmentMark[];
  selectedSubjectPartKey?: string;
  selectedClassId?: string;
  segment?: PerformanceSegment;
  searchQuery?: string;
  sortBy?: PerformanceSortKey;
  sortDir?: 'asc' | 'desc';
}

const CORE_PILLAR_WEIGHTS = {
  attendance: 0.2,
  assignments: 0.2,
  classTest: 0.25,
  midExam: 0.35,
} as const;

export function makeSubjectPartKey(subjectId: string, part: SubjectPart): string {
  return `${subjectId}::${part}`;
}

export function getScopedSubjectPartsForUser(params: {
  currentUser: User | null;
  subjects: Subject[];
  classes: ClassGroup[];
  assignments: SubjectAssignment[];
}): ScopedSubjectPartOption[] {
  const { currentUser, subjects, classes, assignments } = params;
  if (!currentUser) return [];

  const classMap = new Map(classes.map(c => [c.id, c]));
  const subjectMap = new Map(subjects.map(s => [s.id, s]));
  const seenKeys = new Set<string>();
  const options: ScopedSubjectPartOption[] = [];

  if (currentUser.role === 'admin') {
    subjects.forEach(subject => {
      const dist = getBtebContinuousMarkDistribution(subject);
      const parts: SubjectPart[] = [];
      if (dist.theoryContinuousMax > 0 || dist.practicalContinuousMax === 0) {
        parts.push('theory');
      }
      if (dist.practicalContinuousMax > 0) {
        parts.push('practical');
      }
      parts.forEach(part => {
        const key = makeSubjectPartKey(subject.id, part);
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        const classGroup = classMap.get(subject.classId);
        options.push({
          key,
          subject,
          part,
          classGroup,
          label: `${subject.code} — ${subject.name} (${part === 'practical' ? 'Practical' : 'Theory'})`,
        });
      });
    });
  } else {
    assignments
      .filter(a => a.teacherId === currentUser.id)
      .forEach(asg => {
        const subject = subjectMap.get(asg.subjectId);
        if (!subject) return;
        const part: SubjectPart = asg.part || 'theory';
        const key = makeSubjectPartKey(subject.id, part);
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        const classGroup = classMap.get(subject.classId);
        options.push({
          key,
          subject,
          part,
          classGroup,
          label: `${subject.code} — ${subject.name} (${part === 'practical' ? 'Practical' : 'Theory'})`,
        });
      });
  }

  return options.sort((a, b) => {
    const codeDiff = a.subject.code.localeCompare(b.subject.code, undefined, { numeric: true });
    if (codeDiff !== 0) return codeDiff;
    return a.part.localeCompare(b.part);
  });
}

function computeNormalizedComposite(params: {
  attendancePct: number | null;
  assignmentsPct: number | null;
  classTestsPct: number | null;
  midExamPct: number | null;
  continuousPct: number | null;
}): { compositePct: number | null; evaluatedPillarsCount: number } {
  const { attendancePct, assignmentsPct, classTestsPct, midExamPct, continuousPct } = params;

  const entries: Array<{ value: number; weight: number }> = [];
  if (attendancePct !== null) {
    entries.push({ value: attendancePct, weight: CORE_PILLAR_WEIGHTS.attendance });
  }
  if (assignmentsPct !== null) {
    entries.push({ value: assignmentsPct, weight: CORE_PILLAR_WEIGHTS.assignments });
  }
  if (classTestsPct !== null) {
    entries.push({ value: classTestsPct, weight: CORE_PILLAR_WEIGHTS.classTest });
  }
  if (midExamPct !== null) {
    entries.push({ value: midExamPct, weight: CORE_PILLAR_WEIGHTS.midExam });
  }

  if (entries.length > 0) {
    const totalWeight = entries.reduce((sum, e) => sum + e.weight, 0);
    const weightedSum = entries.reduce((sum, e) => sum + e.value * e.weight, 0);
    return {
      compositePct: round2(Math.min(100, Math.max(0, weightedSum / totalWeight))),
      evaluatedPillarsCount: entries.length,
    };
  }

  if (continuousPct !== null) {
    return {
      compositePct: round2(Math.min(100, Math.max(0, continuousPct))),
      evaluatedPillarsCount: 1,
    };
  }

  return { compositePct: null, evaluatedPillarsCount: 0 };
}

export function buildStudentPerformanceDashboard(
  params: BuildStudentPerformanceParams
): StudentPerformanceDashboardSummary {
  const {
    currentUser,
    subjects,
    classes,
    assignments,
    students,
    sessions,
    records,
    courseworkAssignments,
    studentEvaluations,
    classTests,
    classTestMarks,
    midExamConfigs,
    midExamMarks,
    continuousAssessmentMarks,
    selectedSubjectPartKey = 'all',
    selectedClassId = 'all',
    segment = 'all',
    searchQuery = '',
    sortBy = 'roll',
    sortDir = 'asc',
  } = params;

  const scopedSubjectParts = getScopedSubjectPartsForUser({
    currentUser,
    subjects,
    classes,
    assignments,
  });

  const classMap = new Map(classes.map(c => [c.id, c]));
  const scopedClassIds = new Set(scopedSubjectParts.map(sp => sp.subject.classId));
  const scopedClasses = classes
    .filter(c => scopedClassIds.has(c.id))
    .sort((a, b) => a.semester.localeCompare(b.semester, undefined, { numeric: true }));

  const activeSubjectParts =
    selectedSubjectPartKey !== 'all'
      ? scopedSubjectParts.filter(sp => sp.key === selectedSubjectPartKey)
      : scopedSubjectParts;

  const activeClassIds = new Set(activeSubjectParts.map(sp => sp.subject.classId));

  const targetStudents = students
    .filter(stu => {
      if (!activeClassIds.has(stu.classId)) return false;
      if (selectedClassId !== 'all' && stu.classId !== selectedClassId) return false;
      return true;
    })
    .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));

  // Pre-compute Class Test aggregates for each active subject part
  const classTestSummaryByPartKey = new Map<
    string,
    ReturnType<typeof summarizeStudentClassTestMarks>
  >();

  activeSubjectParts.forEach(sp => {
    const partStudents = targetStudents.filter(s => s.classId === sp.subject.classId);
    const partTests = classTests.filter(
      ct => ct.subjectId === sp.subject.id && (ct.part || 'theory') === sp.part
    );
    const partMarks = classTestMarks.filter(
      m => m.subjectId === sp.subject.id && (m.part || 'theory') === sp.part
    );
    classTestSummaryByPartKey.set(
      sp.key,
      summarizeStudentClassTestMarks({
        classTests: partTests,
        classTestMarks: partMarks,
        students: partStudents,
        subjectId: sp.subject.id,
        part: sp.part,
        semester: sp.subject.semester,
      })
    );
  });

  const evalByCwAndStu = new Map<string, StudentAssignmentEvaluation>();
  studentEvaluations.forEach(ev => {
    evalByCwAndStu.set(`${ev.courseworkId}__${ev.studentId}`, ev);
  });

  const midConfigByPartKey = new Map<string, MidExamConfig>();
  midExamConfigs.forEach(cfg => {
    midConfigByPartKey.set(makeSubjectPartKey(cfg.subjectId, cfg.part || 'theory'), cfg);
  });

  const midMarkByPartAndStu = new Map<string, StudentMidExamMark>();
  midExamMarks.forEach(m => {
    midMarkByPartAndStu.set(`${m.subjectId}__${m.part || 'theory'}__${m.studentId}`, m);
  });

  const caMarkBySubTypeAndStu = new Map<string, StudentContinuousAssessmentMark>();
  continuousAssessmentMarks.forEach(m => {
    caMarkBySubTypeAndStu.set(`${m.subjectId}__${m.assessmentType}__${m.studentId}`, m);
  });

  const allStudentRows: StudentPerformanceRow[] = targetStudents.map(student => {
    const classGroup = classMap.get(student.classId);
    const studentSubjectParts = activeSubjectParts.filter(
      sp => sp.subject.classId === student.classId
    );

    let totalSessions = 0;
    let attendedEffective = 0;
    let assignmentsTotal = 0;
    let assignmentsGraded = 0;
    let assignmentsObtained = 0;
    let assignmentsMax = 0;
    let classTestsTotal = 0;
    let classTestsRecorded = 0;
    let classTestsObtainedSum = 0;
    let classTestsMaxSum = 0;
    let hasAnyClassTestsData = false;
    let midExamObtainedSum = 0;
    let midExamMaxSum = 0;
    let hasAnyMidExamData = false;
    let midExamFailedCount = 0;
    let continuousObtainedSum = 0;
    let continuousMaxSum = 0;
    let hasAnyContinuousData = false;
    const continuousTypesSeen = new Set<'TC' | 'PC'>();

    const subjectBreakdowns: StudentSubjectPartPerformance[] = studentSubjectParts.map(sp => {
      const partSessions = sessions.filter(
        s =>
          s.subjectId === sp.subject.id &&
          s.classId === student.classId &&
          (s.part || 'theory') === sp.part
      );
      const attStats = calculateStudentAttendanceStats(student, partSessions, records);
      const stuAttPct = attStats.totalSessions > 0 ? attStats.attendancePercentage : null;
      const stuEffective = round2(attStats.present + attStats.late * 0.75 + attStats.excused);

      totalSessions += attStats.totalSessions;
      attendedEffective += stuEffective;

      // Assignments
      const partCoursework = courseworkAssignments.filter(
        cw =>
          cw.subjectId === sp.subject.id &&
          cw.classId === student.classId &&
          (cw.part || 'theory') === sp.part
      );
      let subCwGraded = 0;
      let subCwObtained = 0;
      let subCwMax = 0;
      partCoursework.forEach(cw => {
        const ev = evalByCwAndStu.get(`${cw.id}__${student.id}`);
        if (ev && typeof ev.marksObtained === 'number' && Number.isFinite(ev.marksObtained)) {
          subCwGraded++;
          subCwObtained += Math.max(0, Math.min(cw.maxMarks, ev.marksObtained));
          subCwMax += cw.maxMarks;
        }
      });
      const subCwPct =
        subCwMax > 0 ? round2(Math.min(100, (subCwObtained / subCwMax) * 100)) : null;

      assignmentsTotal += partCoursework.length;
      assignmentsGraded += subCwGraded;
      assignmentsObtained += subCwObtained;
      assignmentsMax += subCwMax;

      // Class Tests (Cumulative Sum)
      const ctAgg = classTestSummaryByPartKey.get(sp.key)?.byStudentId[student.id];
      const subCtTestsTotal = ctAgg?.activeTestsCount || 0;
      const subCtRecorded = ctAgg?.recordedTestsCount || 0;
      const hasStudentCtMarks = Boolean(ctAgg && ctAgg.hasRecordedMarks && subCtRecorded > 0);
      const subCtObtained = hasStudentCtMarks ? ctAgg!.totalObtained : null;
      const subCtMax = ctAgg?.totalFullMarks || 0;
      const subCtPct = hasStudentCtMarks ? ctAgg!.percentage : null;

      if (hasStudentCtMarks && subCtMax > 0) {
        hasAnyClassTestsData = true;
        classTestsTotal += subCtTestsTotal;
        classTestsRecorded += subCtRecorded;
        classTestsObtainedSum += subCtObtained ?? 0;
        classTestsMaxSum += subCtMax;
      }

      // Mid Exam
      const midCfg = midConfigByPartKey.get(sp.key);
      const midMark = midMarkByPartAndStu.get(`${sp.subject.id}__${sp.part}__${student.id}`);
      const midFullMarks = midMark?.fullMarks || midCfg?.fullMarks || 30;
      const midPassMarks = midCfg?.passMarks ?? round2(midFullMarks * 0.4);

      let midStatus: MidExamAttendanceStatus | 'pending' = 'pending';
      let midObtained: number | null = null;
      let midHasData = false;
      let midPassed: boolean | null = null;
      let midPct: number | null = null;

      if (midMark) {
        if (midMark.status === 'absent') {
          midStatus = 'absent';
          midObtained = 0;
          midHasData = true;
          midPassed = false;
          midPct = 0;
        } else if (
          typeof midMark.marksObtained === 'number' &&
          Number.isFinite(midMark.marksObtained)
        ) {
          midStatus = midMark.status;
          midObtained = round2(Math.max(0, Math.min(midFullMarks, midMark.marksObtained)));
          midHasData = true;
          midPassed = midObtained >= midPassMarks;
          midPct = midFullMarks > 0 ? round2((midObtained / midFullMarks) * 100) : null;
        } else {
          midStatus = midMark.status;
        }
      }

      if (midHasData && midObtained !== null && midFullMarks > 0) {
        hasAnyMidExamData = true;
        midExamObtainedSum += midObtained;
        midExamMaxSum += midFullMarks;
        if (midPassed === false) {
          midExamFailedCount++;
        }
      }

      // Continuous Assessment (T.C / P.C)
      const caType: 'TC' | 'PC' = sp.part === 'practical' ? 'PC' : 'TC';
      const caMark = caMarkBySubTypeAndStu.get(`${sp.subject.id}__${caType}__${student.id}`);
      const dist = getBtebContinuousMarkDistribution(sp.subject);
      const caMax =
        caMark?.maxContinuousMarks ||
        (caType === 'PC' ? dist.practicalContinuousMax : dist.theoryContinuousMax);
      const caFinal = caMark ? round2(caMark.finalMarks) : null;
      const caPct =
        caMark && Number.isFinite(caMark.totalPercentage)
          ? round2(caMark.totalPercentage)
          : caFinal !== null && caMax > 0
            ? round2((caFinal / caMax) * 100)
            : null;

      if (caMark && caFinal !== null && caMax > 0) {
        hasAnyContinuousData = true;
        continuousObtainedSum += caFinal;
        continuousMaxSum += caMax;
        continuousTypesSeen.add(caType);
      }

      const subComposite = computeNormalizedComposite({
        attendancePct: stuAttPct,
        assignmentsPct: subCwPct,
        classTestsPct: subCtPct,
        midExamPct: midPct,
        continuousPct: caPct,
      });

      return {
        key: sp.key,
        subjectId: sp.subject.id,
        subjectCode: sp.subject.code,
        subjectName: sp.subject.name,
        classId: sp.subject.classId,
        className: sp.classGroup?.name || classGroup?.name || 'Batch',
        semester: sp.subject.semester,
        part: sp.part,
        sessionsCount: attStats.totalSessions,
        attendedEffective: stuEffective,
        attendancePct: stuAttPct,
        assignmentsTotal: partCoursework.length,
        assignmentsGraded: subCwGraded,
        assignmentsObtained: round2(subCwObtained),
        assignmentsMax: round2(subCwMax),
        assignmentsPct: subCwPct,
        classTestsTotal: subCtTestsTotal,
        classTestsRecorded: subCtRecorded,
        classTestsObtained: subCtObtained,
        classTestsMax: subCtMax,
        classTestsPct: subCtPct,
        classTestsBreakdown: (ctAgg?.perTest || [])
          .filter(t => t.isActiveTest || t.obtained !== null)
          .map(t => ({
            classTestId: t.classTestId,
            title: t.title,
            testDate: t.testDate,
            obtained: t.obtained,
            fullMarks: t.fullMarks,
            status: t.status,
          })),
        midExamHasData: midHasData,
        midExamStatus: midStatus,
        midExamObtained: midObtained,
        midExamFullMarks: midFullMarks,
        midExamPassMarks: midPassMarks,
        midExamPassed: midPassed,
        midExamPct: midPct,
        continuousType: caType,
        continuousHasRecord: Boolean(caMark),
        continuousFinalMarks: caFinal,
        continuousMaxMarks: caMax,
        continuousPct: caPct,
        compositePct: subComposite.compositePct,
        grade: subComposite.compositePct !== null ? resolveLetterGrade(subComposite.compositePct) : null,
        evaluatedPillarsCount: subComposite.evaluatedPillarsCount,
      };
    });

    const attendancePct =
      totalSessions > 0
        ? round2(Math.min(100, (attendedEffective / totalSessions) * 100))
        : null;
    const assignmentsPct =
      assignmentsMax > 0
        ? round2(Math.min(100, (assignmentsObtained / assignmentsMax) * 100))
        : null;
    const classTestsPct =
      hasAnyClassTestsData && classTestsMaxSum > 0
        ? round2(Math.min(100, (classTestsObtainedSum / classTestsMaxSum) * 100))
        : null;
    const midExamPct =
      hasAnyMidExamData && midExamMaxSum > 0
        ? round2(Math.min(100, (midExamObtainedSum / midExamMaxSum) * 100))
        : null;
    const continuousPct =
      hasAnyContinuousData && continuousMaxSum > 0
        ? round2(Math.min(100, (continuousObtainedSum / continuousMaxSum) * 100))
        : null;

    const { compositePct, evaluatedPillarsCount } = computeNormalizedComposite({
      attendancePct,
      assignmentsPct,
      classTestsPct,
      midExamPct,
      continuousPct,
    });

    const grade = compositePct !== null ? resolveLetterGrade(compositePct) : null;

    const riskReasons: string[] = [];
    if (attendancePct !== null && attendancePct < 75) {
      riskReasons.push(`Attendance ${attendancePct}% (<75%)`);
    }
    if (midExamFailedCount > 0) {
      riskReasons.push(
        midExamFailedCount === 1 ? 'Mid Exam Failed' : `${midExamFailedCount} Mid Exams Failed`
      );
    }
    if (classTestsPct !== null && classTestsPct < 40) {
      riskReasons.push(`Class Tests ${classTestsPct}% (<40%)`);
    }
    if (assignmentsPct !== null && assignmentsPct < 40) {
      riskReasons.push(`Assignments ${assignmentsPct}% (<40%)`);
    }
    if (compositePct !== null && compositePct < 50) {
      riskReasons.push(`Composite ${compositePct}% (<50%)`);
    }

    let rowSegment: StudentPerformanceRow['segment'] = 'pending';
    if (compositePct === null && riskReasons.length === 0) {
      rowSegment = 'pending';
    } else if (riskReasons.length > 0) {
      rowSegment = 'at_risk';
    } else if ((compositePct ?? 0) >= 80 && evaluatedPillarsCount >= 2) {
      rowSegment = 'top_performers';
    } else {
      rowSegment = 'on_track';
    }

    const continuousTypeLabel =
      continuousTypesSeen.size === 2
        ? 'T.C + P.C'
        : continuousTypesSeen.has('PC')
          ? 'P.C'
          : 'T.C';

    return {
      student,
      classGroup,
      attendancePct,
      attendedEffective: round2(attendedEffective),
      totalSessions,
      assignmentsPct,
      assignmentsObtained: round2(assignmentsObtained),
      assignmentsMax: round2(assignmentsMax),
      assignmentsGraded,
      assignmentsTotal,
      classTestsPct,
      classTestsObtained: hasAnyClassTestsData ? round2(classTestsObtainedSum) : null,
      classTestsMax: round2(classTestsMaxSum),
      classTestsRecorded,
      classTestsTotal,
      midExamPct,
      midExamObtained: hasAnyMidExamData ? round2(midExamObtainedSum) : null,
      midExamMax: round2(midExamMaxSum),
      midExamFailedCount,
      continuousPct,
      continuousObtained: hasAnyContinuousData ? round2(continuousObtainedSum) : null,
      continuousMax: round2(continuousMaxSum),
      continuousTypeLabel,
      compositePct,
      grade,
      evaluatedPillarsCount,
      segment: rowSegment,
      riskReasons,
      subjectBreakdowns,
    };
  });

  // Search & Segment filtering
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchedSegmentAndSearch = allStudentRows.filter(row => {
    if (segment !== 'all' && row.segment !== segment) return false;
    if (!normalizedQuery) return true;
    return (
      row.student.name.toLowerCase().includes(normalizedQuery) ||
      row.student.rollNumber.toLowerCase().includes(normalizedQuery) ||
      (row.student.registrationNumber || '').toLowerCase().includes(normalizedQuery)
    );
  });

  // Sort
  const dirMultiplier = sortDir === 'desc' ? -1 : 1;
  const filteredStudentRows = [...matchedSegmentAndSearch].sort((a, b) => {
    if (sortBy === 'roll') {
      return (
        a.student.rollNumber.localeCompare(b.student.rollNumber, undefined, { numeric: true }) *
        dirMultiplier
      );
    }
    const getVal = (r: StudentPerformanceRow): number => {
      switch (sortBy) {
        case 'composite':
          return r.compositePct ?? -1;
        case 'attendance':
          return r.attendancePct ?? -1;
        case 'assignments':
          return r.assignmentsPct ?? -1;
        case 'classTest':
          return r.classTestsPct ?? -1;
        case 'midExam':
          return r.midExamPct ?? -1;
        case 'continuous':
          return r.continuousPct ?? -1;
        default:
          return -1;
      }
    };
    const diff = getVal(a) - getVal(b);
    if (diff !== 0) return diff * dirMultiplier;
    return a.student.rollNumber.localeCompare(b.student.rollNumber, undefined, { numeric: true });
  });

  // KPIs computed over allStudentRows in current subject/class scope
  const evaluatedRows = allStudentRows.filter(r => r.compositePct !== null);
  const classCompositeAvgPct =
    evaluatedRows.length > 0
      ? round2(
          evaluatedRows.reduce((sum, r) => sum + (r.compositePct || 0), 0) / evaluatedRows.length
        )
      : null;

  const attendanceRows = allStudentRows.filter(r => r.attendancePct !== null);
  const attendanceAvgPct =
    attendanceRows.length > 0
      ? round2(
          attendanceRows.reduce((sum, r) => sum + (r.attendancePct || 0), 0) /
            attendanceRows.length
        )
      : null;
  const attendanceCompliantCount = attendanceRows.filter(
    r => (r.attendancePct ?? 0) >= 75
  ).length;

  const cwAndCtValues: number[] = [];
  allStudentRows.forEach(r => {
    if (r.assignmentsPct !== null) cwAndCtValues.push(r.assignmentsPct);
    if (r.classTestsPct !== null) cwAndCtValues.push(r.classTestsPct);
  });
  const courseworkAndCtAvgPct =
    cwAndCtValues.length > 0
      ? round2(cwAndCtValues.reduce((sum, v) => sum + v, 0) / cwAndCtValues.length)
      : null;

  const atRiskStudents = allStudentRows
    .filter(r => r.segment === 'at_risk')
    .sort((a, b) => {
      const riskDiff = b.riskReasons.length - a.riskReasons.length;
      if (riskDiff !== 0) return riskDiff;
      return (a.compositePct ?? 999) - (b.compositePct ?? 999);
    });

  const topPerformers = [...allStudentRows]
    .filter(r => r.compositePct !== null)
    .sort((a, b) => {
      const aMulti = a.evaluatedPillarsCount >= 2 ? 1 : 0;
      const bMulti = b.evaluatedPillarsCount >= 2 ? 1 : 0;
      if (aMulti !== bMulti) return bMulti - aMulti;
      const scoreDiff = (b.compositePct ?? -1) - (a.compositePct ?? -1);
      if (scoreDiff !== 0) return scoreDiff;
      return b.evaluatedPillarsCount - a.evaluatedPillarsCount;
    })
    .slice(0, 5);

  const gradeCounts = createEmptyGradeCounts();
  evaluatedRows.forEach(r => {
    if (r.grade) gradeCounts[r.grade]++;
  });
  const gradeDistribution: GradeDistributionItem[] = GRADE_BANDS.map(band => ({
    grade: band.grade,
    rangeLabel: band.rangeLabel,
    count: gradeCounts[band.grade],
    percentage:
      evaluatedRows.length > 0
        ? round2((gradeCounts[band.grade] / evaluatedRows.length) * 100)
        : 0,
  }));

  const calcAvg = (getter: (r: StudentPerformanceRow) => number | null) => {
    const vals = allStudentRows.map(getter).filter((v): v is number => v !== null);
    return {
      averagePct: vals.length > 0 ? round2(vals.reduce((s, v) => s + v, 0) / vals.length) : null,
      evaluatedCount: vals.length,
    };
  };

  const attComp = calcAvg(r => r.attendancePct);
  const asgComp = calcAvg(r => r.assignmentsPct);
  const ctComp = calcAvg(r => r.classTestsPct);
  const midComp = calcAvg(r => r.midExamPct);
  const caComp = calcAvg(r => r.continuousPct);

  const componentAverages: ComponentAverageSummary[] = [
    { key: 'attendance', label: 'Attendance', shortLabel: 'Attend.', ...attComp },
    { key: 'assignments', label: 'Assignments', shortLabel: 'Tasks', ...asgComp },
    { key: 'classTest', label: 'Class Tests (Sum)', shortLabel: 'CTs', ...ctComp },
    { key: 'midExam', label: 'Mid Exam', shortLabel: 'Mid', ...midComp },
    { key: 'continuous', label: 'Continuous (T.C/P.C)', shortLabel: 'T.C/P.C', ...caComp },
  ];

  // Subject Summaries across activeSubjectParts
  const subjectSummaries: SubjectPerformanceSummaryCard[] = activeSubjectParts.map(sp => {
    const partStudentRows = allStudentRows
      .map(r => ({
        row: r,
        sub: r.subjectBreakdowns.find(b => b.key === sp.key),
      }))
      .filter((x): x is { row: StudentPerformanceRow; sub: StudentSubjectPartPerformance } =>
        Boolean(x.sub)
      );

    const compVals = partStudentRows
      .map(x => x.sub.compositePct)
      .filter((v): v is number => v !== null);
    const attVals = partStudentRows
      .map(x => x.sub.attendancePct)
      .filter((v): v is number => v !== null);

    const subAtRiskCount = partStudentRows.filter(({ sub }) => {
      const lowAtt = sub.attendancePct !== null && sub.attendancePct < 75;
      const failedMid = sub.midExamPassed === false;
      const lowComp = sub.compositePct !== null && sub.compositePct < 50;
      return lowAtt || failedMid || lowComp;
    }).length;

    return {
      key: sp.key,
      subjectId: sp.subject.id,
      subjectCode: sp.subject.code,
      subjectName: sp.subject.name,
      part: sp.part,
      className: sp.classGroup?.name || 'Batch',
      studentsCount: partStudentRows.length,
      compositeAvgPct:
        compVals.length > 0 ? round2(compVals.reduce((s, v) => s + v, 0) / compVals.length) : null,
      attendanceAvgPct:
        attVals.length > 0 ? round2(attVals.reduce((s, v) => s + v, 0) / attVals.length) : null,
      atRiskCount: subAtRiskCount,
    };
  });

  return {
    scopedSubjectParts,
    scopedClasses,
    allStudentRows,
    filteredStudentRows,
    kpis: {
      totalStudents: allStudentRows.length,
      evaluatedStudentsCount: evaluatedRows.length,
      classCompositeAvgPct,
      classCompositeGrade:
        classCompositeAvgPct !== null ? resolveLetterGrade(classCompositeAvgPct) : null,
      attendanceAvgPct,
      attendanceCompliantCount,
      attendanceEvaluatedCount: attendanceRows.length,
      courseworkAndCtAvgPct,
      atRiskCount: atRiskStudents.length,
      topPerformersCount: allStudentRows.filter(r => r.segment === 'top_performers').length,
      onTrackCount: allStudentRows.filter(r => r.segment === 'on_track').length,
    },
    gradeDistribution,
    componentAverages,
    subjectSummaries,
    topPerformers,
    atRiskStudents,
  };
}

export function exportStudentPerformanceToCSV(params: {
  rows: StudentPerformanceRow[];
  scopeLabel: string;
}): string {
  const { rows, scopeLabel } = params;
  const header = [
    `# Student Academic Performance Dashboard (${scopeLabel})`,
    `# Exported At: ${new Date().toISOString()} | Total Students: ${rows.length}`,
    'Roll No,Registration No,Student Name,Batch,Attendance %,Assignments,Class Tests Sum,Mid Exam,Continuous (T.C/P.C),Composite %,Grade,Standing,Risk Flags',
  ];

  const lines = rows.map(r => {
    const attText = r.attendancePct !== null ? `${r.attendancePct}%` : '-';
    const asgText =
      r.assignmentsMax > 0
        ? `${r.assignmentsObtained}/${r.assignmentsMax} (${r.assignmentsPct}%)`
        : '-';
    const ctText =
      r.classTestsObtained !== null && r.classTestsMax > 0
        ? `${r.classTestsObtained}/${r.classTestsMax} (${r.classTestsPct}%)`
        : '-';
    const midText =
      r.midExamObtained !== null && r.midExamMax > 0
        ? `${r.midExamObtained}/${r.midExamMax} (${r.midExamPct}%)`
        : '-';
    const caText =
      r.continuousObtained !== null && r.continuousMax > 0
        ? `${r.continuousObtained}/${r.continuousMax} (${r.continuousPct}%)`
        : '-';
    const compText = r.compositePct !== null ? `${r.compositePct}%` : '-';
    const standing =
      r.segment === 'at_risk'
        ? 'Needs Attention'
        : r.segment === 'top_performers'
          ? 'Top Performer'
          : r.segment === 'on_track'
            ? 'On Track'
            : 'Pending Data';

    return [
      `"${r.student.rollNumber}"`,
      `"${r.student.registrationNumber || '-'}"`,
      `"${r.student.name.replace(/"/g, '""')}"`,
      `"${(r.classGroup?.name || '-').replace(/"/g, '""')}"`,
      `"${attText}"`,
      `"${asgText}"`,
      `"${ctText}"`,
      `"${midText}"`,
      `"${caText}"`,
      `"${compText}"`,
      `"${r.grade || '-'}"`,
      `"${standing}"`,
      `"${r.riskReasons.join('; ').replace(/"/g, '""') || 'None'}"`,
    ].join(',');
  });

  return [...header, ...lines].join('\n');
}
