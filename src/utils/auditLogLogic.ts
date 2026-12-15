import {
  AuditLogCategory,
  AuditLogEntry,
  AuditLogSeverity,
  FormFillupResponsibility,
  SubjectAssignment,
  SubjectPart,
  User,
  UserRole,
} from '../types/attendance';
import { escapeCsvCell, formatCsvRow } from './csvSafety';

export interface AuditCategoryMeta {
  label: string;
  shortLabel: string;
  description: string;
  adminOnly?: boolean;
}

export const AUDIT_CATEGORY_META: Record<AuditLogCategory, AuditCategoryMeta> = {
  attendance: {
    label: 'Attendance',
    shortLabel: 'Attendance',
    description: 'Class roll call submissions and single-student edits',
  },
  coursework: {
    label: 'Assignments',
    shortLabel: 'Assignments',
    description: 'Coursework creation, deletion, and grading evaluations',
  },
  class_test: {
    label: 'Class Tests',
    shortLabel: 'Class Tests',
    description: 'Class test definitions and marks entry',
  },
  mid_exam: {
    label: 'Mid Exam',
    shortLabel: 'Mid Exam',
    description: 'Midterm exam configuration and score saves',
  },
  continuous_assessment: {
    label: 'T.C / P.C Marks',
    shortLabel: 'T.C / P.C',
    description: 'Continuous assessment rules and calculated marks',
  },
  form_fillup: {
    label: 'Form Fill-up',
    shortLabel: 'Form Fill-up',
    description: 'Semester exam eligibility, fees, and clearance updates',
  },
  semester_result: {
    label: 'Semester Results',
    shortLabel: 'Results',
    description: 'Official semester GPA and referred subject result records',
    adminOnly: true,
  },
  student_roster: {
    label: 'Student Roster',
    shortLabel: 'Roster',
    description: 'Student enrollments, promotions, profile edits, and imports',
    adminOnly: true,
  },
  faculty_allocation: {
    label: 'Faculty & Subjects',
    shortLabel: 'Allocations',
    description: 'Faculty onboarding, course part allocations, and subject catalog changes',
    adminOnly: true,
  },
  governance: {
    label: 'Access & Roles',
    shortLabel: 'Governance',
    description: 'Account approvals, rejections, and role escalations',
    adminOnly: true,
  },
  account: {
    label: 'Account & Target',
    shortLabel: 'Account',
    description: 'Profile updates and daily class target settings',
  },
};

export const ADMIN_ONLY_AUDIT_CATEGORIES = new Set<AuditLogCategory>([
  'semester_result',
  'student_roster',
  'faculty_allocation',
  'governance',
]);

export interface BuildAuditLogInput {
  id?: string;
  timestamp?: string;
  action: string;
  category: AuditLogCategory;
  severity?: AuditLogSeverity;
  actor: Pick<User, 'id' | 'name' | 'email' | 'role'>;
  summary: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  subjectId?: string;
  subjectCode?: string;
  part?: SubjectPart;
  classId?: string;
  semester?: string;
  metadata?: Record<string, unknown>;
}

function clampString(value: string | undefined, maxLen: number): string {
  if (!value) return '';
  const trimmed = value.trim();
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
}

function sanitizeMetadata(
  raw?: Record<string, unknown>
): Record<string, string | number | boolean | null> | undefined {
  if (!raw) return undefined;
  const cleaned: Record<string, string | number | boolean | null> = {};
  let count = 0;
  for (const [key, val] of Object.entries(raw)) {
    if (count >= 16) break;
    if (val === undefined) continue;
    const safeKey = clampString(key, 48);
    if (!safeKey) continue;
    if (val === null || typeof val === 'boolean') {
      cleaned[safeKey] = val;
    } else if (typeof val === 'number') {
      if (Number.isFinite(val)) cleaned[safeKey] = val;
    } else if (typeof val === 'string') {
      cleaned[safeKey] = clampString(val, 160);
    } else {
      cleaned[safeKey] = clampString(JSON.stringify(val), 160);
    }
    count += 1;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function buildAuditLogEntry(input: BuildAuditLogInput): AuditLogEntry {
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  const actorName = clampString(input.actor.name || input.actor.email || 'System User', 160) || 'System User';
  const actorEmail = clampString(input.actor.email, 160);
  const actorId = clampString(input.actor.id || actorEmail || 'unknown-actor', 128) || 'unknown-actor';
  const action = clampString(input.action, 80) || 'system.event';
  const summary = clampString(input.summary, 500) || action;
  const timestamp = clampString(input.timestamp || new Date().toISOString(), 64);

  const entry: AuditLogEntry = {
    id: input.id || `audit-${Date.now()}-${randomSuffix}`,
    timestamp,
    action,
    category: input.category,
    severity: input.severity || 'info',
    actorId,
    actorName,
    actorEmail,
    actorRole: input.actor.role === 'admin' ? 'admin' : 'teacher',
    summary,
  };

  const targetType = clampString(input.targetType, 64);
  if (targetType) entry.targetType = targetType;

  const targetId = clampString(input.targetId, 160);
  if (targetId) entry.targetId = targetId;

  const targetLabel = clampString(input.targetLabel, 180);
  if (targetLabel) entry.targetLabel = targetLabel;

  const subjectId = clampString(input.subjectId, 128);
  if (subjectId) entry.subjectId = subjectId;

  const subjectCode = clampString(input.subjectCode, 32);
  if (subjectCode) entry.subjectCode = subjectCode;

  if (input.part === 'theory' || input.part === 'practical') {
    entry.part = input.part;
  }

  const classId = clampString(input.classId, 128);
  if (classId) entry.classId = classId;

  const semester = clampString(input.semester, 32);
  if (semester) entry.semester = semester;

  const metadata = sanitizeMetadata(input.metadata);
  if (metadata) entry.metadata = metadata;

  return entry;
}

/**
 * Enforces strict role-based isolation for audit logs:
 * - Admins see the complete institutional audit log across all roles and categories.
 * - Teachers see ONLY their own actions (excluding admin governance/roster/allocations/fee configs)
 *   plus academic workflow logs scoped to their assigned subject parts or form fill-up classes.
 */
export function canUserViewAuditLog(params: {
  log: AuditLogEntry;
  currentUser: User | null;
  assignments: SubjectAssignment[];
  formFillupResponsibilities: FormFillupResponsibility[];
}): boolean {
  const { log, currentUser, assignments, formFillupResponsibilities } = params;
  if (!currentUser) return false;

  if (currentUser.role === 'admin') {
    return true;
  }

  // Teachers never see institutional governance, faculty onboarding/allocations, student roster changes, or admin fee schedules
  if (ADMIN_ONLY_AUDIT_CATEGORIES.has(log.category)) {
    return false;
  }
  if (log.action === 'form_fillup.fee_config_saved') {
    return false;
  }

  // Personal account/target settings are visible only to the owner
  if (log.category === 'account') {
    return log.actorId === currentUser.id;
  }

  // A teacher can always see academic actions they personally recorded
  if (log.actorId === currentUser.id) {
    return true;
  }

  // Form fill-up coordinator sees student form fill-up changes in their assigned class batch
  if (log.category === 'form_fillup' && log.classId) {
    return formFillupResponsibilities.some(
      r => r.teacherId === currentUser.id && r.classId === log.classId
    );
  }

  // Course-scoped logs (attendance, coursework, CTs, mid exam, continuous assessment)
  // are visible to teachers assigned to that specific subject + part
  if (log.subjectId) {
    return assignments.some(asg => {
      if (asg.teacherId !== currentUser.id || asg.subjectId !== log.subjectId) {
        return false;
      }
      if (log.part && (asg.part || 'theory') !== log.part) {
        return false;
      }
      return true;
    });
  }

  return false;
}

export function getAvailableCategoriesForRole(role: UserRole): AuditLogCategory[] {
  const allCategories = Object.keys(AUDIT_CATEGORY_META) as AuditLogCategory[];
  if (role === 'admin') return allCategories;
  return allCategories.filter(cat => !ADMIN_ONLY_AUDIT_CATEGORIES.has(cat));
}

export interface AuditLogFilterOptions {
  actorRole?: 'all' | UserRole;
  category?: 'all' | AuditLogCategory;
  severity?: 'all' | AuditLogSeverity;
  actorId?: string;
  dateFrom?: string; // YYYY-MM-DD
  dateTo?: string; // YYYY-MM-DD
  search?: string;
}

export function filterAuditLogsForUser(params: {
  logs: AuditLogEntry[];
  currentUser: User | null;
  assignments: SubjectAssignment[];
  formFillupResponsibilities: FormFillupResponsibility[];
  filters?: AuditLogFilterOptions;
}): AuditLogEntry[] {
  const { logs, currentUser, assignments, formFillupResponsibilities, filters = {} } = params;
  if (!currentUser) return [];

  const searchNeedle = (filters.search || '').trim().toLowerCase();
  const isAdmin = currentUser.role === 'admin';

  const visible = logs.filter(log => {
    if (
      !canUserViewAuditLog({
        log,
        currentUser,
        assignments,
        formFillupResponsibilities,
      })
    ) {
      return false;
    }

    if (isAdmin && filters.actorRole && filters.actorRole !== 'all' && log.actorRole !== filters.actorRole) {
      return false;
    }

    if (filters.category && filters.category !== 'all' && log.category !== filters.category) {
      return false;
    }

    if (filters.severity && filters.severity !== 'all' && log.severity !== filters.severity) {
      return false;
    }

    if (filters.actorId && filters.actorId !== 'all' && log.actorId !== filters.actorId) {
      return false;
    }

    const logDate = log.timestamp.slice(0, 10);
    if (filters.dateFrom && logDate < filters.dateFrom) {
      return false;
    }
    if (filters.dateTo && logDate > filters.dateTo) {
      return false;
    }

    if (searchNeedle) {
      const haystack = [
        log.summary,
        log.action,
        log.actorName,
        log.actorEmail,
        log.targetLabel,
        log.targetId,
        log.subjectCode,
        log.semester,
        AUDIT_CATEGORY_META[log.category]?.label,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(searchNeedle)) {
        return false;
      }
    }

    return true;
  });

  return [...visible].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export interface AuditLogSummary {
  total: number;
  todayCount: number;
  adminCount: number;
  teacherCount: number;
  warningOrCriticalCount: number;
  ownActionCount: number;
}

export function summarizeAuditLogs(
  logs: AuditLogEntry[],
  currentUserId?: string,
  todayIsoDate: string = new Date().toISOString().split('T')[0]
): AuditLogSummary {
  let todayCount = 0;
  let adminCount = 0;
  let teacherCount = 0;
  let warningOrCriticalCount = 0;
  let ownActionCount = 0;

  for (const log of logs) {
    if (log.timestamp.startsWith(todayIsoDate)) todayCount += 1;
    if (log.actorRole === 'admin') adminCount += 1;
    else teacherCount += 1;
    if (log.severity === 'warning' || log.severity === 'critical') warningOrCriticalCount += 1;
    if (currentUserId && log.actorId === currentUserId) ownActionCount += 1;
  }

  return {
    total: logs.length,
    todayCount,
    adminCount,
    teacherCount,
    warningOrCriticalCount,
    ownActionCount,
  };
}

export function exportAuditLogsToCSV(logs: AuditLogEntry[]): string {
  const headers = [
    'Timestamp',
    'Actor Name',
    'Actor Email',
    'Actor Role',
    'Category',
    'Severity',
    'Action',
    'Target',
    'Semester',
    'Subject Code',
    'Part',
    'Summary',
  ];

  const rows = logs.map(log =>
    [
      log.timestamp,
      log.actorName,
      log.actorEmail,
      log.actorRole,
      AUDIT_CATEGORY_META[log.category]?.label || log.category,
      log.severity,
      log.action,
      log.targetLabel || log.targetId || '',
      log.semester || '',
      log.subjectCode || '',
      log.part || '',
      log.summary,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [formatCsvRow(headers), ...rows].join('\n');
}
