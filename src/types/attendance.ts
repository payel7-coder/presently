export type UserRole = 'admin' | 'teacher';

export type SubjectPart = 'theory' | 'practical';

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export type UserApprovalStatus = 'approved' | 'pending' | 'rejected';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatar: string;
  department: string;
  employeeId: string;
  title?: string;
  dailyClassTarget?: number;
  phone?: string;
  qualification?: string;
  specialization?: string;
  officeRoom?: string;
  officeHours?: string;
  joiningDate?: string;
  bloodGroup?: string;
  bio?: string;
  profileUpdatedAt?: string;
  approvalStatus?: UserApprovalStatus;
  registeredAt?: string;
  approvedAt?: string;
  approvedBy?: string;
  roleUpdatedAt?: string;
  roleUpdatedBy?: string;
  firebaseAuthUid?: string;
}

export interface ClassGroup {
  id: string;
  name: string;
  section: string; // e.g. "Shift-1 (Day)" or "Shift-2 (Morning)"
  department: string;
  semester: string; // e.g. "1st", "2nd", "3rd", ... "8th"
  academicYear: string;
  roomNumber: string;
  technology: string; // e.g. "Computer Science & Technology (85)"
}

export interface Subject {
  id: string;
  code: string; // e.g. "28542"
  name: string; // e.g. "Data Structure & Algorithm"
  description: string;
  color: string;
  classId: string;
  credits: number;
  semester: string; // "1st" through "8th"
  curriculum: string; // "BTEB Probidhan 2022"
  technology: string;
  theoryContinuousMax?: number; // Official BTEB T.C max marks (0 if practical-only)
  practicalContinuousMax?: number; // Official BTEB P.C max marks (0 if theory-only)
  theoryFinalMax?: number; // Official BTEB T.F max marks
  practicalFinalMax?: number; // Official BTEB P.F max marks
}

export interface SubjectAssignment {
  id: string;
  subjectId: string;
  teacherId: string;
  classId: string;
  part: SubjectPart; // 'theory' | 'practical' — different teachers handle theory and practical
  academicYear: string;
  assignedAt: string;
}

export interface StudentSemesterHistoryEntry {
  semester: string;
  classId: string;
  academicYear?: string;
  session?: string;
  promotedAt: string;
  promotedBy?: string;
}

export interface Student {
  id: string;
  rollNumber: string; // BTEB Board Roll / Class Roll (e.g. "621045", "CST-401")
  registrationNumber?: string; // BTEB Registration (e.g. "1502189401")
  name: string;
  email: string;
  gender: 'Male' | 'Female' | 'Other';
  classId: string;
  semester?: string;
  avatar?: string;
  phone?: string;
  parentContact?: string;
  parentEmail?: string;
  guardianName?: string;
  fatherName?: string;
  motherName?: string;
  bloodGroup?: string;
  dateOfBirth?: string;
  session?: string;
  shift?: string;
  admissionYear?: string;
  semesterHistory?: StudentSemesterHistoryEntry[];
  presentAddress?: string;
  permanentAddress?: string;
  academicStanding?: string;
  remarks?: string;
  status: 'active' | 'inactive';
}

export interface AttendanceRecord {
  id: string;
  sessionId: string;
  studentId: string;
  subjectId?: string;
  classId?: string;
  part?: SubjectPart;
  scopeKey?: string;
  status: AttendanceStatus;
  remarks?: string;
  markedAt: string;
  updatedAt?: string;
}

export interface AttendanceSession {
  id: string;
  subjectId: string;
  classId: string;
  teacherId: string;
  part?: SubjectPart; // 'theory' | 'practical'
  scopeKey?: string;
  academicYear?: string;
  date: string; // YYYY-MM-DD
  timeSlot?: string; // Optional period label
  topic?: string;
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  excusedCount: number;
  createdAt: string;
  updatedAt?: string;
  updatedBy?: string;
  isSubmitted: boolean;
}

export interface StudentAttendanceStats {
  studentId: string;
  studentName: string;
  rollNumber: string;
  registrationNumber?: string;
  totalSessions: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  attendancePercentage: number;
  currentStreak: number;
  isAtRisk: boolean;
  requiredForThreshold: number;
}

export interface CSVParseResult {
  students: Omit<Student, 'id'>[];
  errors: { line: number; message: string }[];
  totalParsed: number;
  validCount: number;
}

export type AssignmentSubmissionStatus = 'pending' | 'submitted' | 'late' | 'graded' | 'missing';

export type CourseworkTaskType = 'assignment' | 'project';

export type ProjectMode = 'individual' | 'group';

export type ProjectMarkingMode = 'individual' | 'group';

export interface ProjectGroup {
  id: string;
  name: string;
  projectTitle?: string;
  memberStudentIds: string[];
}

export interface CourseworkAssignment {
  id: string;
  title: string;
  description?: string;
  subjectId: string;
  classId: string;
  part: SubjectPart;
  scopeKey?: string;
  teacherId: string;
  assignedDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  maxMarks: number;
  taskType?: CourseworkTaskType;
  projectMode?: ProjectMode;
  markingMode?: ProjectMarkingMode;
  projectGroups?: ProjectGroup[];
  createdAt: string;
}

export interface StudentAssignmentEvaluation {
  id: string;
  courseworkId: string;
  studentId: string;
  subjectId: string;
  classId: string;
  part: SubjectPart;
  scopeKey?: string;
  status: AssignmentSubmissionStatus;
  marksObtained?: number | null;
  groupId?: string | null;
  submittedAt?: string;
  feedback?: string;
  evaluatedBy?: string;
  evaluatedAt?: string;
}

export type FormFillupResultStatus = 'regular' | 'regular_with_referred' | 'referred_only';

export type FormFillupPaymentStatus = 'pending' | 'verified' | 'paid' | 'submitted';

export interface FormFillupResponsibility {
  id: string;
  semester: string; // e.g. "1st" .. "8th"
  classId: string;
  teacherId: string;
  academicYear: string;
  assignedAt: string;
  assignedBy?: string;
}

export interface FormFillupFeeConfig {
  id: string;
  semester: string;
  classId: string;
  examFee: number; // 1. flat per regular/promoted student
  referredExamFeePerSubject: number; // 2. per referred subject
  marksheetFeeRegular: number; // 3. flat regular marksheet fee
  marksheetFeeReferredPerSemester: number; // 4. per referred semester
  centerFeeRegular: number; // 5. flat regular center fee
  centerFeeReferredPerSemester: number; // 6. per referred semester
  practicalFeePerSubject: number; // 7. per practical subject
  questionFee: number; // 8. flat per student
  delayFee: number; // 9. late / delay fee when applicable
  ictFee?: number; // 10. flat ICT fee per candidate across all semesters (default 50, Institute share)
  // Optional 8th semester BTEB notice fees (Dec 2026 notice)
  academicTranscriptFee?: number; // Flat per regular 8th sem student (Board share, default 200)
  certificateFee?: number; // Flat per regular 8th sem student (Board share, default 120)
  industrialAttachmentReportBookFee?: number; // IA Report Book portion (default 150)
  industrialAttachmentBoardFee?: number; // IA Board share (default 70)
  industrialAttachmentInstituteFee?: number; // IA Institute share (default 380)
  industrialAttachmentCenterInstituteFee?: number; // 8th sem IA center fee - Institute share (default 200)
  industrialAttachmentCenterPracticalFee?: number; // 8th sem IA center fee - Practical Center share (default 300)
  updatedAt: string;
  updatedBy?: string;
}

export interface FormFillupStudentRecord {
  id: string;
  semester: string;
  classId: string;
  studentId: string;
  resultStatus: FormFillupResultStatus;
  referredSubjectsCount: number;
  referredSemestersCount: number;
  practicalSubjectsCount: number;
  applyDelayFee: boolean;
  includeIndustrialAttachment?: boolean; // Optional toggle for irregular/referred-only 8th sem students
  resultSummaryNote?: string;
  calculatedAmountTk: number;
  paymentStatus: FormFillupPaymentStatus;
  updatedAt: string;
  updatedBy?: string;
}

export type AssessmentType = 'TC' | 'PC';

export type AssessmentComponentKey =
  | 'attendance'
  | 'assignments'
  | 'classTest'
  | 'midExam'
  | 'project';

export type SubjectAssessmentCategory = 'theory_only' | 'practical_only' | 'combined';

export interface AssessmentComponentConfig {
  enabled: boolean;
  weight: number; // Percentage 0..100; enabled components must sum to 100
  maxMarks: number; // Scale teacher enters score out of (e.g. 100 for %, 20, 30, etc.)
}

export interface ContinuousAssessmentComponentsMap {
  attendance: AssessmentComponentConfig;
  assignments: AssessmentComponentConfig;
  classTest?: AssessmentComponentConfig;
  midExam: AssessmentComponentConfig;
  project: AssessmentComponentConfig;
}

export interface ContinuousAssessmentConfig {
  id: string;
  semester: string;
  subjectId: string;
  subjectCode: string;
  assessmentType: AssessmentType;
  scopeKey?: string;
  maxContinuousMarks: number; // Applicable BTEB T.C or P.C max marks
  components: ContinuousAssessmentComponentsMap;
  updatedAt: string;
  updatedBy?: string;
}

export interface StudentContinuousAssessmentMark {
  id: string;
  semester: string;
  subjectId: string;
  subjectCode: string;
  classId: string;
  studentId: string;
  assessmentType: AssessmentType;
  scopeKey?: string;
  attendanceScore: number;
  attendanceMax: number;
  assignmentsScore: number;
  assignmentsMax: number;
  classTestScore?: number;
  classTestMax?: number;
  midExamScore: number;
  midExamMax: number;
  projectScore: number;
  projectMax: number;
  totalPercentage: number;
  finalMarks: number;
  maxContinuousMarks: number;
  configSnapshot?: {
    maxContinuousMarks: number;
    components: ContinuousAssessmentComponentsMap;
  };
  updatedAt: string;
  updatedBy?: string;
}

export type MidExamAttendanceStatus = 'present' | 'absent' | 'excused';

export interface MidExamConfig {
  id: string;
  semester: string;
  subjectId: string;
  subjectCode: string;
  classId: string;
  part: SubjectPart;
  scopeKey?: string;
  examTitle: string;
  examDate: string; // YYYY-MM-DD
  fullMarks: number; // Default 30
  passMarks: number; // Default 40% of fullMarks (12 out of 30)
  updatedAt: string;
  updatedBy?: string;
}

export interface StudentMidExamMark {
  id: string;
  semester: string;
  subjectId: string;
  subjectCode: string;
  classId: string;
  part: SubjectPart;
  scopeKey?: string;
  studentId: string;
  status: MidExamAttendanceStatus;
  marksObtained: number | null;
  fullMarks: number;
  remarks?: string;
  updatedAt: string;
  updatedBy?: string;
}

export type ClassTestAttendanceStatus = 'present' | 'absent' | 'excused';

export interface ClassTest {
  id: string;
  semester: string;
  subjectId: string;
  subjectCode: string;
  classId: string;
  part: SubjectPart;
  scopeKey?: string;
  title: string; // e.g. "Class Test 1"
  testDate: string; // YYYY-MM-DD
  fullMarks: number; // e.g. 20
  passMarks: number; // Default 40% of fullMarks
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface StudentClassTestMark {
  id: string;
  classTestId: string;
  semester: string;
  subjectId: string;
  subjectCode: string;
  classId: string;
  part: SubjectPart;
  scopeKey?: string;
  studentId: string;
  status: ClassTestAttendanceStatus;
  marksObtained: number | null;
  fullMarks: number;
  remarks?: string;
  updatedAt: string;
  updatedBy?: string;
}

export type SemesterResultStatus = 'passed' | 'referred';

export type BtebPublicationSection = 'passed' | 'promoted_referred' | 'not_promoted';

export interface StudentSemesterResult {
  id: string;
  studentId: string;
  classId: string;
  semester: string;
  status: SemesterResultStatus;
  gpa: number | null;
  referredSubjectCodes: string[];
  referredSubjectsCount: number;
  referredSemestersCount?: number;
  referredSemesters?: string[];
  semesterGpas?: Record<string, number | 'ref'>;
  publicationSection?: BtebPublicationSection;
  academicYear?: string;
  examSession?: string;
  remarks?: string;
  enteredBy: string;
  enteredById: string;
  enteredAt: string;
  updatedBy: string;
  updatedById: string;
  updatedAt: string;
}

export type AuditLogCategory =
  | 'attendance'
  | 'coursework'
  | 'class_test'
  | 'mid_exam'
  | 'continuous_assessment'
  | 'form_fillup'
  | 'semester_result'
  | 'student_roster'
  | 'faculty_allocation'
  | 'governance'
  | 'account';

export type AuditLogSeverity = 'info' | 'warning' | 'critical';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: string;
  category: AuditLogCategory;
  severity: AuditLogSeverity;
  actorId: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  summary: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  subjectId?: string;
  subjectCode?: string;
  part?: SubjectPart;
  classId?: string;
  semester?: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface TeacherScope {
  id: string;
  teacherId: string;
  partKeys: string[];
  subjectPartKeys: string[];
  studentClassIds: string[];
  coordinatedClassIds: string[];
  updatedAt: string;
  updatedBy?: string;
}
