import { BTEB_CURRICULUM_2022_SUBJECTS } from '../data/btebCurriculum';
import {
  BtebPublicationSection,
  SemesterResultStatus,
  Student,
  StudentSemesterResult,
  Subject,
  User,
} from '../types/attendance';
import { formatQuotedCsvRow, sanitizeCsvCommentHeader } from './csvSafety';
import { round2 } from './gradingUtils';

export const BTEB_SEMESTERS = [
  '1st',
  '2nd',
  '3rd',
  '4th',
  '5th',
  '6th',
  '7th',
  '8th',
] as const;

export const SEMESTER_ORDER_MAP: Record<string, number> = {
  '1st': 1,
  '2nd': 2,
  '3rd': 3,
  '4th': 4,
  '5th': 5,
  '6th': 6,
  '7th': 7,
  '8th': 8,
};

const DIGIT_TO_SEMESTER: Record<string, (typeof BTEB_SEMESTERS)[number]> = {
  '1': '1st',
  '2': '2nd',
  '3': '3rd',
  '4': '4th',
  '5': '5th',
  '6': '6th',
  '7': '7th',
  '8': '8th',
};

export type ReferredSubjectComponent = 'T' | 'P' | 'T,P';

const VALID_SEMESTER_SET = new Set<string>(BTEB_SEMESTERS);
const VALID_ID_RE = /^[a-zA-Z0-9._:-]{1,128}$/;
const PARSED_REFERRED_CODE_RE =
  /^([A-Za-z0-9][A-Za-z0-9-]{1,18})(?:\((T|P|T,P|P,T)\))?$/i;
const VALID_SUBJECT_CODE_RE =
  /^[A-Za-z0-9][A-Za-z0-9-]{1,18}(?:\((?:T|P|T,P)\))?$/;
export const MAX_REFERRED_CODES_PER_RESULT = 40;

export function isValidBtebSemester(semester: string | undefined | null): boolean {
  return typeof semester === 'string' && VALID_SEMESTER_SET.has(semester.trim());
}

export function compareSemesterLabels(a: string, b: string): number {
  const rankA = SEMESTER_ORDER_MAP[a] ?? 99;
  const rankB = SEMESTER_ORDER_MAP[b] ?? 99;
  if (rankA !== rankB) return rankA - rankB;
  return a.localeCompare(b);
}

export function buildSemesterResultId(studentId: string, semester: string): string {
  const cleanStudent = (studentId || '').trim();
  const cleanSemester = (semester || '').trim();
  return `semres-${cleanStudent}-${cleanSemester}`;
}

export function canUserManageSemesterResults(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.approvalStatus && user.approvalStatus !== 'approved') return false;
  return user.role === 'admin';
}

export function extractBaseSubjectCode(code: string): string {
  return String(code ?? '')
    .trim()
    .toUpperCase()
    .replace(/\((?:T|P|T,P|P,T)\)$/i, '');
}

export function extractReferredComponent(
  code: string
): ReferredSubjectComponent | null {
  const match = /\((T|P|T,P|P,T)\)$/i.exec(String(code ?? '').trim());
  if (!match) return null;
  const upper = match[1].toUpperCase();
  if (upper === 'P,T') return 'T,P';
  if (upper === 'T' || upper === 'P' || upper === 'T,P') return upper;
  return null;
}

export function setReferredCodeComponent(
  code: string,
  component: ReferredSubjectComponent | null
): string {
  const base = extractBaseSubjectCode(code);
  if (!base) return '';
  return component ? `${base}(${component})` : base;
}

function mergeComponentTags(
  a: ReferredSubjectComponent | null,
  b: ReferredSubjectComponent | null
): ReferredSubjectComponent | null {
  if (!a) return b;
  if (!b) return a;
  if (a === b) return a;
  return 'T,P';
}

function tokenizeReferredInput(
  input: string | readonly string[] | undefined | null
): string[] {
  const rawEntries = Array.isArray(input) ? input.map(v => String(v ?? '')) : [String(input ?? '')];
  const tokens: string[] = [];

  for (const rawEntry of rawEntries) {
    // Strip common BTEB PDF / portal wrappers like `{ 25911(T), 25711(P) }` or `ref_sub: ...`
    let normalized = rawEntry
      .replace(/\b(?:ref_sub|ref|referred|sub_list)\s*[:=]/gi, ' ')
      .replace(/[{}[\]]/g, ' ');

    // Collapse internal spaces inside `( T )`, `( P )`, `( T , P )` and gap before parens `25911 (T)`
    normalized = normalized
      .replace(/\(\s*(T|P)\s*,\s*(T|P)\s*\)/gi, (_, first: string, second: string) => {
        const a = first.toUpperCase();
        const b = second.toUpperCase();
        if (a === b) return `(${a})`;
        return '(T,P)';
      })
      .replace(/\(\s*(T|P)\s*\)/gi, (_, tag: string) => `(${tag.toUpperCase()})`)
      .replace(/([A-Za-z0-9-])\s+(\((?:T|P|T,P|P,T)\))/gi, '$1$2')
      // Temporarily guard `(T,P)` commas so CSV/comma splitting does not split `(T,P)` in half
      .replace(/\(T,P\)/gi, '(T~P)')
      .replace(/\(P,T\)/gi, '(T~P)');

    const split = normalized.split(/[\s,;|/\n\r]+/);
    for (const part of split) {
      const restored = part.replace(/\(T~P\)/g, '(T,P)').trim();
      if (restored) {
        tokens.push(restored);
      }
    }
  }

  return tokens;
}

/**
 * Parses raw BTEB board referred strings (including `{ 25911(T), 25711 (P), 28541(T,P) }` or `ref_sub: ...`)
 * into normalized uppercase codes while deduplicating & merging duplicate base codes (e.g. T + P -> T,P).
 */
export function parseReferredSubjectCodesInput(
  input: string | readonly string[] | undefined | null
): string[] {
  const rawTokens = tokenizeReferredInput(input);
  const order: string[] = [];
  const mergedByBase = new Map<
    string,
    { baseCode: string; component: ReferredSubjectComponent | null; rawInvalid?: string }
  >();

  for (const token of rawTokens) {
    const upper = token.toUpperCase();
    const match = PARSED_REFERRED_CODE_RE.exec(upper);
    if (!match) {
      // Preserve malformed token once so validator can reject with a clear diagnostic error
      const invalidKey = `INVALID:${upper}`;
      if (!mergedByBase.has(invalidKey)) {
        mergedByBase.set(invalidKey, { baseCode: upper, component: null, rawInvalid: upper });
        order.push(invalidKey);
      }
      continue;
    }

    const baseCode = match[1].toUpperCase();
    const rawComp = match[2]?.toUpperCase();
    const component: ReferredSubjectComponent | null =
      rawComp === 'P,T' || rawComp === 'T,P'
        ? 'T,P'
        : rawComp === 'T'
          ? 'T'
          : rawComp === 'P'
            ? 'P'
            : null;

    const existing = mergedByBase.get(baseCode);
    if (!existing) {
      mergedByBase.set(baseCode, { baseCode, component });
      order.push(baseCode);
    } else {
      existing.component = mergeComponentTags(existing.component, component);
    }
  }

  return order.map(key => {
    const entry = mergedByBase.get(key)!;
    if (entry.rawInvalid) return entry.rawInvalid;
    return entry.component ? `${entry.baseCode}(${entry.component})` : entry.baseCode;
  });
}

export interface ResolvedReferredSubjectDetail {
  code: string;
  baseCode: string;
  component: ReferredSubjectComponent | null;
  name?: string;
  semester: string;
  semesterRank: number;
  originSource: 'catalog' | 'code_pattern' | 'fallback';
}

export interface ReferredSemesterBucket {
  semester: string;
  semesterRank: number;
  count: number;
  items: ResolvedReferredSubjectDetail[];
}

function buildSubjectLookupMap(subjects?: readonly Subject[]): Map<string, Subject> {
  const map = new Map<string, Subject>();
  for (const s of BTEB_CURRICULUM_2022_SUBJECTS) {
    map.set(s.code.trim().toUpperCase(), s);
  }
  if (subjects && subjects.length > 0) {
    for (const s of subjects) {
      map.set(s.code.trim().toUpperCase(), s);
    }
  }
  return map;
}

export function resolveReferredSubjectDetails(
  codes: readonly string[],
  entrySemester?: string,
  subjects?: readonly Subject[]
): ResolvedReferredSubjectDetail[] {
  const normalizedCodes = parseReferredSubjectCodesInput(codes);
  const subjectByCode = buildSubjectLookupMap(subjects);
  const fallbackSem = isValidBtebSemester(entrySemester) ? entrySemester!.trim() : '1st';

  return normalizedCodes.map(code => {
    const baseCode = extractBaseSubjectCode(code);
    const component = extractReferredComponent(code);
    const matchedSubject = subjectByCode.get(baseCode);

    if (matchedSubject && isValidBtebSemester(matchedSubject.semester)) {
      const sem = matchedSubject.semester.trim();
      return {
        code,
        baseCode,
        component,
        name: matchedSubject.name,
        semester: sem,
        semesterRank: SEMESTER_ORDER_MAP[sem] ?? 99,
        originSource: 'catalog',
      };
    }

    // Standard BTEB 5-digit code heuristic when absent from catalog (4th digit encodes semester 1..8)
    const digitMatch = /^\d{3}([1-8])\d$/.exec(baseCode);
    if (digitMatch) {
      const inferredSem = DIGIT_TO_SEMESTER[digitMatch[1]];
      return {
        code,
        baseCode,
        component,
        ...(matchedSubject ? { name: matchedSubject.name } : {}),
        semester: inferredSem,
        semesterRank: SEMESTER_ORDER_MAP[inferredSem] ?? 99,
        originSource: 'code_pattern',
      };
    }

    return {
      code,
      baseCode,
      component,
      ...(matchedSubject ? { name: matchedSubject.name } : {}),
      semester: fallbackSem,
      semesterRank: SEMESTER_ORDER_MAP[fallbackSem] ?? 99,
      originSource: 'fallback',
    };
  });
}

export function groupReferredSubjectsBySemester(
  codes: readonly string[],
  entrySemester?: string,
  subjects?: readonly Subject[]
): ReferredSemesterBucket[] {
  const details = resolveReferredSubjectDetails(codes, entrySemester, subjects);
  const bySem = new Map<string, ResolvedReferredSubjectDetail[]>();

  for (const item of details) {
    const list = bySem.get(item.semester);
    if (list) {
      list.push(item);
    } else {
      bySem.set(item.semester, [item]);
    }
  }

  return Array.from(bySem.entries())
    .map(([semester, items]) => ({
      semester,
      semesterRank: SEMESTER_ORDER_MAP[semester] ?? 99,
      count: items.length,
      items,
    }))
    .sort((a, b) => a.semesterRank - b.semesterRank);
}

export interface SemesterResultDraftInput {
  studentId: string;
  classId: string;
  semester: string;
  status: SemesterResultStatus;
  gpa?: number | string | null;
  referredSubjectCodes?: string[] | string | null;
  referredSemesters?: readonly string[] | null;
  semesterGpas?: Record<string, number | 'ref'> | null;
  publicationSection?: BtebPublicationSection;
  allowCurrentSemGpaWithPriorRef?: boolean;
  academicYear?: string;
  examSession?: string;
  remarks?: string;
}

export interface NormalizedSemesterResultDraft {
  id: string;
  studentId: string;
  classId: string;
  semester: string;
  status: SemesterResultStatus;
  gpa: number | null;
  referredSubjectCodes: string[];
  referredSubjectsCount: number;
  referredSemestersCount: number;
  referredSemesters: string[];
  semesterGpas?: Record<string, number | 'ref'>;
  publicationSection?: BtebPublicationSection;
  academicYear?: string;
  examSession?: string;
  remarks?: string;
}

export interface SemesterResultValidationOutcome {
  valid: boolean;
  error?: string;
  normalized?: NormalizedSemesterResultDraft;
}

function sanitizeReferredSemestersList(
  rawList: readonly string[] | undefined | null,
  maxSemesterRank: number
): string[] {
  if (!rawList || rawList.length === 0) return [];
  const seen = new Set<string>();
  for (const item of rawList) {
    const clean = String(item ?? '').trim();
    if (isValidBtebSemester(clean) && (SEMESTER_ORDER_MAP[clean] ?? 99) <= maxSemesterRank) {
      seen.add(clean);
    }
  }
  return Array.from(seen).sort(compareSemesterLabels);
}

function sanitizeSemesterGpasMap(
  rawMap: Record<string, number | 'ref'> | undefined | null,
  maxSemesterRank: number
): { valid: boolean; cleaned?: Record<string, number | 'ref'>; error?: string } {
  if (!rawMap) return { valid: true };
  const cleaned: Record<string, number | 'ref'> = {};
  for (const [semKey, val] of Object.entries(rawMap)) {
    const cleanSem = semKey.trim();
    if (!isValidBtebSemester(cleanSem) || (SEMESTER_ORDER_MAP[cleanSem] ?? 99) > maxSemesterRank) {
      continue;
    }
    if (val === 'ref' || String(val).trim().toLowerCase() === 'ref') {
      cleaned[cleanSem] = 'ref';
    } else if (val !== null && val !== undefined && String(val).trim() !== '') {
      const num = Number(val);
      if (!Number.isFinite(num) || num < 0 || num > 4) {
        return { valid: false, error: `BTEB ${cleanSem} Semester GPA must be between 0.00 and 4.00.` };
      }
      cleaned[cleanSem] = round2(num);
    }
  }
  return Object.keys(cleaned).length > 0 ? { valid: true, cleaned } : { valid: true };
}

export function validateSemesterResultDraft(
  input: SemesterResultDraftInput,
  subjects: readonly Subject[] = BTEB_CURRICULUM_2022_SUBJECTS
): SemesterResultValidationOutcome {
  const studentId = (input.studentId || '').trim();
  const classId = (input.classId || '').trim();
  const semester = (input.semester || '').trim();

  if (!VALID_ID_RE.test(studentId)) {
    return { valid: false, error: 'A valid student record must be selected.' };
  }
  if (!VALID_ID_RE.test(classId)) {
    return { valid: false, error: 'A valid class batch must be assigned.' };
  }
  if (!isValidBtebSemester(semester)) {
    return {
      valid: false,
      error: 'Semester must be one of 1st through 8th.',
    };
  }
  if (input.status !== 'passed' && input.status !== 'referred') {
    return {
      valid: false,
      error: 'Result status must be either Passed or Referred.',
    };
  }

  const targetRank = SEMESTER_ORDER_MAP[semester] ?? 8;
  const gpasResult = sanitizeSemesterGpasMap(input.semesterGpas, targetRank);
  if (!gpasResult.valid) {
    return { valid: false, error: gpasResult.error };
  }
  const normalizedSemesterGpas = gpasResult.cleaned;

  const parsedCodes = parseReferredSubjectCodesInput(input.referredSubjectCodes);
  const rawGpaProvided =
    input.gpa !== null &&
    input.gpa !== undefined &&
    String(input.gpa).trim() !== '';

  let normalizedGpa: number | null = null;
  let normalizedCodes: string[] = [];
  let referredSemestersCount = 0;
  let normalizedReferredSemesters: string[] = [];
  let publicationSection: BtebPublicationSection | undefined = input.publicationSection;

  if (input.status === 'passed') {
    if (parsedCodes.length > 0) {
      return {
        valid: false,
        error:
          'A student who passed all subjects cannot have referred subject codes listed.',
      };
    }
    if (!rawGpaProvided) {
      return {
        valid: false,
        error: 'Please enter the earned GPA (0.00 – 4.00) for a passed semester.',
      };
    }
    const numericGpa = Number(input.gpa);
    if (!Number.isFinite(numericGpa)) {
      return { valid: false, error: 'GPA must be a valid decimal number.' };
    }
    if (numericGpa < 0 || numericGpa > 4.0) {
      return {
        valid: false,
        error: 'BTEB GPA must be between 0.00 and 4.00.',
      };
    }
    normalizedGpa = round2(numericGpa);
    normalizedCodes = [];
    referredSemestersCount = 0;
    normalizedReferredSemesters = [];
    publicationSection = publicationSection || 'passed';
  } else {
    if (parsedCodes.length === 0) {
      return {
        valid: false,
        error:
          'Please enter at least one referred subject code for a referred semester.',
      };
    }
    if (parsedCodes.length > MAX_REFERRED_CODES_PER_RESULT) {
      return {
        valid: false,
        error: `A published semester result cannot exceed ${MAX_REFERRED_CODES_PER_RESULT} referred subject codes.`,
      };
    }
    const invalidCode = parsedCodes.find(code => !VALID_SUBJECT_CODE_RE.test(code));
    if (invalidCode) {
      return {
        valid: false,
        error: `Invalid subject code "${invalidCode}". Use BTEB format like 25911, 25911(T), 25711(P), or 28541(T,P).`,
      };
    }

    normalizedCodes = parsedCodes;
    const explicitSemesters = sanitizeReferredSemestersList(input.referredSemesters, targetRank);
    const mapRefSemesters = normalizedSemesterGpas
      ? Object.entries(normalizedSemesterGpas)
          .filter(([, v]) => v === 'ref')
          .map(([k]) => k)
          .sort(compareSemesterLabels)
      : [];
    const fallbackGroupedSemesters = groupReferredSubjectsBySemester(
      normalizedCodes,
      semester,
      subjects
    )
      .map(b => b.semester)
      .filter(s => (SEMESTER_ORDER_MAP[s] ?? 99) <= targetRank);

    normalizedReferredSemesters =
      explicitSemesters.length > 0
        ? explicitSemesters
        : mapRefSemesters.length > 0
          ? mapRefSemesters
          : fallbackGroupedSemesters.length > 0
            ? fallbackGroupedSemesters
            : [semester];

    referredSemestersCount = Math.max(1, normalizedReferredSemesters.length);

    if (rawGpaProvided) {
      const hasPriorBacklogFlag = Boolean(
        input.allowCurrentSemGpaWithPriorRef ||
          (normalizedSemesterGpas &&
            typeof normalizedSemesterGpas[semester] === 'number' &&
            Object.entries(normalizedSemesterGpas).some(
              ([k, v]) => v === 'ref' && (SEMESTER_ORDER_MAP[k] ?? 99) < targetRank
            )) ||
          (normalizedReferredSemesters.length > 0 &&
            normalizedReferredSemesters.every(s => (SEMESTER_ORDER_MAP[s] ?? 99) < targetRank))
      );

      if (!hasPriorBacklogFlag) {
        return {
          valid: false,
          error:
            'A referred semester does not have a GPA; leave GPA cleared unless the student passed the current semester and only carries prior-semester referred subjects.',
        };
      }
      const numericGpa = Number(input.gpa);
      if (!Number.isFinite(numericGpa) || numericGpa < 0 || numericGpa > 4.0) {
        return { valid: false, error: 'Current semester GPA must be between 0.00 and 4.00.' };
      }
      normalizedGpa = round2(numericGpa);
    } else {
      normalizedGpa = null;
    }

    if (!publicationSection || publicationSection === 'passed') {
      publicationSection = 'promoted_referred';
    }
  }

  const academicYear = input.academicYear?.trim();
  if (academicYear && academicYear.length > 32) {
    return { valid: false, error: 'Academic year must be 32 characters or fewer.' };
  }

  const examSession = input.examSession?.trim();
  if (examSession && examSession.length > 64) {
    return { valid: false, error: 'Exam session must be 64 characters or fewer.' };
  }

  const remarks = input.remarks?.trim();
  if (remarks && remarks.length > 300) {
    return { valid: false, error: 'Remarks must be 300 characters or fewer.' };
  }

  return {
    valid: true,
    normalized: {
      id: buildSemesterResultId(studentId, semester),
      studentId,
      classId,
      semester,
      status: input.status,
      gpa: normalizedGpa,
      referredSubjectCodes: normalizedCodes,
      referredSubjectsCount: normalizedCodes.length,
      referredSemestersCount,
      referredSemesters: normalizedReferredSemesters,
      ...(normalizedSemesterGpas ? { semesterGpas: normalizedSemesterGpas } : {}),
      ...(publicationSection ? { publicationSection } : {}),
      ...(academicYear ? { academicYear } : {}),
      ...(examSession ? { examSession } : {}),
      ...(remarks ? { remarks } : {}),
    },
  };
}

export interface StudentSemesterResultSummary {
  studentId: string;
  results: StudentSemesterResult[];
  totalRecordedSemesters: number;
  passedSemestersCount: number;
  historicalReferredSemestersCount: number;
  hasClearedPreviousReferred: boolean;
  referredSemestersCount: number;
  referredSemesterLabels: string[];
  referredBySemester: ReferredSemesterBucket[];
  totalReferredSubjectsCount: number;
  activeReferredSubjectCodes: string[];
  uniqueReferredSubjectCodes: string[];
  uniqueReferredSubjectsCount: number;
  averagePassedGpa: number | null;
  latestResult: StudentSemesterResult | null;
  overallStanding: 'pending' | 'all_passed' | 'has_referred';
}

/**
 * Summarizes a student's official BTEB semester pathway standing.
 * Under BTEB rules, each semester's published result is a pathway-cumulative snapshot:
 *  - If the latest recorded semester is Referred, its listed referred codes represent ALL currently
 *    pending referred subjects across the pathway (current + unpassed previous semesters), so no
 *    carry-over subjects are double-counted across multiple rows, and distinct originating semesters
 *    are resolved automatically from the BTEB subject codes.
 *  - If the latest recorded semester is Passed (with a valid GPA), all prior backlogs are cleared
 *    and active referred counts reset to 0 while preserving the historical ledger.
 */
export function summarizeStudentSemesterResults(
  studentId: string,
  allResults: readonly StudentSemesterResult[],
  subjects: readonly Subject[] = BTEB_CURRICULUM_2022_SUBJECTS
): StudentSemesterResultSummary {
  const studentResults = allResults
    .filter(r => r.studentId === studentId)
    .slice()
    .sort((a, b) => compareSemesterLabels(a.semester, b.semester));

  // Deduplicate by semester (keep most recently updated)
  const bySemester = new Map<string, StudentSemesterResult>();
  for (const r of studentResults) {
    const existing = bySemester.get(r.semester);
    if (!existing || (r.updatedAt || '').localeCompare(existing.updatedAt || '') >= 0) {
      bySemester.set(r.semester, r);
    }
  }

  const results = Array.from(bySemester.values()).sort((a, b) =>
    compareSemesterLabels(a.semester, b.semester)
  );

  let passedSemestersCount = 0;
  let historicalReferredSemestersCount = 0;
  let gpaSum = 0;
  let gpaCount = 0;

  for (const res of results) {
    if (res.status === 'passed') {
      passedSemestersCount += 1;
      if (typeof res.gpa === 'number' && Number.isFinite(res.gpa)) {
        gpaSum += res.gpa;
        gpaCount += 1;
      }
    } else if (res.status === 'referred') {
      historicalReferredSemestersCount += 1;
      // Include earned current-semester GPA when student passed current sem subjects (e.g. gpa5: 2.28 with gpa4: ref)
      if (typeof res.gpa === 'number' && Number.isFinite(res.gpa)) {
        gpaSum += res.gpa;
        gpaCount += 1;
      }
    }
  }

  const averagePassedGpa = gpaCount > 0 ? round2(gpaSum / gpaCount) : null;
  const latestResult = results.length > 0 ? results[results.length - 1] : null;

  let activeReferredSubjectCodes: string[] = [];
  let referredBySemester: ReferredSemesterBucket[] = [];
  let referredSemesterLabels: string[] = [];
  let totalReferredSubjectsCount = 0;
  let referredSemestersCount = 0;

  if (latestResult && latestResult.status === 'referred') {
    activeReferredSubjectCodes = parseReferredSubjectCodesInput(
      latestResult.referredSubjectCodes
    );
    referredBySemester = groupReferredSubjectsBySemester(
      activeReferredSubjectCodes,
      latestResult.semester,
      subjects
    );

    const latestRank = SEMESTER_ORDER_MAP[latestResult.semester] ?? 8;
    const explicitSemesters = sanitizeReferredSemestersList(
      latestResult.referredSemesters,
      latestRank
    );
    const mapRefSemesters = latestResult.semesterGpas
      ? Object.entries(latestResult.semesterGpas)
          .filter(
            ([k, v]) =>
              v === 'ref' &&
              isValidBtebSemester(k) &&
              (SEMESTER_ORDER_MAP[k] ?? 99) <= latestRank
          )
          .map(([k]) => k)
          .sort(compareSemesterLabels)
      : [];

    const heuristicSemesters = referredBySemester.map(b => b.semester);

    referredSemesterLabels =
      explicitSemesters.length > 0
        ? explicitSemesters
        : mapRefSemesters.length > 0
          ? mapRefSemesters
          : heuristicSemesters;

    totalReferredSubjectsCount =
      activeReferredSubjectCodes.length > 0
        ? activeReferredSubjectCodes.length
        : Math.max(0, latestResult.referredSubjectsCount || 0);
    referredSemestersCount =
      referredSemesterLabels.length > 0
        ? referredSemesterLabels.length
        : Math.max(1, latestResult.referredSemestersCount || 1);
  }

  const hasClearedPreviousReferred = Boolean(
    latestResult && latestResult.status === 'passed' && historicalReferredSemestersCount > 0
  );

  const overallStanding =
    results.length === 0
      ? 'pending'
      : totalReferredSubjectsCount > 0 || referredSemestersCount > 0
        ? 'has_referred'
        : 'all_passed';

  return {
    studentId,
    results,
    totalRecordedSemesters: results.length,
    passedSemestersCount,
    historicalReferredSemestersCount,
    hasClearedPreviousReferred,
    referredSemestersCount,
    referredSemesterLabels,
    referredBySemester,
    totalReferredSubjectsCount,
    activeReferredSubjectCodes,
    uniqueReferredSubjectCodes: activeReferredSubjectCodes,
    uniqueReferredSubjectsCount: activeReferredSubjectCodes.length,
    averagePassedGpa,
    latestResult,
    overallStanding,
  };
}

export function projectStudentSemesterSummaryWithDraft(params: {
  studentId: string;
  classId: string;
  existingResults: readonly StudentSemesterResult[];
  editorSemester: string;
  draftStatus: SemesterResultStatus;
  draftGpa?: number | string | null;
  draftCodes?: readonly string[];
  draftReferredSemesters?: readonly string[];
  draftSemesterGpas?: Record<string, number | 'ref'> | null;
  draftAllowCurrentSemGpaWithPriorRef?: boolean;
  subjects?: readonly Subject[];
}): StudentSemesterResultSummary {
  const {
    studentId,
    classId,
    existingResults,
    editorSemester,
    draftStatus,
    draftGpa,
    draftCodes = [],
    draftReferredSemesters,
    draftSemesterGpas,
    draftAllowCurrentSemGpaWithPriorRef,
    subjects = BTEB_CURRICULUM_2022_SUBJECTS,
  } = params;

  const parsedCodes = parseReferredSubjectCodesInput(draftCodes);
  const rawGpaStr =
    draftGpa === null || draftGpa === undefined ? '' : String(draftGpa).trim();
  const parsedGpa = rawGpaStr !== '' ? Number(rawGpaStr) : NaN;
  const hasValidGpaNumber = Number.isFinite(parsedGpa) && parsedGpa >= 0 && parsedGpa <= 4;
  const hasValidDraftGpa = draftStatus === 'passed' && hasValidGpaNumber;

  if (
    (draftStatus === 'passed' && !hasValidDraftGpa) ||
    (draftStatus === 'referred' && parsedCodes.length === 0)
  ) {
    return summarizeStudentSemesterResults(studentId, existingResults, subjects);
  }

  const syntheticGpa =
    draftStatus === 'passed'
      ? round2(parsedGpa)
      : draftAllowCurrentSemGpaWithPriorRef && hasValidGpaNumber
        ? round2(parsedGpa)
        : null;

  const editorRank = SEMESTER_ORDER_MAP[editorSemester] ?? 8;
  const sanitizedExplicitSemesters = sanitizeReferredSemestersList(
    draftReferredSemesters,
    editorRank
  );
  const resolvedRefSems =
    sanitizedExplicitSemesters.length > 0
      ? sanitizedExplicitSemesters
      : groupReferredSubjectsBySemester(parsedCodes, editorSemester, subjects).map(
          b => b.semester
        );

  const syntheticDraft: StudentSemesterResult = {
    id: buildSemesterResultId(studentId, editorSemester),
    studentId,
    classId,
    semester: editorSemester,
    status: draftStatus,
    gpa: syntheticGpa,
    referredSubjectCodes: draftStatus === 'referred' ? parsedCodes : [],
    referredSubjectsCount: draftStatus === 'referred' ? parsedCodes.length : 0,
    referredSemestersCount:
      draftStatus === 'referred' && parsedCodes.length > 0
        ? Math.max(1, resolvedRefSems.length)
        : 0,
    referredSemesters: draftStatus === 'referred' ? resolvedRefSems : [],
    ...(draftSemesterGpas ? { semesterGpas: draftSemesterGpas } : {}),
    enteredBy: '',
    enteredById: '',
    enteredAt: '',
    updatedBy: '',
    updatedById: '',
    updatedAt: '9999-12-31T23:59:59.999Z',
  };

  const filteredOthers = existingResults.filter(
    r => !(r.studentId === studentId && r.semester === editorSemester)
  );

  return summarizeStudentSemesterResults(
    studentId,
    [...filteredOthers, syntheticDraft],
    subjects
  );
}

export interface BatchSemesterResultMetrics {
  totalStudents: number;
  assessedInSemester: number;
  passedInSemester: number;
  referredInSemester: number;
  pendingInSemester: number;
  averageGpaInSemester: number | null;
  referredSubjectsInSemester: number;
  totalReferredSubjectsCumulative: number;
  totalReferredSemestersCumulative: number;
}

export function summarizeBatchSemesterResults(params: {
  students: readonly Student[];
  results: readonly StudentSemesterResult[];
  targetSemester: string;
  subjects?: readonly Subject[];
}): BatchSemesterResultMetrics {
  const {
    students,
    results,
    targetSemester,
    subjects = BTEB_CURRICULUM_2022_SUBJECTS,
  } = params;
  const studentIds = new Set(students.map(s => s.id));
  const batchResults = results.filter(r => studentIds.has(r.studentId));
  const semesterResults = batchResults.filter(r => r.semester === targetSemester);

  const semesterByStudent = new Map<string, StudentSemesterResult>();
  for (const r of semesterResults) {
    semesterByStudent.set(r.studentId, r);
  }

  let passedInSemester = 0;
  let referredInSemester = 0;
  let gpaSum = 0;
  let gpaCount = 0;
  let referredSubjectsInSemester = 0;

  for (const s of students) {
    const entry = semesterByStudent.get(s.id);
    if (!entry) continue;
    if (entry.status === 'passed') {
      passedInSemester += 1;
      if (typeof entry.gpa === 'number' && Number.isFinite(entry.gpa)) {
        gpaSum += entry.gpa;
        gpaCount += 1;
      }
    } else {
      referredInSemester += 1;
      const codes = parseReferredSubjectCodesInput(entry.referredSubjectCodes);
      referredSubjectsInSemester +=
        codes.length > 0 ? codes.length : Math.max(0, entry.referredSubjectsCount || 0);
    }
  }

  let totalReferredSubjectsCumulative = 0;
  let totalReferredSemestersCumulative = 0;
  for (const s of students) {
    const summary = summarizeStudentSemesterResults(s.id, batchResults, subjects);
    totalReferredSubjectsCumulative += summary.totalReferredSubjectsCount;
    totalReferredSemestersCumulative += summary.referredSemestersCount;
  }

  const assessedInSemester = passedInSemester + referredInSemester;
  const pendingInSemester = Math.max(0, students.length - assessedInSemester);

  return {
    totalStudents: students.length,
    assessedInSemester,
    passedInSemester,
    referredInSemester,
    pendingInSemester,
    averageGpaInSemester: gpaCount > 0 ? round2(gpaSum / gpaCount) : null,
    referredSubjectsInSemester,
    totalReferredSubjectsCumulative,
    totalReferredSemestersCumulative,
  };
}

export function resolveSubjectNamesForCodes(
  codes: readonly string[],
  subjects: readonly Subject[],
  entrySemester?: string
): Array<{
  code: string;
  baseCode: string;
  component: ReferredSubjectComponent | null;
  name?: string;
  semester: string;
  originSource: 'catalog' | 'code_pattern' | 'fallback';
}> {
  return resolveReferredSubjectDetails(codes, entrySemester, subjects).map(detail => ({
    code: detail.code,
    baseCode: detail.baseCode,
    component: detail.component,
    ...(detail.name ? { name: detail.name } : {}),
    semester: detail.semester,
    originSource: detail.originSource,
  }));
}

export function exportSemesterResultsToCSV(params: {
  students: readonly Student[];
  results: readonly StudentSemesterResult[];
  targetSemester: string;
  batchLabel: string;
  subjects?: readonly Subject[];
}): string {
  const {
    students,
    results,
    targetSemester,
    batchLabel,
    subjects = BTEB_CURRICULUM_2022_SUBJECTS,
  } = params;
  const headerMeta = sanitizeCsvCommentHeader(
    `# Presently BTEB Semester Result Ledger | Batch: ${batchLabel} | Target Semester: ${targetSemester}`
  );
  const columns = [
    'Roll Number',
    'Registration Number',
    'Student Name',
    'Target Semester',
    'Semester Status',
    'Semester GPA',
    'Referred Subject Codes (Published Sheet)',
    'Referred Subjects (Selected Sem)',
    'Active Referred Subjects (Pathway)',
    'Active Referred Semesters (Pathway)',
    'Referred Semester Breakdown',
    'Passed Semesters Avg GPA',
    'Exam Session',
    'Remarks',
    'Updated By',
    'Updated At',
  ];

  const rows: string[] = [headerMeta, formatQuotedCsvRow(columns)];
  const sortedStudents = [...students].sort((a, b) =>
    a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true })
  );

  for (const student of sortedStudents) {
    const summary = summarizeStudentSemesterResults(student.id, results, subjects);
    const semEntry = summary.results.find(r => r.semester === targetSemester);

    const statusLabel = !semEntry
      ? 'Pending'
      : semEntry.status === 'passed'
        ? 'Passed'
        : typeof semEntry.gpa === 'number'
          ? 'Passed Sem + Prior Ref'
          : 'Referred';
    const gpaCell =
      typeof semEntry?.gpa === 'number' && Number.isFinite(semEntry.gpa)
        ? semEntry.gpa.toFixed(2)
        : semEntry?.status === 'referred'
          ? 'N/A (Referred)'
          : '--';
    const codesCell =
      semEntry?.status === 'referred' && semEntry.referredSubjectCodes.length > 0
        ? semEntry.referredSubjectCodes.join(' | ')
        : '--';
    const semRefCount =
      semEntry?.status === 'referred' ? semEntry.referredSubjectsCount : 0;
    const breakdownCell =
      summary.referredSemesterLabels.length > 0
        ? `${summary.referredSemesterLabels.join(', ')}: ${summary.activeReferredSubjectCodes.join(', ')}`
        : summary.hasClearedPreviousReferred
          ? 'Cleared in latest semester'
          : '--';

    rows.push(
      formatQuotedCsvRow([
        student.rollNumber,
        student.registrationNumber || '--',
        student.name,
        targetSemester,
        statusLabel,
        gpaCell,
        codesCell,
        semRefCount,
        summary.totalReferredSubjectsCount,
        summary.referredSemestersCount,
        breakdownCell,
        summary.averagePassedGpa !== null ? summary.averagePassedGpa.toFixed(2) : '--',
        semEntry?.examSession || '--',
        semEntry?.remarks || '--',
        semEntry?.updatedBy || '--',
        semEntry?.updatedAt || '--',
      ])
    );
  }

  return rows.join('\n');
}

/**
 * Firestore enforces a strict limit of 20 `get()` / `exists()` rule evaluations per `writeBatch`.
 * Each `semesterResults` write checks `/students/{studentId}` (and `/users/{uid}` for non-root admins),
 * so batching at most 4 records per `writeBatch` keeps rule lookups safely below 20.
 */
export const SEMESTER_RESULT_FIRESTORE_BATCH_SIZE = 4;

export function chunkSemesterResultWrites<T>(
  items: readonly T[],
  batchSize: number = SEMESTER_RESULT_FIRESTORE_BATCH_SIZE
): T[][] {
  const safeSize = Math.max(1, Math.min(20, Math.floor(batchSize) || SEMESTER_RESULT_FIRESTORE_BATCH_SIZE));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

