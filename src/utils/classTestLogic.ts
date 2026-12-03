import {
  ClassGroup,
  ClassTest,
  ClassTestAttendanceStatus,
  Student,
  StudentClassTestMark,
  Subject,
  SubjectAssignment,
  SubjectPart,
  User,
} from '../types/attendance';
import {
  createEmptyGradeCounts,
  GRADE_BANDS,
  GradeDistributionItem,
  resolveLetterGrade,
  round2,
} from './gradingUtils';

export const DEFAULT_CLASS_TEST_FULL_MARKS = 20;
export const DEFAULT_CLASS_TEST_PASS_RATIO = 0.4;

export interface ClassTestDraftEntry {
  status: ClassTestAttendanceStatus;
  marksInput: string;
  remarks: string;
}

export interface ClassTestValidationResult {
  valid: boolean;
  error?: string;
}

export function buildClassTestId(
  semester: string,
  subjectId: string,
  part: SubjectPart,
  uniqueKey?: string
): string {
  const safeSem = semester.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const safeSub = subjectId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const safePart = part === 'practical' ? 'practical' : 'theory';
  const suffix = (uniqueKey || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');
  return `ct-${safeSem}__${safeSub}__${safePart}__${suffix}`;
}

export function buildClassTestMarkId(classTestId: string, studentId: string): string {
  const safeTest = classTestId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const safeStu = studentId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return `ct-mark-${safeTest}__${safeStu}`;
}

export function calculateClassTestPassMarks(fullMarks: number): number {
  if (!Number.isFinite(fullMarks) || fullMarks <= 0) return 0;
  return round2(fullMarks * DEFAULT_CLASS_TEST_PASS_RATIO);
}

export function validateClassTestInput(input: {
  title?: string;
  testDate?: string;
  fullMarks?: number;
  passMarks?: number;
}): ClassTestValidationResult {
  const title = (input.title || '').trim();
  if (!title) {
    return { valid: false, error: 'Class test title is required.' };
  }
  if (title.length > 160) {
    return { valid: false, error: 'Class test title must be 160 characters or fewer.' };
  }
  if (!input.testDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.testDate.trim())) {
    return { valid: false, error: 'Please select a valid class test date.' };
  }
  const fullMarks = Number(input.fullMarks);
  if (!Number.isFinite(fullMarks) || fullMarks <= 0 || fullMarks > 500) {
    return { valid: false, error: 'Class test full marks must be between 1 and 500.' };
  }
  const passMarks = Number(input.passMarks);
  if (!Number.isFinite(passMarks) || passMarks < 0 || passMarks > fullMarks) {
    return {
      valid: false,
      error: `Pass marks must be between 0 and ${fullMarks}.`,
    };
  }
  return { valid: true };
}

export function validateClassTestStudentScore(params: {
  status: ClassTestAttendanceStatus;
  marksObtained: number | null | undefined;
  fullMarks: number;
}): ClassTestValidationResult {
  const { status, marksObtained, fullMarks } = params;
  if (!Number.isFinite(fullMarks) || fullMarks <= 0) {
    return { valid: false, error: 'Class test full marks must be greater than 0.' };
  }
  if (status === 'absent') {
    if (marksObtained !== null && marksObtained !== undefined && Number(marksObtained) > 0) {
      return {
        valid: false,
        error: 'Absent students must receive 0 marks.',
      };
    }
    return { valid: true };
  }
  if (marksObtained === null || marksObtained === undefined) {
    return { valid: true };
  }
  const numeric = Number(marksObtained);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return { valid: false, error: 'Class test marks cannot be negative.' };
  }
  if (numeric > fullMarks) {
    return {
      valid: false,
      error: `Class test marks (${numeric}) cannot exceed full marks (${fullMarks}).`,
    };
  }
  return { valid: true };
}

export function canUserAccessClassTestPart(params: {
  user: User | null;
  subjectId: string;
  part: SubjectPart;
  assignments: SubjectAssignment[];
}): boolean {
  const { user, subjectId, part, assignments } = params;
  if (!user) return false;
  if (user.role === 'admin') return true;
  return assignments.some(
    a =>
      a.teacherId === user.id &&
      a.subjectId === subjectId &&
      (a.part || 'theory') === part
  );
}

export function filterVisibleSubjectsForClassTest(params: {
  user: User | null;
  subjects: Subject[];
  assignments: SubjectAssignment[];
}): Subject[] {
  const { user, subjects, assignments } = params;
  if (!user) return [];
  if (user.role === 'admin') return subjects;
  const assignedIds = new Set(
    assignments.filter(a => a.teacherId === user.id).map(a => a.subjectId)
  );
  return subjects.filter(s => assignedIds.has(s.id));
}

export type QuickClassTestActionMode = 'fill_present' | 'mark_unentered_absent';

export interface QuickClassTestActionResult {
  valid: boolean;
  error?: string;
  updatedCount: number;
  absentCount: number;
  drafts: Record<string, ClassTestDraftEntry>;
}

/**
 * Applies 1-click quick Class Test mark updates:
 * - 'fill_present': Assigns targetMarks to all non-absent target students (keeps absent at 0).
 * - 'mark_unentered_absent': Marks students with blank marksInput as 'absent' with 0 marks.
 */
export function applyQuickFillToClassTestDrafts(params: {
  targetStudentIds: string[];
  allStudentIds: string[];
  currentDrafts: Record<string, ClassTestDraftEntry>;
  fullMarks: number;
  mode: QuickClassTestActionMode;
  targetMarks?: number | null;
}): QuickClassTestActionResult {
  const {
    targetStudentIds,
    allStudentIds,
    currentDrafts,
    fullMarks,
    mode,
    targetMarks,
  } = params;

  if (!Number.isFinite(fullMarks) || fullMarks <= 0) {
    return {
      valid: false,
      error: 'Class test full marks must be greater than 0.',
      updatedCount: 0,
      absentCount: 0,
      drafts: currentDrafts,
    };
  }

  let numericTarget = fullMarks;
  if (mode === 'fill_present') {
    if (targetMarks === null || targetMarks === undefined || !Number.isFinite(Number(targetMarks))) {
      return {
        valid: false,
        error: `Enter a valid mark between 0 and ${fullMarks}.`,
        updatedCount: 0,
        absentCount: 0,
        drafts: currentDrafts,
      };
    }
    numericTarget = Number(targetMarks);
    if (numericTarget < 0 || numericTarget > fullMarks) {
      return {
        valid: false,
        error: `Marks (${numericTarget}) must be between 0 and ${fullMarks}.`,
        updatedCount: 0,
        absentCount: 0,
        drafts: currentDrafts,
      };
    }
  }

  const targetSet = new Set(targetStudentIds);
  const ids = Array.from(new Set([...allStudentIds, ...targetStudentIds]));
  const nextDrafts: Record<string, ClassTestDraftEntry> = {};

  let updatedCount = 0;
  let absentCount = 0;

  ids.forEach(studentId => {
    const existing: ClassTestDraftEntry = currentDrafts[studentId]
      ? { ...currentDrafts[studentId] }
      : { status: 'present', marksInput: '', remarks: '' };

    if (!targetSet.has(studentId)) {
      nextDrafts[studentId] = existing;
      return;
    }

    if (mode === 'fill_present') {
      if (existing.status === 'absent') {
        existing.marksInput = '0';
        absentCount++;
      } else {
        existing.marksInput = String(numericTarget);
        updatedCount++;
      }
    } else {
      const hasEnteredMark = existing.marksInput.trim() !== '';
      if (!hasEnteredMark && existing.status !== 'absent') {
        existing.status = 'absent';
        existing.marksInput = '0';
        absentCount++;
        updatedCount++;
      }
    }

    nextDrafts[studentId] = existing;
  });

  return {
    valid: true,
    updatedCount,
    absentCount,
    drafts: nextDrafts,
  };
}

export interface ClassTestSummaryStats {
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  excusedCount: number;
  enteredCount: number;
  pendingCount: number;
  passedCount: number;
  failedCount: number;
  passRate: number;
  averageMarks: number | null;
  averagePercentage: number | null;
  highestMarks: number | null;
  lowestMarks: number | null;
  gradeDistribution: GradeDistributionItem[];
}

export function calculateClassTestSummaryStats(params: {
  students: Student[];
  drafts: Record<string, ClassTestDraftEntry>;
  fullMarks: number;
  passMarks: number;
}): ClassTestSummaryStats {
  const { students, drafts, fullMarks, passMarks } = params;
  const totalStudents = students.length;
  const gradeCounts = createEmptyGradeCounts();

  let presentCount = 0;
  let absentCount = 0;
  let excusedCount = 0;
  let enteredCount = 0;
  let passedCount = 0;
  let failedCount = 0;
  let sumMarks = 0;
  let sumPct = 0;
  let highestMarks: number | null = null;
  let lowestMarks: number | null = null;

  students.forEach(stu => {
    const draft = drafts[stu.id];
    const status: ClassTestAttendanceStatus = draft?.status || 'present';

    if (status === 'absent') absentCount++;
    else if (status === 'excused') excusedCount++;
    else presentCount++;

    const trimmed = (draft?.marksInput ?? '').trim();
    const numericMark =
      status === 'absent'
        ? 0
        : trimmed !== '' && Number.isFinite(Number(trimmed))
          ? Math.max(0, Math.min(fullMarks, Number(trimmed)))
          : null;

    if (numericMark !== null) {
      enteredCount++;
      sumMarks += numericMark;
      const pct = fullMarks > 0 ? Math.min(100, Math.max(0, (numericMark / fullMarks) * 100)) : 0;
      sumPct += pct;
      if (highestMarks === null || numericMark > highestMarks) highestMarks = numericMark;
      if (lowestMarks === null || numericMark < lowestMarks) lowestMarks = numericMark;

      if (numericMark >= passMarks) passedCount++;
      else failedCount++;

      gradeCounts[resolveLetterGrade(pct)]++;
    }
  });

  const pendingCount = Math.max(0, totalStudents - enteredCount);
  const averageMarks = enteredCount > 0 ? round2(sumMarks / enteredCount) : null;
  const averagePercentage = enteredCount > 0 ? round2(sumPct / enteredCount) : null;
  const passRate = enteredCount > 0 ? round2((passedCount / enteredCount) * 100) : 0;

  const gradeDistribution: GradeDistributionItem[] = GRADE_BANDS.map(band => ({
    grade: band.grade,
    rangeLabel: band.rangeLabel,
    count: gradeCounts[band.grade],
    percentage: enteredCount > 0 ? Math.round((gradeCounts[band.grade] / enteredCount) * 100) : 0,
  }));

  return {
    totalStudents,
    presentCount,
    absentCount,
    excusedCount,
    enteredCount,
    pendingCount,
    passedCount,
    failedCount,
    passRate,
    averageMarks,
    averagePercentage,
    highestMarks: highestMarks !== null ? round2(highestMarks) : null,
    lowestMarks: lowestMarks !== null ? round2(lowestMarks) : null,
    gradeDistribution,
  };
}

export function sanitizeClassTestMarksForBatch(params: {
  students: Student[];
  drafts: Record<string, ClassTestDraftEntry>;
  fullMarks: number;
}): {
  valid: boolean;
  error?: string;
  entries: Array<{
    studentId: string;
    status: ClassTestAttendanceStatus;
    marksObtained: number | null;
    remarks?: string;
  }>;
} {
  const { students, drafts, fullMarks } = params;
  const entries: Array<{
    studentId: string;
    status: ClassTestAttendanceStatus;
    marksObtained: number | null;
    remarks?: string;
  }> = [];

  for (const stu of students) {
    const draft = drafts[stu.id] || { status: 'present', marksInput: '', remarks: '' };
    const trimmed = draft.marksInput.trim();
    const numeric =
      draft.status === 'absent'
        ? 0
        : trimmed === ''
          ? null
          : Number(trimmed);

    const check = validateClassTestStudentScore({
      status: draft.status,
      marksObtained: numeric,
      fullMarks,
    });
    if (!check.valid) {
      return {
        valid: false,
        error: `${stu.name} (Roll ${stu.rollNumber}): ${check.error}`,
        entries: [],
      };
    }

    entries.push({
      studentId: stu.id,
      status: draft.status,
      marksObtained: numeric,
      remarks: draft.remarks.trim() || undefined,
    });
  }

  return { valid: true, entries };
}

export interface StudentClassTestPerTestDetail {
  classTestId: string;
  title: string;
  testDate: string;
  fullMarks: number;
  status: ClassTestAttendanceStatus | 'pending';
  obtained: number | null;
  isActiveTest: boolean;
}

export interface StudentClassTestAggregate {
  studentId: string;
  hasRecordedMarks: boolean;
  totalObtained: number | null;
  totalFullMarks: number;
  percentage: number | null;
  recordedTestsCount: number;
  activeTestsCount: number;
  perTest: StudentClassTestPerTestDetail[];
}

export interface ClassTestAggregateSummary {
  orderedTests: ClassTest[];
  definedTestsCount: number;
  activeTestsCount: number;
  totalDefinedFullMarks: number;
  totalActiveFullMarks: number;
  hasAnyRecordedMarks: boolean;
  byStudentId: Record<string, StudentClassTestAggregate>;
}

/**
 * Sums all Class Test marks per student for a specific (semester, subjectId, part).
 *
 * Only Class Tests with at least one recorded mark or absent status contribute to the
 * active sum denominator (`totalActiveFullMarks`) so newly created ungraded future tests
 * do not distort ongoing Continuous Assessment totals before they are held.
 */
export function summarizeStudentClassTestMarks(params: {
  classTests: ClassTest[];
  classTestMarks: StudentClassTestMark[];
  students: Student[];
  subjectId: string;
  part: SubjectPart;
  semester?: string;
}): ClassTestAggregateSummary {
  const { classTests, classTestMarks, students, subjectId, part, semester } = params;

  const orderedTests = classTests
    .filter(
      ct =>
        ct.subjectId === subjectId &&
        (ct.part || 'theory') === part &&
        (!semester || ct.semester === semester)
    )
    .sort((a, b) => {
      const byDate = a.testDate.localeCompare(b.testDate);
      if (byDate !== 0) return byDate;
      const byCreated = (a.createdAt || '').localeCompare(b.createdAt || '');
      if (byCreated !== 0) return byCreated;
      return a.title.localeCompare(b.title);
    });

  const orderedTestIds = new Set(orderedTests.map(ct => ct.id));
  const markByTestAndStudent = new Map<string, StudentClassTestMark>();
  const activeTestIds = new Set<string>();

  classTestMarks.forEach(m => {
    if (!orderedTestIds.has(m.classTestId)) return;
    markByTestAndStudent.set(`${m.classTestId}__${m.studentId}`, m);
    if (
      m.status === 'absent' ||
      (typeof m.marksObtained === 'number' && Number.isFinite(m.marksObtained))
    ) {
      activeTestIds.add(m.classTestId);
    }
  });

  const totalDefinedFullMarks = round2(
    orderedTests.reduce((sum, ct) => sum + (Number(ct.fullMarks) || 0), 0)
  );
  const activeTests = orderedTests.filter(ct => activeTestIds.has(ct.id));
  const totalActiveFullMarks = round2(
    activeTests.reduce((sum, ct) => sum + (Number(ct.fullMarks) || 0), 0)
  );

  const byStudentId: Record<string, StudentClassTestAggregate> = {};

  students.forEach(stu => {
    let obtainedSum = 0;
    let recordedTestsCount = 0;

    const perTest: StudentClassTestPerTestDetail[] = orderedTests.map(ct => {
      const mark = markByTestAndStudent.get(`${ct.id}__${stu.id}`);
      const isActiveTest = activeTestIds.has(ct.id);
      const ctFullMarks = Number(ct.fullMarks) > 0 ? Number(ct.fullMarks) : 20;

      let status: ClassTestAttendanceStatus | 'pending' = 'pending';
      let obtained: number | null = null;

      if (mark) {
        if (mark.status === 'absent') {
          status = 'absent';
          obtained = 0;
        } else if (
          typeof mark.marksObtained === 'number' &&
          Number.isFinite(mark.marksObtained)
        ) {
          status = mark.status;
          obtained = round2(Math.max(0, Math.min(ctFullMarks, mark.marksObtained)));
        } else {
          status = mark.status;
        }
      }

      if (isActiveTest) {
        if (obtained !== null) {
          obtainedSum += obtained;
          recordedTestsCount++;
        }
      }

      return {
        classTestId: ct.id,
        title: ct.title,
        testDate: ct.testDate,
        fullMarks: ctFullMarks,
        status,
        obtained,
        isActiveTest,
      };
    });

    const hasRecordedMarks = activeTests.length > 0 && totalActiveFullMarks > 0;
    const finalObtained = hasRecordedMarks ? round2(obtainedSum) : null;
    const percentage =
      hasRecordedMarks && finalObtained !== null && totalActiveFullMarks > 0
        ? round2(Math.min(100, Math.max(0, (finalObtained / totalActiveFullMarks) * 100)))
        : null;

    byStudentId[stu.id] = {
      studentId: stu.id,
      hasRecordedMarks,
      totalObtained: finalObtained,
      totalFullMarks: totalActiveFullMarks,
      percentage,
      recordedTestsCount,
      activeTestsCount: activeTests.length,
      perTest,
    };
  });

  return {
    orderedTests,
    definedTestsCount: orderedTests.length,
    activeTestsCount: activeTests.length,
    totalDefinedFullMarks,
    totalActiveFullMarks,
    hasAnyRecordedMarks: activeTests.length > 0,
    byStudentId,
  };
}

export function exportClassTestMarksToCSV(params: {
  subject: Subject;
  classGroup: ClassGroup;
  classTest: ClassTest;
  students: Student[];
  drafts: Record<string, ClassTestDraftEntry>;
  aggregateSummary?: ClassTestAggregateSummary;
}): string {
  const { subject, classGroup, classTest, students, drafts, aggregateSummary } = params;
  const sortedStudents = [...students].sort((a, b) =>
    a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true })
  );

  const rows: string[] = [
    `# Class Test Marksheet (${classTest.title})`,
    `# Subject: ${subject.code} - ${subject.name} (${classTest.part.toUpperCase()}) | Semester: ${classGroup.semester} (${classGroup.name}) | Date: ${classTest.testDate} | Full Marks: ${classTest.fullMarks} | Pass Marks: ${classTest.passMarks}`,
    'Roll No,Registration No,Student Name,Status,Marks Obtained,Full Marks,Percentage,Grade,Result,All CTs Sum,Remarks',
  ];

  sortedStudents.forEach(stu => {
    const draft = drafts[stu.id] || { status: 'present', marksInput: '', remarks: '' };
    const status = draft.status;
    const trimmed = draft.marksInput.trim();
    const numeric =
      status === 'absent'
        ? 0
        : trimmed !== '' && Number.isFinite(Number(trimmed))
          ? Number(trimmed)
          : null;
    const pct =
      numeric !== null && classTest.fullMarks > 0
        ? Math.min(100, Math.max(0, (numeric / classTest.fullMarks) * 100))
        : null;
    const grade = pct !== null ? resolveLetterGrade(pct) : '-';
    const resultLabel =
      status === 'absent'
        ? 'ABSENT'
        : numeric === null
          ? 'PENDING'
          : numeric >= classTest.passMarks
            ? 'PASS'
            : 'FAIL';
    const agg = aggregateSummary?.byStudentId[stu.id];
    const sumLabel =
      agg && agg.hasRecordedMarks && agg.totalObtained !== null
        ? `${agg.totalObtained} / ${agg.totalFullMarks}`
        : '-';
    const safeRemarks = (draft.remarks || '').replace(/"/g, '""');

    rows.push(
      [
        `"${stu.rollNumber}"`,
        `"${stu.registrationNumber || '-'}"`,
        `"${stu.name.replace(/"/g, '""')}"`,
        `"${status.toUpperCase()}"`,
        numeric === null ? '"-"' : numeric,
        classTest.fullMarks,
        pct === null ? '"-"' : `"${pct.toFixed(1)}%"`,
        `"${grade}"`,
        `"${resultLabel}"`,
        `"${sumLabel}"`,
        `"${safeRemarks}"`,
      ].join(',')
    );
  });

  return rows.join('\n');
}
