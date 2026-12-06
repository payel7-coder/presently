import {
  AssessmentComponentConfig,
  AssessmentComponentKey,
  AssessmentType,
  AttendanceRecord,
  AttendanceSession,
  ClassGroup,
  ClassTest,
  ContinuousAssessmentComponentsMap,
  ContinuousAssessmentConfig,
  CourseworkAssignment,
  Student,
  StudentAssignmentEvaluation,
  StudentClassTestMark,
  StudentContinuousAssessmentMark,
  StudentMidExamMark,
  Subject,
  SubjectAssessmentCategory,
  SubjectAssignment,
  SubjectPart,
  User,
} from '../types/attendance';
import { calculateStudentAttendanceStats } from './attendanceLogic';
import { summarizeStudentClassTestMarks } from './classTestLogic';
import {
  createEmptyGradeCounts,
  GRADE_BANDS,
  GradeBucket,
  GradeDistributionItem,
  resolveLetterGrade,
  round2,
} from './gradingUtils';
import { formatCsvRow, sanitizeCsvCommentHeader } from './csvSafety';

export {
  createEmptyGradeCounts,
  GRADE_BANDS,
  resolveLetterGrade,
  round2,
  type GradeBucket,
  type GradeDistributionItem,
};

export interface BtebMarkDistribution {
  tpc: string; // Official Theory-Practical-Credit notation, e.g. "2-3-3"
  theoryContinuousMax: number; // T.C
  theoryFinalMax: number; // T.F
  practicalContinuousMax: number; // P.C
  practicalFinalMax: number; // P.F
  totalMarks: number;
}

/**
 * Verified official BTEB Diploma in Engineering (Probidhan-2022)
 * Computer Science & Technology (85) continuous & final mark distributions.
 */
export const BTEB_PROBIDHAN_2022_MARK_DISTRIBUTIONS: Record<string, BtebMarkDistribution> = {
  // 1st Semester
  '21011': { tpc: '0-6-2', theoryContinuousMax: 0, theoryFinalMax: 0, practicalContinuousMax: 50, practicalFinalMax: 50, totalMarks: 100 },
  '25711': { tpc: '2-0-2', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 0, practicalFinalMax: 0, totalMarks: 100 },
  '25712': { tpc: '2-0-2', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 0, practicalFinalMax: 0, totalMarks: 100 },
  '25911': { tpc: '3-3-4', theoryContinuousMax: 60, theoryFinalMax: 90, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 200 },
  '25912': { tpc: '3-3-4', theoryContinuousMax: 60, theoryFinalMax: 90, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 200 },
  '26611': { tpc: '0-6-2', theoryContinuousMax: 0, theoryFinalMax: 0, practicalContinuousMax: 50, practicalFinalMax: 50, totalMarks: 100 },
  '26711': { tpc: '3-3-4', theoryContinuousMax: 60, theoryFinalMax: 90, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 200 },

  // 2nd Semester
  '25721': { tpc: '2-0-2', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 0, practicalFinalMax: 0, totalMarks: 100 },
  '25722': { tpc: '2-0-2', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 0, practicalFinalMax: 0, totalMarks: 100 },
  '25812': { tpc: '0-3-1', theoryContinuousMax: 0, theoryFinalMax: 0, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 50 },
  '25921': { tpc: '3-3-4', theoryContinuousMax: 60, theoryFinalMax: 90, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 200 },
  '25922': { tpc: '3-3-4', theoryContinuousMax: 60, theoryFinalMax: 90, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 200 },
  '26621': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '26622': { tpc: '0-6-2', theoryContinuousMax: 0, theoryFinalMax: 0, practicalContinuousMax: 50, practicalFinalMax: 50, totalMarks: 100 },
  '26811': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },

  // 3rd Semester
  '25811': { tpc: '2-0-2', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 0, practicalFinalMax: 0, totalMarks: 100 },
  '25931': { tpc: '3-3-4', theoryContinuousMax: 60, theoryFinalMax: 90, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 200 },
  '28531': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28532': { tpc: '0-3-1', theoryContinuousMax: 0, theoryFinalMax: 0, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 50 },
  '28533': { tpc: '2-6-4', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 50, practicalFinalMax: 50, totalMarks: 200 },
  '26831': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },

  // 4th Semester
  '25831': { tpc: '2-0-2', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 0, practicalFinalMax: 0, totalMarks: 100 },
  '28541': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28542': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28543': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28544': { tpc: '1-6-3', theoryContinuousMax: 20, theoryFinalMax: 30, practicalContinuousMax: 50, practicalFinalMax: 50, totalMarks: 150 },
  '26841': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '29041': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },

  // 5th Semester
  '25841': { tpc: '2-0-2', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 0, practicalFinalMax: 0, totalMarks: 100 },
  '28551': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28552': { tpc: '1-6-3', theoryContinuousMax: 20, theoryFinalMax: 30, practicalContinuousMax: 50, practicalFinalMax: 50, totalMarks: 150 },
  '28553': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28554': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28555': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28556': { tpc: '0-3-1', theoryContinuousMax: 0, theoryFinalMax: 0, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 50 },

  // 6th Semester
  '25851': { tpc: '2-0-2', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 0, practicalFinalMax: 0, totalMarks: 100 },
  '25852': { tpc: '2-0-2', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 0, practicalFinalMax: 0, totalMarks: 100 },
  '28561': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28562': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28563': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28564': { tpc: '2-6-4', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 50, practicalFinalMax: 50, totalMarks: 200 },
  '28565': { tpc: '1-3-2', theoryContinuousMax: 20, theoryFinalMax: 30, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 100 },
  '28566': { tpc: '0-3-1', theoryContinuousMax: 0, theoryFinalMax: 0, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 50 },

  // 7th Semester
  '25853': { tpc: '2-0-2', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 0, practicalFinalMax: 0, totalMarks: 100 },
  '28571': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28572': { tpc: '3-3-4', theoryContinuousMax: 60, theoryFinalMax: 90, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 200 },
  '28573': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28574': { tpc: '1-3-2', theoryContinuousMax: 20, theoryFinalMax: 30, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 100 },
  '28575': { tpc: '2-3-3', theoryContinuousMax: 40, theoryFinalMax: 60, practicalContinuousMax: 25, practicalFinalMax: 25, totalMarks: 150 },
  '28576': { tpc: '0-6-2', theoryContinuousMax: 0, theoryFinalMax: 0, practicalContinuousMax: 50, practicalFinalMax: 50, totalMarks: 100 },

  // 8th Semester
  '28581': { tpc: '0-24-8', theoryContinuousMax: 0, theoryFinalMax: 0, practicalContinuousMax: 200, practicalFinalMax: 200, totalMarks: 400 },
};

export interface SubjectMarkDistributionInfo extends BtebMarkDistribution {
  category: SubjectAssessmentCategory;
  supportedTypes: AssessmentType[];
}

export const COMPONENT_METADATA: Record<
  AssessmentComponentKey,
  { label: string; shortLabel: string; optional: boolean; description: string }
> = {
  attendance: {
    label: 'Attendance',
    shortLabel: 'Attend.',
    optional: false,
    description: 'Class attendance percentage or attendance-based marks',
  },
  assignments: {
    label: 'Assignments',
    shortLabel: 'Assign.',
    optional: false,
    description: 'Marks obtained from submitted assignments / lab tasks',
  },
  classTest: {
    label: 'Class Tests (Sum)',
    shortLabel: 'CTs Sum',
    optional: true,
    description: 'Automatic sum of all conducted Class Test marks',
  },
  midExam: {
    label: 'Mid Examination',
    shortLabel: 'Mid Exam',
    optional: false,
    description: 'Marks obtained in midterm exam evaluation',
  },
  project: {
    label: 'Project',
    shortLabel: 'Project',
    optional: true,
    description: 'Optional project work / practical prototype evaluation',
  },
};

export const COMPONENT_KEYS: AssessmentComponentKey[] = [
  'attendance',
  'assignments',
  'classTest',
  'midExam',
  'project',
];

export const DEFAULT_DISABLED_CLASS_TEST_COMPONENT: AssessmentComponentConfig = {
  enabled: false,
  weight: 0,
  maxMarks: 20,
};

export function getComponentConfig(
  components: ContinuousAssessmentComponentsMap | undefined | null,
  key: AssessmentComponentKey
): AssessmentComponentConfig {
  if (!components) {
    return key === 'classTest'
      ? { ...DEFAULT_DISABLED_CLASS_TEST_COMPONENT }
      : { enabled: true, weight: 0, maxMarks: 100 };
  }
  const found = components[key];
  if (found) return found;
  if (key === 'classTest') {
    return { ...DEFAULT_DISABLED_CLASS_TEST_COMPONENT };
  }
  return { enabled: false, weight: 0, maxMarks: 100 };
}

/**
 * Resolves verified BTEB T.C / P.C mark distribution for any subject.
 * Explicitly distinguishes theory-only, practical-only, and combined subjects.
 */
export function getBtebContinuousMarkDistribution(
  subject?: Pick<
    Subject,
    'code' | 'credits' | 'theoryContinuousMax' | 'practicalContinuousMax' | 'theoryFinalMax' | 'practicalFinalMax'
  > | null
): SubjectMarkDistributionInfo {
  const code = subject?.code?.trim() || '';
  const catalogMatch = code ? BTEB_PROBIDHAN_2022_MARK_DISTRIBUTIONS[code] : undefined;

  const theoryContinuousMax =
    typeof subject?.theoryContinuousMax === 'number'
      ? Math.max(0, subject.theoryContinuousMax)
      : catalogMatch
        ? catalogMatch.theoryContinuousMax
        : 40;

  const practicalContinuousMax =
    typeof subject?.practicalContinuousMax === 'number'
      ? Math.max(0, subject.practicalContinuousMax)
      : catalogMatch
        ? catalogMatch.practicalContinuousMax
        : 25;

  const theoryFinalMax =
    typeof subject?.theoryFinalMax === 'number'
      ? Math.max(0, subject.theoryFinalMax)
      : catalogMatch
        ? catalogMatch.theoryFinalMax
        : theoryContinuousMax > 0
          ? Math.round(theoryContinuousMax * 1.5)
          : 0;

  const practicalFinalMax =
    typeof subject?.practicalFinalMax === 'number'
      ? Math.max(0, subject.practicalFinalMax)
      : catalogMatch
        ? catalogMatch.practicalFinalMax
        : practicalContinuousMax;

  const totalMarks =
    catalogMatch?.totalMarks ??
    theoryContinuousMax + theoryFinalMax + practicalContinuousMax + practicalFinalMax;

  const tpc = catalogMatch?.tpc || `0-0-${subject?.credits || 3}`;

  let category: SubjectAssessmentCategory = 'combined';
  const supportedTypes: AssessmentType[] = [];

  if (theoryContinuousMax > 0 && practicalContinuousMax === 0) {
    category = 'theory_only';
    supportedTypes.push('TC');
  } else if (theoryContinuousMax === 0 && practicalContinuousMax > 0) {
    category = 'practical_only';
    supportedTypes.push('PC');
  } else if (theoryContinuousMax > 0 && practicalContinuousMax > 0) {
    category = 'combined';
    supportedTypes.push('TC', 'PC');
  } else {
    category = 'theory_only';
    supportedTypes.push('TC');
  }

  return {
    tpc,
    theoryContinuousMax,
    theoryFinalMax,
    practicalContinuousMax,
    practicalFinalMax,
    totalMarks,
    category,
    supportedTypes,
  };
}

export function buildContinuousConfigId(
  semester: string,
  subjectId: string,
  assessmentType: AssessmentType
): string {
  const safeSem = semester.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const safeSub = subjectId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return `ca-cfg-${safeSem}__${safeSub}__${assessmentType}`;
}

export function buildContinuousMarkId(
  semester: string,
  subjectId: string,
  assessmentType: AssessmentType,
  studentId: string
): string {
  const safeSem = semester.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const safeSub = subjectId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const safeStu = studentId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return `ca-mark-${safeSem}__${safeSub}__${assessmentType}__${safeStu}`;
}

/**
 * Generates default subject-wise & semester-wise Continuous Assessment config.
 * Configures T.C and P.C independently using official BTEB max marks.
 * Preserves the classic 4-component 100% split unless `classTestDefault.enabled` is true
 * (e.g. when Class Tests are already recorded or explicitly enabled).
 */
export function getDefaultContinuousAssessmentConfig(params: {
  subject: Subject;
  semester: string;
  assessmentType: AssessmentType;
  classTestDefault?: { enabled?: boolean; maxMarks?: number };
}): ContinuousAssessmentConfig {
  const { subject, semester, assessmentType, classTestDefault } = params;
  const dist = getBtebContinuousMarkDistribution(subject);

  const rawMax =
    assessmentType === 'TC' ? dist.theoryContinuousMax : dist.practicalContinuousMax;
  const maxContinuousMarks = rawMax > 0 ? rawMax : assessmentType === 'TC' ? 40 : 25;
  const ctEnabled = Boolean(classTestDefault?.enabled);
  const ctMax =
    classTestDefault?.maxMarks && classTestDefault.maxMarks > 0
      ? round2(classTestDefault.maxMarks)
      : 20;

  // T.C and P.C have independent default component splits totaling 100%
  const components: ContinuousAssessmentComponentsMap = ctEnabled
    ? assessmentType === 'TC'
      ? {
          attendance: { enabled: true, weight: 10, maxMarks: 100 },
          assignments: { enabled: true, weight: 15, maxMarks: 100 },
          classTest: { enabled: true, weight: 15, maxMarks: ctMax },
          midExam: { enabled: true, weight: 30, maxMarks: 30 },
          project: { enabled: true, weight: 30, maxMarks: 100 },
        }
      : {
          attendance: { enabled: true, weight: 10, maxMarks: 100 },
          assignments: { enabled: true, weight: 15, maxMarks: 100 },
          classTest: { enabled: true, weight: 15, maxMarks: ctMax },
          midExam: { enabled: true, weight: 20, maxMarks: 30 },
          project: { enabled: true, weight: 40, maxMarks: 100 },
        }
    : assessmentType === 'TC'
      ? {
          attendance: { enabled: true, weight: 10, maxMarks: 100 },
          assignments: { enabled: true, weight: 20, maxMarks: 100 },
          classTest: { enabled: false, weight: 0, maxMarks: ctMax },
          midExam: { enabled: true, weight: 30, maxMarks: 30 },
          project: { enabled: true, weight: 40, maxMarks: 100 },
        }
      : {
          attendance: { enabled: true, weight: 10, maxMarks: 100 },
          assignments: { enabled: true, weight: 20, maxMarks: 100 },
          classTest: { enabled: false, weight: 0, maxMarks: ctMax },
          midExam: { enabled: true, weight: 20, maxMarks: 30 },
          project: { enabled: true, weight: 50, maxMarks: 100 },
        };

  return {
    id: buildContinuousConfigId(semester, subject.id, assessmentType),
    semester,
    subjectId: subject.id,
    subjectCode: subject.code,
    assessmentType,
    maxContinuousMarks,
    components,
    updatedAt: '',
  };
}

export interface ConfigValidationResult {
  valid: boolean;
  error?: string;
  activeWeightTotal: number;
  enabledCount: number;
}

export function validateContinuousAssessmentConfig(
  config: Pick<ContinuousAssessmentConfig, 'maxContinuousMarks' | 'components'>
): ConfigValidationResult {
  if (!Number.isFinite(config.maxContinuousMarks) || config.maxContinuousMarks <= 0) {
    return {
      valid: false,
      error: 'Applicable maximum continuous marks must be greater than 0.',
      activeWeightTotal: 0,
      enabledCount: 0,
    };
  }

  let activeWeightTotal = 0;
  let enabledCount = 0;

  for (const key of COMPONENT_KEYS) {
    const rawComp = config.components[key];
    const comp = rawComp ?? (key === 'classTest' ? DEFAULT_DISABLED_CLASS_TEST_COMPONENT : undefined);
    if (!comp) {
      return {
        valid: false,
        error: `Missing configuration for ${COMPONENT_METADATA[key].label}.`,
        activeWeightTotal,
        enabledCount,
      };
    }
    if (!Number.isFinite(comp.weight) || comp.weight < 0 || comp.weight > 100) {
      return {
        valid: false,
        error: `${COMPONENT_METADATA[key].label} weight must be between 0% and 100%.`,
        activeWeightTotal,
        enabledCount,
      };
    }
    if (comp.enabled) {
      enabledCount++;
      if (!Number.isFinite(comp.maxMarks) || comp.maxMarks <= 0) {
        return {
          valid: false,
          error: `${COMPONENT_METADATA[key].label} scale max marks must be greater than 0.`,
          activeWeightTotal,
          enabledCount,
        };
      }
      activeWeightTotal += comp.weight;
    }
  }

  activeWeightTotal = round2(activeWeightTotal);

  if (enabledCount === 0) {
    return {
      valid: false,
      error: 'At least one evaluation component must be enabled.',
      activeWeightTotal,
      enabledCount,
    };
  }

  if (Math.abs(activeWeightTotal - 100) > 0.01) {
    return {
      valid: false,
      error: `Total weight of enabled components must equal 100% (currently ${activeWeightTotal}%).`,
      activeWeightTotal,
      enabledCount,
    };
  }

  return {
    valid: true,
    activeWeightTotal,
    enabledCount,
  };
}

export interface StudentComponentScoresInput {
  attendance: { obtained: number; max: number };
  assignments: { obtained: number; max: number };
  classTest?: { obtained: number; max: number };
  midExam: { obtained: number; max: number };
  project: { obtained: number; max: number };
}

export interface ComponentCalculationBreakdown {
  key: AssessmentComponentKey;
  label: string;
  enabled: boolean;
  obtained: number;
  max: number;
  normalizedPct: number;
  weight: number;
  contributionPct: number;
  contributionMarks: number;
}

export interface ContinuousCalculationResult {
  breakdown: Record<AssessmentComponentKey, ComponentCalculationBreakdown>;
  totalPercentage: number;
  finalMarks: number;
  maxContinuousMarks: number;
}

export function normalizeComponentPercentage(obtained: number, max: number): number {
  if (!Number.isFinite(obtained) || !Number.isFinite(max) || max <= 0) {
    return 0;
  }
  const rawPct = (obtained / max) * 100;
  return round2(Math.min(100, Math.max(0, rawPct)));
}

export function validateComponentScoreInput(
  obtained: number,
  max: number,
  label: string
): { valid: boolean; error?: string } {
  if (!Number.isFinite(max) || max <= 0) {
    return { valid: false, error: `${label} maximum marks must be greater than 0.` };
  }
  if (!Number.isFinite(obtained) || obtained < 0) {
    return { valid: false, error: `${label} obtained marks cannot be negative.` };
  }
  if (obtained > max) {
    return {
      valid: false,
      error: `${label} obtained marks (${obtained}) cannot exceed maximum (${max}).`,
    };
  }
  return { valid: true };
}

/**
 * Calculates final T.C / P.C continuous assessment marks:
 * 1. Normalizes each enabled component score to 0–100%.
 * 2. Multiplies each normalized score by its configured weight %.
 * 3. Sums weighted contributions -> Total Percentage.
 * 4. Converts Total Percentage to applicable max T.C or P.C marks.
 */
export function calculateContinuousAssessmentScore(params: {
  scores: StudentComponentScoresInput;
  config: Pick<ContinuousAssessmentConfig, 'maxContinuousMarks' | 'components'>;
}): ContinuousCalculationResult {
  const { scores, config } = params;
  const maxContinuous = Math.max(0, Number(config.maxContinuousMarks) || 0);

  const breakdown = {} as Record<AssessmentComponentKey, ComponentCalculationBreakdown>;
  let totalPercentageRaw = 0;

  for (const key of COMPONENT_KEYS) {
    const compCfg = getComponentConfig(config.components, key);
    const scoreEntry = scores[key];
    const resolvedMax =
      scoreEntry && Number.isFinite(scoreEntry.max) && scoreEntry.max > 0
        ? scoreEntry.max
        : compCfg.maxMarks > 0
          ? compCfg.maxMarks
          : 100;
    const resolvedObtained = Math.max(0, Number(scoreEntry?.obtained) || 0);

    if (!compCfg?.enabled || compCfg.weight <= 0) {
      breakdown[key] = {
        key,
        label: COMPONENT_METADATA[key].label,
        enabled: Boolean(compCfg?.enabled),
        obtained: resolvedObtained,
        max: resolvedMax,
        normalizedPct: 0,
        weight: 0,
        contributionPct: 0,
        contributionMarks: 0,
      };
      continue;
    }

    const normalizedPct = normalizeComponentPercentage(resolvedObtained, resolvedMax);
    const weight = compCfg.weight;
    const contributionPct = round2(normalizedPct * (weight / 100));
    const contributionMarks = round2((contributionPct / 100) * maxContinuous);

    totalPercentageRaw += normalizedPct * (weight / 100);

    breakdown[key] = {
      key,
      label: COMPONENT_METADATA[key].label,
      enabled: true,
      obtained: resolvedObtained,
      max: resolvedMax,
      normalizedPct,
      weight,
      contributionPct,
      contributionMarks,
    };
  }

  const totalPercentage = round2(Math.min(100, Math.max(0, totalPercentageRaw)));
  const finalMarks = round2((totalPercentage / 100) * maxContinuous);

  return {
    breakdown,
    totalPercentage,
    finalMarks,
    maxContinuousMarks: maxContinuous,
  };
}

export function isMarkSnapshotOutdated(
  mark: StudentContinuousAssessmentMark | undefined,
  activeConfig: ContinuousAssessmentConfig
): boolean {
  if (!mark || !mark.configSnapshot) return false;
  if (Math.abs(mark.configSnapshot.maxContinuousMarks - activeConfig.maxContinuousMarks) > 0.01) {
    return true;
  }
  for (const key of COMPONENT_KEYS) {
    const snapComp = getComponentConfig(mark.configSnapshot.components, key);
    const activeComp = getComponentConfig(activeConfig.components, key);
    if (snapComp.enabled !== activeComp.enabled) {
      return true;
    }
    if (
      (snapComp.enabled || activeComp.enabled) &&
      Math.abs(snapComp.weight - activeComp.weight) > 0.01
    ) {
      return true;
    }
  }
  return false;
}

export interface SyncedComponentPreview {
  studentId: string;
  attendancePct: number | null;
  attendanceSessionsCount: number;
  assignmentsPct: number | null;
  gradedAssignmentsCount: number;
  classTestScore: number | null;
  classTestMax: number | null;
  classTestCount: number;
  midExamScore: number | null;
  midExamMax: number | null;
}

/**
 * Pulls live Attendance % (from recorded roll-call sessions for the matching subject & part),
 * Assignment % (from graded coursework evaluations for the matching subject & part),
 * summed Class Test marks (sum of all graded CTs for the matching subject, part & semester),
 * and saved Mid Exam marks (for the matching subject & part).
 */
export function computeSyncedComponentScores(params: {
  students: Student[];
  subjectId: string;
  assessmentType: AssessmentType;
  sessions: AttendanceSession[];
  records: AttendanceRecord[];
  courseworkAssignments: CourseworkAssignment[];
  studentEvaluations: StudentAssignmentEvaluation[];
  classTests?: ClassTest[];
  classTestMarks?: StudentClassTestMark[];
  midExamMarks?: StudentMidExamMark[];
  semester?: string;
}): Record<string, SyncedComponentPreview> {
  const {
    students,
    subjectId,
    assessmentType,
    sessions,
    records,
    courseworkAssignments,
    studentEvaluations,
    classTests = [],
    classTestMarks = [],
    midExamMarks = [],
    semester,
  } = params;

  const targetPart: SubjectPart = assessmentType === 'TC' ? 'theory' : 'practical';
  const matchingSessions = sessions.filter(
    s => s.subjectId === subjectId && (s.part || 'theory') === targetPart
  );
  const matchingCoursework = courseworkAssignments.filter(
    cw => cw.subjectId === subjectId && (cw.part || 'theory') === targetPart
  );
  const courseworkById = new Map(matchingCoursework.map(cw => [cw.id, cw]));

  const midMarkByStudentId = new Map<string, StudentMidExamMark>();
  midExamMarks.forEach(m => {
    if (
      m.subjectId === subjectId &&
      (m.part || 'theory') === targetPart &&
      (!semester || m.semester === semester)
    ) {
      midMarkByStudentId.set(m.studentId, m);
    }
  });

  const ctAggregate = summarizeStudentClassTestMarks({
    classTests,
    classTestMarks,
    students,
    subjectId,
    part: targetPart,
    semester,
  });

  const result: Record<string, SyncedComponentPreview> = {};

  students.forEach(student => {
    // 1. Attendance %
    let attendancePct: number | null = null;
    if (matchingSessions.length > 0) {
      const stats = calculateStudentAttendanceStats(student, matchingSessions, records);
      if (stats.totalSessions > 0) {
        attendancePct = round2(stats.attendancePercentage);
      }
    }

    // 2. Assignments %
    let assignmentsPct: number | null = null;
    let gradedCount = 0;
    let earnedTotal = 0;
    let maxTotal = 0;

    if (matchingCoursework.length > 0) {
      studentEvaluations.forEach(ev => {
        if (ev.studentId !== student.id) return;
        const cw = courseworkById.get(ev.courseworkId);
        if (!cw || cw.maxMarks <= 0) return;
        if (typeof ev.marksObtained === 'number' && Number.isFinite(ev.marksObtained)) {
          earnedTotal += Math.max(0, Math.min(cw.maxMarks, ev.marksObtained));
          maxTotal += cw.maxMarks;
          gradedCount++;
        } else if (ev.status === 'missing') {
          maxTotal += cw.maxMarks;
          gradedCount++;
        }
      });
      if (maxTotal > 0) {
        assignmentsPct = round2(Math.min(100, Math.max(0, (earnedTotal / maxTotal) * 100)));
      }
    }

    // 3. Summed Class Tests score & full marks
    const stuCt = ctAggregate.byStudentId[student.id];
    const classTestScore =
      stuCt && stuCt.hasRecordedMarks && stuCt.totalObtained !== null
        ? stuCt.totalObtained
        : null;
    const classTestMax =
      stuCt && stuCt.hasRecordedMarks && stuCt.totalFullMarks > 0
        ? stuCt.totalFullMarks
        : null;
    const classTestCount = stuCt ? stuCt.activeTestsCount : 0;

    // 4. Mid Exam score & scale
    let midExamScore: number | null = null;
    let midExamMax: number | null = null;
    const midMark = midMarkByStudentId.get(student.id);
    if (midMark) {
      const resolvedFull = Number(midMark.fullMarks) > 0 ? Number(midMark.fullMarks) : 30;
      if (midMark.status === 'absent') {
        midExamScore = 0;
        midExamMax = resolvedFull;
      } else if (
        typeof midMark.marksObtained === 'number' &&
        Number.isFinite(midMark.marksObtained)
      ) {
        midExamScore = round2(Math.max(0, Math.min(resolvedFull, midMark.marksObtained)));
        midExamMax = resolvedFull;
      }
    }

    result[student.id] = {
      studentId: student.id,
      attendancePct,
      attendanceSessionsCount: matchingSessions.length,
      assignmentsPct,
      gradedAssignmentsCount: gradedCount,
      classTestScore,
      classTestMax,
      classTestCount,
      midExamScore,
      midExamMax,
    };
  });

  return result;
}

export function canUserAccessSubjectAssessment(params: {
  user: User | null;
  subjectId: string;
  assessmentType: AssessmentType;
  assignments: SubjectAssignment[];
}): boolean {
  const { user, subjectId, assessmentType, assignments } = params;
  if (!user) return false;
  if (user.role === 'admin') return true;
  const targetPart: SubjectPart = assessmentType === 'TC' ? 'theory' : 'practical';
  return assignments.some(
    a =>
      a.teacherId === user.id &&
      a.subjectId === subjectId &&
      (a.part || 'theory') === targetPart
  );
}

export function filterSubjectsForAssessment(params: {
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

export function exportContinuousAssessmentToCSV(params: {
  subject: Subject;
  classGroup: ClassGroup;
  assessmentType: AssessmentType;
  config: ContinuousAssessmentConfig;
  students: Student[];
  getStudentScores: (studentId: string) => StudentComponentScoresInput;
}): string {
  const { subject, classGroup, assessmentType, config, students, getStudentScores } = params;
  const enabledKeys = COMPONENT_KEYS.filter(k => getComponentConfig(config.components, k).enabled);

  const componentHeaders = enabledKeys.flatMap(k => [
    `${COMPONENT_METADATA[k].label} Score`,
    `${COMPONENT_METADATA[k].label} (%)`,
    `${COMPONENT_METADATA[k].label} Contrib (%)`,
  ]);

  const headers = [
    'Roll No',
    'Registration No',
    'Student Name',
    ...componentHeaders,
    'Total Weighted (%)',
    `Final ${assessmentType} Marks (/${config.maxContinuousMarks})`,
  ];

  const rows: string[] = [
    sanitizeCsvCommentHeader(
      `# Continuous Assessment Sheet (${assessmentType === 'TC' ? 'Theory Continuous - T.C' : 'Practical Continuous - P.C'})`
    ),
    sanitizeCsvCommentHeader(
      `# Subject: ${subject.code} - ${subject.name} | Semester: ${classGroup.semester} (${classGroup.name})`
    ),
    sanitizeCsvCommentHeader(
      `# Weight Rules: ${enabledKeys.map(k => `${COMPONENT_METADATA[k].label} ${getComponentConfig(config.components, k).weight}%`).join(' | ')} | Max Marks: ${config.maxContinuousMarks}`
    ),
    formatCsvRow(headers),
  ];

  students.forEach(stu => {
    const scores = getStudentScores(stu.id);
    const calc = calculateContinuousAssessmentScore({ scores, config });
    const compCols = enabledKeys.flatMap(k => {
      const b = calc.breakdown[k];
      return [
        `${b.obtained} / ${b.max}`,
        `${b.normalizedPct.toFixed(2)}%`,
        `${b.contributionPct.toFixed(2)}%`,
      ];
    });

    rows.push(
      formatCsvRow([
        stu.rollNumber,
        stu.registrationNumber || '-',
        stu.name,
        ...compCols,
        `${calc.totalPercentage.toFixed(2)}%`,
        calc.finalMarks.toFixed(2),
      ])
    );
  });

  return rows.join('\n');
}

export interface ContinuousStudentDraft {
  attendanceScore: string;
  attendanceMax: string;
  assignmentsScore: string;
  assignmentsMax: string;
  classTestScore?: string;
  classTestMax?: string;
  midExamScore: string;
  midExamMax: string;
  projectScore: string;
  projectMax: string;
}

export type QuickMaxMarkMode = 'fill_max_scores' | 'apply_max_scale';
export type QuickMaxMarkTarget = 'all' | AssessmentComponentKey;

export interface ApplyQuickMaxMarksResult {
  valid: boolean;
  error?: string;
  updatedStudentCount: number;
  targetKeys: AssessmentComponentKey[];
  drafts: Record<string, ContinuousStudentDraft>;
}

/**
 * Applies a 1-click max-marks operation across target students' continuous assessment drafts:
 * - 'fill_max_scores': Sets obtained score = max mark (100%) for the target enabled component(s).
 * - 'apply_max_scale': Sets component max scale (/ Max) to customMax (single component) or
 *   config default maxMarks ('all'), clamping any higher obtained score to the new max.
 */
export function applyQuickMaxMarksToDrafts(params: {
  targetStudentIds: string[];
  allStudentIds: string[];
  currentDrafts: Record<string, ContinuousStudentDraft>;
  config: Pick<ContinuousAssessmentConfig, 'components'>;
  target: QuickMaxMarkTarget;
  mode: QuickMaxMarkMode;
  customMaxScale?: number | null;
}): ApplyQuickMaxMarksResult {
  const {
    targetStudentIds,
    allStudentIds,
    currentDrafts,
    config,
    target,
    mode,
    customMaxScale,
  } = params;

  const enabledKeys = COMPONENT_KEYS.filter(k => getComponentConfig(config.components, k).enabled);
  const targetKeys: AssessmentComponentKey[] =
    target === 'all'
      ? enabledKeys
      : getComponentConfig(config.components, target).enabled
        ? [target]
        : [];

  if (targetKeys.length === 0) {
    return {
      valid: false,
      error: 'Selected assessment component is currently disabled.',
      updatedStudentCount: 0,
      targetKeys: [],
      drafts: currentDrafts,
    };
  }

  if (mode === 'apply_max_scale' && target !== 'all') {
    const parsedScale = Number(customMaxScale);
    if (!Number.isFinite(parsedScale) || parsedScale <= 0 || parsedScale > 1000) {
      return {
        valid: false,
        error: 'Max scale must be between 1 and 1000.',
        updatedStudentCount: 0,
        targetKeys,
        drafts: currentDrafts,
      };
    }
  }

  const targetSet = new Set(targetStudentIds);
  const nextDrafts: Record<string, ContinuousStudentDraft> = {};

  const buildFallbackDraft = (): ContinuousStudentDraft => ({
    attendanceScore: '0',
    attendanceMax: String(config.components.attendance.maxMarks || 100),
    assignmentsScore: '0',
    assignmentsMax: String(config.components.assignments.maxMarks || 100),
    classTestScore: '0',
    classTestMax: String(getComponentConfig(config.components, 'classTest').maxMarks || 20),
    midExamScore: '0',
    midExamMax: String(config.components.midExam.maxMarks || 30),
    projectScore: '0',
    projectMax: String(config.components.project.maxMarks || 100),
  });

  const idsToProcess = Array.from(new Set([...allStudentIds, ...targetStudentIds]));
  let updatedStudentCount = 0;

  idsToProcess.forEach(studentId => {
    const existing: ContinuousStudentDraft = currentDrafts[studentId]
      ? {
          classTestScore: '0',
          classTestMax: String(getComponentConfig(config.components, 'classTest').maxMarks || 20),
          ...currentDrafts[studentId],
        }
      : buildFallbackDraft();

    if (!targetSet.has(studentId)) {
      nextDrafts[studentId] = existing;
      return;
    }

    targetKeys.forEach(key => {
      const scoreField = `${key}Score` as keyof ContinuousStudentDraft;
      const maxField = `${key}Max` as keyof ContinuousStudentDraft;
      const configDefaultMax = Math.max(1, Number(getComponentConfig(config.components, key).maxMarks) || 100);
      const currentMaxNum = Number(existing[maxField]);
      const resolvedCurrentMax =
        Number.isFinite(currentMaxNum) && currentMaxNum > 0 ? currentMaxNum : configDefaultMax;

      if (mode === 'fill_max_scores') {
        existing[maxField] = String(resolvedCurrentMax);
        existing[scoreField] = String(resolvedCurrentMax);
      } else {
        const nextMax =
          target === 'all'
            ? configDefaultMax
            : Math.max(1, Number(customMaxScale) || configDefaultMax);
        existing[maxField] = String(nextMax);
        const currentScoreNum = Number(existing[scoreField]);
        if (Number.isFinite(currentScoreNum) && currentScoreNum > nextMax) {
          existing[scoreField] = String(nextMax);
        } else if (!Number.isFinite(currentScoreNum) || currentScoreNum < 0) {
          existing[scoreField] = '0';
        }
      }
    });

    nextDrafts[studentId] = existing;
    updatedStudentCount++;
  });

  return {
    valid: true,
    updatedStudentCount,
    targetKeys,
    drafts: nextDrafts,
  };
}

export interface ContinuousAssessmentSummaryStats {
  scopeLabel: string;
  totalStudents: number;
  submittedCount: number;
  pendingCount: number;
  evaluatedCount: number;
  submissionRate: number;
  maxMarks: number;
  averageMarks: number | null;
  averagePercentage: number | null;
  highestMarks: number | null;
  lowestMarks: number | null;
  gradeDistribution: GradeDistributionItem[];
}

function buildEmptyGradeDistribution(): GradeDistributionItem[] {
  return GRADE_BANDS.map(band => ({
    grade: band.grade,
    rangeLabel: band.rangeLabel,
    count: 0,
    percentage: 0,
  }));
}

function finalizeSummaryStats(params: {
  scopeLabel: string;
  totalStudents: number;
  submittedCount: number;
  maxMarks: number;
  evaluatedScores: Array<{ marks: number; pct: number }>;
}): ContinuousAssessmentSummaryStats {
  const { scopeLabel, totalStudents, submittedCount, maxMarks, evaluatedScores } = params;
  const pendingCount = Math.max(0, totalStudents - submittedCount);
  const submissionRate =
    totalStudents > 0 ? Math.round((submittedCount / totalStudents) * 1000) / 10 : 0;

  const evaluatedCount = evaluatedScores.length;
  const counts = createEmptyGradeCounts();

  let sumMarks = 0;
  let sumPct = 0;
  let highestMarks: number | null = null;
  let lowestMarks: number | null = null;

  evaluatedScores.forEach(item => {
    sumMarks += item.marks;
    sumPct += item.pct;
    if (highestMarks === null || item.marks > highestMarks) highestMarks = item.marks;
    if (lowestMarks === null || item.marks < lowestMarks) lowestMarks = item.marks;
    counts[resolveLetterGrade(item.pct)]++;
  });

  const averageMarks = evaluatedCount > 0 ? round2(sumMarks / evaluatedCount) : null;
  const averagePercentage = evaluatedCount > 0 ? round2(sumPct / evaluatedCount) : null;

  const gradeDistribution: GradeDistributionItem[] = GRADE_BANDS.map(band => ({
    grade: band.grade,
    rangeLabel: band.rangeLabel,
    count: counts[band.grade],
    percentage:
      evaluatedCount > 0 ? Math.round((counts[band.grade] / evaluatedCount) * 100) : 0,
  }));

  return {
    scopeLabel,
    totalStudents,
    submittedCount,
    pendingCount,
    evaluatedCount,
    submissionRate,
    maxMarks,
    averageMarks,
    averagePercentage,
    highestMarks: highestMarks !== null ? round2(highestMarks) : null,
    lowestMarks: lowestMarks !== null ? round2(lowestMarks) : null,
    gradeDistribution,
  };
}

/**
 * Computes Summary Card stats for the active Continuous Assessment ledger (T.C / P.C):
 * counts saved marks or live non-zero score entries as active submissions.
 */
export function calculateContinuousLedgerSummaryStats(params: {
  scopeLabel: string;
  students: Student[];
  config: Pick<ContinuousAssessmentConfig, 'maxContinuousMarks' | 'components'>;
  drafts: Record<string, ContinuousStudentDraft>;
  calculations: Record<string, ContinuousCalculationResult>;
  savedStudentIds: Set<string>;
}): ContinuousAssessmentSummaryStats {
  const { scopeLabel, students, config, drafts, calculations, savedStudentIds } = params;
  const enabledKeys = COMPONENT_KEYS.filter(k => getComponentConfig(config.components, k).enabled);

  if (students.length === 0) {
    return {
      scopeLabel,
      totalStudents: 0,
      submittedCount: 0,
      pendingCount: 0,
      evaluatedCount: 0,
      submissionRate: 0,
      maxMarks: config.maxContinuousMarks,
      averageMarks: null,
      averagePercentage: null,
      highestMarks: null,
      lowestMarks: null,
      gradeDistribution: buildEmptyGradeDistribution(),
    };
  }

  let submittedCount = 0;
  const evaluatedScores: Array<{ marks: number; pct: number }> = [];

  students.forEach(stu => {
    const draft = drafts[stu.id];
    const hasNonZeroInput = Boolean(
      draft &&
        enabledKeys.some(key => {
          const scoreField = `${key}Score` as keyof ContinuousStudentDraft;
          const num = Number(draft[scoreField]);
          return Number.isFinite(num) && num > 0;
        })
    );
    const isSubmitted = savedStudentIds.has(stu.id) || hasNonZeroInput;

    if (isSubmitted) {
      submittedCount++;
      const calc = calculations[stu.id];
      if (calc) {
        evaluatedScores.push({
          marks: calc.finalMarks,
          pct: calc.totalPercentage,
        });
      }
    }
  });

  return finalizeSummaryStats({
    scopeLabel,
    totalStudents: students.length,
    submittedCount,
    maxMarks: config.maxContinuousMarks,
    evaluatedScores,
  });
}

/**
 * Computes Summary Card stats for a specific Coursework Assignment linked to the current
 * Continuous Assessment subject & part (Theory -> T.C, Practical -> P.C).
 */
export function calculateCourseworkAssignmentSummaryStats(params: {
  coursework: CourseworkAssignment;
  students: Student[];
  evaluations: StudentAssignmentEvaluation[];
}): ContinuousAssessmentSummaryStats {
  const { coursework, students, evaluations } = params;
  const evalByStudent = new Map<string, StudentAssignmentEvaluation>();
  evaluations.forEach(ev => {
    if (ev.courseworkId === coursework.id) {
      evalByStudent.set(ev.studentId, ev);
    }
  });

  let submittedCount = 0;
  const evaluatedScores: Array<{ marks: number; pct: number }> = [];

  students.forEach(stu => {
    const ev = evalByStudent.get(stu.id);
    const status = ev?.status || 'pending';

    if (status === 'submitted' || status === 'late' || status === 'graded') {
      submittedCount++;
    }

    const hasNumeric = typeof ev?.marksObtained === 'number' && Number.isFinite(ev.marksObtained);
    if ((hasNumeric && (status === 'graded' || status === 'missing')) || status === 'missing') {
      const marks = hasNumeric ? Math.max(0, Number(ev!.marksObtained)) : 0;
      const pct =
        coursework.maxMarks > 0
          ? Math.min(100, Math.max(0, (marks / coursework.maxMarks) * 100))
          : 0;
      evaluatedScores.push({ marks, pct });
    }
  });

  return finalizeSummaryStats({
    scopeLabel: `${coursework.title} · Due ${coursework.dueDate} · Max ${coursework.maxMarks}`,
    totalStudents: students.length,
    submittedCount,
    maxMarks: coursework.maxMarks,
    evaluatedScores,
  });
}


