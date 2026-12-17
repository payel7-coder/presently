import {
  BtebPublicationSection,
  SemesterResultStatus,
  Student,
  Subject,
} from '../types/attendance';
import { round2 } from './gradingUtils';
import {
  BTEB_SEMESTERS,
  compareSemesterLabels,
  groupReferredSubjectsBySemester,
  isValidBtebSemester,
  parseReferredSubjectCodesInput,
  resolveReferredSubjectDetails,
  SEMESTER_ORDER_MAP,
  SemesterResultDraftInput,
} from './semesterResultLogic';

export interface ParsedBtebStudentEntry {
  rollNumber: string;
  status: SemesterResultStatus;
  publicationSection: BtebPublicationSection;
  targetSemester: string;
  gpa: number | null;
  hasCurrentSemesterGpaWithPriorRef: boolean;
  semesterGpas: Record<string, number | 'ref'>;
  referredSubjectCodes: string[];
  referredSubjectsCount: number;
  referredSemesters: string[];
  referredSemestersCount: number;
  skippedFutureSemesters?: string[];
  rawSnippet: string;
}

export interface ParsedBtebNoticeResult {
  detectedSemester: string | null;
  detectedExamSession: string | null;
  detectedRegulation: string | null;
  detectedInstitute: string | null;
  entries: ParsedBtebStudentEntry[];
  passedCount: number;
  referredCount: number;
  partialPassBacklogCount: number;
  skippedFutureSemesters: string[];
  warnings: string[];
}

const DIGIT_SEMESTER: Record<string, (typeof BTEB_SEMESTERS)[number]> = {
  '1': '1st',
  '2': '2nd',
  '3': '3rd',
  '4': '4th',
  '5': '5th',
  '6': '6th',
  '7': '7th',
  '8': '8th',
};

/**
 * Returns the latest completed BTEB board examination semester for a student batch.
 * Students currently in `N`th semester have completed board exams up to `(N - 1)`th semester
 * (e.g., for a 4th semester batch, the last completed exam is 3rd semester, so results exist till 3rd).
 * For 1st semester batches (no earlier semester), returns `'1st'`.
 */
export function getLatestCompletedExamSemester(batchSemester?: string | null): string {
  const rank = batchSemester ? (SEMESTER_ORDER_MAP[batchSemester] ?? 1) : 1;
  if (rank <= 1) return '1st';
  return BTEB_SEMESTERS[rank - 2] || '1st';
}

function stripBtebPageChrome(rawText: string): string {
  return String(rawText ?? '')
    .replace(/\r\n/g, '\n')
    // Remove BTEB repeated headers/footers that split braced records across pages
    .replace(
      /Bangladesh Technical Education Board[\s\S]*?(?:Date\s*:\s*[^\n]+|Dhaka-1207[^\n]*)/gi,
      '\n'
    )
    .replace(/^.*\bMemo\s+No\.[^\n]*$/gim, '\n')
    .replace(/^\s*NOTICE\s+Date\s*:[^\n]*$/gim, '\n')
    .replace(/\bPage\s+\d+\s+of\s+\d+\b/gi, '\n');
}

export function extractBtebNoticeMetadata(rawText: string): {
  detectedSemester: string | null;
  detectedExamSession: string | null;
  detectedRegulation: string | null;
  detectedInstitute: string | null;
} {
  const clean = String(rawText ?? '');
  const semMatch = /\b(1st|2nd|3rd|[4-8]th)\s+Semester\b/i.exec(clean);
  const detectedSemester = semMatch
    ? `${semMatch[1].toLowerCase()}`
    : null;

  const regMatch = /\b(20\d{2})\s+Regulation\b/i.exec(clean);
  const detectedRegulation = regMatch ? `${regMatch[1]} Regulation` : null;

  const heldMatch =
    /Examination\s+of\s+[^\n]*?(\b20\d{2}\b\s+held\s+in\s+[A-Za-z-]+,?\s*\d{4}|held\s+in\s+[A-Za-z-]+,?\s*\d{4})/i.exec(
      clean
    );
  const detectedExamSession = heldMatch
    ? heldMatch[1].replace(/\s+/g, ' ').replace(/^held\s+in\s+/i, '').trim()
    : null;

  const instMatch = /\b(\d{5}\s*-\s*[^\n\r]{4,120})/.exec(clean);
  const detectedInstitute = instMatch
    ? instMatch[1].replace(/\s+/g, ' ').trim()
    : null;

  return {
    detectedSemester,
    detectedExamSession,
    detectedRegulation,
    detectedInstitute,
  };
}

function parseInnerGpaAndRefBodyWithMeta(
  body: string,
  containerType: 'parens' | 'braces',
  targetSemesterHint?: string | null,
  subjects?: readonly Subject[],
  maxSemester?: string | null
): {
  entry: Omit<ParsedBtebStudentEntry, 'rollNumber' | 'rawSnippet'> | null;
  skippedFutureSemesters: string[];
} {
  const normalizedBody = body.replace(/\s+/g, ' ').trim();
  const maxRank =
    maxSemester && isValidBtebSemester(maxSemester)
      ? (SEMESTER_ORDER_MAP[maxSemester] ?? 8)
      : 8;

  const semesterGpas: Record<string, number | 'ref'> = {};
  const explicitRefSemesters: string[] = [];
  const skippedFutureSemesters: string[] = [];

  const gpaRegex = /\bgpa([1-8])\s*:\s*(ref|\d+(?:\.\d+)?)/gi;
  let match: RegExpExecArray | null;
  let highestSemRank = 0;

  while ((match = gpaRegex.exec(normalizedBody)) !== null) {
    const semLabel = DIGIT_SEMESTER[match[1]];
    if (!semLabel) continue;
    const rank = SEMESTER_ORDER_MAP[semLabel] ?? 0;

    if (rank > maxRank) {
      if (!skippedFutureSemesters.includes(semLabel)) {
        skippedFutureSemesters.push(semLabel);
      }
      continue;
    }

    if (rank > highestSemRank) highestSemRank = rank;

    const valToken = match[2].toLowerCase();
    if (valToken === 'ref') {
      semesterGpas[semLabel] = 'ref';
      if (!explicitRefSemesters.includes(semLabel)) {
        explicitRefSemesters.push(semLabel);
      }
    } else {
      const num = Number(valToken);
      if (Number.isFinite(num) && num >= 0 && num <= 4) {
        semesterGpas[semLabel] = round2(num);
      }
    }
  }

  // Extract referred subject codes after `ref_sub:` (or similar token)
  let rawReferredSubjectCodes: string[] = [];
  const refSubMatch = /\bref_sub\s*:\s*(.+)$/i.exec(normalizedBody);
  if (refSubMatch) {
    rawReferredSubjectCodes = parseReferredSubjectCodesInput(refSubMatch[1]);
  }

  // If all parsed gpaN keys were strictly beyond maxSemester, nothing is available till maxSemester
  if (Object.keys(semesterGpas).length === 0) {
    if (skippedFutureSemesters.length > 0 || rawReferredSubjectCodes.length === 0) {
      return { entry: null, skippedFutureSemesters };
    }
  }

  const targetHintRank =
    targetSemesterHint && SEMESTER_ORDER_MAP[targetSemesterHint]
      ? SEMESTER_ORDER_MAP[targetSemesterHint]
      : 0;
  const effectiveSemester =
    targetHintRank > 0 && targetHintRank <= maxRank && targetSemesterHint
      ? targetSemesterHint
      : highestSemRank > 0
        ? DIGIT_SEMESTER[String(highestSemRank)]
        : maxSemester && isValidBtebSemester(maxSemester)
          ? maxSemester
          : '1st';

  const hasTruncatedSemesters = skippedFutureSemesters.length > 0;
  const hasKeptSemesterKeys = Object.keys(semesterGpas).length > 0;
  const hasRefSemesters = explicitRefSemesters.length > 0;

  let referredSubjectCodes = rawReferredSubjectCodes;
  if (hasTruncatedSemesters && hasKeptSemesterKeys) {
    if (!hasRefSemesters) {
      // Every kept semester <= maxSemester has a passing numeric GPA (no ref up to maxSemester)
      referredSubjectCodes = [];
    } else if (rawReferredSubjectCodes.length > 0) {
      const filteredCodes = resolveReferredSubjectDetails(
        rawReferredSubjectCodes,
        effectiveSemester,
        subjects
      )
        .filter(d => d.semesterRank <= maxRank)
        .map(d => d.code);
      if (filteredCodes.length > 0) {
        referredSubjectCodes = filteredCodes;
      }
    }
  }

  const hasRefSubjects = referredSubjectCodes.length > 0;
  const isReferredOutcome =
    hasTruncatedSemesters && hasKeptSemesterKeys && !hasRefSemesters
      ? false
      : containerType === 'braces' || hasRefSemesters || hasRefSubjects;

  if (!isReferredOutcome) {
    const targetGpaVal = semesterGpas[effectiveSemester];
    const resolvedGpa =
      typeof targetGpaVal === 'number'
        ? targetGpaVal
        : (() => {
            const orderedKeys = Object.keys(semesterGpas).sort(compareSemesterLabels);
            const lastKey = orderedKeys[orderedKeys.length - 1];
            const val = lastKey ? semesterGpas[lastKey] : undefined;
            return typeof val === 'number' ? val : null;
          })();

    if (resolvedGpa === null) return { entry: null, skippedFutureSemesters };

    return {
      entry: {
        status: 'passed',
        publicationSection: 'passed',
        targetSemester: effectiveSemester,
        gpa: resolvedGpa,
        hasCurrentSemesterGpaWithPriorRef: false,
        semesterGpas,
        referredSubjectCodes: [],
        referredSubjectsCount: 0,
        referredSemesters: [],
        referredSemestersCount: 0,
        ...(skippedFutureSemesters.length > 0 ? { skippedFutureSemesters } : {}),
      },
      skippedFutureSemesters,
    };
  }

  const targetSemGpaVal = semesterGpas[effectiveSemester];
  const hasCurrentSemesterGpaWithPriorRef = typeof targetSemGpaVal === 'number';
  const resolvedGpa = hasCurrentSemesterGpaWithPriorRef ? targetSemGpaVal : null;

  const referredSemesters =
    explicitRefSemesters.length > 0
      ? [...explicitRefSemesters].sort(compareSemesterLabels)
      : hasRefSubjects
        ? groupReferredSubjectsBySemester(
            referredSubjectCodes,
            effectiveSemester,
            subjects
          ).map(b => b.semester)
        : [effectiveSemester];

  return {
    entry: {
      status: 'referred',
      publicationSection: 'promoted_referred',
      targetSemester: effectiveSemester,
      gpa: resolvedGpa,
      hasCurrentSemesterGpaWithPriorRef,
      semesterGpas,
      referredSubjectCodes,
      referredSubjectsCount: referredSubjectCodes.length,
      referredSemesters,
      referredSemestersCount: Math.max(1, referredSemesters.length),
      ...(skippedFutureSemesters.length > 0 ? { skippedFutureSemesters } : {}),
    },
    skippedFutureSemesters,
  };
}

/**
 * Parses a full official BTEB result publication sheet (text copied from BTEB PDF)
 * containing Section 1 `ROLL (gpaN: ..., gpa1: ...)` and Section 2 `ROLL { gpaN: ref|num, ..., ref_sub: ... }`.
 * When `maxSemester` is supplied, only semesters up to `maxSemester` are kept.
 */
export function parseBtebResultNoticeText(
  rawText: string,
  targetSemesterOverride?: string,
  subjects?: readonly Subject[],
  maxSemester?: string
): ParsedBtebNoticeResult {
  const meta = extractBtebNoticeMetadata(rawText);
  const cleaned = stripBtebPageChrome(rawText);
  const maxRank =
    maxSemester && isValidBtebSemester(maxSemester)
      ? (SEMESTER_ORDER_MAP[maxSemester] ?? 8)
      : 8;

  const rawHint = targetSemesterOverride || meta.detectedSemester;
  const rawHintRank = rawHint && isValidBtebSemester(rawHint) ? (SEMESTER_ORDER_MAP[rawHint] ?? 0) : 0;
  const semesterHint =
    rawHintRank > maxRank && maxSemester && isValidBtebSemester(maxSemester)
      ? maxSemester
      : rawHint;

  // Match ROLL ( ... ) or ROLL { ... } — note parentheses can wrap (T)/(P)/(T,P) ONLY inside `{ ... }`,
  // whereas passed entries `(gpa5: 3.64, ...)` never contain nested parentheses!
  const entryRegex = /\b(\d{4,10})\s*(?:\(([^()]*\bgpa[1-8]\s*:[^()]*)\)|\{([^{}]*(?:\bgpa[1-8]\s*:|\bref_sub\s*:)[\s\S]*?)\})/gi;

  const entriesByRoll = new Map<string, ParsedBtebStudentEntry>();
  const skippedFutureSemSet = new Set<string>();
  const warnings: string[] = [];
  let match: RegExpExecArray | null;

  if (
    meta.detectedSemester &&
    isValidBtebSemester(meta.detectedSemester) &&
    (SEMESTER_ORDER_MAP[meta.detectedSemester] ?? 0) > maxRank
  ) {
    skippedFutureSemSet.add(meta.detectedSemester);
  }

  while ((match = entryRegex.exec(cleaned)) !== null) {
    const rollNumber = match[1].trim();
    const parenBody = match[2];
    const braceBody = match[3];
    const body = parenBody ?? braceBody ?? '';
    const containerType: 'parens' | 'braces' = parenBody !== undefined ? 'parens' : 'braces';

    const { entry: parsed, skippedFutureSemesters } = parseInnerGpaAndRefBodyWithMeta(
      body,
      containerType,
      semesterHint,
      subjects,
      maxSemester
    );
    skippedFutureSemesters.forEach(s => skippedFutureSemSet.add(s));

    if (!parsed) {
      warnings.push(
        skippedFutureSemesters.length > 0 && maxSemester
          ? `Skipped roll ${rollNumber}: notice only contains semester(s) beyond ${maxSemester}.`
          : `Skipped roll ${rollNumber}: unrecognized GPA or referred code structure.`
      );
      continue;
    }

    if (parsed.status === 'referred' && parsed.referredSubjectCodes.length === 0) {
      warnings.push(`Roll ${rollNumber} has ref semester flag(s) without ref_sub subject codes.`);
    }

    entriesByRoll.set(rollNumber, {
      rollNumber,
      ...parsed,
      rawSnippet: match[0].replace(/\s+/g, ' ').trim(),
    });
  }

  const entries = Array.from(entriesByRoll.values());
  let passedCount = 0;
  let referredCount = 0;
  let partialPassBacklogCount = 0;

  for (const e of entries) {
    if (e.status === 'passed') {
      passedCount += 1;
    } else {
      referredCount += 1;
      if (e.hasCurrentSemesterGpaWithPriorRef) {
        partialPassBacklogCount += 1;
      }
    }
  }

  const skippedFutureSemesters = Array.from(skippedFutureSemSet).sort(compareSemesterLabels);

  return {
    ...meta,
    detectedSemester: semesterHint || meta.detectedSemester,
    entries,
    passedCount,
    referredCount,
    partialPassBacklogCount,
    skippedFutureSemesters,
    warnings,
  };
}

/**
 * Parses a single student's BTEB result snippet pasted into the result editor
 * (supports with roll e.g. `862564 (gpa5: ...)` or without roll `{ gpa5: ref, ..., ref_sub: ... }`).
 */
export function parseSingleBtebResultSnippet(
  rawText: string,
  targetSemester: string,
  subjects?: readonly Subject[],
  maxSemester?: string
): ParsedBtebStudentEntry | null {
  const cleaned = stripBtebPageChrome(rawText).trim();
  if (!cleaned) return null;

  const maxRank =
    maxSemester && isValidBtebSemester(maxSemester)
      ? (SEMESTER_ORDER_MAP[maxSemester] ?? 8)
      : 8;
  const clampedTarget =
    isValidBtebSemester(targetSemester) && (SEMESTER_ORDER_MAP[targetSemester] ?? 99) <= maxRank
      ? targetSemester
      : maxSemester && isValidBtebSemester(maxSemester)
        ? maxSemester
        : targetSemester;

  const fullBatch = parseBtebResultNoticeText(cleaned, undefined, subjects, maxSemester);
  if (fullBatch.entries.length > 0) {
    const entry = fullBatch.entries[0];
    if (Object.keys(entry.semesterGpas).length === 0 && isValidBtebSemester(clampedTarget)) {
      return {
        ...entry,
        targetSemester: clampedTarget,
      };
    }
    return entry;
  }

  // Fallback for snippet pasted without leading roll number: `{ gpa5: ... }` or `(gpa5: ...)` or bare `gpa5: ...`
  const unwrapped = cleaned
    .replace(/^\d{4,10}\s*/, '')
    .trim();
  const isBraced = unwrapped.startsWith('{') || /\bref_sub\s*:/i.test(unwrapped) || /\bgpa[1-8]\s*:\s*ref\b/i.test(unwrapped);
  const inner = unwrapped.replace(/^[\(\{]/, '').replace(/[\)\}]$/, '').trim();
  const parsedNoHint = parseInnerGpaAndRefBodyWithMeta(
    inner,
    isBraced ? 'braces' : 'parens',
    undefined,
    subjects,
    maxSemester
  ).entry;
  if (!parsedNoHint) return null;

  const effectiveTarget =
    Object.keys(parsedNoHint.semesterGpas).length > 0
      ? parsedNoHint.targetSemester
      : isValidBtebSemester(clampedTarget)
        ? clampedTarget
        : parsedNoHint.targetSemester;

  const parsedResult =
    effectiveTarget === parsedNoHint.targetSemester
      ? parsedNoHint
      : parseInnerGpaAndRefBodyWithMeta(
          inner,
          isBraced ? 'braces' : 'parens',
          effectiveTarget,
          subjects,
          maxSemester
        ).entry;
  if (!parsedResult) return null;

  return {
    rollNumber: '',
    ...parsedResult,
    rawSnippet: cleaned.replace(/\s+/g, ' ').trim(),
  };
}

function sliceSemesterGpasUpToRank(
  semesterGpas: Record<string, number | 'ref'>,
  maxRank: number
): Record<string, number | 'ref'> | undefined {
  const out: Record<string, number | 'ref'> = {};
  const keys = Object.keys(semesterGpas).sort(compareSemesterLabels);
  for (const key of keys) {
    if ((SEMESTER_ORDER_MAP[key] ?? 99) <= maxRank) {
      out[key] = semesterGpas[key];
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Expands a parsed BTEB notice entry (`gpa1..gpaN` + `ref_sub`) into validated
 * per-semester `SemesterResultDraftInput` payloads for every available semester present,
 * capped at `maxSemester` when specified.
 */
export function expandBtebEntryToSemesterDrafts(params: {
  studentId: string;
  classId: string;
  entry: ParsedBtebStudentEntry;
  academicYear?: string;
  examSession?: string;
  maxSemester?: string;
  subjects?: readonly Subject[];
}): SemesterResultDraftInput[] {
  const { studentId, classId, entry, academicYear, examSession, maxSemester, subjects } = params;
  const sessionTrimmed = examSession?.trim();
  const sharedMeta = {
    studentId,
    classId,
    ...(academicYear ? { academicYear } : {}),
    ...(sessionTrimmed ? { examSession: sessionTrimmed } : {}),
  };

  const maxRank =
    maxSemester && isValidBtebSemester(maxSemester)
      ? (SEMESTER_ORDER_MAP[maxSemester] ?? 8)
      : 8;

  const semesterSet = new Set<string>();
  for (const semKey of Object.keys(entry.semesterGpas)) {
    if (isValidBtebSemester(semKey) && (SEMESTER_ORDER_MAP[semKey] ?? 99) <= maxRank) {
      semesterSet.add(semKey);
    }
  }
  if (
    isValidBtebSemester(entry.targetSemester) &&
    (SEMESTER_ORDER_MAP[entry.targetSemester] ?? 99) <= maxRank
  ) {
    semesterSet.add(entry.targetSemester);
  }

  const orderedSemesters = Array.from(semesterSet).sort(compareSemesterLabels);
  if (orderedSemesters.length === 0) return [];

  const cappedTargetSemester =
    (SEMESTER_ORDER_MAP[entry.targetSemester] ?? 99) <= maxRank
      ? entry.targetSemester
      : orderedSemesters[orderedSemesters.length - 1];

  const resolvedDetails = resolveReferredSubjectDetails(
    entry.referredSubjectCodes,
    cappedTargetSemester,
    subjects
  );

  const drafts: SemesterResultDraftInput[] = [];

  for (const sem of orderedSemesters) {
    const semRank = SEMESTER_ORDER_MAP[sem] ?? 99;
    const slicedGpas = sliceSemesterGpasUpToRank(entry.semesterGpas, semRank);

    if (sem === entry.targetSemester && semRank <= maxRank) {
      if (entry.status === 'referred' && entry.referredSubjectCodes.length === 0) {
        continue;
      }
      drafts.push({
        ...sharedMeta,
        semester: sem,
        status: entry.status,
        gpa: entry.gpa,
        referredSubjectCodes: entry.referredSubjectCodes,
        referredSemesters: entry.referredSemesters,
        ...(slicedGpas ? { semesterGpas: slicedGpas } : {}),
        publicationSection: entry.publicationSection,
        allowCurrentSemGpaWithPriorRef: entry.hasCurrentSemesterGpaWithPriorRef,
        remarks:
          entry.hasCurrentSemesterGpaWithPriorRef && typeof entry.gpa === 'number'
            ? `BTEB Section 2 Promoted (${sem} GPA ${entry.gpa.toFixed(2)} + Prior Ref)`
            : entry.publicationSection === 'promoted_referred'
              ? 'BTEB Section 2 Promoted with Referred'
              : 'BTEB Section 1 All Passed',
      });
      continue;
    }

    const semVal = entry.semesterGpas[sem];
    const refSemsUpToSem = orderedSemesters.filter(
      k => (SEMESTER_ORDER_MAP[k] ?? 99) <= semRank && entry.semesterGpas[k] === 'ref'
    );
    const priorRefSems = orderedSemesters.filter(
      k => (SEMESTER_ORDER_MAP[k] ?? 99) < semRank && entry.semesterGpas[k] === 'ref'
    );

    if (semVal === 'ref') {
      if (entry.referredSubjectCodes.length === 0) {
        continue;
      }
      const codesUpToSem = resolvedDetails
        .filter(d => d.semesterRank <= semRank)
        .map(d => d.code);
      const effectiveCodes =
        codesUpToSem.length > 0 ? codesUpToSem : entry.referredSubjectCodes;

      drafts.push({
        ...sharedMeta,
        semester: sem,
        status: 'referred',
        gpa: null,
        referredSubjectCodes: effectiveCodes,
        referredSemesters: refSemsUpToSem.length > 0 ? refSemsUpToSem : [sem],
        ...(slicedGpas ? { semesterGpas: slicedGpas } : {}),
        publicationSection: 'promoted_referred',
        allowCurrentSemGpaWithPriorRef: false,
        remarks: `BTEB Sheet Backfilled (${sem} Sem Referred)`,
      });
    } else if (typeof semVal === 'number' && Number.isFinite(semVal)) {
      if (priorRefSems.length > 0 && entry.referredSubjectCodes.length > 0) {
        const codesBeforeSem = resolvedDetails
          .filter(d => d.semesterRank < semRank)
          .map(d => d.code);
        const effectiveCodes =
          codesBeforeSem.length > 0 ? codesBeforeSem : entry.referredSubjectCodes;

        drafts.push({
          ...sharedMeta,
          semester: sem,
          status: 'referred',
          gpa: semVal,
          referredSubjectCodes: effectiveCodes,
          referredSemesters: priorRefSems,
          ...(slicedGpas ? { semesterGpas: slicedGpas } : {}),
          publicationSection: 'promoted_referred',
          allowCurrentSemGpaWithPriorRef: true,
          remarks: `BTEB Sheet Backfilled (${sem} GPA ${semVal.toFixed(2)} + Prior Ref)`,
        });
      } else {
        drafts.push({
          ...sharedMeta,
          semester: sem,
          status: 'passed',
          gpa: semVal,
          referredSubjectCodes: [],
          referredSemesters: [],
          ...(slicedGpas ? { semesterGpas: slicedGpas } : {}),
          publicationSection: 'passed',
          allowCurrentSemGpaWithPriorRef: false,
          remarks: `BTEB Sheet (${sem} Sem Passed)`,
        });
      }
    }
  }

  return drafts;
}

export interface BtebBatchMatchItem {
  student: Student;
  entry: ParsedBtebStudentEntry;
}

export interface BtebBatchMatchReport {
  parsedNotice: ParsedBtebNoticeResult;
  matched: BtebBatchMatchItem[];
  unmatchedBatchStudents: Student[];
  otherNoticeRollsCount: number;
  effectiveSemester: string;
}

export function matchBtebNoticeToBatchStudents(params: {
  noticeText: string;
  students: readonly Student[];
  classId: string;
  targetSemester: string;
  maxSemester?: string;
  subjects?: readonly Subject[];
}): BtebBatchMatchReport {
  const { noticeText, students, classId, targetSemester, maxSemester, subjects } = params;
  const parsedNotice = parseBtebResultNoticeText(noticeText, targetSemester, subjects, maxSemester);
  const effectiveSemester = parsedNotice.detectedSemester || targetSemester;

  const activeStudents = [...students]
    .filter(s => s.classId === classId && s.status === 'active')
    .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));

  const byRoll = new Map<string, ParsedBtebStudentEntry>();
  parsedNotice.entries.forEach(e => {
    byRoll.set(e.rollNumber.trim().toLowerCase(), e);
  });

  const matched: BtebBatchMatchItem[] = [];
  const unmatchedBatchStudents: Student[] = [];
  const matchedRolls = new Set<string>();

  for (const stu of activeStudents) {
    const key = stu.rollNumber.trim().toLowerCase();
    const entry = byRoll.get(key);
    if (entry) {
      matched.push({ student: stu, entry });
      matchedRolls.add(key);
    } else {
      unmatchedBatchStudents.push(stu);
    }
  }

  let otherNoticeRollsCount = 0;
  byRoll.forEach((_, rollKey) => {
    if (!matchedRolls.has(rollKey)) {
      otherNoticeRollsCount += 1;
    }
  });

  return {
    parsedNotice,
    matched,
    unmatchedBatchStudents,
    otherNoticeRollsCount,
    effectiveSemester,
  };
}

export function formatSemesterGpaSummaryStrip(
  semesterGpas: Record<string, number | 'ref'> | undefined
): string {
  if (!semesterGpas) return '';
  const ordered = Object.keys(semesterGpas).sort(compareSemesterLabels);
  return ordered
    .map(sem => {
      const val = semesterGpas[sem];
      return `${sem}: ${val === 'ref' ? 'Ref' : typeof val === 'number' ? val.toFixed(2) : val}`;
    })
    .join(' · ');
}
