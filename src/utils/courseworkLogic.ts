import {
  AssignmentSubmissionStatus,
  CourseworkAssignment,
  CourseworkTaskType,
  ProjectGroup,
  ProjectMarkingMode,
  ProjectMode,
  Student,
  StudentAssignmentEvaluation,
  Subject,
  SubjectAssignment,
  SubjectPart,
  User,
} from '../types/attendance';
import { formatQuotedCsvRow, sanitizeCsvCommentHeader } from './csvSafety';

export interface CourseworkValidationResult {
  valid: boolean;
  error?: string;
}

export const MAX_PROJECT_GROUPS = 40;
export const MAX_GROUP_MEMBERS = 60;
export const MAX_GROUP_NAME_LENGTH = 80;
export const MAX_PROJECT_TITLE_LENGTH = 160;

/**
 * Returns normalized lowercase project titles that appear in more than one group.
 */
export function findDuplicateGroupProjectTitles(groups: ProjectGroup[]): Set<string> {
  const counts = new Map<string, number>();
  groups.forEach(group => {
    const normalized = (group.projectTitle || '').trim().toLowerCase();
    if (!normalized) return;
    counts.set(normalized, (counts.get(normalized) || 0) + 1);
  });
  const duplicates = new Set<string>();
  counts.forEach((count, key) => {
    if (count > 1) duplicates.add(key);
  });
  return duplicates;
}

export function resolveCourseworkTaskType(cw: Pick<CourseworkAssignment, 'taskType'>): CourseworkTaskType {
  return cw.taskType === 'project' ? 'project' : 'assignment';
}

export function resolveProjectMode(cw: Pick<CourseworkAssignment, 'taskType' | 'projectMode'>): ProjectMode {
  return resolveCourseworkTaskType(cw) === 'project' && cw.projectMode === 'group'
    ? 'group'
    : 'individual';
}

export function resolveProjectMarkingMode(
  cw: Pick<CourseworkAssignment, 'taskType' | 'projectMode' | 'markingMode'>
): ProjectMarkingMode {
  if (resolveProjectMode(cw) !== 'group') return 'individual';
  return cw.markingMode === 'individual' ? 'individual' : 'group';
}

export function isGroupProjectCoursework(
  cw: Pick<CourseworkAssignment, 'taskType' | 'projectMode'>
): boolean {
  return resolveCourseworkTaskType(cw) === 'project' && cw.projectMode === 'group';
}

/**
 * Validates new or edited student assignment or project metadata.
 */
export function validateCourseworkInput(input: {
  title?: string;
  subjectId?: string;
  classId?: string;
  part?: SubjectPart;
  assignedDate?: string;
  dueDate?: string;
  maxMarks?: number;
  taskType?: CourseworkTaskType;
  projectMode?: ProjectMode;
  markingMode?: ProjectMarkingMode;
  projectGroups?: ProjectGroup[];
}): CourseworkValidationResult {
  const title = (input.title || '').trim();
  const isProject = input.taskType === 'project';
  const label = isProject ? 'Project' : 'Assignment';

  if (!title) {
    return { valid: false, error: `${label} title is required.` };
  }
  if (title.length > 160) {
    return { valid: false, error: `${label} title must be 160 characters or fewer.` };
  }
  if (!input.subjectId || !input.classId) {
    return { valid: false, error: 'Subject and class batch are required.' };
  }
  if (input.part !== 'theory' && input.part !== 'practical') {
    return { valid: false, error: 'Subject part must be Theory or Practical.' };
  }
  if (!input.assignedDate || !input.dueDate) {
    return { valid: false, error: 'Assigned date and due date are required.' };
  }
  if (input.dueDate < input.assignedDate) {
    return { valid: false, error: 'Due date cannot be earlier than the assigned date.' };
  }
  const maxMarks = Number(input.maxMarks);
  if (!Number.isFinite(maxMarks) || maxMarks <= 0 || maxMarks > 1000) {
    return { valid: false, error: 'Maximum marks must be between 1 and 1000.' };
  }

  if (input.taskType && input.taskType !== 'assignment' && input.taskType !== 'project') {
    return { valid: false, error: 'Task type must be Assignment or Project.' };
  }

  if (input.projectMode && input.projectMode !== 'individual' && input.projectMode !== 'group') {
    return { valid: false, error: 'Project mode must be Individual or Group.' };
  }

  if (input.markingMode && input.markingMode !== 'individual' && input.markingMode !== 'group') {
    return { valid: false, error: 'Marking mode must be Individual or Group.' };
  }

  if (isProject && input.projectMode !== 'group' && input.markingMode === 'group') {
    return { valid: false, error: 'Group marking is only available for group projects.' };
  }

  if (input.projectGroups && input.projectGroups.length > 0) {
    if (input.projectGroups.length > MAX_PROJECT_GROUPS) {
      return {
        valid: false,
        error: `A project can have at most ${MAX_PROJECT_GROUPS} groups.`,
      };
    }

    const seenGroupIds = new Set<string>();
    const seenStudentIds = new Set<string>();
    const seenProjectTitles = new Set<string>();
    for (const group of input.projectGroups) {
      const groupId = (group.id || '').trim();
      const groupName = (group.name || '').trim();
      const projectTitle = (group.projectTitle || '').trim();
      if (!groupId || !/^[a-zA-Z0-9._:-]+$/.test(groupId)) {
        return { valid: false, error: 'Every project group must have a valid identifier.' };
      }
      if (seenGroupIds.has(groupId)) {
        return { valid: false, error: 'Duplicate project group identifier detected.' };
      }
      seenGroupIds.add(groupId);

      if (!groupName) {
        return { valid: false, error: 'Every project group must have a name.' };
      }
      if (groupName.length > MAX_GROUP_NAME_LENGTH) {
        return {
          valid: false,
          error: `Group name "${groupName.slice(0, 20)}..." must be ${MAX_GROUP_NAME_LENGTH} characters or fewer.`,
        };
      }
      if (projectTitle.length > MAX_PROJECT_TITLE_LENGTH) {
        return {
          valid: false,
          error: `Project name for "${groupName}" must be ${MAX_PROJECT_TITLE_LENGTH} characters or fewer.`,
        };
      }
      if (projectTitle) {
        const normalizedTitle = projectTitle.toLowerCase();
        if (seenProjectTitles.has(normalizedTitle)) {
          return {
            valid: false,
            error: `Each group must have a different project name ("${projectTitle}" is used by more than one group).`,
          };
        }
        seenProjectTitles.add(normalizedTitle);
      }
      if (!Array.isArray(group.memberStudentIds)) {
        return { valid: false, error: `Group "${groupName}" has an invalid member list.` };
      }
      if (group.memberStudentIds.length > MAX_GROUP_MEMBERS) {
        return {
          valid: false,
          error: `Group "${groupName}" can have at most ${MAX_GROUP_MEMBERS} members.`,
        };
      }

      for (const stuId of group.memberStudentIds) {
        if (seenStudentIds.has(stuId)) {
          return {
            valid: false,
            error: 'Each student can belong to only one group per project.',
          };
        }
        seenStudentIds.add(stuId);
      }
    }
  }

  return { valid: true };
}

/**
 * Validates an evaluation score against assignment maxMarks.
 */
export function validateEvaluationScore(
  marks: number | null | undefined,
  maxMarks: number
): CourseworkValidationResult {
  if (marks === null || marks === undefined) {
    return { valid: true };
  }
  const numeric = Number(marks);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return { valid: false, error: 'Obtained marks cannot be negative.' };
  }
  if (numeric > maxMarks) {
    return { valid: false, error: `Obtained marks (${numeric}) cannot exceed maximum marks (${maxMarks}).` };
  }
  return { valid: true };
}

export interface CourseworkProgressSummary {
  totalStudents: number;
  pendingCount: number;
  submittedCount: number;
  lateCount: number;
  gradedCount: number;
  missingCount: number;
  completedCount: number;
  completionRate: number;
  averageScore: number | null;
  averagePercentage: number | null;
}

/**
 * Computes submission and grading analytics for a single coursework assignment.
 */
export function calculateCourseworkProgress(
  coursework: CourseworkAssignment,
  classStudents: Student[],
  evaluations: StudentAssignmentEvaluation[]
): CourseworkProgressSummary {
  const activeStudents = classStudents.filter(s => s.classId === coursework.classId && s.status === 'active');
  const evalMap = new Map<string, StudentAssignmentEvaluation>();
  evaluations.forEach(ev => {
    if (ev.courseworkId === coursework.id) {
      evalMap.set(ev.studentId, ev);
    }
  });

  let pendingCount = 0;
  let submittedCount = 0;
  let lateCount = 0;
  let gradedCount = 0;
  let missingCount = 0;

  let scoredSum = 0;
  let scoredCount = 0;

  activeStudents.forEach(stu => {
    const ev = evalMap.get(stu.id);
    const status: AssignmentSubmissionStatus = ev?.status || 'pending';

    if (status === 'submitted') submittedCount++;
    else if (status === 'late') lateCount++;
    else if (status === 'graded') gradedCount++;
    else if (status === 'missing') missingCount++;
    else pendingCount++;

    const hasNumericMark = typeof ev?.marksObtained === 'number' && Number.isFinite(ev.marksObtained);
    if (hasNumericMark && (status === 'graded' || status === 'missing')) {
      scoredSum += Number(ev!.marksObtained);
      scoredCount++;
    }
  });

  const totalStudents = activeStudents.length;
  const completedCount = submittedCount + lateCount + gradedCount;
  const completionRate =
    totalStudents > 0 ? Math.round((completedCount / totalStudents) * 1000) / 10 : 0;

  const averageScore =
    scoredCount > 0 ? Math.round((scoredSum / scoredCount) * 10) / 10 : null;
  const averagePercentage =
    averageScore !== null && coursework.maxMarks > 0
      ? Math.min(100, Math.round((averageScore / coursework.maxMarks) * 1000) / 10)
      : null;

  return {
    totalStudents,
    pendingCount,
    submittedCount,
    lateCount,
    gradedCount,
    missingCount,
    completedCount,
    completionRate,
    averageScore,
    averagePercentage,
  };
}

export type StudentEvaluationStanding =
  | 'Excellent'
  | 'Good'
  | 'Satisfactory'
  | 'Needs Attention'
  | 'Not Evaluated';

export interface StudentCourseworkSummary {
  studentId: string;
  rollNumber: string;
  studentName: string;
  totalAssignments: number;
  submittedCount: number;
  lateCount: number;
  gradedCount: number;
  missingCount: number;
  pendingCount: number;
  evaluatedCount: number;
  totalMarksObtained: number;
  totalMaxMarks: number;
  averagePercentage: number | null;
  standing: StudentEvaluationStanding;
}

/**
 * Determines qualitative teacher evaluation standing from percentage score.
 */
export function resolveEvaluationStanding(percentage: number | null): StudentEvaluationStanding {
  if (percentage === null) return 'Not Evaluated';
  if (percentage >= 80) return 'Excellent';
  if (percentage >= 65) return 'Good';
  if (percentage >= 50) return 'Satisfactory';
  return 'Needs Attention';
}

/**
 * Computes cumulative assignment submission and evaluation summary for one student
 * across a list of relevant coursework assignments.
 */
export function calculateStudentCourseworkSummary(
  student: Student,
  courseworkList: CourseworkAssignment[],
  evaluations: StudentAssignmentEvaluation[]
): StudentCourseworkSummary {
  const relevantAssignments = courseworkList.filter(cw => cw.classId === student.classId);
  const evalByCoursework = new Map<string, StudentAssignmentEvaluation>();
  evaluations.forEach(ev => {
    if (ev.studentId === student.id) {
      evalByCoursework.set(ev.courseworkId, ev);
    }
  });

  let submittedCount = 0;
  let lateCount = 0;
  let gradedCount = 0;
  let missingCount = 0;
  let pendingCount = 0;

  let evaluatedCount = 0;
  let totalMarksObtained = 0;
  let totalMaxMarks = 0;

  relevantAssignments.forEach(cw => {
    const ev = evalByCoursework.get(cw.id);
    const status: AssignmentSubmissionStatus = ev?.status || 'pending';

    if (status === 'submitted') submittedCount++;
    else if (status === 'late') lateCount++;
    else if (status === 'graded') gradedCount++;
    else if (status === 'missing') missingCount++;
    else pendingCount++;

    const hasNumericMark = typeof ev?.marksObtained === 'number' && Number.isFinite(ev.marksObtained);
    if (hasNumericMark && (status === 'graded' || status === 'missing')) {
      evaluatedCount++;
      totalMarksObtained += Number(ev!.marksObtained);
      totalMaxMarks += cw.maxMarks;
    } else if (status === 'missing') {
      // Missing submissions with no explicit mark count as 0 out of maxMarks once evaluated
      evaluatedCount++;
      totalMaxMarks += cw.maxMarks;
    }
  });

  const averagePercentage =
    evaluatedCount > 0 && totalMaxMarks > 0
      ? Math.min(100, Math.round((totalMarksObtained / totalMaxMarks) * 1000) / 10)
      : null;

  return {
    studentId: student.id,
    rollNumber: student.rollNumber,
    studentName: student.name,
    totalAssignments: relevantAssignments.length,
    submittedCount,
    lateCount,
    gradedCount,
    missingCount,
    pendingCount,
    evaluatedCount,
    totalMarksObtained: Math.round(totalMarksObtained * 10) / 10,
    totalMaxMarks: Math.round(totalMaxMarks * 10) / 10,
    averagePercentage,
    standing: resolveEvaluationStanding(averagePercentage),
  };
}

/**
 * Scopes coursework assignments by user role:
 * - Admin sees all coursework assignments
 * - Teacher sees only coursework belonging to their assigned (subjectId, part) pairs
 */
export function filterVisibleCoursework(params: {
  currentUser: User | null;
  courseworkList: CourseworkAssignment[];
  assignments: SubjectAssignment[];
}): CourseworkAssignment[] {
  const { currentUser, courseworkList, assignments } = params;
  if (!currentUser) return [];

  if (currentUser.role === 'admin') {
    return [...courseworkList].sort((a, b) => b.dueDate.localeCompare(a.dueDate));
  }

  const allowedPartKeys = new Set(
    assignments
      .filter(a => a.teacherId === currentUser.id)
      .map(a => `${a.subjectId}::${a.part || 'theory'}`)
  );

  return courseworkList
    .filter(cw => allowedPartKeys.has(`${cw.subjectId}::${cw.part || 'theory'}`))
    .sort((a, b) => b.dueDate.localeCompare(a.dueDate));
}

/**
 * Exports a single assignment's student evaluations to CSV.
 */
export function exportCourseworkEvaluationsToCSV(params: {
  coursework: CourseworkAssignment;
  subject?: Subject;
  students: Student[];
  evaluations: StudentAssignmentEvaluation[];
}): string {
  const { coursework, subject, students, evaluations } = params;
  const classStudents = [...students]
    .filter(s => s.classId === coursework.classId && s.status === 'active')
    .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));

  const evalMap = new Map<string, StudentAssignmentEvaluation>();
  evaluations.forEach(ev => {
    if (ev.courseworkId === coursework.id) {
      evalMap.set(ev.studentId, ev);
    }
  });

  const taskType = resolveCourseworkTaskType(coursework);
  const projectMode = resolveProjectMode(coursework);
  const markingMode = resolveProjectMarkingMode(coursework);
  const isGroupProj = taskType === 'project' && projectMode === 'group';
  const groupByStudentId = new Map<string, ProjectGroup>();
  if (isGroupProj && coursework.projectGroups) {
    coursework.projectGroups.forEach(group => {
      group.memberStudentIds.forEach(id => groupByStudentId.set(id, group));
    });
  }

  const rows: string[] = [];
  const typeLabel =
    taskType === 'project'
      ? projectMode === 'group'
        ? `Group Project (${markingMode === 'group' ? 'Group Marking' : 'Individual Marking'})`
        : 'Individual Project'
      : 'Assignment';
  rows.push(sanitizeCsvCommentHeader(`# ${typeLabel} Evaluation Ledger: ${coursework.title}`));
  rows.push(
    sanitizeCsvCommentHeader(
      `# Course: ${subject ? `${subject.code} - ${subject.name}` : coursework.subjectId} (${coursework.part.toUpperCase()}) | Due: ${coursework.dueDate} | Max Marks: ${coursework.maxMarks}`
    )
  );
  rows.push(
    isGroupProj
      ? 'Roll Number,Student Name,Group,Group Project Name,Status,Marks Obtained,Max Marks,Percentage,Feedback,Evaluated At'
      : 'Roll Number,Student Name,Status,Marks Obtained,Max Marks,Percentage,Feedback,Evaluated At'
  );

  classStudents.forEach(stu => {
    const ev = evalMap.get(stu.id);
    const status = ev?.status || 'pending';
    const marks = typeof ev?.marksObtained === 'number' ? ev.marksObtained : '-';
    const pct =
      typeof ev?.marksObtained === 'number' && coursework.maxMarks > 0
        ? `${((ev.marksObtained / coursework.maxMarks) * 100).toFixed(1)}%`
        : '-';
    const feedback = ev?.feedback || '';
    const evaluatedAt = ev?.evaluatedAt ? ev.evaluatedAt.split('T')[0] : '-';
    const stuGroup = groupByStudentId.get(stu.id);
    const groupName = stuGroup?.name || 'Unassigned';
    const groupProjectTitle = stuGroup?.projectTitle?.trim() || '-';

    rows.push(
      formatQuotedCsvRow(
        isGroupProj
          ? [
              stu.rollNumber,
              stu.name,
              groupName,
              groupProjectTitle,
              status.toUpperCase(),
              marks,
              coursework.maxMarks,
              pct,
              feedback,
              evaluatedAt,
            ]
          : [
              stu.rollNumber,
              stu.name,
              status.toUpperCase(),
              marks,
              coursework.maxMarks,
              pct,
              feedback,
              evaluatedAt,
            ]
      )
    );
  });

  return rows.join('\n');
}

/**
 * Finds the project group assigned to a student for a coursework project.
 */
export function getStudentProjectGroup(
  coursework: Pick<CourseworkAssignment, 'projectGroups'>,
  studentId: string
): ProjectGroup | null {
  if (!coursework.projectGroups || coursework.projectGroups.length === 0) return null;
  return (
    coursework.projectGroups.find(group => group.memberStudentIds.includes(studentId)) || null
  );
}

/**
 * Returns active class students not yet placed into any group for a project.
 */
export function getUnassignedGroupStudents(
  activeClassStudents: Student[],
  groups: ProjectGroup[]
): Student[] {
  const assigned = new Set<string>();
  groups.forEach(group => group.memberStudentIds.forEach(id => assigned.add(id)));
  return [...activeClassStudents]
    .filter(s => s.status === 'active' && !assigned.has(s.id))
    .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));
}

/**
 * Sanitizes group list by trimming names, removing empty/duplicate member IDs,
 * and ensuring each student appears in at most one group.
 */
export function sanitizeProjectGroups(groups: ProjectGroup[]): ProjectGroup[] {
  const seenGroupIds = new Set<string>();
  const seenStudents = new Set<string>();
  const cleaned: ProjectGroup[] = [];

  for (const raw of groups.slice(0, MAX_PROJECT_GROUPS)) {
    const id = (raw.id || '').trim();
    const name = (raw.name || '').trim().slice(0, MAX_GROUP_NAME_LENGTH);
    if (!id || !name || seenGroupIds.has(id)) continue;
    seenGroupIds.add(id);

    const uniqueMembers: string[] = [];
    for (const memberId of raw.memberStudentIds || []) {
      const trimmed = (memberId || '').trim();
      if (!trimmed || seenStudents.has(trimmed)) continue;
      if (uniqueMembers.length >= MAX_GROUP_MEMBERS) break;
      seenStudents.add(trimmed);
      uniqueMembers.push(trimmed);
    }

    const trimmedProjectTitle = (raw.projectTitle || '').trim().slice(0, MAX_PROJECT_TITLE_LENGTH);
    cleaned.push({
      id,
      name,
      ...(trimmedProjectTitle ? { projectTitle: trimmedProjectTitle } : {}),
      memberStudentIds: uniqueMembers,
    });
  }

  return cleaned;
}

/**
 * Deterministically divides active class students (ordered by roll number)
 * into balanced groups based on desired target group size.
 */
export function autoAssignStudentsToGroups(params: {
  students: Student[];
  groupSize: number;
  existingGroups?: ProjectGroup[];
}): ProjectGroup[] {
  const sorted = [...params.students]
    .filter(s => s.status === 'active')
    .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));

  if (sorted.length === 0) return [];
  const safeSize = Math.max(1, Math.min(MAX_GROUP_MEMBERS, Math.floor(params.groupSize || 2)));
  const groupCount = Math.min(MAX_PROJECT_GROUPS, Math.ceil(sorted.length / safeSize));

  const groups: ProjectGroup[] = [];
  for (let i = 0; i < groupCount; i++) {
    const start = i * safeSize;
    const members =
      i === groupCount - 1
        ? sorted.slice(start)
        : sorted.slice(start, start + safeSize);
    const preserved = params.existingGroups?.[i];
    const preservedTitle = preserved?.projectTitle?.trim();
    groups.push({
      id: preserved?.id || `grp-${i + 1}`,
      name: preserved?.name?.trim() || `Group ${i + 1}`,
      ...(preservedTitle ? { projectTitle: preservedTitle } : {}),
      memberStudentIds: members.map(m => m.id),
    });
  }

  return groups;
}

export interface GroupEvaluationDraftInput {
  status: AssignmentSubmissionStatus;
  marksObtained: number | null;
  feedback?: string;
}

/**
 * Expands per-group evaluation drafts into individual student evaluation entries
 * so group marks propagate uniformly to every member while preserving per-student ledgers.
 */
export function buildGroupEvaluationEntries(params: {
  groups: ProjectGroup[];
  activeStudentIds: Set<string>;
  groupDrafts: Record<string, GroupEvaluationDraftInput>;
}): Array<{
  studentId: string;
  groupId: string;
  status: AssignmentSubmissionStatus;
  marksObtained: number | null;
  feedback?: string;
}> {
  const entries: Array<{
    studentId: string;
    groupId: string;
    status: AssignmentSubmissionStatus;
    marksObtained: number | null;
    feedback?: string;
  }> = [];

  for (const group of params.groups) {
    const draft = params.groupDrafts[group.id];
    if (!draft) continue;
    const trimmedFeedback = draft.feedback?.trim() || undefined;
    for (const studentId of group.memberStudentIds) {
      if (!params.activeStudentIds.has(studentId)) continue;
      entries.push({
        studentId,
        groupId: group.id,
        status: draft.status,
        marksObtained: draft.marksObtained,
        feedback: trimmedFeedback,
      });
    }
  }

  return entries;
}

export interface CourseworkGroupProgress {
  groupId: string;
  groupName: string;
  memberCount: number;
  status: AssignmentSubmissionStatus;
  marksObtained: number | null;
  feedback: string;
  isMixedMarks: boolean;
  isMixedStatus: boolean;
}

/**
 * Summarizes the current saved evaluation state for a project group.
 */
export function summarizeGroupEvaluationState(
  group: ProjectGroup,
  activeStudentIds: Set<string>,
  evaluations: StudentAssignmentEvaluation[]
): CourseworkGroupProgress {
  const memberIds = group.memberStudentIds.filter(id => activeStudentIds.has(id));
  const memberEvals = memberIds.map(id => evaluations.find(ev => ev.studentId === id));

  const statuses = new Set<AssignmentSubmissionStatus>();
  const marks = new Set<string>();
  let firstStatus: AssignmentSubmissionStatus = 'pending';
  let firstMark: number | null = null;
  let firstFeedback = '';

  memberEvals.forEach((ev, idx) => {
    const st: AssignmentSubmissionStatus = ev?.status || 'pending';
    const mk =
      typeof ev?.marksObtained === 'number' && Number.isFinite(ev.marksObtained)
        ? ev.marksObtained
        : null;
    if (idx === 0) {
      firstStatus = st;
      firstMark = mk;
      firstFeedback = ev?.feedback || '';
    }
    statuses.add(st);
    marks.add(mk === null ? 'null' : String(mk));
  });

  return {
    groupId: group.id,
    groupName: group.name,
    memberCount: memberIds.length,
    status: firstStatus,
    marksObtained: firstMark,
    feedback: firstFeedback,
    isMixedMarks: marks.size > 1,
    isMixedStatus: statuses.size > 1,
  };
}

export type BulkGradeTargetMode = 'all' | 'submitted_zero_unsubmitted';

export interface BulkGradeEvaluationItem {
  studentId: string;
  status: AssignmentSubmissionStatus;
  marksObtained: number;
  feedback?: string;
}

export interface BulkGradePayloadResult {
  valid: boolean;
  error?: string;
  gradedCount: number;
  zeroedCount: number;
  entries: BulkGradeEvaluationItem[];
}

export function hasStudentSubmittedAssignment(
  status?: AssignmentSubmissionStatus
): boolean {
  return status === 'submitted' || status === 'late' || status === 'graded';
}

/**
 * Builds a validated bulk-grade payload:
 * - 'submitted_zero_unsubmitted': Grades students with status 'submitted' | 'late' | 'graded'
 *   with targetMarks, and sets non-submitted students ('pending' | 'missing') to 'missing' with 0.
 * - 'all': Marks all active students as 'graded' with targetMarks.
 */
export function buildBulkGradeEvaluationsPayload(params: {
  coursework: CourseworkAssignment;
  students: Student[];
  targetMarks: number | null | undefined;
  mode?: BulkGradeTargetMode;
  existingStatusByStudentId?: Record<string, AssignmentSubmissionStatus | undefined>;
  existingFeedbackByStudentId?: Record<string, string | undefined>;
}): BulkGradePayloadResult {
  const {
    coursework,
    students,
    targetMarks,
    mode = 'all',
    existingStatusByStudentId,
    existingFeedbackByStudentId,
  } = params;

  if (targetMarks === null || targetMarks === undefined || !Number.isFinite(Number(targetMarks))) {
    return {
      valid: false,
      error: `Enter a valid mark between 0 and ${coursework.maxMarks}.`,
      gradedCount: 0,
      zeroedCount: 0,
      entries: [],
    };
  }

  const numericMarks = Number(targetMarks);
  const check = validateEvaluationScore(numericMarks, coursework.maxMarks);
  if (!check.valid) {
    return {
      valid: false,
      error: check.error,
      gradedCount: 0,
      zeroedCount: 0,
      entries: [],
    };
  }

  const activeClassStudents = [...students]
    .filter(s => s.classId === coursework.classId && s.status === 'active')
    .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));

  let gradedCount = 0;
  let zeroedCount = 0;

  const entries: BulkGradeEvaluationItem[] = activeClassStudents.map(stu => {
    const currentStatus = existingStatusByStudentId?.[stu.id] || 'pending';
    const feedback = existingFeedbackByStudentId?.[stu.id]?.trim() || undefined;

    if (mode === 'submitted_zero_unsubmitted' && !hasStudentSubmittedAssignment(currentStatus)) {
      zeroedCount++;
      return {
        studentId: stu.id,
        status: 'missing',
        marksObtained: 0,
        feedback,
      };
    }

    gradedCount++;
    return {
      studentId: stu.id,
      status: 'graded',
      marksObtained: numericMarks,
      feedback,
    };
  });

  return {
    valid: true,
    gradedCount,
    zeroedCount,
    entries,
  };
}
