import {
  AssessmentType,
  FormFillupResponsibility,
  SubjectAssignment,
  SubjectPart,
  TeacherScope,
} from '../types/attendance';

export function normalizeSubjectPart(part?: SubjectPart | string | null): SubjectPart {
  return part === 'practical' ? 'practical' : 'theory';
}

export function assessmentTypeToPart(assessmentType: AssessmentType | string): SubjectPart {
  return assessmentType === 'PC' ? 'practical' : 'theory';
}

/**
 * Deterministic scope key for part-scoped class academic records
 * (`sessions`, `records`, `courseworkAssignments`, `studentEvaluations`,
 * `continuousAssessmentMarks`, `midExamConfigs`, `midExamMarks`, `classTests`, `classTestMarks`).
 */
export function buildPartScopeKey(
  subjectId: string,
  classId: string,
  part?: SubjectPart | string | null
): string {
  const cleanSubject = (subjectId || '').trim();
  const cleanClass = (classId || '').trim();
  const resolvedPart = normalizeSubjectPart(part);
  return `${cleanSubject}__${cleanClass}__${resolvedPart}`;
}

/**
 * Deterministic scope key for subject-part-wide assessment configs (`continuousAssessmentConfigs`).
 */
export function buildSubjectPartScopeKey(
  subjectId: string,
  part?: SubjectPart | string | null
): string {
  const cleanSubject = (subjectId || '').trim();
  const resolvedPart = normalizeSubjectPart(part);
  return `${cleanSubject}__${resolvedPart}`;
}

export function buildContinuousConfigScopeKey(
  subjectId: string,
  assessmentType: AssessmentType
): string {
  return buildSubjectPartScopeKey(subjectId, assessmentTypeToPart(assessmentType));
}

export function buildContinuousMarkScopeKey(
  subjectId: string,
  classId: string,
  assessmentType: AssessmentType
): string {
  return buildPartScopeKey(subjectId, classId, assessmentTypeToPart(assessmentType));
}

/**
 * Deduplicates, sorts, and splits string arrays into chunks compatible with
 * Firestore `in` query limit (max 30 values per query).
 * Returns `[]` when input has no valid non-empty values so callers never fire `where(..., 'in', [])`.
 */
export function chunkScopeValues(
  values: readonly (string | undefined | null)[],
  chunkSize = 30
): string[][] {
  const safeChunkSize = Math.max(1, Math.min(30, Math.floor(chunkSize)));
  const uniqueSorted = Array.from(
    new Set(
      values
        .map(v => (typeof v === 'string' ? v.trim() : ''))
        .filter(Boolean)
    )
  ).sort();

  if (uniqueSorted.length === 0) return [];

  const chunks: string[][] = [];
  for (let i = 0; i < uniqueSorted.length; i += safeChunkSize) {
    chunks.push(uniqueSorted.slice(i, i + safeChunkSize));
  }
  return chunks;
}

/**
 * Materializes the Firestore `/teacherScopes/{teacherId}` projection document
 * maintained by Admins so Firestore `allow list` rules can evaluate exact
 * class, subject-part, and form-fillup access without dynamic query loops.
 */
export function buildTeacherScopeDocument(params: {
  teacherId: string;
  assignments: readonly SubjectAssignment[];
  formFillupResponsibilities: readonly FormFillupResponsibility[];
  updatedAt?: string;
  updatedBy?: string;
}): TeacherScope {
  const {
    teacherId,
    assignments,
    formFillupResponsibilities,
    updatedAt = new Date().toISOString(),
    updatedBy,
  } = params;

  const cleanTeacherId = teacherId.trim();
  const teacherAssignments = assignments.filter(a => a.teacherId === cleanTeacherId);
  const teacherFormResps = formFillupResponsibilities.filter(
    r => r.teacherId === cleanTeacherId
  );

  const partKeys = Array.from(
    new Set(
      teacherAssignments
        .filter(a => a.subjectId && a.classId)
        .map(a => buildPartScopeKey(a.subjectId, a.classId, a.part))
    )
  ).sort();

  const subjectPartKeys = Array.from(
    new Set(
      teacherAssignments
        .filter(a => a.subjectId)
        .map(a => buildSubjectPartScopeKey(a.subjectId, a.part))
    )
  ).sort();

  const coordinatedClassIds = Array.from(
    new Set(teacherFormResps.map(r => r.classId).filter(Boolean))
  ).sort();

  const studentClassIds = Array.from(
    new Set([
      ...teacherAssignments.map(a => a.classId).filter(Boolean),
      ...coordinatedClassIds,
    ])
  ).sort();

  return {
    id: cleanTeacherId,
    teacherId: cleanTeacherId,
    partKeys,
    subjectPartKeys,
    studentClassIds,
    coordinatedClassIds,
    updatedAt,
    ...(updatedBy ? { updatedBy } : {}),
  };
}

function areStringArraysEqual(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined
): boolean {
  const left = [...(a || [])].sort();
  const right = [...(b || [])].sort();
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

export function haveTeacherScopeArraysChanged(
  existing: Partial<TeacherScope> | undefined | null,
  next: TeacherScope
): boolean {
  if (!existing) return true;
  if (existing.teacherId !== next.teacherId) return true;
  if (!areStringArraysEqual(existing.partKeys, next.partKeys)) return true;
  if (!areStringArraysEqual(existing.subjectPartKeys, next.subjectPartKeys)) return true;
  if (!areStringArraysEqual(existing.studentClassIds, next.studentClassIds)) return true;
  if (!areStringArraysEqual(existing.coordinatedClassIds, next.coordinatedClassIds)) return true;
  return false;
}
