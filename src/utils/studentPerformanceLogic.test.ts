import test from 'node:test';
import assert from 'node:assert/strict';
import { createDevPreviewDataset } from './devPreviewFixture';
import { BTEB_CLASSES, BTEB_CURRICULUM_2022_SUBJECTS } from '../data/btebCurriculum';
import {
  buildStudentPerformanceDashboard,
  exportStudentPerformanceToCSV,
  makeSubjectPartKey,
} from './studentPerformanceLogic';

test('buildStudentPerformanceDashboard aggregates attendance, assignments, CTs, mid exam, and TC/PC for teacher scope', () => {
  const fixture = createDevPreviewDataset('teacher');

  const summary = buildStudentPerformanceDashboard({
    currentUser: fixture.currentUser,
    subjects: BTEB_CURRICULUM_2022_SUBJECTS,
    classes: BTEB_CLASSES,
    assignments: fixture.assignments,
    students: fixture.students,
    sessions: fixture.sessions,
    records: fixture.records,
    courseworkAssignments: fixture.courseworkAssignments,
    studentEvaluations: fixture.studentEvaluations,
    classTests: fixture.classTests,
    classTestMarks: fixture.classTestMarks,
    midExamConfigs: fixture.midExamConfigs,
    midExamMarks: fixture.midExamMarks,
    continuousAssessmentMarks: fixture.continuousAssessmentMarks,
  });

  // Teacher has 4 assigned subject parts (21011 P, 25711 T, 25911 T, 25911 P)
  assert.equal(summary.scopedSubjectParts.length, 4);
  assert.equal(summary.allStudentRows.length, 4);

  const nafis = summary.allStudentRows.find(r => r.student.rollNumber === '740101');
  assert.ok(nafis);
  assert.equal(nafis.attendancePct, 100);
  assert.equal(nafis.assignmentsPct, 90);
  assert.equal(nafis.classTestsObtained, 34);
  assert.equal(nafis.classTestsMax, 40);
  assert.equal(nafis.classTestsPct, 85);
  assert.equal(nafis.midExamObtained, 26);
  assert.equal(nafis.midExamMax, 30);
  assert.equal(nafis.continuousObtained, 52.35);
  assert.equal(nafis.continuousMax, 60);
  assert.equal(nafis.grade, 'A+');
  assert.equal(nafis.segment, 'top_performers');

  const mahmudul = summary.allStudentRows.find(r => r.student.rollNumber === '740103');
  assert.ok(mahmudul);
  assert.equal(mahmudul.attendancePct, 100);
  assert.equal(mahmudul.classTestsObtained, 12);
  assert.equal(mahmudul.classTestsPct, 30);
  assert.equal(mahmudul.midExamObtained, 0);
  assert.equal(mahmudul.midExamFailedCount, 1);
  assert.equal(mahmudul.segment, 'at_risk');
  assert.ok(mahmudul.riskReasons.some(r => r.includes('Mid Exam Failed')));
  assert.ok(mahmudul.riskReasons.some(r => r.includes('Class Tests')));

  // Single-pillar student (Farhana with only 100% attendance) stays 'on_track' and multi-pillar Nafis ranks #1
  const farhanaOverview = summary.allStudentRows.find(r => r.student.rollNumber === '740104');
  assert.ok(farhanaOverview);
  assert.equal(farhanaOverview.evaluatedPillarsCount, 1);
  assert.equal(farhanaOverview.segment, 'on_track');
  assert.equal(summary.topPerformers[0]?.student.rollNumber, '740101');

  // KPIs and 10-band grade distribution integrity
  assert.equal(summary.kpis.totalStudents, 4);
  assert.equal(summary.kpis.evaluatedStudentsCount, 4);
  assert.equal(summary.kpis.atRiskCount, 1);
  assert.equal(summary.gradeDistribution.length, 10);
  const totalDistributed = summary.gradeDistribution.reduce((s, g) => s + g.count, 0);
  assert.equal(totalDistributed, summary.kpis.evaluatedStudentsCount);

  // Adding a 25911 theory session where Mahmudul is absent surfaces <75% attendance warning
  const lowAttSummary = buildStudentPerformanceDashboard({
    currentUser: fixture.currentUser,
    subjects: BTEB_CURRICULUM_2022_SUBJECTS,
    classes: BTEB_CLASSES,
    assignments: fixture.assignments,
    students: fixture.students,
    sessions: [
      ...fixture.sessions,
      {
        id: 'test-ses-25911-t1',
        subjectId: 'bteb-25911',
        classId: 'class-cst-1',
        teacherId: fixture.currentUser.id,
        part: 'theory',
        date: '2026-11-28',
        totalStudents: 4,
        presentCount: 2,
        absentCount: 2,
        lateCount: 0,
        excusedCount: 0,
        createdAt: '2026-11-28T09:00:00.000Z',
        isSubmitted: true,
      },
    ],
    records: [
      ...fixture.records,
      {
        id: 'test-rec-stu3-abs',
        sessionId: 'test-ses-25911-t1',
        studentId: 'preview-stu-3',
        status: 'absent',
        markedAt: '2026-11-28T09:00:00.000Z',
      },
    ],
    courseworkAssignments: fixture.courseworkAssignments,
    studentEvaluations: fixture.studentEvaluations,
    classTests: fixture.classTests,
    classTestMarks: fixture.classTestMarks,
    midExamConfigs: fixture.midExamConfigs,
    midExamMarks: fixture.midExamMarks,
    continuousAssessmentMarks: fixture.continuousAssessmentMarks,
  });
  const lowAttMahmudul = lowAttSummary.allStudentRows.find(r => r.student.rollNumber === '740103');
  assert.ok(lowAttMahmudul);
  assert.equal(lowAttMahmudul.attendancePct, 50);
  assert.ok(lowAttMahmudul.riskReasons.some(r => r.includes('Attendance 50% (<75%)')));
});

test('buildStudentPerformanceDashboard filters accurately by subject part, segment, search, and sort order', () => {
  const fixture = createDevPreviewDataset('teacher');
  const mathTheoryKey = makeSubjectPartKey('bteb-25911', 'theory');

  const mathSummary = buildStudentPerformanceDashboard({
    currentUser: fixture.currentUser,
    subjects: BTEB_CURRICULUM_2022_SUBJECTS,
    classes: BTEB_CLASSES,
    assignments: fixture.assignments,
    students: fixture.students,
    sessions: fixture.sessions,
    records: fixture.records,
    courseworkAssignments: fixture.courseworkAssignments,
    studentEvaluations: fixture.studentEvaluations,
    classTests: fixture.classTests,
    classTestMarks: fixture.classTestMarks,
    midExamConfigs: fixture.midExamConfigs,
    midExamMarks: fixture.midExamMarks,
    continuousAssessmentMarks: fixture.continuousAssessmentMarks,
    selectedSubjectPartKey: mathTheoryKey,
    sortBy: 'composite',
    sortDir: 'desc',
  });

  // In 25911 Theory, no attendance sessions exist in the fixture yet; Farhana has no CT/Mid/Assign
  const farhana = mathSummary.allStudentRows.find(r => r.student.rollNumber === '740104');
  assert.ok(farhana);
  assert.equal(farhana.compositePct, null);
  assert.equal(farhana.segment, 'pending');

  // Top sorted row should be Nafis
  assert.equal(mathSummary.filteredStudentRows[0]?.student.rollNumber, '740101');

  // Segment filter 'at_risk' returns only Mahmudul
  const atRiskOnly = buildStudentPerformanceDashboard({
    currentUser: fixture.currentUser,
    subjects: BTEB_CURRICULUM_2022_SUBJECTS,
    classes: BTEB_CLASSES,
    assignments: fixture.assignments,
    students: fixture.students,
    sessions: fixture.sessions,
    records: fixture.records,
    courseworkAssignments: fixture.courseworkAssignments,
    studentEvaluations: fixture.studentEvaluations,
    classTests: fixture.classTests,
    classTestMarks: fixture.classTestMarks,
    midExamConfigs: fixture.midExamConfigs,
    midExamMarks: fixture.midExamMarks,
    continuousAssessmentMarks: fixture.continuousAssessmentMarks,
    selectedSubjectPartKey: mathTheoryKey,
    segment: 'at_risk',
  });
  assert.equal(atRiskOnly.filteredStudentRows.length, 1);
  assert.equal(atRiskOnly.filteredStudentRows[0].student.rollNumber, '740103');

  // Search filter by roll
  const searched = buildStudentPerformanceDashboard({
    currentUser: fixture.currentUser,
    subjects: BTEB_CURRICULUM_2022_SUBJECTS,
    classes: BTEB_CLASSES,
    assignments: fixture.assignments,
    students: fixture.students,
    sessions: fixture.sessions,
    records: fixture.records,
    courseworkAssignments: fixture.courseworkAssignments,
    studentEvaluations: fixture.studentEvaluations,
    classTests: fixture.classTests,
    classTestMarks: fixture.classTestMarks,
    midExamConfigs: fixture.midExamConfigs,
    midExamMarks: fixture.midExamMarks,
    continuousAssessmentMarks: fixture.continuousAssessmentMarks,
    searchQuery: 'Sadia',
  });
  assert.equal(searched.filteredStudentRows.length, 1);
  assert.equal(searched.filteredStudentRows[0].student.name, 'Sadia Afrin');
});

test('exportStudentPerformanceToCSV formats complete student performance columns cleanly', () => {
  const fixture = createDevPreviewDataset('teacher');
  const summary = buildStudentPerformanceDashboard({
    currentUser: fixture.currentUser,
    subjects: BTEB_CURRICULUM_2022_SUBJECTS,
    classes: BTEB_CLASSES,
    assignments: fixture.assignments,
    students: fixture.students,
    sessions: fixture.sessions,
    records: fixture.records,
    courseworkAssignments: fixture.courseworkAssignments,
    studentEvaluations: fixture.studentEvaluations,
    classTests: fixture.classTests,
    classTestMarks: fixture.classTestMarks,
    midExamConfigs: fixture.midExamConfigs,
    midExamMarks: fixture.midExamMarks,
    continuousAssessmentMarks: fixture.continuousAssessmentMarks,
  });

  const csv = exportStudentPerformanceToCSV({
    rows: summary.filteredStudentRows,
    scopeLabel: 'All Assigned Subjects',
  });

  assert.ok(csv.includes('Roll No,Registration No,Student Name,Batch,Attendance %,Assignments,Class Tests Sum,Mid Exam,Continuous (T.C/P.C),Composite %,Grade,Standing,Risk Flags'));
  assert.ok(csv.includes('"740101"'));
  assert.ok(csv.includes('"34/40 (85%)"'));
  assert.ok(csv.includes('"26/30 (86.67%)"'));
});
