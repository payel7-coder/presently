import {
  ClassGroup,
  MidExamAttendanceStatus,
  MidExamConfig,
  Student,
  StudentMidExamMark,
  Subject,
  SubjectAssignment,
  SubjectPart,
  User,
} from '../types/attendance';
import {
  GRADE_BANDS,
  GradeDistributionItem,
  GradeBucket,
  resolveLetterGrade,
  round2,
} from './continuousAssessmentLogic';
import { getBtebContinuousMarkDistribution } from './continuousAssessmentLogic';

export const DEFAULT_MID_EXAM_FULL_MARKS = 30;
export const DEFAULT_MID_EXAM_PASS_RATIO = 0.4;

export interface MidExamDraftEntry {
  status: MidExamAttendanceStatus;
  marksInput: string;
  remarks: string;
}

export interface MidExamValidationResult {
  valid: boolean;
  error?: string;
}

export function buildMidExamConfigId(
  semester: string,
  subjectId: string,
  part: SubjectPart
): string {
  const safeSem = semester.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const safeSub = subjectId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const safePart = part === 'practical' ? 'practical' : 'theory';
  return `mid-cfg-${safeSem}__${safeSub}__${safePart}`;
}

export function buildMidExamMarkId(
  semester: string,
  subjectId: string,
  part: SubjectPart,
  studentId: string
): string {
  const safeSem = semester.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const safeSub = subjectId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const safePart = part === 'practical' ? 'practical' : 'theory';
  const safeStu = studentId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return `mid-mark-${safeSem}__${safeSub}__${safePart}__${safeStu}`;
}

export function calculateDefaultPassMarks(fullMarks: number): number {
  if (!Number.isFinite(fullMarks) || fullMarks <= 0) return 0;
  return round2(fullMarks * DEFAULT_MID_EXAM_PASS_RATIO);
}

export function getDefaultMidExamConfig(params: {
  subject: Subject;
  semester: string;
  classId: string;
  part: SubjectPart;
  todayDate?: string;
}): MidExamConfig {
  const { subject, semester, classId, part, todayDate } = params;
  const fullMarks = DEFAULT_MID_EXAM_FULL_MARKS;
  const passMarks = calculateDefaultPassMarks(fullMarks);
  const examDate = todayDate || new Date().toISOString().split('T')[0];

  return {
    id: buildMidExamConfigId(semester, subject.id, part),
    semester,
    subjectId: subject.id,
    subjectCode: subject.code,
    classId,
    part,
    examTitle: `${part === 'practical' ? 'Practical' : 'Theory'} Mid Examination`,
    examDate,
    fullMarks,
    passMarks,
    updatedAt: '',
  };
}

export function validateMidExamConfigInput(input: {
  examTitle?: string;
  examDate?: string;
  fullMarks?: number;
  passMarks?: number;
}): MidExamValidationResult {
  const title = (input.examTitle || '').trim();
  if (!title) {
    return { valid: false, error: 'Mid exam title is required.' };
  }
  if (title.length > 160) {
    return { valid: false, error: 'Mid exam title must be 160 characters or fewer.' };
  }
  if (!input.examDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.examDate.trim())) {
    return { valid: false, error: 'Please select a valid exam date.' };
  }
  const fullMarks = Number(input.fullMarks);
  if (!Number.isFinite(fullMarks) || fullMarks <= 0 || fullMarks > 500) {
    return { valid: false, error: 'Mid exam full marks must be between 1 and 500.' };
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

export function validateMidExamStudentScore(params: {
  status: MidExamAttendanceStatus;
  marksObtained: number | null | undefined;
  fullMarks: number;
}): MidExamValidationResult {
  const { status, marksObtained, fullMarks } = params;
  if (!Number.isFinite(fullMarks) || fullMarks <= 0) {
    return { valid: false, error: 'Exam full marks must be greater than 0.' };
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
    return { valid: false, error: 'Mid exam marks cannot be negative.' };
  }
  if (numeric > fullMarks) {
    return {
      valid: false,
      error: `Mid exam marks (${numeric}) cannot exceed full marks (${fullMarks}).`,
    };
  }
  return { valid: true };
}

export function getSupportedMidExamPartsForSubject(subject?: Subject | null): SubjectPart[] {
  if (!subject) return ['theory'];
  const dist = getBtebContinuousMarkDistribution(subject);
  const parts: SubjectPart[] = [];
  if (dist.theoryContinuousMax > 0) parts.push('theory');
  if (dist.practicalContinuousMax > 0) parts.push('practical');
  return parts.length > 0 ? parts : ['theory'];
}

export function canUserAccessMidExamPart(params: {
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

export function filterVisibleSubjectsForMidExam(params: {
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

export type QuickMidExamActionMode = 'fill_present' | 'mark_unentered_absent';

export interface QuickMidExamActionResult {
  valid: boolean;
  error?: string;
  updatedCount: number;
  absentCount: number;
  drafts: Record<string, MidExamDraftEntry>;
}

/**
 * Applies 1-click quick Mid Exam mark updates:
 * - 'fill_present': Assigns targetMarks to all target non-absent students (keeps absent at 0).
 * - 'mark_unentered_absent': Marks students with blank marksInput as 'absent' with 0 marks.
 */
export function applyQuickMidExamMarks(params: {
  targetStudentIds: string[];
  allStudentIds: string[];
  currentDrafts: Record<string, MidExamDraftEntry>;
  fullMarks: number;
  mode: QuickMidExamActionMode;
  targetMarks?: number | null;
}): QuickMidExamActionResult {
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
      error: 'Exam full marks must be greater than 0.',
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
  const nextDrafts: Record<string, MidExamDraftEntry> = {};

  let updatedCount = 0;
  let absentCount = 0;

  ids.forEach(studentId => {
    const existing: MidExamDraftEntry = currentDrafts[studentId]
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

export interface MidExamSummaryStats {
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

export function calculateMidExamSummaryStats(params: {
  students: Student[];
  drafts: Record<string, MidExamDraftEntry>;
  fullMarks: number;
  passMarks: number;
}): MidExamSummaryStats {
  const { students, drafts, fullMarks, passMarks } = params;
  const totalStudents = students.length;

  const gradeCounts: Record<GradeBucket, number> = { A: 0, B: 0, C: 0, D: 0, F: 0 };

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
    const status: MidExamAttendanceStatus = draft?.status || 'present';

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

export function exportMidExamMarksToCSV(params: {
  subject: Subject;
  classGroup: ClassGroup;
  config: MidExamConfig;
  students: Student[];
  drafts: Record<string, MidExamDraftEntry>;
}): string {
  const { subject, classGroup, config, students, drafts } = params;
  const sortedStudents = [...students].sort((a, b) =>
    a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true })
  );

  const rows: string[] = [
    `# Mid Examination Marksheet (${config.examTitle})`,
    `# Subject: ${subject.code} - ${subject.name} (${config.part.toUpperCase()}) | Semester: ${classGroup.semester} (${classGroup.name}) | Date: ${config.examDate} | Full Marks: ${config.fullMarks} | Pass Marks: ${config.passMarks}`,
    'Roll No,Registration No,Student Name,Status,Marks Obtained,Full Marks,Percentage,Grade,Result,Remarks',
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
      numeric !== null && config.fullMarks > 0
        ? Math.min(100, Math.max(0, (numeric / config.fullMarks) * 100))
        : null;
    const grade = pct !== null ? resolveLetterGrade(pct) : '-';
    const resultLabel =
      status === 'absent'
        ? 'ABSENT'
        : numeric === null
          ? 'PENDING'
          : numeric >= config.passMarks
            ? 'PASS'
            : 'FAIL';
    const safeRemarks = (draft.remarks || '').replace(/"/g, '""');

    rows.push(
      [
        `"${stu.rollNumber}"`,
        `"${stu.registrationNumber || '-'}"`,
        `"${stu.name.replace(/"/g, '""')}"`,
        `"${status.toUpperCase()}"`,
        numeric === null ? '"-"' : numeric,
        config.fullMarks,
        pct === null ? '"-"' : `"${pct.toFixed(1)}%"`,
        `"${grade}"`,
        `"${resultLabel}"`,
        `"${safeRemarks}"`,
      ].join(',')
    );
  });

  return rows.join('\n');
}

export function sanitizeMidExamMarksForBatch(params: {
  students: Student[];
  drafts: Record<string, MidExamDraftEntry>;
  fullMarks: number;
}): {
  valid: boolean;
  error?: string;
  entries: Array<{
    studentId: string;
    status: MidExamAttendanceStatus;
    marksObtained: number | null;
    remarks?: string;
  }>;
} {
  const { students, drafts, fullMarks } = params;
  const entries: Array<{
    studentId: string;
    status: MidExamAttendanceStatus;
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

    const check = validateMidExamStudentScore({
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

export function findStudentMidExamMark(params: {
  marks: StudentMidExamMark[];
  semester: string;
  subjectId: string;
  part: SubjectPart;
  studentId: string;
}): StudentMidExamMark | undefined {
  const { marks, semester, subjectId, part, studentId } = params;
  const id = buildMidExamMarkId(semester, subjectId, part, studentId);
  return marks.find(m => m.id === id);
}
