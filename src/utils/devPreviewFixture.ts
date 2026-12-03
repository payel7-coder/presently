import {
  AttendanceRecord,
  AttendanceSession,
  ClassTest,
  ContinuousAssessmentConfig,
  CourseworkAssignment,
  MidExamConfig,
  Student,
  StudentAssignmentEvaluation,
  StudentClassTestMark,
  StudentContinuousAssessmentMark,
  StudentMidExamMark,
  SubjectAssignment,
  User,
} from '../types/attendance';

export type DevPreviewRole = 'admin' | 'teacher';

export interface DevPreviewDataset {
  currentUser: User;
  users: User[];
  assignments: SubjectAssignment[];
  students: Student[];
  sessions: AttendanceSession[];
  records: AttendanceRecord[];
  courseworkAssignments: CourseworkAssignment[];
  studentEvaluations: StudentAssignmentEvaluation[];
  continuousAssessmentConfigs: ContinuousAssessmentConfig[];
  continuousAssessmentMarks: StudentContinuousAssessmentMark[];
  midExamConfigs: MidExamConfig[];
  midExamMarks: StudentMidExamMark[];
  classTests: ClassTest[];
  classTestMarks: StudentClassTestMark[];
}

export function getDevPreviewRole(): DevPreviewRole | null {
  if (!import.meta.env.DEV || typeof window === 'undefined') {
    return null;
  }
  const param = new URLSearchParams(window.location.search).get('preview_role');
  if (param === 'admin' || param === 'teacher') {
    return param;
  }
  return null;
}

export function createDevPreviewDataset(role: DevPreviewRole): DevPreviewDataset {
  const today = new Date().toISOString().split('T')[0];
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = yesterdayDate.toISOString().split('T')[0];

  const adminUser: User = {
    id: 'preview-root-admin',
    name: 'Root Admin',
    email: 'payelahmed70@gmail.com',
    role: 'admin',
    avatar: '',
    employeeId: 'ROOT-001',
    approvalStatus: 'approved',
    department: 'Computer Science & Technology',
    title: 'Head of Department',
    dailyClassTarget: 4,
    registeredAt: '2026-01-10T08:00:00.000Z',
  };

  const teacherUser: User = {
    id: 'preview-teacher-1',
    name: 'Tanvir Hasan',
    email: 'tanvir.cst@mist.edu.bd',
    role: 'teacher',
    avatar: '',
    approvalStatus: 'approved',
    department: 'Computer Science & Technology',
    title: 'Instructor (CST)',
    employeeId: 'FAC-104',
    dailyClassTarget: 4,
    registeredAt: '2026-01-12T08:00:00.000Z',
  };

  const users: User[] = [adminUser, teacherUser];

  const assignments: SubjectAssignment[] = [
    {
      id: 'preview-asg-21011-practical',
      subjectId: 'bteb-21011',
      teacherId: teacherUser.id,
      classId: 'class-cst-1',
      part: 'practical',
      academicYear: '2026-2027',
      assignedAt: '2026-01-15',
    },
    {
      id: 'preview-asg-25711-theory',
      subjectId: 'bteb-25711',
      teacherId: teacherUser.id,
      classId: 'class-cst-1',
      part: 'theory',
      academicYear: '2026-2027',
      assignedAt: '2026-01-15',
    },
    {
      id: 'preview-asg-25911-theory',
      subjectId: 'bteb-25911',
      teacherId: teacherUser.id,
      classId: 'class-cst-1',
      part: 'theory',
      academicYear: '2026-2027',
      assignedAt: '2026-01-15',
    },
    {
      id: 'preview-asg-25911-practical',
      subjectId: 'bteb-25911',
      teacherId: teacherUser.id,
      classId: 'class-cst-1',
      part: 'practical',
      academicYear: '2026-2027',
      assignedAt: '2026-01-15',
    },
  ];

  const students: Student[] = [
    {
      id: 'preview-stu-1',
      name: 'Nafis Rahman',
      email: 'nafis.740101@mist.edu.bd',
      gender: 'Male',
      rollNumber: '740101',
      registrationNumber: '1502410011',
      classId: 'class-cst-1',
      semester: '1st',
      session: '2026-2027',
      admissionYear: '2026',
      status: 'active',
    },
    {
      id: 'preview-stu-2',
      name: 'Sadia Afrin',
      email: 'sadia.740102@mist.edu.bd',
      gender: 'Female',
      rollNumber: '740102',
      registrationNumber: '1502410012',
      classId: 'class-cst-1',
      semester: '1st',
      session: '2026-2027',
      admissionYear: '2026',
      status: 'active',
    },
    {
      id: 'preview-stu-3',
      name: 'Mahmudul Islam',
      email: 'mahmudul.740103@mist.edu.bd',
      gender: 'Male',
      rollNumber: '740103',
      registrationNumber: '1502410013',
      classId: 'class-cst-1',
      semester: '1st',
      session: '2026-2027',
      admissionYear: '2026',
      status: 'active',
    },
    {
      id: 'preview-stu-4',
      name: 'Farhana Akter',
      email: 'farhana.740104@mist.edu.bd',
      gender: 'Female',
      rollNumber: '740104',
      registrationNumber: '1502410014',
      classId: 'class-cst-1',
      semester: '1st',
      session: '2026-2027',
      admissionYear: '2026',
      status: 'active',
    },
  ];

  const sessions: AttendanceSession[] = [
    {
      id: 'preview-ses-today',
      subjectId: 'bteb-21011',
      classId: 'class-cst-1',
      teacherId: teacherUser.id,
      part: 'theory',
      date: today,
      timeSlot: '09:00 AM - 09:45 AM',
      topic: 'Orthographic Projection Fundamentals',
      totalStudents: 4,
      presentCount: 2,
      absentCount: 1,
      lateCount: 1,
      excusedCount: 0,
      academicYear: '2026-2027',
      createdAt: `${today}T09:15:00.000Z`,
      isSubmitted: true,
    },
    {
      id: 'preview-ses-yesterday',
      subjectId: 'bteb-21011',
      classId: 'class-cst-1',
      teacherId: teacherUser.id,
      part: 'practical',
      date: yesterday,
      timeSlot: '11:00 AM - 12:30 PM',
      topic: 'Isometric Scale & Drawing Instruments Lab',
      totalStudents: 4,
      presentCount: 3,
      absentCount: 0,
      lateCount: 0,
      excusedCount: 1,
      academicYear: '2026-2027',
      createdAt: `${yesterday}T11:30:00.000Z`,
      isSubmitted: true,
    },
  ];

  const records: AttendanceRecord[] = [
    {
      id: 'preview-ses-today_preview-stu-1',
      sessionId: 'preview-ses-today',
      studentId: 'preview-stu-1',
      status: 'present',
      markedAt: `${today}T09:15:00.000Z`,
    },
    {
      id: 'preview-ses-today_preview-stu-2',
      sessionId: 'preview-ses-today',
      studentId: 'preview-stu-2',
      status: 'present',
      markedAt: `${today}T09:15:00.000Z`,
    },
    {
      id: 'preview-ses-today_preview-stu-3',
      sessionId: 'preview-ses-today',
      studentId: 'preview-stu-3',
      status: 'absent',
      remarks: 'Uninformed absence',
      markedAt: `${today}T09:15:00.000Z`,
    },
    {
      id: 'preview-ses-today_preview-stu-4',
      sessionId: 'preview-ses-today',
      studentId: 'preview-stu-4',
      status: 'late',
      remarks: 'Arrived 10 mins late',
      markedAt: `${today}T09:15:00.000Z`,
    },
    {
      id: 'preview-ses-yesterday_preview-stu-1',
      sessionId: 'preview-ses-yesterday',
      studentId: 'preview-stu-1',
      status: 'present',
      markedAt: `${yesterday}T11:30:00.000Z`,
    },
    {
      id: 'preview-ses-yesterday_preview-stu-2',
      sessionId: 'preview-ses-yesterday',
      studentId: 'preview-stu-2',
      status: 'present',
      markedAt: `${yesterday}T11:30:00.000Z`,
    },
    {
      id: 'preview-ses-yesterday_preview-stu-3',
      sessionId: 'preview-ses-yesterday',
      studentId: 'preview-stu-3',
      status: 'present',
      markedAt: `${yesterday}T11:30:00.000Z`,
    },
    {
      id: 'preview-ses-yesterday_preview-stu-4',
      sessionId: 'preview-ses-yesterday',
      studentId: 'preview-stu-4',
      status: 'excused',
      remarks: 'Medical leave submitted',
      markedAt: `${yesterday}T11:30:00.000Z`,
    },
  ];

  const courseworkAssignments: CourseworkAssignment[] = [
    {
      id: 'preview-cw-25911-t1',
      title: 'Matrices & Determinants Problem Set',
      description: 'Solve Cramer rule and matrix inverse problems.',
      subjectId: 'bteb-25911',
      classId: 'class-cst-1',
      part: 'theory',
      teacherId: teacherUser.id,
      assignedDate: yesterday,
      dueDate: today,
      maxMarks: 20,
      createdAt: `${yesterday}T10:00:00.000Z`,
    },
  ];

  const studentEvaluations: StudentAssignmentEvaluation[] = [
    {
      id: 'eval-preview-cw-25911-t1-preview-stu-1',
      courseworkId: 'preview-cw-25911-t1',
      studentId: 'preview-stu-1',
      subjectId: 'bteb-25911',
      classId: 'class-cst-1',
      part: 'theory',
      status: 'graded',
      marksObtained: 18,
      evaluatedAt: `${today}T08:30:00.000Z`,
      evaluatedBy: teacherUser.email,
    },
    {
      id: 'eval-preview-cw-25911-t1-preview-stu-2',
      courseworkId: 'preview-cw-25911-t1',
      studentId: 'preview-stu-2',
      subjectId: 'bteb-25911',
      classId: 'class-cst-1',
      part: 'theory',
      status: 'graded',
      marksObtained: 16,
      evaluatedAt: `${today}T08:30:00.000Z`,
      evaluatedBy: teacherUser.email,
    },
  ];

  const continuousAssessmentConfigs: ContinuousAssessmentConfig[] = [
    {
      id: 'ca-cfg-1st__bteb-25911__TC',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      assessmentType: 'TC',
      maxContinuousMarks: 60,
      components: {
        attendance: { enabled: true, weight: 10, maxMarks: 100 },
        assignments: { enabled: true, weight: 15, maxMarks: 100 },
        classTest: { enabled: true, weight: 15, maxMarks: 40 },
        midExam: { enabled: true, weight: 30, maxMarks: 30 },
        project: { enabled: true, weight: 30, maxMarks: 100 },
      },
      updatedAt: `${today}T08:00:00.000Z`,
      updatedBy: adminUser.email,
    },
  ];

  const continuousAssessmentMarks: StudentContinuousAssessmentMark[] = [
    {
      id: 'ca-mark-1st__bteb-25911__TC__preview-stu-1',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      studentId: 'preview-stu-1',
      assessmentType: 'TC',
      attendanceScore: 95,
      attendanceMax: 100,
      assignmentsScore: 90,
      assignmentsMax: 100,
      classTestScore: 34,
      classTestMax: 40,
      midExamScore: 26,
      midExamMax: 30,
      projectScore: 85,
      projectMax: 100,
      totalPercentage: 87.25,
      finalMarks: 52.35,
      maxContinuousMarks: 60,
      configSnapshot: {
        maxContinuousMarks: 60,
        components: continuousAssessmentConfigs[0].components,
      },
      updatedAt: `${today}T08:45:00.000Z`,
      updatedBy: teacherUser.email,
    },
  ];

  const midExamConfigs: MidExamConfig[] = [
    {
      id: 'mid-cfg-1st__bteb-25911__theory',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      part: 'theory',
      examTitle: 'Theory Mid Examination',
      examDate: yesterday,
      fullMarks: 30,
      passMarks: 12,
      updatedAt: `${today}T08:15:00.000Z`,
      updatedBy: teacherUser.email,
    },
  ];

  const midExamMarks: StudentMidExamMark[] = [
    {
      id: 'mid-mark-1st__bteb-25911__theory__preview-stu-1',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      part: 'theory',
      studentId: 'preview-stu-1',
      status: 'present',
      marksObtained: 26,
      fullMarks: 30,
      updatedAt: `${today}T08:20:00.000Z`,
      updatedBy: teacherUser.email,
    },
    {
      id: 'mid-mark-1st__bteb-25911__theory__preview-stu-2',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      part: 'theory',
      studentId: 'preview-stu-2',
      status: 'present',
      marksObtained: 22,
      fullMarks: 30,
      updatedAt: `${today}T08:20:00.000Z`,
      updatedBy: teacherUser.email,
    },
    {
      id: 'mid-mark-1st__bteb-25911__theory__preview-stu-3',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      part: 'theory',
      studentId: 'preview-stu-3',
      status: 'absent',
      marksObtained: 0,
      fullMarks: 30,
      remarks: 'Absent on exam day',
      updatedAt: `${today}T08:20:00.000Z`,
      updatedBy: teacherUser.email,
    },
  ];

  const classTests: ClassTest[] = [
    {
      id: 'ct-1st__bteb-25911__theory__ct1',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      part: 'theory',
      title: 'Class Test 1',
      testDate: yesterday,
      fullMarks: 20,
      passMarks: 8,
      createdAt: `${yesterday}T09:00:00.000Z`,
      updatedAt: `${yesterday}T09:00:00.000Z`,
      updatedBy: teacherUser.email,
    },
    {
      id: 'ct-1st__bteb-25911__theory__ct2',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      part: 'theory',
      title: 'Class Test 2',
      testDate: today,
      fullMarks: 20,
      passMarks: 8,
      createdAt: `${today}T09:00:00.000Z`,
      updatedAt: `${today}T09:00:00.000Z`,
      updatedBy: teacherUser.email,
    },
  ];

  const classTestMarks: StudentClassTestMark[] = [
    {
      id: 'ct-mark-ct-1st__bteb-25911__theory__ct1__preview-stu-1',
      classTestId: 'ct-1st__bteb-25911__theory__ct1',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      part: 'theory',
      studentId: 'preview-stu-1',
      status: 'present',
      marksObtained: 18,
      fullMarks: 20,
      updatedAt: `${yesterday}T10:00:00.000Z`,
      updatedBy: teacherUser.email,
    },
    {
      id: 'ct-mark-ct-1st__bteb-25911__theory__ct1__preview-stu-2',
      classTestId: 'ct-1st__bteb-25911__theory__ct1',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      part: 'theory',
      studentId: 'preview-stu-2',
      status: 'present',
      marksObtained: 15,
      fullMarks: 20,
      updatedAt: `${yesterday}T10:00:00.000Z`,
      updatedBy: teacherUser.email,
    },
    {
      id: 'ct-mark-ct-1st__bteb-25911__theory__ct1__preview-stu-3',
      classTestId: 'ct-1st__bteb-25911__theory__ct1',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      part: 'theory',
      studentId: 'preview-stu-3',
      status: 'absent',
      marksObtained: 0,
      fullMarks: 20,
      remarks: 'Absent on CT-1',
      updatedAt: `${yesterday}T10:00:00.000Z`,
      updatedBy: teacherUser.email,
    },
    {
      id: 'ct-mark-ct-1st__bteb-25911__theory__ct2__preview-stu-1',
      classTestId: 'ct-1st__bteb-25911__theory__ct2',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      part: 'theory',
      studentId: 'preview-stu-1',
      status: 'present',
      marksObtained: 16,
      fullMarks: 20,
      updatedAt: `${today}T10:00:00.000Z`,
      updatedBy: teacherUser.email,
    },
    {
      id: 'ct-mark-ct-1st__bteb-25911__theory__ct2__preview-stu-2',
      classTestId: 'ct-1st__bteb-25911__theory__ct2',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      part: 'theory',
      studentId: 'preview-stu-2',
      status: 'present',
      marksObtained: 14,
      fullMarks: 20,
      updatedAt: `${today}T10:00:00.000Z`,
      updatedBy: teacherUser.email,
    },
    {
      id: 'ct-mark-ct-1st__bteb-25911__theory__ct2__preview-stu-3',
      classTestId: 'ct-1st__bteb-25911__theory__ct2',
      semester: '1st',
      subjectId: 'bteb-25911',
      subjectCode: '25911',
      classId: 'class-cst-1',
      part: 'theory',
      studentId: 'preview-stu-3',
      status: 'present',
      marksObtained: 12,
      fullMarks: 20,
      updatedAt: `${today}T10:00:00.000Z`,
      updatedBy: teacherUser.email,
    },
  ];

  return {
    currentUser: role === 'admin' ? adminUser : teacherUser,
    users,
    assignments,
    students,
    sessions,
    records,
    courseworkAssignments,
    studentEvaluations,
    continuousAssessmentConfigs,
    continuousAssessmentMarks,
    midExamConfigs,
    midExamMarks,
    classTests,
    classTestMarks,
  };
}
