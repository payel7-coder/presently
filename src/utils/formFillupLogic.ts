import { BTEB_CURRICULUM_2022_SUBJECTS } from '../data/btebCurriculum';
import {
  ClassGroup,
  FormFillupFeeConfig,
  FormFillupPaymentStatus,
  FormFillupResponsibility,
  FormFillupResultStatus,
  FormFillupStudentRecord,
  Student,
  StudentSemesterResult,
  Subject,
  User,
} from '../types/attendance';
import { getBtebContinuousMarkDistribution } from './continuousAssessmentLogic';
import { formatQuotedCsvRow, sanitizeCsvCommentHeader } from './csvSafety';
import {
  extractBaseSubjectCode,
  extractReferredComponent,
  parseReferredSubjectCodesInput,
  SEMESTER_ORDER_MAP,
  summarizeStudentSemesterResults,
} from './semesterResultLogic';

export interface FeeBreakdown {
  examFeeAmount: number;
  referredExamFeeAmount: number;
  marksheetRegularAmount: number;
  marksheetReferredAmount: number;
  centerRegularAmount: number;
  centerReferredAmount: number;
  practicalFeeAmount: number;
  questionFeeAmount: number;
  delayFeeAmount: number;
  totalAmountTk: number;
}

export interface StudentResultInput {
  resultStatus: FormFillupResultStatus;
  referredSubjectsCount: number;
  referredSemestersCount: number;
  practicalSubjectsCount: number;
  applyDelayFee: boolean;
}

export interface DerivedFormFillupResult {
  resultStatus: FormFillupResultStatus;
  referredSubjectsCount: number;
  referredSemestersCount: number;
  practicalSubjectsCount: number;
  resultSummaryNote: string;
  sourceStatus: 'passed' | 'referred' | 'no_result';
  sourceSemester: string | null;
  latestGpa: number | null;
  referredSemesterLabels: string[];
  activeReferredSubjectCodes: string[];
  isNonPromotedIrregular: boolean;
  isSameSemesterRetake: boolean;
}

export const BTEB_NON_PROMOTED_REFERRED_THRESHOLD = 4;

export const DEFAULT_BTEB_FORM_FILLUP_RATES: Omit<
  FormFillupFeeConfig,
  'id' | 'semester' | 'classId' | 'updatedAt' | 'updatedBy'
> = {
  examFee: 400,
  referredExamFeePerSubject: 150,
  marksheetFeeRegular: 150,
  marksheetFeeReferredPerSemester: 150,
  centerFeeRegular: 250,
  centerFeeReferredPerSemester: 100,
  practicalFeePerSubject: 100,
  questionFee: 100,
  delayFee: 200,
};

export function createDefaultFeeConfig(
  semester: string,
  classId: string,
  updatedBy?: string
): FormFillupFeeConfig {
  return {
    id: `ff-fee-${classId}`,
    semester,
    classId,
    ...DEFAULT_BTEB_FORM_FILLUP_RATES,
    updatedAt: new Date().toISOString(),
    ...(updatedBy ? { updatedBy } : {}),
  };
}

export interface FeeValidationResult {
  valid: boolean;
  error?: string;
}

export function validateFeeConfig(
  config: Partial<FormFillupFeeConfig>
): FeeValidationResult {
  const fields: Array<{ key: keyof typeof DEFAULT_BTEB_FORM_FILLUP_RATES; label: string }> = [
    { key: 'examFee', label: 'Exam Fee' },
    { key: 'referredExamFeePerSubject', label: 'Referred Exam Fee (Per Subject)' },
    { key: 'marksheetFeeRegular', label: 'Marksheet Fee (Regular)' },
    { key: 'marksheetFeeReferredPerSemester', label: 'Marksheet Fee (Referred / Semester)' },
    { key: 'centerFeeRegular', label: 'Center Fee (Regular)' },
    { key: 'centerFeeReferredPerSemester', label: 'Center Fee (Referred / Semester)' },
    { key: 'practicalFeePerSubject', label: 'Practical Fee (Per Subject)' },
    { key: 'questionFee', label: 'Question Fee' },
    { key: 'delayFee', label: 'Delay Fee' },
  ];

  for (const field of fields) {
    const val = Number(config[field.key]);
    if (!Number.isFinite(val) || val < 0 || val > 100000) {
      return {
        valid: false,
        error: `${field.label} must be a valid amount between 0 and 100,000 Tk.`,
      };
    }
  }

  return { valid: true };
}

export function clampWholeCount(value: number, max = 30): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(max, Math.floor(num));
}

export function normalizeResultInput(input: StudentResultInput): StudentResultInput {
  let resultStatus = input.resultStatus;
  let referredSubjectsCount = clampWholeCount(input.referredSubjectsCount, 30);
  let referredSemestersCount = clampWholeCount(input.referredSemestersCount, 12);
  const practicalSubjectsCount = clampWholeCount(input.practicalSubjectsCount, 20);
  const applyDelayFee = Boolean(input.applyDelayFee);

  if (resultStatus === 'regular') {
    if (referredSubjectsCount > 0 || referredSemestersCount > 0) {
      resultStatus = 'regular_with_referred';
    }
  }

  if (resultStatus === 'regular') {
    referredSubjectsCount = 0;
    referredSemestersCount = 0;
  } else {
    if (referredSubjectsCount > 0 && referredSemestersCount === 0) {
      referredSemestersCount = 1;
    }
  }

  return {
    resultStatus,
    referredSubjectsCount,
    referredSemestersCount,
    practicalSubjectsCount,
    applyDelayFee,
  };
}

function buildSubjectByCodeMap(subjects?: readonly Subject[]): Map<string, Subject> {
  const map = new Map<string, Subject>();
  for (const sub of BTEB_CURRICULUM_2022_SUBJECTS) {
    map.set(sub.code.trim().toUpperCase(), sub);
  }
  if (subjects && subjects.length > 0) {
    for (const sub of subjects) {
      map.set(sub.code.trim().toUpperCase(), sub);
    }
  }
  return map;
}

/**
 * Counts how many subjects in a target BTEB semester have a practical assessment component.
 */
export function countSemesterPracticalSubjects(
  semester: string,
  subjects: readonly Subject[] = BTEB_CURRICULUM_2022_SUBJECTS
): number {
  const activeCatalog = subjects.length > 0 ? subjects : BTEB_CURRICULUM_2022_SUBJECTS;
  let semSubjects = activeCatalog.filter(s => s.semester === semester);
  if (semSubjects.length === 0) {
    semSubjects = BTEB_CURRICULUM_2022_SUBJECTS.filter(s => s.semester === semester);
  }
  return semSubjects.filter(sub => {
    const dist = getBtebContinuousMarkDistribution(sub);
    return dist.practicalContinuousMax > 0 || dist.practicalFinalMax > 0;
  }).length;
}

/**
 * Counts how many active referred subject codes require a practical exam.
 * Explicit `(P)` and `(T,P)` tags count as 1 practical; `(T)` counts as 0;
 * untagged base codes fall back to curriculum mark distribution.
 */
export function countReferredPracticalSubjects(
  codes: readonly string[],
  subjects: readonly Subject[] = BTEB_CURRICULUM_2022_SUBJECTS
): number {
  const normalizedCodes = parseReferredSubjectCodesInput(codes);
  const subjectByCode = buildSubjectByCodeMap(subjects);

  let practicalCount = 0;
  for (const code of normalizedCodes) {
    const comp = extractReferredComponent(code);
    if (comp === 'P' || comp === 'T,P') {
      practicalCount += 1;
      continue;
    }
    if (comp === 'T') {
      continue;
    }
    const baseCode = extractBaseSubjectCode(code);
    const match = subjectByCode.get(baseCode);
    if (match) {
      const dist = getBtebContinuousMarkDistribution(match);
      if (dist.practicalContinuousMax > 0 || dist.practicalFinalMax > 0) {
        practicalCount += 1;
      }
    }
  }
  return clampWholeCount(practicalCount, 20);
}

function formatBoundedSummaryNote(text: string, maxLength = 200): string {
  const clean = text.trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 3).trimEnd()}...`;
}

/**
 * Derives Form Fill-up examination status, referred counts, practical counts,
 * and summary note for `targetSemester` using the student's official published
 * `StudentSemesterResult` pathway ledger.
 */
export function deriveFormFillupInputFromSemesterResults(params: {
  studentId: string;
  targetSemester: string;
  semesterResults: readonly StudentSemesterResult[];
  subjects?: readonly Subject[];
  defaultPracticalCount?: number;
}): DerivedFormFillupResult {
  const {
    studentId,
    targetSemester,
    semesterResults,
    subjects = BTEB_CURRICULUM_2022_SUBJECTS,
    defaultPracticalCount,
  } = params;

  const targetRank = SEMESTER_ORDER_MAP[targetSemester] ?? 99;
  const eligibleResults = semesterResults.filter(
    r => r.studentId === studentId && (SEMESTER_ORDER_MAP[r.semester] ?? 99) <= targetRank
  );

  const summary = summarizeStudentSemesterResults(studentId, eligibleResults, subjects);
  const regularSemesterPracticals =
    typeof defaultPracticalCount === 'number'
      ? clampWholeCount(defaultPracticalCount, 20)
      : countSemesterPracticalSubjects(targetSemester, subjects);

  if (!summary.latestResult) {
    return {
      resultStatus: 'regular',
      referredSubjectsCount: 0,
      referredSemestersCount: 0,
      practicalSubjectsCount: regularSemesterPracticals,
      resultSummaryNote: '',
      sourceStatus: 'no_result',
      sourceSemester: null,
      latestGpa: null,
      referredSemesterLabels: [],
      activeReferredSubjectCodes: [],
      isNonPromotedIrregular: false,
      isSameSemesterRetake: false,
    };
  }

  const latest = summary.latestResult;

  if (latest.status === 'passed') {
    const gpaFormatted =
      typeof latest.gpa === 'number' && Number.isFinite(latest.gpa)
        ? latest.gpa.toFixed(2)
        : '--';
    const note = summary.hasClearedPreviousReferred
      ? `${latest.semester} GPA ${gpaFormatted} (Cleared Backlog)`
      : `${latest.semester} GPA ${gpaFormatted}`;

    return {
      resultStatus: 'regular',
      referredSubjectsCount: 0,
      referredSemestersCount: 0,
      practicalSubjectsCount: regularSemesterPracticals,
      resultSummaryNote: formatBoundedSummaryNote(note),
      sourceStatus: 'passed',
      sourceSemester: latest.semester,
      latestGpa: typeof latest.gpa === 'number' && Number.isFinite(latest.gpa) ? latest.gpa : null,
      referredSemesterLabels: [],
      activeReferredSubjectCodes: [],
      isNonPromotedIrregular: false,
      isSameSemesterRetake: false,
    };
  }

  const referredSubjectsCount = clampWholeCount(summary.totalReferredSubjectsCount, 30);
  const referredSemestersCount = clampWholeCount(summary.referredSemestersCount, 12);
  const referredPracticalCount = countReferredPracticalSubjects(
    summary.activeReferredSubjectCodes,
    subjects
  );

  const isSameSemesterRetake = latest.semester === targetSemester;
  const isExplicitlyNotPromoted = latest.publicationSection === 'not_promoted';
  const isOfficiallyPromoted = latest.publicationSection === 'promoted_referred';
  const isNonPromotedIrregular =
    !isSameSemesterRetake &&
    (isExplicitlyNotPromoted ||
      (!isOfficiallyPromoted && referredSubjectsCount >= BTEB_NON_PROMOTED_REFERRED_THRESHOLD));

  const resultStatus: FormFillupResultStatus =
    isSameSemesterRetake || isNonPromotedIrregular
      ? 'referred_only'
      : 'regular_with_referred';

  const practicalSubjectsCount =
    resultStatus === 'referred_only'
      ? referredPracticalCount
      : clampWholeCount(regularSemesterPracticals + referredPracticalCount, 20);

  const codesJoined =
    summary.activeReferredSubjectCodes.length > 0
      ? summary.activeReferredSubjectCodes.join(', ')
      : `${referredSubjectsCount} Subj`;
  const hasLatestGpa = typeof latest.gpa === 'number' && Number.isFinite(latest.gpa);
  const rawNote = hasLatestGpa
    ? `${latest.semester} GPA ${latest.gpa!.toFixed(2)} · Ref: ${codesJoined}`
    : `Ref (${latest.semester}): ${codesJoined}`;

  return {
    resultStatus,
    referredSubjectsCount,
    referredSemestersCount,
    practicalSubjectsCount,
    resultSummaryNote: formatBoundedSummaryNote(rawNote),
    sourceStatus: 'referred',
    sourceSemester: latest.semester,
    latestGpa: hasLatestGpa ? latest.gpa : null,
    referredSemesterLabels: summary.referredSemesterLabels,
    activeReferredSubjectCodes: summary.activeReferredSubjectCodes,
    isNonPromotedIrregular,
    isSameSemesterRetake,
  };
}

/**
 * Checks whether a student's current/saved Form Fill-up input differs from the
 * official published Semester Result status or referred counts.
 */
export function doesFormFillupRecordDifferFromOfficialResult(
  record: Pick<
    StudentResultInput,
    'resultStatus' | 'referredSubjectsCount' | 'referredSemestersCount'
  > &
    Partial<StudentResultInput>,
  derived: DerivedFormFillupResult
): boolean {
  if (derived.sourceStatus === 'no_result') return false;
  return (
    record.resultStatus !== derived.resultStatus ||
    clampWholeCount(record.referredSubjectsCount, 30) !== derived.referredSubjectsCount ||
    clampWholeCount(record.referredSemestersCount, 12) !== derived.referredSemestersCount
  );
}

/**
 * Computes all 9 BTEB Form Fill-up fee components in BDT (Tk) from a semester's
 * fee schedule and a student's examination result input.
 */
export function calculateStudentFormFillupFee(
  config: FormFillupFeeConfig,
  rawInput: StudentResultInput
): FeeBreakdown {
  const input = normalizeResultInput(rawInput);
  const includesRegular =
    input.resultStatus === 'regular' || input.resultStatus === 'regular_with_referred';
  const includesReferred =
    input.resultStatus === 'regular_with_referred' || input.resultStatus === 'referred_only';

  const examFeeAmount = includesRegular ? Math.max(0, Number(config.examFee) || 0) : 0;
  const referredExamFeeAmount = includesReferred
    ? input.referredSubjectsCount * Math.max(0, Number(config.referredExamFeePerSubject) || 0)
    : 0;
  const marksheetRegularAmount = includesRegular
    ? Math.max(0, Number(config.marksheetFeeRegular) || 0)
    : 0;
  const marksheetReferredAmount = includesReferred
    ? input.referredSemestersCount *
      Math.max(0, Number(config.marksheetFeeReferredPerSemester) || 0)
    : 0;
  const centerRegularAmount = includesRegular
    ? Math.max(0, Number(config.centerFeeRegular) || 0)
    : 0;
  const centerReferredAmount = includesReferred
    ? input.referredSemestersCount *
      Math.max(0, Number(config.centerFeeReferredPerSemester) || 0)
    : 0;
  const practicalFeeAmount =
    input.practicalSubjectsCount * Math.max(0, Number(config.practicalFeePerSubject) || 0);
  const questionFeeAmount = Math.max(0, Number(config.questionFee) || 0);
  const delayFeeAmount = input.applyDelayFee ? Math.max(0, Number(config.delayFee) || 0) : 0;

  const totalAmountTk = Math.round(
    examFeeAmount +
      referredExamFeeAmount +
      marksheetRegularAmount +
      marksheetReferredAmount +
      centerRegularAmount +
      centerReferredAmount +
      practicalFeeAmount +
      questionFeeAmount +
      delayFeeAmount
  );

  return {
    examFeeAmount,
    referredExamFeeAmount,
    marksheetRegularAmount,
    marksheetReferredAmount,
    centerRegularAmount,
    centerReferredAmount,
    practicalFeeAmount,
    questionFeeAmount,
    delayFeeAmount,
    totalAmountTk,
  };
}

/**
 * Only Institutional Administrators are permitted to modify Form Fill-up examination fee rates.
 */
export function canEditFormFillupFeeConfig(currentUser: User | null): boolean {
  return Boolean(currentUser && currentUser.role === 'admin');
}

/**
 * Returns semester class batches accessible for Form Fill-up management:
 * - Admin sees all semester class batches
 * - Teacher sees only semester batches assigned to them via FormFillupResponsibility
 */
export function filterVisibleFormFillupClasses(params: {
  currentUser: User | null;
  classes: ClassGroup[];
  responsibilities: FormFillupResponsibility[];
}): ClassGroup[] {
  const { currentUser, classes, responsibilities } = params;
  if (!currentUser) return [];

  if (currentUser.role === 'admin') {
    return [...classes].sort((a, b) => a.semester.localeCompare(b.semester, undefined, { numeric: true }));
  }

  const assignedClassIds = new Set(
    responsibilities
      .filter(r => r.teacherId === currentUser.id)
      .map(r => r.classId)
  );

  return classes
    .filter(c => assignedClassIds.has(c.id))
    .sort((a, b) => a.semester.localeCompare(b.semester, undefined, { numeric: true }));
}

export interface FormFillupBatchSummary {
  totalStudents: number;
  regularCount: number;
  referredCount: number;
  delayFeeCount: number;
  paidOrSubmittedCount: number;
  totalCollectibleTk: number;
  totalCollectedTk: number;
}

export function calculateFormFillupBatchTotals(params: {
  students: Student[];
  records: FormFillupStudentRecord[];
  feeConfig: FormFillupFeeConfig;
  defaultPracticalCount?: number;
  semesterResults?: readonly StudentSemesterResult[];
  subjects?: readonly Subject[];
}): FormFillupBatchSummary {
  const {
    students,
    records,
    feeConfig,
    defaultPracticalCount,
    semesterResults,
    subjects,
  } = params;
  const activeStudents = students.filter(
    s => s.classId === feeConfig.classId && s.status === 'active'
  );
  const recordByStudent = new Map<string, FormFillupStudentRecord>();
  records.forEach(rec => {
    if (rec.classId === feeConfig.classId) {
      recordByStudent.set(rec.studentId, rec);
    }
  });

  let regularCount = 0;
  let referredCount = 0;
  let delayFeeCount = 0;
  let paidOrSubmittedCount = 0;
  let totalCollectibleTk = 0;
  let totalCollectedTk = 0;

  activeStudents.forEach(stu => {
    const rec = recordByStudent.get(stu.id);
    let input: StudentResultInput;
    if (rec) {
      input = {
        resultStatus: rec.resultStatus,
        referredSubjectsCount: rec.referredSubjectsCount,
        referredSemestersCount: rec.referredSemestersCount,
        practicalSubjectsCount: rec.practicalSubjectsCount,
        applyDelayFee: rec.applyDelayFee,
      };
    } else if (semesterResults && semesterResults.length > 0) {
      const derived = deriveFormFillupInputFromSemesterResults({
        studentId: stu.id,
        targetSemester: feeConfig.semester,
        semesterResults,
        subjects,
        defaultPracticalCount,
      });
      input = {
        resultStatus: derived.resultStatus,
        referredSubjectsCount: derived.referredSubjectsCount,
        referredSemestersCount: derived.referredSemestersCount,
        practicalSubjectsCount: derived.practicalSubjectsCount,
        applyDelayFee: false,
      };
    } else {
      input = {
        resultStatus: 'regular',
        referredSubjectsCount: 0,
        referredSemestersCount: 0,
        practicalSubjectsCount: defaultPracticalCount ?? 0,
        applyDelayFee: false,
      };
    }

    const breakdown = calculateStudentFormFillupFee(feeConfig, input);
    const amount = breakdown.totalAmountTk;
    totalCollectibleTk += amount;

    if (input.resultStatus === 'regular') {
      regularCount++;
    } else {
      referredCount++;
    }

    if (input.applyDelayFee) {
      delayFeeCount++;
    }

    const paymentStatus: FormFillupPaymentStatus = rec?.paymentStatus || 'pending';
    if (paymentStatus === 'paid' || paymentStatus === 'submitted') {
      paidOrSubmittedCount++;
      totalCollectedTk += amount;
    }
  });

  return {
    totalStudents: activeStudents.length,
    regularCount,
    referredCount,
    delayFeeCount,
    paidOrSubmittedCount,
    totalCollectibleTk,
    totalCollectedTk,
  };
}

export function formatResultStatusLabel(status: FormFillupResultStatus): string {
  switch (status) {
    case 'regular':
      return 'Regular (All Passed)';
    case 'regular_with_referred':
      return 'Regular + Referred';
    case 'referred_only':
      return 'Referred Only';
  }
}

export function exportFormFillupToCSV(params: {
  classGroup: ClassGroup;
  students: Student[];
  records: FormFillupStudentRecord[];
  feeConfig: FormFillupFeeConfig;
  defaultPracticalCount?: number;
  coordinator?: User;
  semesterResults?: readonly StudentSemesterResult[];
  subjects?: readonly Subject[];
}): string {
  const {
    classGroup,
    students,
    records,
    feeConfig,
    defaultPracticalCount,
    coordinator,
    semesterResults,
    subjects,
  } = params;

  const activeStudents = [...students]
    .filter(s => s.classId === classGroup.id && s.status === 'active')
    .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));

  const recordMap = new Map<string, FormFillupStudentRecord>();
  records.forEach(r => {
    if (r.classId === classGroup.id) recordMap.set(r.studentId, r);
  });

  const rows: string[] = [];
  rows.push(
    sanitizeCsvCommentHeader(
      `# BTEB Semester Final Form Fill-up Fee Ledger: ${classGroup.name} (${classGroup.semester} Semester)`
    )
  );
  rows.push(
    sanitizeCsvCommentHeader(
      `# Coordinator: ${coordinator ? `${coordinator.name} (${coordinator.email})` : 'Assigned Faculty'} | Exam Fee: ${feeConfig.examFee} | Ref Exam/Sub: ${feeConfig.referredExamFeePerSubject} | Practical/Sub: ${feeConfig.practicalFeePerSubject} | Question: ${feeConfig.questionFee} | Delay: ${feeConfig.delayFee}`
    )
  );
  rows.push(
    'Roll Number,Student Name,Result Status,Ref Subjects,Ref Semesters,Practical Subjects,Delay Fee,Exam Fee (Tk),Ref Exam (Tk),Marksheet Reg (Tk),Marksheet Ref (Tk),Center Reg (Tk),Center Ref (Tk),Practical (Tk),Question (Tk),Delay (Tk),Total Tk,Payment Status,Result Notes'
  );

  activeStudents.forEach(stu => {
    const rec = recordMap.get(stu.id);
    let input: StudentResultInput;
    let derivedNote = '';
    if (rec) {
      input = {
        resultStatus: rec.resultStatus,
        referredSubjectsCount: rec.referredSubjectsCount,
        referredSemestersCount: rec.referredSemestersCount,
        practicalSubjectsCount: rec.practicalSubjectsCount,
        applyDelayFee: rec.applyDelayFee,
      };
    } else if (semesterResults && semesterResults.length > 0) {
      const derived = deriveFormFillupInputFromSemesterResults({
        studentId: stu.id,
        targetSemester: feeConfig.semester,
        semesterResults,
        subjects,
        defaultPracticalCount,
      });
      input = {
        resultStatus: derived.resultStatus,
        referredSubjectsCount: derived.referredSubjectsCount,
        referredSemestersCount: derived.referredSemestersCount,
        practicalSubjectsCount: derived.practicalSubjectsCount,
        applyDelayFee: false,
      };
      derivedNote = derived.resultSummaryNote;
    } else {
      input = {
        resultStatus: 'regular',
        referredSubjectsCount: 0,
        referredSemestersCount: 0,
        practicalSubjectsCount: defaultPracticalCount ?? 0,
        applyDelayFee: false,
      };
    }
    const breakdown = calculateStudentFormFillupFee(feeConfig, input);
    const paymentStatus = rec?.paymentStatus || 'pending';
    const note = rec?.resultSummaryNote || derivedNote;

    rows.push(
      formatQuotedCsvRow([
        stu.rollNumber,
        stu.name,
        formatResultStatusLabel(input.resultStatus),
        input.referredSubjectsCount,
        input.referredSemestersCount,
        input.practicalSubjectsCount,
        input.applyDelayFee ? 'Yes' : 'No',
        breakdown.examFeeAmount,
        breakdown.referredExamFeeAmount,
        breakdown.marksheetRegularAmount,
        breakdown.marksheetReferredAmount,
        breakdown.centerRegularAmount,
        breakdown.centerReferredAmount,
        breakdown.practicalFeeAmount,
        breakdown.questionFeeAmount,
        breakdown.delayFeeAmount,
        breakdown.totalAmountTk,
        paymentStatus.toUpperCase(),
        note,
      ])
    );
  });

  return rows.join('\n');
}
