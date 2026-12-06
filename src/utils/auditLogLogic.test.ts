import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuditLogEntry,
  canUserViewAuditLog,
  exportAuditLogsToCSV,
  filterAuditLogsForUser,
  getAvailableCategoriesForRole,
  summarizeAuditLogs,
} from './auditLogLogic';
import {
  AuditLogEntry,
  FormFillupResponsibility,
  SubjectAssignment,
  User,
} from '../types/attendance';

const adminUser: User = {
  id: 'admin-1',
  name: 'Engr. Payel Ahmed',
  email: 'payelahmed70@gmail.com',
  role: 'admin',
  avatar: '',
  department: 'Administration',
  employeeId: 'ROOT-001',
};

const teacherA: User = {
  id: 'tch-a',
  name: 'Tanvir Hasan',
  email: 'tanvir@mist.edu.bd',
  role: 'teacher',
  avatar: '',
  department: 'CST',
  employeeId: 'FAC-101',
};

const teacherB: User = {
  id: 'tch-b',
  name: 'Nusrat Jahan',
  email: 'nusrat@mist.edu.bd',
  role: 'teacher',
  avatar: '',
  department: 'CST',
  employeeId: 'FAC-102',
};

const assignments: SubjectAssignment[] = [
  {
    id: 'asg-1',
    subjectId: 'bteb-25911',
    teacherId: 'tch-a',
    classId: 'class-cst-1',
    part: 'theory',
    academicYear: '2026-2027',
    assignedAt: '2026-01-15',
  },
];

const formFillupResp: FormFillupResponsibility[] = [
  {
    id: 'ff-1',
    semester: '1st',
    classId: 'class-cst-1',
    teacherId: 'tch-a',
    academicYear: '2026-2027',
    assignedAt: '2026-01-20',
  },
];

const sampleLogs: AuditLogEntry[] = [
  buildAuditLogEntry({
    id: 'log-gov-1',
    timestamp: '2026-12-06T10:00:00.000Z',
    action: 'user.role_updated',
    category: 'governance',
    severity: 'critical',
    actor: adminUser,
    summary: 'Promoted Nusrat Jahan to Administrator role',
    targetType: 'user',
    targetId: 'tch-b',
    targetLabel: 'Nusrat Jahan',
  }),
  buildAuditLogEntry({
    id: 'log-roster-1',
    timestamp: '2026-12-06T09:30:00.000Z',
    action: 'student.bulk_imported',
    category: 'student_roster',
    severity: 'warning',
    actor: adminUser,
    summary: 'Imported 45 students into 1st Semester batch',
    classId: 'class-cst-1',
    semester: '1st',
  }),
  buildAuditLogEntry({
    id: 'log-fee-1',
    timestamp: '2026-12-06T09:15:00.000Z',
    action: 'form_fillup.fee_config_saved',
    category: 'form_fillup',
    severity: 'warning',
    actor: adminUser,
    summary: 'Updated 1st Semester BTEB fee schedule',
    classId: 'class-cst-1',
    semester: '1st',
  }),
  buildAuditLogEntry({
    id: 'log-ff-rec-1',
    timestamp: '2026-12-06T09:10:00.000Z',
    action: 'form_fillup.records_saved',
    category: 'form_fillup',
    severity: 'info',
    actor: adminUser,
    summary: 'Verified form fill-up payment status for 1st Semester',
    classId: 'class-cst-1',
    semester: '1st',
  }),
  buildAuditLogEntry({
    id: 'log-att-own',
    timestamp: '2026-12-06T09:00:00.000Z',
    action: 'attendance.session_saved',
    category: 'attendance',
    severity: 'info',
    actor: teacherA,
    summary: 'Recorded Theory attendance for 25911 (42 present, 2 absent)',
    subjectId: 'bteb-25911',
    subjectCode: '25911',
    part: 'theory',
    classId: 'class-cst-1',
    semester: '1st',
  }),
  buildAuditLogEntry({
    id: 'log-att-other-part',
    timestamp: '2026-12-06T08:45:00.000Z',
    action: 'attendance.session_saved',
    category: 'attendance',
    severity: 'info',
    actor: teacherB,
    summary: 'Recorded Practical attendance for 25911',
    subjectId: 'bteb-25911',
    subjectCode: '25911',
    part: 'practical',
    classId: 'class-cst-1',
    semester: '1st',
  }),
  buildAuditLogEntry({
    id: 'log-ca-assigned',
    timestamp: '2026-12-06T08:30:00.000Z',
    action: 'continuous_assessment.config_saved',
    category: 'continuous_assessment',
    severity: 'info',
    actor: adminUser,
    summary: 'Updated T.C weight distribution for 25911',
    subjectId: 'bteb-25911',
    subjectCode: '25911',
    part: 'theory',
    semester: '1st',
  }),
  buildAuditLogEntry({
    id: 'log-acc-other',
    timestamp: '2026-12-06T08:00:00.000Z',
    action: 'account.profile_updated',
    category: 'account',
    severity: 'info',
    actor: teacherB,
    summary: 'Updated faculty profile details',
  }),
];

test('admin sees complete audit log across all actors and categories', () => {
  const visible = filterAuditLogsForUser({
    logs: sampleLogs,
    currentUser: adminUser,
    assignments,
    formFillupResponsibilities: formFillupResp,
  });

  assert.equal(visible.length, sampleLogs.length);
  assert.equal(visible[0].id, 'log-gov-1');
});

test('teacher sees strictly role-scoped logs and never sees governance, roster, fee configs, or unassigned parts', () => {
  const visible = filterAuditLogsForUser({
    logs: sampleLogs,
    currentUser: teacherA,
    assignments,
    formFillupResponsibilities: formFillupResp,
  });

  const ids = visible.map(l => l.id);
  // Visible: own attendance, T.C rule on assigned 25911 theory, form fill-up student record on coordinated class
  assert.ok(ids.includes('log-att-own'));
  assert.ok(ids.includes('log-ca-assigned'));
  assert.ok(ids.includes('log-ff-rec-1'));

  // Hidden: governance, student roster, admin fee config, other teacher practical attendance, other teacher profile
  assert.ok(!ids.includes('log-gov-1'));
  assert.ok(!ids.includes('log-roster-1'));
  assert.ok(!ids.includes('log-fee-1'));
  assert.ok(!ids.includes('log-att-other-part'));
  assert.ok(!ids.includes('log-acc-other'));
});

test('teacher without assignments only sees own personal/academic logs', () => {
  assert.equal(
    canUserViewAuditLog({
      log: sampleLogs.find(l => l.id === 'log-ca-assigned')!,
      currentUser: teacherB,
      assignments,
      formFillupResponsibilities: formFillupResp,
    }),
    false
  );
  assert.equal(
    canUserViewAuditLog({
      log: sampleLogs.find(l => l.id === 'log-acc-other')!,
      currentUser: teacherB,
      assignments,
      formFillupResponsibilities: formFillupResp,
    }),
    true
  );
});

test('filterAuditLogsForUser supports role, category, severity, date, and search filters', () => {
  const adminOnlyTeacherLogs = filterAuditLogsForUser({
    logs: sampleLogs,
    currentUser: adminUser,
    assignments,
    formFillupResponsibilities: formFillupResp,
    filters: { actorRole: 'teacher' },
  });
  assert.equal(adminOnlyTeacherLogs.length, 3);

  const criticalSearch = filterAuditLogsForUser({
    logs: sampleLogs,
    currentUser: adminUser,
    assignments,
    formFillupResponsibilities: formFillupResp,
    filters: { severity: 'critical', search: 'Nusrat' },
  });
  assert.deepEqual(
    criticalSearch.map(l => l.id),
    ['log-gov-1']
  );

  const outOfRange = filterAuditLogsForUser({
    logs: sampleLogs,
    currentUser: adminUser,
    assignments,
    formFillupResponsibilities: formFillupResp,
    filters: { dateFrom: '2026-12-07' },
  });
  assert.equal(outOfRange.length, 0);
});

test('buildAuditLogEntry clamps long strings and strips undefined metadata safely', () => {
  const longSummary = 'X'.repeat(650);
  const entry = buildAuditLogEntry({
    action: 'test.clamping',
    category: 'attendance',
    actor: teacherA,
    summary: longSummary,
    metadata: {
      validNum: 42,
      ignored: undefined,
      flag: true,
    },
  });

  assert.ok(entry.summary.length <= 500);
  assert.deepEqual(entry.metadata, { validNum: 42, flag: true });
  assert.equal(entry.actorRole, 'teacher');
});

test('summarizeAuditLogs and exportAuditLogsToCSV format role metrics and RFC-4180 CSV cleanly', () => {
  const summary = summarizeAuditLogs(sampleLogs, adminUser.id, '2026-12-06');
  assert.equal(summary.total, sampleLogs.length);
  assert.equal(summary.todayCount, sampleLogs.length);
  assert.equal(summary.adminCount, 5);
  assert.equal(summary.teacherCount, 3);
  assert.equal(summary.warningOrCriticalCount, 3);
  assert.equal(summary.ownActionCount, 5);

  const csv = exportAuditLogsToCSV(sampleLogs.slice(0, 2));
  const lines = csv.split('\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[0].startsWith('Timestamp,Actor Name,Actor Email,Actor Role'));
  assert.ok(lines[1].includes('Promoted Nusrat Jahan'));

  const teacherCats = getAvailableCategoriesForRole('teacher');
  assert.ok(!teacherCats.includes('governance'));
  assert.ok(teacherCats.includes('attendance'));
});
