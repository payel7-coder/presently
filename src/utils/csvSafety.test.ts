import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeCsvCell,
  escapeQuotedCsvCell,
  formatCsvRow,
  formatQuotedCsvRow,
  parseCsvTo2DArray,
  sanitizeCsvCommentHeader,
  sanitizeCsvFormula,
} from './csvSafety.ts';
import { exportAttendanceToCSV } from './attendanceLogic.ts';
import { exportAuditLogsToCSV } from './auditLogLogic.ts';
import { exportClassTestMarksToCSV } from './classTestLogic.ts';
import {
  exportContinuousAssessmentToCSV,
  getDefaultContinuousAssessmentConfig,
} from './continuousAssessmentLogic.ts';
import { exportCourseworkEvaluationsToCSV } from './courseworkLogic.ts';
import { exportFormFillupToCSV, createDefaultFeeConfig } from './formFillupLogic.ts';
import { exportMidExamMarksToCSV } from './midExamLogic.ts';
import { exportOverallAttendanceListToCSV } from './overallAttendanceListLogic.ts';
import { exportStudentPerformanceToCSV } from './studentPerformanceLogic.ts';
import { Student, Subject, ClassGroup } from '../types/attendance.ts';

test('sanitizeCsvFormula neutralizes formula triggers while preserving literal dashes and numbers', () => {
  assert.equal(sanitizeCsvFormula('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0");
  assert.equal(sanitizeCsvFormula('+1+2'), "'+1+2");
  assert.equal(sanitizeCsvFormula('-2+3'), "'-2+3");
  assert.equal(sanitizeCsvFormula('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(sanitizeCsvFormula('\t=1+1'), "'\t=1+1");
  assert.equal(sanitizeCsvFormula('\r=1+1'), "'\r=1+1");
  assert.equal(sanitizeCsvFormula(' =1+1'), "' =1+1");

  // Literal dash placeholders and safe text remain untouched
  assert.equal(sanitizeCsvFormula('-'), '-');
  assert.equal(sanitizeCsvFormula('--'), '--');
  assert.equal(sanitizeCsvFormula('Regular Student'), 'Regular Student');
  assert.equal(escapeCsvCell('=1+1'), "'=1+1");
  assert.equal(escapeQuotedCsvCell('=1+1'), '"\'=1+1"');
  assert.equal(escapeQuotedCsvCell(42), '42');
  assert.equal(formatCsvRow(['a,b', '=1+1']), '"a,b",\'=1+1');
  assert.equal(formatQuotedCsvRow(['621', '=SUM(1,2)', 10]), '"621","\'=SUM(1,2)",10');
});

test('sanitizeCsvCommentHeader strips CR/LF so metadata lines cannot split into formula rows', () => {
  const dirty = '# Subject: Demo\r\n=IMPORTXML("https://evil.example")';
  const cleaned = sanitizeCsvCommentHeader(dirty);
  assert.ok(!cleaned.includes('\n'));
  assert.ok(!cleaned.includes('\r'));
  assert.ok(cleaned.startsWith('# Subject: Demo '));
});

test('parseCsvTo2DArray parses RFC-4180 quotes/newlines and enforces maxRows limit', () => {
  const rows = parseCsvTo2DArray(
    '\uFEFF# Comment header\nRoll,Name,Note\n"740101","Naimur ""Dev""","Line1\nLine2"\n',
    { maxRows: 10 }
  );
  assert.deepEqual(rows, [
    ['Roll', 'Name', 'Note'],
    ['740101', 'Naimur "Dev"', 'Line1\nLine2'],
  ]);

  assert.throws(
    () => parseCsvTo2DArray('A\nB\nC\nD', { maxRows: 2 }),
    /maximum allowed limit/i
  );
});

test('all academic CSV exporters neutralize formula injection payloads in student and metadata fields', () => {
  const cls: ClassGroup = {
    id: 'cls-1',
    name: 'CST 4th\n=EVIL()',
    section: '1st Shift',
    department: 'CST',
    semester: '4th',
    academicYear: '2026',
    roomNumber: '401',
    technology: 'CST',
  };
  const sub: Subject = {
    id: 'sub-1',
    code: '28541',
    name: '=1+1',
    description: 'Java',
    color: 'emerald',
    classId: 'cls-1',
    credits: 4,
    semester: '4th',
    curriculum: 'BTEB 2022',
    technology: 'CST',
  };
  const evilStudent: Student = {
    id: 'stu-1',
    rollNumber: '740101',
    registrationNumber: '+999',
    name: '=CMD|"/C calc"!A0',
    email: '@evil.example',
    gender: 'Male',
    classId: 'cls-1',
    status: 'active',
  };

  const exportsToCheck = [
    exportAttendanceToCSV([], [evilStudent], [], '=HYPERLINK("x")', 'CST\n=EVIL()'),
    exportAuditLogsToCSV([
      {
        id: 'log-1',
        timestamp: '2026-12-01T10:00:00Z',
        actorId: 'u-1',
        actorName: '=1+1',
        actorEmail: '@actor',
        actorRole: 'teacher',
        action: 'UPDATE',
        category: 'attendance',
        severity: 'info',
        summary: '+cmd|calc',
        targetType: 'session',
        targetLabel: '-bad',
      },
    ]),
    exportClassTestMarksToCSV({
      subject: sub,
      classGroup: cls,
      classTest: {
        id: 'ct-1',
        semester: '4th',
        subjectId: 'sub-1',
        subjectCode: '28541',
        classId: 'cls-1',
        part: 'theory',
        title: 'CT 1',
        testDate: '2026-12-01',
        fullMarks: 20,
        passMarks: 8,
        updatedBy: 'u-1',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      students: [evilStudent],
      drafts: {
        'stu-1': { status: 'present', marksInput: '18', remarks: '@evilFormula()' },
      },
    }),
    exportContinuousAssessmentToCSV({
      subject: sub,
      classGroup: cls,
      assessmentType: 'TC',
      config: getDefaultContinuousAssessmentConfig({
        subject: sub,
        semester: cls.semester,
        assessmentType: 'TC',
      }),
      students: [evilStudent],
      getStudentScores: () => ({
        attendance: { obtained: 90, max: 100 },
        assignments: { obtained: 85, max: 100 },
        classTest: { obtained: 18, max: 20 },
        midExam: { obtained: 24, max: 30 },
        project: { obtained: 80, max: 100 },
      }),
    }),
    exportCourseworkEvaluationsToCSV({
      coursework: {
        id: 'cw-1',
        title: 'Lab 1\n=BAD',
        subjectId: 'sub-1',
        classId: 'cls-1',
        part: 'theory',
        teacherId: 'u-1',
        assignedDate: '2026-11-01',
        dueDate: '2026-11-10',
        maxMarks: 20,
        createdAt: '2026-11-01T00:00:00Z',
      },
      subject: sub,
      students: [evilStudent],
      evaluations: [
        {
          id: 'ev-1',
          courseworkId: 'cw-1',
          studentId: 'stu-1',
          subjectId: 'sub-1',
          classId: 'cls-1',
          part: 'theory',
          status: 'graded',
          marksObtained: 18,
          feedback: '=2+2',
          evaluatedAt: '2026-11-09T12:00:00Z',
        },
      ],
    }),
    exportFormFillupToCSV({
      classGroup: cls,
      students: [evilStudent],
      records: [
        {
          id: 'ff-1',
          semester: '4th',
          classId: 'cls-1',
          studentId: 'stu-1',
          resultStatus: 'regular',
          referredSubjectsCount: 0,
          referredSemestersCount: 0,
          practicalSubjectsCount: 2,
          applyDelayFee: false,
          calculatedAmountTk: 850,
          paymentStatus: 'paid',
          resultSummaryNote: '+1+1',
          updatedAt: '2026-11-09T12:00:00Z',
        },
      ],
      feeConfig: createDefaultFeeConfig('4th', 'cls-1'),
    }),
    exportMidExamMarksToCSV({
      subject: sub,
      classGroup: cls,
      config: {
        id: 'mid-1',
        semester: '4th',
        subjectId: 'sub-1',
        subjectCode: '28541',
        classId: 'cls-1',
        part: 'theory',
        examTitle: 'Mid\r\n=BAD',
        examDate: '2026-11-12',
        fullMarks: 30,
        passMarks: 12,
        updatedAt: '2026-11-12T00:00:00Z',
      },
      students: [evilStudent],
      drafts: {
        'stu-1': { status: 'present', marksInput: '24', remarks: '-evil()' },
      },
    }),
    exportOverallAttendanceListToCSV(
      {
        rows: [
          {
            studentId: 'stu-1',
            rollNumber: '740101',
            registrationNumber: '+999',
            studentName: '=CMD|"/C calc"!A0',
            classId: 'cls-1',
            className: 'CST 4th',
            section: '1st',
            semester: '4th',
            totalSessions: 1,
            present: 1,
            absent: 0,
            late: 0,
            excused: 0,
            effectiveAttended: 1,
            attendancePercentage: 100,
            standing: 'eligible',
            requiredForThreshold: 0,
          },
        ],
        allEvaluatedRows: [],
        totalStudents: 1,
        evaluatedStudentsCount: 1,
        eligibleCount: 1,
        belowThresholdCount: 0,
        noSessionsCount: 0,
        averageOverallPercentage: 100,
        totalMatchingSessions: 1,
        dateScopeLabel: 'All\n=EVIL()',
        threshold: 75,
      },
      { subjectLabel: 'All', partLabel: 'All', classLabel: 'All' }
    ),
    exportStudentPerformanceToCSV({
      scopeLabel: '4th\n=BAD()',
      rows: [
        {
          student: evilStudent,
          classGroup: cls,
          attendancePct: 90,
          attendedEffective: 9,
          totalSessions: 10,
          assignmentsPct: 85,
          assignmentsObtained: 17,
          assignmentsMax: 20,
          assignmentsGraded: 1,
          assignmentsTotal: 1,
          classTestsPct: 80,
          classTestsObtained: 16,
          classTestsMax: 20,
          classTestsRecorded: 1,
          classTestsTotal: 1,
          midExamPct: 80,
          midExamObtained: 24,
          midExamMax: 30,
          midExamFailedCount: 0,
          continuousPct: 85,
          continuousObtained: 21.25,
          continuousMax: 25,
          continuousTypeLabel: 'T.C',
          compositePct: 83.25,
          grade: 'A+',
          evaluatedPillarsCount: 4,
          segment: 'top_performers',
          riskReasons: ['=DANGEROUS()'],
          subjectBreakdowns: [],
        },
      ],
    }),
  ];

  for (const csv of exportsToCheck) {
    // 1. Verify header comments did not leak raw injected '=BAD'/'=EVIL' outside quotes onto a new line
    const rawLines = csv.split(/\r?\n/);
    for (const line of rawLines) {
      if (line.startsWith('#')) {
        assert.equal(/\r|\n/.test(line), false);
      }
    }

    // 2. Parse CSV rows cleanly using RFC-4180 parser and inspect every single cell
    const parsedRows = parseCsvTo2DArray(csv, { skipCommentLines: false });
    assert.ok(parsedRows.length >= 2, 'Expected header + at least one data row');
    for (const row of parsedRows) {
      for (const cell of row) {
        if (/^-+$/.test(cell.trim())) continue;
        assert.equal(
          /^[\s\u00A0]*[=+\-@\t\r]/.test(cell),
          false,
          `Found unescaped formula prefix in parsed CSV cell: ${JSON.stringify(cell)}`
        );
      }
    }
  }
});
