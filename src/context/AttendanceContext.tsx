import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import {
  AssessmentComponentConfig,
  AssessmentComponentKey,
  AssessmentType,
  AssignmentSubmissionStatus,
  AttendanceRecord,
  AttendanceSession,
  AttendanceStatus,
  AuditLogCategory,
  AuditLogEntry,
  AuditLogSeverity,
  ClassGroup,
  ClassTest,
  ClassTestAttendanceStatus,
  ContinuousAssessmentComponentsMap,
  ContinuousAssessmentConfig,
  CourseworkAssignment,
  CourseworkTaskType,
  FormFillupFeeConfig,
  FormFillupPaymentStatus,
  FormFillupResponsibility,
  FormFillupResultStatus,
  FormFillupStudentRecord,
  MidExamAttendanceStatus,
  MidExamConfig,
  ProjectGroup,
  ProjectMarkingMode,
  ProjectMode,
  Student,
  StudentAssignmentEvaluation,
  StudentClassTestMark,
  StudentContinuousAssessmentMark,
  StudentMidExamMark,
  StudentSemesterResult,
  Subject,
  SubjectAssignment,
  SubjectPart,
  TeacherScope,
  User,
  UserRole,
} from '../types/attendance';
import {
  BTEB_CLASSES,
  BTEB_CURRICULUM_2022_SUBJECTS,
} from '../data/btebCurriculum';
import {
  validateSubjectPartAssignment,
  resolveUserApprovalStatus,
  evaluateLoginAccess,
  getPendingUsers,
  getApprovedTeachers,
  isPrimaryAdminEmail,
  isRootUser as checkIsRootUser,
  resolveRegistrationRole,
  validateUserRoleChange,
  RollCallDraftEntry,
  canEditAttendanceSession,
  findConflictingSessionOnDate,
  buildSessionEditRoster,
  buildUpdatedSessionPayload,
  buildSingleRecordUpdatePlan,
} from '../utils/attendanceLogic';
import {
  sanitizeProjectGroups,
  validateCourseworkInput,
  validateEvaluationScore,
} from '../utils/courseworkLogic';
import {
  calculateStudentFormFillupFee,
  canEditFormFillupFeeConfig,
  createDefaultFeeConfig,
  normalizeResultInput,
  validateFeeConfig,
} from '../utils/formFillupLogic';
import {
  buildUserProfileUpdatePayload,
  UserProfileEditableInput,
} from '../utils/userProfileLogic';
import {
  mapFirebaseAuthError,
  validateEmailAddress,
  validatePasswordComplexity,
} from '../utils/passwordResetLogic';
import {
  buildPromotedStudentsPlan,
  normalizeStudentSessionFields,
  PromotionPlanResult,
} from '../utils/studentSessionLogic';
import {
  createDevPreviewDataset,
  getDevPreviewRole,
} from '../utils/devPreviewFixture';
import {
  buildContinuousConfigId,
  buildContinuousMarkId,
  calculateContinuousAssessmentScore,
  canUserAccessSubjectAssessment,
  getComponentConfig,
  getDefaultContinuousAssessmentConfig,
  validateComponentScoreInput,
  validateContinuousAssessmentConfig,
  COMPONENT_METADATA,
} from '../utils/continuousAssessmentLogic';
import {
  buildMidExamConfigId,
  buildMidExamMarkId,
  canUserAccessMidExamPart,
  getDefaultMidExamConfig,
  validateMidExamConfigInput,
  validateMidExamStudentScore,
} from '../utils/midExamLogic';
import {
  buildClassTestId,
  buildClassTestMarkId,
  canUserAccessClassTestPart,
  summarizeStudentClassTestMarks,
  validateClassTestInput,
  validateClassTestStudentScore,
} from '../utils/classTestLogic';
import {
  buildAuditLogEntry,
} from '../utils/auditLogLogic';
import {
  buildFirestoreErrorInfo,
  OperationType,
} from '../utils/firestoreErrors';
import {
  assessmentTypeToPart,
  buildContinuousConfigScopeKey,
  buildContinuousMarkScopeKey,
  buildPartScopeKey,
  buildTeacherScopeDocument,
  chunkScopeValues,
  haveTeacherScopeArraysChanged,
  normalizeSubjectPart,
} from '../utils/scopeLogic';
import {
  canUserManageSemesterResults,
  chunkSemesterResultWrites,
  compareSemesterLabels,
  SemesterResultDraftInput,
  validateSemesterResultDraft,
} from '../utils/semesterResultLogic';
import { db, auth } from '../firebase/config';
import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  writeBatch,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
} from 'firebase/firestore';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  onAuthStateChanged,
  signOut,
} from 'firebase/auth';

interface NewTeacherInput {
  name: string;
  email: string;
  department?: string;
  employeeId?: string;
  title?: string;
  dailyClassTarget?: number;
}

export interface RegisterResult {
  user: User;
  requiresApproval: boolean;
}

interface AttendanceContextType {
  currentUser: User | null;
  setCurrentUser: (user: User | null) => void;
  accessToken: string | null;
  users: User[];
  teachers: User[];
  pendingUsers: User[];
  classes: ClassGroup[];
  subjects: Subject[];
  assignments: SubjectAssignment[];
  students: Student[];
  sessions: AttendanceSession[];
  records: AttendanceRecord[];
  courseworkAssignments: CourseworkAssignment[];
  studentEvaluations: StudentAssignmentEvaluation[];
  formFillupResponsibilities: FormFillupResponsibility[];
  formFillupFeeConfigs: FormFillupFeeConfig[];
  formFillupRecords: FormFillupStudentRecord[];
  semesterResults: StudentSemesterResult[];
  continuousAssessmentConfigs: ContinuousAssessmentConfig[];
  continuousAssessmentMarks: StudentContinuousAssessmentMark[];
  midExamConfigs: MidExamConfig[];
  midExamMarks: StudentMidExamMark[];
  classTests: ClassTest[];
  classTestMarks: StudentClassTestMark[];
  auditLogs: AuditLogEntry[];

  // Permissions & Auth
  isAuthenticated: boolean;
  isAdmin: boolean;
  isRootUser: boolean;
  canImportStudents: boolean;
  loginWithEmail: (email: string, pass: string) => Promise<User>;
  registerWithEmail: (email: string, pass: string, name: string) => Promise<RegisterResult>;
  requestPasswordReset: (email: string) => Promise<string>;
  verifyActiveSession: () => Promise<boolean>;
  logout: () => Promise<void>;
  isFirebaseLive: boolean;

  // Teacher helpers
  getTeacherSubjects: (teacherId: string) => { subject: Subject; classGroup: ClassGroup; assignment: SubjectAssignment }[];
  getClassStudents: (classId: string) => Student[];
  getSubjectsBySemester: (semester: string) => Subject[];
  setDailyClassTarget: (target: number) => Promise<void>;
  updateCurrentUserProfile: (input: UserProfileEditableInput) => Promise<User>;

  // Admin & Root User actions (Restricted)
  addTeacher: (teacher: NewTeacherInput) => Promise<User>;
  deleteTeacher: (teacherId: string) => Promise<void>;
  setUserRole: (userId: string, nextRole: UserRole) => Promise<void>;
  approveUserRegistration: (userId: string) => Promise<void>;
  rejectUserRegistration: (userId: string, removeRecord?: boolean) => Promise<void>;
  assignSubjectToTeacher: (subjectId: string, teacherId: string, classId: string, part: SubjectPart) => Promise<void>;
  unassignSubject: (assignmentId: string) => Promise<void>;
  createSubject: (subject: Omit<Subject, 'id'>) => Promise<Subject>;
  bulkImportStudents: (classId: string, newStudents: Omit<Student, 'id'>[]) => Promise<number>;
  addStudent: (student: Omit<Student, 'id'>) => Promise<Student>;
  updateStudent: (student: Student) => Promise<void>;
  promoteStudents: (
    sourceClassId: string,
    studentIds: string[],
    targetClassId: string | null
  ) => Promise<PromotionPlanResult>;
  deleteStudent: (studentId: string) => Promise<void>;

  // Attendance actions
  saveAttendanceSession: (
    sessionDetails: {
      id?: string;
      subjectId: string;
      classId: string;
      teacherId: string;
      part?: SubjectPart;
      date: string;
      timeSlot?: string;
      topic?: string;
    },
    studentStatuses: Record<string, RollCallDraftEntry>
  ) => Promise<AttendanceSession>;
  updateStudentSessionRecord: (
    sessionId: string,
    studentId: string,
    status: AttendanceStatus,
    remarks?: string
  ) => Promise<AttendanceSession>;

  getSessionByDate: (subjectId: string, date: string, part?: SubjectPart) => AttendanceSession | undefined;
  getSessionRecords: (sessionId: string) => AttendanceRecord[];

  // Coursework & Student Evaluation actions
  createCourseworkAssignment: (input: {
    title: string;
    description?: string;
    subjectId: string;
    classId: string;
    part: SubjectPart;
    assignedDate: string;
    dueDate: string;
    maxMarks: number;
    taskType?: CourseworkTaskType;
    projectMode?: ProjectMode;
    markingMode?: ProjectMarkingMode;
    projectGroups?: ProjectGroup[];
  }) => Promise<CourseworkAssignment>;
  updateCourseworkAssignment: (
    courseworkId: string,
    updates: {
      title?: string;
      description?: string;
      assignedDate?: string;
      dueDate?: string;
      maxMarks?: number;
      taskType?: CourseworkTaskType;
      projectMode?: ProjectMode;
      markingMode?: ProjectMarkingMode;
      projectGroups?: ProjectGroup[];
    }
  ) => Promise<CourseworkAssignment>;
  deleteCourseworkAssignment: (courseworkId: string) => Promise<void>;
  saveStudentEvaluations: (
    courseworkId: string,
    entries: Array<{
      studentId: string;
      status: AssignmentSubmissionStatus;
      marksObtained?: number | null;
      feedback?: string;
      groupId?: string | null;
    }>
  ) => Promise<void>;

  // Form Fill-up Coordinator & Fee Calculation actions
  assignFormFillupCoordinator: (semester: string, classId: string, teacherId: string) => Promise<void>;
  unassignFormFillupCoordinator: (responsibilityId: string) => Promise<void>;
  saveFormFillupFeeConfig: (
    config: Omit<FormFillupFeeConfig, 'id' | 'updatedAt' | 'updatedBy'>
  ) => Promise<FormFillupFeeConfig>;
  saveFormFillupRecords: (
    semester: string,
    classId: string,
    entries: Array<{
      studentId: string;
      resultStatus: FormFillupResultStatus;
      referredSubjectsCount: number;
      referredSemestersCount: number;
      practicalSubjectsCount: number;
      applyDelayFee: boolean;
      includeIndustrialAttachment?: boolean;
      resultSummaryNote?: string;
      paymentStatus: FormFillupPaymentStatus;
    }>,
    feeConfigOverride?: FormFillupFeeConfig
  ) => Promise<void>;

  // Official Semester Result Entry actions (Admin write; backend-authenticated)
  saveSemesterResult: (input: SemesterResultDraftInput) => Promise<StudentSemesterResult>;
  saveSemesterResultsBatch: (inputs: SemesterResultDraftInput[]) => Promise<StudentSemesterResult[]>;
  deleteSemesterResult: (resultId: string) => Promise<void>;

  // Continuous Assessment (T.C / P.C) actions
  saveContinuousAssessmentConfig: (input: {
    semester: string;
    subjectId: string;
    subjectCode: string;
    assessmentType: AssessmentType;
    maxContinuousMarks: number;
    components: ContinuousAssessmentComponentsMap;
  }) => Promise<ContinuousAssessmentConfig>;
  saveContinuousAssessmentMarks: (params: {
    semester: string;
    subjectId: string;
    classId: string;
    assessmentType: AssessmentType;
    entries: Array<{
      studentId: string;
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
    }>;
    configOverride?: ContinuousAssessmentConfig;
  }) => Promise<StudentContinuousAssessmentMark[]>;

  // Mid Exam Marks Entry actions
  saveMidExamConfig: (input: {
    semester: string;
    subjectId: string;
    subjectCode: string;
    classId: string;
    part: SubjectPart;
    examTitle: string;
    examDate: string;
    fullMarks: number;
    passMarks: number;
  }) => Promise<MidExamConfig>;
  saveMidExamMarks: (params: {
    semester: string;
    subjectId: string;
    classId: string;
    part: SubjectPart;
    entries: Array<{
      studentId: string;
      status: MidExamAttendanceStatus;
      marksObtained: number | null;
      remarks?: string;
    }>;
    configOverride?: MidExamConfig;
  }) => Promise<StudentMidExamMark[]>;

  // Class Test Management & Marks Entry actions
  createOrUpdateClassTest: (input: {
    id?: string;
    semester: string;
    subjectId: string;
    subjectCode: string;
    classId: string;
    part: SubjectPart;
    title: string;
    testDate: string;
    fullMarks: number;
    passMarks: number;
  }) => Promise<ClassTest>;
  deleteClassTest: (classTestId: string) => Promise<void>;
  saveClassTestMarks: (params: {
    classTestId: string;
    entries: Array<{
      studentId: string;
      status: ClassTestAttendanceStatus;
      marksObtained: number | null;
      remarks?: string;
    }>;
  }) => Promise<StudentClassTestMark[]>;

  resetToDefaultBTEBData: () => Promise<void>;
  clearAllDemoData: () => Promise<void>;
}

const DEMO_USER_IDS = new Set([
  'teacher-tanvir',
  'teacher-nusrat',
  'teacher-hasan',
  'admin-principal',
]);

const DEV_PREVIEW_TOKEN = 'dev-preview-session';

function subscribeChunkedInQuery<T extends { id: string }>(params: {
  collectionName: string;
  field: string;
  values: readonly string[];
  onData: (items: T[]) => void;
  mapItem?: (id: string, raw: Record<string, any>) => T;
  onError?: (err: unknown) => void;
}): () => void {
  const { collectionName, field, values, onData, mapItem, onError } = params;
  const chunks = chunkScopeValues(values, 30);
  if (chunks.length === 0) {
    onData([]);
    return () => {};
  }

  const chunkResults = new Map<number, T[]>();
  const unsubs = chunks.map((chunk, chunkIndex) => {
    const q = query(collection(db, collectionName), where(field, 'in', chunk));
    return onSnapshot(
      q,
      snapshot => {
        const items: T[] = [];
        snapshot.forEach(d => {
          const raw = d.data() as Record<string, any>;
          items.push(mapItem ? mapItem(d.id, raw) : ({ id: d.id, ...raw } as T));
        });
        chunkResults.set(chunkIndex, items);
        const merged = new Map<string, T>();
        chunkResults.forEach(list => {
          list.forEach(item => merged.set(item.id, item));
        });
        onData(Array.from(merged.values()));
      },
      err => {
        onError?.(err);
      }
    );
  });

  return () => {
    unsubs.forEach(unsub => unsub());
  };
}

const AttendanceContext = createContext<AttendanceContextType | undefined>(undefined);

export const AttendanceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const devPreviewRole = getDevPreviewRole();
  const isDevPreview = devPreviewRole !== null;
  const devPreviewDataRef = useRef(
    devPreviewRole ? createDevPreviewDataset(devPreviewRole) : null
  );

  const [currentUser, setCurrentUserState] = useState<User | null>(() => {
    if (devPreviewDataRef.current) {
      return devPreviewDataRef.current.currentUser;
    }
    return null;
  });
  const [accessToken, setAccessTokenState] = useState<string | null>(() => {
    if (devPreviewDataRef.current) {
      return DEV_PREVIEW_TOKEN;
    }
    return null;
  });
  const accessTokenRef = useRef<string | null>(accessToken);
  const isAuthTransitionRef = useRef(false);

  const [users, setUsers] = useState<User[]>(() => devPreviewDataRef.current?.users || []);
  const [classes, setClasses] = useState<ClassGroup[]>(BTEB_CLASSES);
  const [subjects, setSubjects] = useState<Subject[]>(BTEB_CURRICULUM_2022_SUBJECTS);
  const [assignments, setAssignments] = useState<SubjectAssignment[]>(
    () => devPreviewDataRef.current?.assignments || []
  );
  const [students, setStudents] = useState<Student[]>(
    () => devPreviewDataRef.current?.students || []
  );
  const [sessions, setSessions] = useState<AttendanceSession[]>(
    () => devPreviewDataRef.current?.sessions || []
  );
  const [records, setRecords] = useState<AttendanceRecord[]>(
    () => devPreviewDataRef.current?.records || []
  );
  const [courseworkAssignments, setCourseworkAssignments] = useState<CourseworkAssignment[]>(
    () => devPreviewDataRef.current?.courseworkAssignments || []
  );
  const [studentEvaluations, setStudentEvaluations] = useState<StudentAssignmentEvaluation[]>(
    () => devPreviewDataRef.current?.studentEvaluations || []
  );
  const [formFillupResponsibilities, setFormFillupResponsibilities] = useState<FormFillupResponsibility[]>([]);
  const [formFillupFeeConfigs, setFormFillupFeeConfigs] = useState<FormFillupFeeConfig[]>([]);
  const [formFillupRecords, setFormFillupRecords] = useState<FormFillupStudentRecord[]>([]);
  const [semesterResults, setSemesterResults] = useState<StudentSemesterResult[]>(
    () => devPreviewDataRef.current?.semesterResults || []
  );
  const [continuousAssessmentConfigs, setContinuousAssessmentConfigs] = useState<ContinuousAssessmentConfig[]>(
    () => devPreviewDataRef.current?.continuousAssessmentConfigs || []
  );
  const [continuousAssessmentMarks, setContinuousAssessmentMarks] = useState<StudentContinuousAssessmentMark[]>(
    () => devPreviewDataRef.current?.continuousAssessmentMarks || []
  );
  const [midExamConfigs, setMidExamConfigs] = useState<MidExamConfig[]>(
    () => devPreviewDataRef.current?.midExamConfigs || []
  );
  const [midExamMarks, setMidExamMarks] = useState<StudentMidExamMark[]>(
    () => devPreviewDataRef.current?.midExamMarks || []
  );
  const [classTests, setClassTests] = useState<ClassTest[]>(
    () => devPreviewDataRef.current?.classTests || []
  );
  const [classTestMarks, setClassTestMarks] = useState<StudentClassTestMark[]>(
    () => devPreviewDataRef.current?.classTestMarks || []
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(
    () => devPreviewDataRef.current?.auditLogs || []
  );
  const [teacherScope, setTeacherScope] = useState<TeacherScope | null>(null);
  const [teacherScopeReady, setTeacherScopeReady] = useState(false);
  const [isFirebaseLive, setIsFirebaseLive] = useState(false);
  const adminReconcileDoneRef = useRef<string | null>(null);

  const clearWorkspaceData = useCallback(() => {
    setUsers([]);
    setAssignments([]);
    setStudents([]);
    setSessions([]);
    setRecords([]);
    setCourseworkAssignments([]);
    setStudentEvaluations([]);
    setFormFillupResponsibilities([]);
    setFormFillupFeeConfigs([]);
    setFormFillupRecords([]);
    setSemesterResults([]);
    setContinuousAssessmentConfigs([]);
    setContinuousAssessmentMarks([]);
    setMidExamConfigs([]);
    setMidExamMarks([]);
    setClassTests([]);
    setClassTestMarks([]);
    setAuditLogs([]);
    setTeacherScope(null);
    setTeacherScopeReady(false);
    adminReconcileDoneRef.current = null;
    setIsFirebaseLive(false);
  }, []);

  // Helper to initialize Firestore with BTEB 2022 classes & subjects only (admin-only)
  const seedInitialFirestore = async () => {
    try {
      const snap = await getDocs(collection(db, 'classes'));
      if (snap.empty) {
        const batch = writeBatch(db);

        BTEB_CLASSES.forEach(c => {
          batch.set(doc(db, 'classes', c.id), c);
        });

        BTEB_CURRICULUM_2022_SUBJECTS.forEach(s => {
          batch.set(doc(db, 'subjects', s.id), s);
        });

        await batch.commit();
        setIsFirebaseLive(true);
      }
    } catch (e) {
      console.warn('Seeding initial Firestore skipped or handled locally:', e);
    }
  };

  const listenerAuthUserId = currentUser?.id || null;
  const listenerHasToken = Boolean(accessToken);
  const listenerIsAdmin = Boolean(
    currentUser && (currentUser.role === 'admin' || checkIsRootUser(currentUser))
  );

  // Core role-scoped Firestore Listeners (Catalog, Own/Admin Users, Assignments, Form Duties, Audit Logs, TeacherScope)
  useEffect(() => {
    if (isDevPreview) return;
    if (!listenerAuthUserId || !listenerHasToken) {
      clearWorkspaceData();
      return;
    }

    let unsubClasses: () => void;
    let unsubSubjects: () => void;
    let unsubAssignments: () => void;
    let unsubUsers: () => void;
    let unsubFormResp: () => void;
    let unsubAuditLogs: () => void;
    let unsubTeacherScope: () => void;

    try {
      // 1. Classes listener (only Admins seed missing curriculum defaults)
      unsubClasses = onSnapshot(
        collection(db, 'classes'),
        snapshot => {
          if (!snapshot.empty) {
            const list: ClassGroup[] = [];
            snapshot.forEach(d => list.push({ id: d.id, ...(d.data() as any) }));
            setClasses(list);
            setIsFirebaseLive(true);
          } else if (listenerIsAdmin) {
            seedInitialFirestore();
          }
        },
        err => console.warn('Classes listener fallback:', err)
      );

      // 2. Subjects listener (BTEB Curricula 2022)
      unsubSubjects = onSnapshot(
        collection(db, 'subjects'),
        snapshot => {
          if (!snapshot.empty) {
            const list: Subject[] = [];
            snapshot.forEach(d => list.push({ id: d.id, ...(d.data() as any) }));
            setSubjects(list);
            setIsFirebaseLive(true);
          }
        },
        err => console.warn('Subjects listener fallback:', err)
      );

      // 3. Assignments listener (Admins read all; teachers query only own assignments)
      const assignmentsSource = listenerIsAdmin
        ? collection(db, 'assignments')
        : query(collection(db, 'assignments'), where('teacherId', '==', listenerAuthUserId));
      unsubAssignments = onSnapshot(
        assignmentsSource,
        snapshot => {
          const list: SubjectAssignment[] = [];
          snapshot.forEach(d => {
            const data = d.data() as any;
            list.push({
              id: d.id,
              ...data,
              part: data.part === 'practical' ? 'practical' : 'theory',
            });
          });
          setAssignments(list);
        },
        err => console.warn('Assignments listener fallback:', err)
      );

      // 4. Users listener (Admins read directory; non-admins read only their own user document)
      if (listenerIsAdmin) {
        unsubUsers = onSnapshot(
          collection(db, 'users'),
          snapshot => {
            const list: User[] = [];
            snapshot.forEach(d => list.push({ id: d.id, ...(d.data() as any) }));
            setUsers(list);
          },
          err => console.warn('Users listener fallback:', err)
        );
      } else {
        unsubUsers = onSnapshot(
          doc(db, 'users', listenerAuthUserId),
          snap => {
            if (snap.exists()) {
              setUsers([{ id: snap.id, ...(snap.data() as any) }]);
            } else {
              setUsers([]);
            }
          },
          err => console.warn('Self user listener fallback:', err)
        );
      }

      // 5. Form Fill-up responsibilities listener (Admins read all; teachers query only own duties)
      const formRespSource = listenerIsAdmin
        ? collection(db, 'formFillupResponsibilities')
        : query(
            collection(db, 'formFillupResponsibilities'),
            where('teacherId', '==', listenerAuthUserId)
          );
      unsubFormResp = onSnapshot(
        formRespSource,
        snapshot => {
          const list: FormFillupResponsibility[] = [];
          snapshot.forEach(d => list.push({ id: d.id, ...(d.data() as any) }));
          setFormFillupResponsibilities(list);
        },
        err => console.warn('Form fill-up responsibilities listener fallback:', err)
      );

      // 6. Role-scoped Audit Logs listener (Admins read latest 250; teachers query strictly own actorId)
      const auditQuery = listenerIsAdmin
        ? query(collection(db, 'auditLogs'), orderBy('timestamp', 'desc'), limit(250))
        : query(collection(db, 'auditLogs'), where('actorId', '==', listenerAuthUserId));
      unsubAuditLogs = onSnapshot(
        auditQuery,
        snapshot => {
          const list: AuditLogEntry[] = [];
          snapshot.forEach(d => {
            const data = d.data() as any;
            list.push({
              id: d.id,
              ...data,
            });
          });
          list.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
          setAuditLogs(list.slice(0, 250));
        },
        err => {
          const info = buildFirestoreErrorInfo(err, OperationType.LIST, 'auditLogs');
          console.warn('Audit logs listener fallback:', info);
        }
      );

      // 7. Teacher scope projection listener (teachers subscribe to own /teacherScopes/{uid} before querying restricted collections)
      if (listenerIsAdmin) {
        setTeacherScope(null);
        setTeacherScopeReady(true);
      } else {
        setTeacherScopeReady(false);
        unsubTeacherScope = onSnapshot(
          doc(db, 'teacherScopes', listenerAuthUserId),
          snap => {
            if (snap.exists()) {
              setTeacherScope({ id: snap.id, ...(snap.data() as any) } as TeacherScope);
            } else {
              setTeacherScope(null);
            }
            setTeacherScopeReady(true);
          },
          err => {
            console.warn('Teacher scope listener fallback:', err);
            setTeacherScope(null);
            setTeacherScopeReady(true);
          }
        );
      }
    } catch (e) {
      console.error('Error mounting core Firestore listeners:', e);
    }

    return () => {
      unsubClasses?.();
      unsubSubjects?.();
      unsubAssignments?.();
      unsubUsers?.();
      unsubFormResp?.();
      unsubAuditLogs?.();
      unsubTeacherScope?.();
    };
  }, [isDevPreview, listenerAuthUserId, listenerHasToken, listenerIsAdmin, clearWorkspaceData]);

  // Scoped Listeners Derived From /teacherScopes/{uid} (Admin reads full collections; Teachers strictly query assigned keys)
  const studentClassScopeKey = listenerIsAdmin
    ? '__ADMIN__'
    : teacherScopeReady && teacherScope
      ? chunkScopeValues(teacherScope.studentClassIds, 30).flat().join('|')
      : '__PENDING__';

  const coordinatedClassKey = listenerIsAdmin
    ? '__ADMIN__'
    : teacherScopeReady && teacherScope
      ? chunkScopeValues(teacherScope.coordinatedClassIds, 30).flat().join('|')
      : '__PENDING__';

  const subjectPartScopeKey = listenerIsAdmin
    ? '__ADMIN__'
    : teacherScopeReady && teacherScope
      ? chunkScopeValues(teacherScope.subjectPartKeys, 30).flat().join('|')
      : '__PENDING__';

  const partScopeKey = listenerIsAdmin
    ? '__ADMIN__'
    : teacherScopeReady && teacherScope
      ? chunkScopeValues(teacherScope.partKeys, 30).flat().join('|')
      : '__PENDING__';

  // Scoped Students listener
  useEffect(() => {
    if (isDevPreview) return;
    if (!listenerAuthUserId || !listenerHasToken) {
      setStudents([]);
      return;
    }
    if (studentClassScopeKey === '__PENDING__') {
      setStudents([]);
      return;
    }
    if (listenerIsAdmin) {
      const unsub = onSnapshot(
        collection(db, 'students'),
        snapshot => {
          const list: Student[] = [];
          snapshot.forEach(d => list.push({ id: d.id, ...(d.data() as any) }));
          setStudents(list);
        },
        err => console.warn('Students listener fallback:', err)
      );
      return () => unsub();
    }

    const classIds = studentClassScopeKey.split('|').filter(Boolean);
    return subscribeChunkedInQuery<Student>({
      collectionName: 'students',
      field: 'classId',
      values: classIds,
      onData: setStudents,
      onError: err => console.warn('Scoped students listener fallback:', err),
    });
  }, [isDevPreview, listenerAuthUserId, listenerHasToken, listenerIsAdmin, studentClassScopeKey]);

  // Scoped Semester Results listener (Admins read all; Teachers read strictly scoped studentClassIds)
  useEffect(() => {
    if (isDevPreview) return;
    if (!listenerAuthUserId || !listenerHasToken || studentClassScopeKey === '__PENDING__') {
      setSemesterResults([]);
      return;
    }

    const mapSemesterResult = (id: string, raw: Record<string, any>): StudentSemesterResult => {
      const codes = Array.isArray(raw.referredSubjectCodes)
        ? raw.referredSubjectCodes.map((c: unknown) => String(c || '').trim()).filter(Boolean)
        : [];
      const refSemesters = Array.isArray(raw.referredSemesters)
        ? raw.referredSemesters.map((s: unknown) => String(s || '').trim()).filter(Boolean)
        : undefined;
      return {
        id,
        ...raw,
        status: raw.status === 'referred' ? 'referred' : 'passed',
        gpa:
          typeof raw.gpa === 'number' && Number.isFinite(raw.gpa)
            ? raw.gpa
            : null,
        referredSubjectCodes: codes,
        referredSubjectsCount:
          typeof raw.referredSubjectsCount === 'number' ? raw.referredSubjectsCount : codes.length,
        ...(refSemesters ? { referredSemesters: refSemesters } : {}),
      } as StudentSemesterResult;
    };

    if (listenerIsAdmin) {
      const unsub = onSnapshot(
        collection(db, 'semesterResults'),
        snapshot => {
          const list: StudentSemesterResult[] = [];
          snapshot.forEach(d => list.push(mapSemesterResult(d.id, d.data() as Record<string, any>)));
          setSemesterResults(list);
        },
        err => {
          const info = buildFirestoreErrorInfo(err, OperationType.LIST, 'semesterResults');
          console.warn('Semester results listener error:', info);
        }
      );
      return () => unsub();
    }

    const classIds = studentClassScopeKey.split('|').filter(Boolean);
    return subscribeChunkedInQuery<StudentSemesterResult>({
      collectionName: 'semesterResults',
      field: 'classId',
      values: classIds,
      mapItem: mapSemesterResult,
      onData: setSemesterResults,
      onError: err => {
        const info = buildFirestoreErrorInfo(err, OperationType.LIST, 'semesterResults');
        console.warn('Scoped semester results listener error:', info);
      },
    });
  }, [isDevPreview, listenerAuthUserId, listenerHasToken, listenerIsAdmin, studentClassScopeKey]);

  // Scoped Form Fill-up Fee Configs & Student Records listeners
  useEffect(() => {
    if (isDevPreview) return;
    if (!listenerAuthUserId || !listenerHasToken || coordinatedClassKey === '__PENDING__') {
      setFormFillupFeeConfigs([]);
      setFormFillupRecords([]);
      return;
    }

    if (listenerIsAdmin) {
      const unsubFees = onSnapshot(
        collection(db, 'formFillupFeeConfigs'),
        snapshot => {
          const list: FormFillupFeeConfig[] = [];
          snapshot.forEach(d => list.push({ id: d.id, ...(d.data() as any) }));
          setFormFillupFeeConfigs(list);
        },
        err => console.warn('Form fill-up fee configs listener fallback:', err)
      );
      const unsubRecords = onSnapshot(
        collection(db, 'formFillupRecords'),
        snapshot => {
          const list: FormFillupStudentRecord[] = [];
          snapshot.forEach(d => list.push({ id: d.id, ...(d.data() as any) }));
          setFormFillupRecords(list);
        },
        err => console.warn('Form fill-up records listener fallback:', err)
      );
      return () => {
        unsubFees();
        unsubRecords();
      };
    }

    const coordinatedClassIds = coordinatedClassKey.split('|').filter(Boolean);
    const unsubFees = subscribeChunkedInQuery<FormFillupFeeConfig>({
      collectionName: 'formFillupFeeConfigs',
      field: 'classId',
      values: coordinatedClassIds,
      onData: setFormFillupFeeConfigs,
      onError: err => console.warn('Scoped form fill-up fee configs listener fallback:', err),
    });
    const unsubRecords = subscribeChunkedInQuery<FormFillupStudentRecord>({
      collectionName: 'formFillupRecords',
      field: 'classId',
      values: coordinatedClassIds,
      onData: setFormFillupRecords,
      onError: err => console.warn('Scoped form fill-up records listener fallback:', err),
    });
    return () => {
      unsubFees();
      unsubRecords();
    };
  }, [isDevPreview, listenerAuthUserId, listenerHasToken, listenerIsAdmin, coordinatedClassKey]);

  // Scoped Continuous Assessment Configs listener
  useEffect(() => {
    if (isDevPreview) return;
    if (!listenerAuthUserId || !listenerHasToken || subjectPartScopeKey === '__PENDING__') {
      setContinuousAssessmentConfigs([]);
      return;
    }
    if (listenerIsAdmin) {
      const unsub = onSnapshot(
        collection(db, 'continuousAssessmentConfigs'),
        snapshot => {
          const list: ContinuousAssessmentConfig[] = [];
          snapshot.forEach(d => list.push({ id: d.id, ...(d.data() as any) }));
          setContinuousAssessmentConfigs(list);
        },
        err => console.warn('Continuous assessment configs listener fallback:', err)
      );
      return () => unsub();
    }

    const keys = subjectPartScopeKey.split('|').filter(Boolean);
    return subscribeChunkedInQuery<ContinuousAssessmentConfig>({
      collectionName: 'continuousAssessmentConfigs',
      field: 'scopeKey',
      values: keys,
      onData: setContinuousAssessmentConfigs,
      onError: err => console.warn('Scoped continuous assessment configs listener fallback:', err),
    });
  }, [isDevPreview, listenerAuthUserId, listenerHasToken, listenerIsAdmin, subjectPartScopeKey]);

  // Scoped Part-Level Academic Collections (sessions, records, coursework, evaluations, CA marks, mid exam, class tests)
  useEffect(() => {
    if (isDevPreview) return;
    if (!listenerAuthUserId || !listenerHasToken || partScopeKey === '__PENDING__') {
      setSessions([]);
      setRecords([]);
      setCourseworkAssignments([]);
      setStudentEvaluations([]);
      setContinuousAssessmentMarks([]);
      setMidExamConfigs([]);
      setMidExamMarks([]);
      setClassTests([]);
      setClassTestMarks([]);
      return;
    }

    const normalizePartMapper = <T extends { id: string; part?: SubjectPart }>(
      id: string,
      raw: Record<string, any>
    ): T =>
      ({
        id,
        ...raw,
        part: raw.part === 'practical' ? 'practical' : 'theory',
      } as T);

    if (listenerIsAdmin) {
      const unsubSessions = onSnapshot(
        collection(db, 'sessions'),
        snapshot => {
          const list: AttendanceSession[] = [];
          snapshot.forEach(d => list.push({ id: d.id, ...(d.data() as any) }));
          setSessions(list);
        },
        err => console.warn('Sessions listener fallback:', err)
      );
      const unsubRecords = onSnapshot(
        collection(db, 'records'),
        snapshot => {
          const list: AttendanceRecord[] = [];
          snapshot.forEach(d => list.push({ id: d.id, ...(d.data() as any) }));
          setRecords(list);
        },
        err => console.warn('Records listener fallback:', err)
      );
      const unsubCoursework = onSnapshot(
        collection(db, 'courseworkAssignments'),
        snapshot => {
          const list: CourseworkAssignment[] = [];
          snapshot.forEach(d => list.push(normalizePartMapper<CourseworkAssignment>(d.id, d.data() as any)));
          setCourseworkAssignments(list);
        },
        err => console.warn('Coursework listener fallback:', err)
      );
      const unsubEvaluations = onSnapshot(
        collection(db, 'studentEvaluations'),
        snapshot => {
          const list: StudentAssignmentEvaluation[] = [];
          snapshot.forEach(d => list.push(normalizePartMapper<StudentAssignmentEvaluation>(d.id, d.data() as any)));
          setStudentEvaluations(list);
        },
        err => console.warn('Evaluations listener fallback:', err)
      );
      const unsubAssessmentMarks = onSnapshot(
        collection(db, 'continuousAssessmentMarks'),
        snapshot => {
          const list: StudentContinuousAssessmentMark[] = [];
          snapshot.forEach(d => list.push({ id: d.id, ...(d.data() as any) }));
          setContinuousAssessmentMarks(list);
        },
        err => console.warn('Continuous assessment marks listener fallback:', err)
      );
      const unsubMidExamConfigs = onSnapshot(
        collection(db, 'midExamConfigs'),
        snapshot => {
          const list: MidExamConfig[] = [];
          snapshot.forEach(d => list.push(normalizePartMapper<MidExamConfig>(d.id, d.data() as any)));
          setMidExamConfigs(list);
        },
        err => console.warn('Mid exam configs listener fallback:', err)
      );
      const unsubMidExamMarks = onSnapshot(
        collection(db, 'midExamMarks'),
        snapshot => {
          const list: StudentMidExamMark[] = [];
          snapshot.forEach(d => list.push(normalizePartMapper<StudentMidExamMark>(d.id, d.data() as any)));
          setMidExamMarks(list);
        },
        err => console.warn('Mid exam marks listener fallback:', err)
      );
      const unsubClassTests = onSnapshot(
        collection(db, 'classTests'),
        snapshot => {
          const list: ClassTest[] = [];
          snapshot.forEach(d => list.push(normalizePartMapper<ClassTest>(d.id, d.data() as any)));
          setClassTests(list);
        },
        err => console.warn('Class tests listener fallback:', err)
      );
      const unsubClassTestMarks = onSnapshot(
        collection(db, 'classTestMarks'),
        snapshot => {
          const list: StudentClassTestMark[] = [];
          snapshot.forEach(d => list.push(normalizePartMapper<StudentClassTestMark>(d.id, d.data() as any)));
          setClassTestMarks(list);
        },
        err => console.warn('Class test marks listener fallback:', err)
      );
      return () => {
        unsubSessions();
        unsubRecords();
        unsubCoursework();
        unsubEvaluations();
        unsubAssessmentMarks();
        unsubMidExamConfigs();
        unsubMidExamMarks();
        unsubClassTests();
        unsubClassTestMarks();
      };
    }

    const keys = partScopeKey.split('|').filter(Boolean);
    const unsubSessions = subscribeChunkedInQuery<AttendanceSession>({
      collectionName: 'sessions',
      field: 'scopeKey',
      values: keys,
      onData: setSessions,
      onError: err => console.warn('Scoped sessions listener fallback:', err),
    });
    const unsubRecords = subscribeChunkedInQuery<AttendanceRecord>({
      collectionName: 'records',
      field: 'scopeKey',
      values: keys,
      onData: setRecords,
      onError: err => console.warn('Scoped records listener fallback:', err),
    });
    const unsubCoursework = subscribeChunkedInQuery<CourseworkAssignment>({
      collectionName: 'courseworkAssignments',
      field: 'scopeKey',
      values: keys,
      mapItem: normalizePartMapper,
      onData: setCourseworkAssignments,
      onError: err => console.warn('Scoped coursework listener fallback:', err),
    });
    const unsubEvaluations = subscribeChunkedInQuery<StudentAssignmentEvaluation>({
      collectionName: 'studentEvaluations',
      field: 'scopeKey',
      values: keys,
      mapItem: normalizePartMapper,
      onData: setStudentEvaluations,
      onError: err => console.warn('Scoped evaluations listener fallback:', err),
    });
    const unsubAssessmentMarks = subscribeChunkedInQuery<StudentContinuousAssessmentMark>({
      collectionName: 'continuousAssessmentMarks',
      field: 'scopeKey',
      values: keys,
      onData: setContinuousAssessmentMarks,
      onError: err => console.warn('Scoped continuous assessment marks listener fallback:', err),
    });
    const unsubMidExamConfigs = subscribeChunkedInQuery<MidExamConfig>({
      collectionName: 'midExamConfigs',
      field: 'scopeKey',
      values: keys,
      mapItem: normalizePartMapper,
      onData: setMidExamConfigs,
      onError: err => console.warn('Scoped mid exam configs listener fallback:', err),
    });
    const unsubMidExamMarks = subscribeChunkedInQuery<StudentMidExamMark>({
      collectionName: 'midExamMarks',
      field: 'scopeKey',
      values: keys,
      mapItem: normalizePartMapper,
      onData: setMidExamMarks,
      onError: err => console.warn('Scoped mid exam marks listener fallback:', err),
    });
    const unsubClassTests = subscribeChunkedInQuery<ClassTest>({
      collectionName: 'classTests',
      field: 'scopeKey',
      values: keys,
      mapItem: normalizePartMapper,
      onData: setClassTests,
      onError: err => console.warn('Scoped class tests listener fallback:', err),
    });
    const unsubClassTestMarks = subscribeChunkedInQuery<StudentClassTestMark>({
      collectionName: 'classTestMarks',
      field: 'scopeKey',
      values: keys,
      mapItem: normalizePartMapper,
      onData: setClassTestMarks,
      onError: err => console.warn('Scoped class test marks listener fallback:', err),
    });

    return () => {
      unsubSessions();
      unsubRecords();
      unsubCoursework();
      unsubEvaluations();
      unsubAssessmentMarks();
      unsubMidExamConfigs();
      unsubMidExamMarks();
      unsubClassTests();
      unsubClassTestMarks();
    };
  }, [isDevPreview, listenerAuthUserId, listenerHasToken, listenerIsAdmin, partScopeKey]);

  // Idempotent Admin-only reconciliation: maintains /teacherScopes/{teacherId} and backfills missing scopeKey fields
  useEffect(() => {
    if (isDevPreview || !listenerIsAdmin || !listenerAuthUserId || !listenerHasToken || !isFirebaseLive) {
      return;
    }
    if (adminReconcileDoneRef.current === listenerAuthUserId) {
      return;
    }

    const timer = window.setTimeout(async () => {
      if (adminReconcileDoneRef.current === listenerAuthUserId) return;
      adminReconcileDoneRef.current = listenerAuthUserId;

      try {
        const nowIso = new Date().toISOString();
        const adminLabel = currentUser?.email || currentUser?.name || 'Admin';

        // 1. Reconcile /teacherScopes documents against approved teachers + active assignments/duties
        const existingScopesSnap = await getDocs(collection(db, 'teacherScopes'));
        const existingScopesMap = new Map<string, TeacherScope>();
        existingScopesSnap.forEach(d => {
          existingScopesMap.set(d.id, { id: d.id, ...(d.data() as any) } as TeacherScope);
        });

        const approvedTeacherIds = new Set<string>(
          users
            .filter(u => u.role === 'teacher' && resolveUserApprovalStatus(u) === 'approved')
            .map(u => u.id)
        );
        assignments.forEach(a => a.teacherId && approvedTeacherIds.add(a.teacherId));
        formFillupResponsibilities.forEach(r => r.teacherId && approvedTeacherIds.add(r.teacherId));

        const scopeWrites: TeacherScope[] = [];
        approvedTeacherIds.forEach(tid => {
          const nextScope = buildTeacherScopeDocument({
            teacherId: tid,
            assignments,
            formFillupResponsibilities,
            updatedAt: nowIso,
            updatedBy: adminLabel,
          });
          if (haveTeacherScopeArraysChanged(existingScopesMap.get(tid), nextScope)) {
            scopeWrites.push(nextScope);
          }
        });

        const scopeDeletes: string[] = [];
        existingScopesMap.forEach((_, tid) => {
          if (!approvedTeacherIds.has(tid)) {
            scopeDeletes.push(tid);
          }
        });

        if (scopeWrites.length > 0 || scopeDeletes.length > 0) {
          const ops: Array<{ type: 'set'; doc: TeacherScope } | { type: 'delete'; id: string }> = [
            ...scopeWrites.map(docItem => ({ type: 'set' as const, doc: docItem })),
            ...scopeDeletes.map(id => ({ type: 'delete' as const, id })),
          ];
          for (let i = 0; i < ops.length; i += 400) {
            const batch = writeBatch(db);
            ops.slice(i, i + 400).forEach(op => {
              if (op.type === 'set') {
                const clean: Record<string, unknown> = { ...op.doc };
                Object.keys(clean).forEach(k => clean[k] === undefined && delete clean[k]);
                batch.set(doc(db, 'teacherScopes', op.doc.id), clean);
              } else {
                batch.delete(doc(db, 'teacherScopes', op.id));
              }
            });
            await batch.commit();
          }
        }

        // 2. Backfill missing or stale scopeKey fields on legacy documents (sessions before records)
        const docPatches: Array<{ col: string; id: string; data: Record<string, unknown> }> = [];
        const sessionLookup = new Map<string, AttendanceSession>();

        sessions.forEach(s => {
          const part = normalizeSubjectPart(s.part);
          const expectedKey = buildPartScopeKey(s.subjectId, s.classId, part);
          sessionLookup.set(s.id, s);
          if (s.scopeKey !== expectedKey || s.part !== part) {
            docPatches.push({
              col: 'sessions',
              id: s.id,
              data: { part, scopeKey: expectedKey },
            });
          }
        });

        records.forEach(r => {
          const parentSession = sessionLookup.get(r.sessionId);
          if (!parentSession) return;
          const part = normalizeSubjectPart(parentSession.part);
          const expectedKey = buildPartScopeKey(parentSession.subjectId, parentSession.classId, part);
          if (
            r.scopeKey !== expectedKey ||
            r.subjectId !== parentSession.subjectId ||
            r.classId !== parentSession.classId ||
            r.part !== part
          ) {
            docPatches.push({
              col: 'records',
              id: r.id,
              data: {
                subjectId: parentSession.subjectId,
                classId: parentSession.classId,
                part,
                scopeKey: expectedKey,
              },
            });
          }
        });

        courseworkAssignments.forEach(cw => {
          const part = normalizeSubjectPart(cw.part);
          const expectedKey = buildPartScopeKey(cw.subjectId, cw.classId, part);
          if (cw.scopeKey !== expectedKey) {
            docPatches.push({ col: 'courseworkAssignments', id: cw.id, data: { scopeKey: expectedKey } });
          }
        });

        studentEvaluations.forEach(ev => {
          const part = normalizeSubjectPart(ev.part);
          const expectedKey = buildPartScopeKey(ev.subjectId, ev.classId, part);
          if (ev.scopeKey !== expectedKey) {
            docPatches.push({ col: 'studentEvaluations', id: ev.id, data: { scopeKey: expectedKey } });
          }
        });

        continuousAssessmentConfigs.forEach(cfg => {
          const expectedKey = buildContinuousConfigScopeKey(cfg.subjectId, cfg.assessmentType);
          if (cfg.scopeKey !== expectedKey) {
            docPatches.push({ col: 'continuousAssessmentConfigs', id: cfg.id, data: { scopeKey: expectedKey } });
          }
        });

        continuousAssessmentMarks.forEach(mark => {
          const expectedKey = buildContinuousMarkScopeKey(mark.subjectId, mark.classId, mark.assessmentType);
          if (mark.scopeKey !== expectedKey) {
            docPatches.push({ col: 'continuousAssessmentMarks', id: mark.id, data: { scopeKey: expectedKey } });
          }
        });

        midExamConfigs.forEach(cfg => {
          const part = normalizeSubjectPart(cfg.part);
          const expectedKey = buildPartScopeKey(cfg.subjectId, cfg.classId, part);
          if (cfg.scopeKey !== expectedKey) {
            docPatches.push({ col: 'midExamConfigs', id: cfg.id, data: { scopeKey: expectedKey } });
          }
        });

        midExamMarks.forEach(mark => {
          const part = normalizeSubjectPart(mark.part);
          const expectedKey = buildPartScopeKey(mark.subjectId, mark.classId, part);
          if (mark.scopeKey !== expectedKey) {
            docPatches.push({ col: 'midExamMarks', id: mark.id, data: { scopeKey: expectedKey } });
          }
        });

        classTests.forEach(ct => {
          const part = normalizeSubjectPart(ct.part);
          const expectedKey = buildPartScopeKey(ct.subjectId, ct.classId, part);
          if (ct.scopeKey !== expectedKey) {
            docPatches.push({ col: 'classTests', id: ct.id, data: { scopeKey: expectedKey } });
          }
        });

        classTestMarks.forEach(mark => {
          const part = normalizeSubjectPart(mark.part);
          const expectedKey = buildPartScopeKey(mark.subjectId, mark.classId, part);
          if (mark.scopeKey !== expectedKey) {
            docPatches.push({ col: 'classTestMarks', id: mark.id, data: { scopeKey: expectedKey } });
          }
        });

        for (let i = 0; i < docPatches.length; i += 400) {
          const batch = writeBatch(db);
          docPatches.slice(i, i + 400).forEach(patch => {
            batch.set(doc(db, patch.col, patch.id), patch.data, { merge: true });
          });
          await batch.commit();
        }
      } catch (err) {
        console.warn('Admin scope reconciliation skipped:', err);
      }
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [
    isDevPreview,
    listenerIsAdmin,
    listenerAuthUserId,
    listenerHasToken,
    isFirebaseLive,
    currentUser,
    users,
    assignments,
    formFillupResponsibilities,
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
  ]);

  const setAccessToken = (token: string | null) => {
    accessTokenRef.current = token;
    setAccessTokenState(token);
  };

  const setCurrentUser = (user: User | null) => {
    setCurrentUserState(user);
    if (!user) {
      setAccessToken(null);
    }
  };

  const verifyActiveSession = useCallback(async (): Promise<boolean> => {
    if (isDevPreview) {
      return true;
    }
    const fbUser = auth.currentUser;
    if (!fbUser) {
      setAccessToken(null);
      setCurrentUserState(null);
      try {
        localStorage.removeItem('presently_active_user');
      } catch {
        // Ignore storage restrictions
      }
      return false;
    }
    try {
      const freshToken = await fbUser.getIdToken(true);
      setAccessToken(freshToken);
      return true;
    } catch {
      setAccessToken(null);
      setCurrentUserState(null);
      try {
        localStorage.removeItem('presently_active_user');
      } catch {
        // Ignore storage restrictions
      }
      return false;
    }
  }, [isDevPreview]);

  // Re-verify active Firebase Auth session on window focus so password resets revoke active tabs cleanly
  useEffect(() => {
    if (isDevPreview || !accessToken || !currentUser) return;
    const onFocus = () => {
      verifyActiveSession();
    };
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => {
      verifyActiveSession();
    }, 60000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
    };
  }, [isDevPreview, accessToken, currentUser, verifyActiveSession]);

  // Guard active session against live approval revocation or role changes
  useEffect(() => {
    if (!currentUser) return;
    const syncedUser = users.find(
      u => u.id === currentUser.id || u.email.toLowerCase() === currentUser.email.toLowerCase()
    );
    if (!isPrimaryAdminEmail(currentUser.email) && syncedUser && !evaluateLoginAccess(syncedUser).allowed) {
      setAccessToken(null);
      setCurrentUserState(null);
      signOut(auth).catch(() => {});
      return;
    }
    if (
      syncedUser &&
      !isPrimaryAdminEmail(currentUser.email) &&
      syncedUser.role !== currentUser.role
    ) {
      const updatedSessionUser: User = {
        ...currentUser,
        role: syncedUser.role,
        title: syncedUser.title || currentUser.title,
      };
      setCurrentUserState(updatedSessionUser);
    }
  }, [users, currentUser]);

  const isAuthenticated = Boolean(currentUser && accessToken);
  const isRootUser = checkIsRootUser(currentUser);
  const isAdmin = currentUser?.role === 'admin' || isRootUser;
  const canImportStudents = Boolean(isAdmin);

  const teachers = getApprovedTeachers(users);
  const pendingUsers = getPendingUsers(users);

  const getTeacherSubjects = (teacherId: string) => {
    const teacherAssignments = assignments.filter(a => a.teacherId === teacherId);
    return teacherAssignments
      .map(assignment => {
        const subject = subjects.find(s => s.id === assignment.subjectId);
        const classGroup = classes.find(c => c.id === assignment.classId);
        if (subject && classGroup) {
          return {
            subject,
            classGroup,
            assignment: {
              ...assignment,
              part: assignment.part || 'theory',
            },
          };
        }
        return null;
      })
      .filter((item): item is { subject: Subject; classGroup: ClassGroup; assignment: SubjectAssignment } => item !== null)
      .sort((a, b) => {
        const codeCmp = a.subject.code.localeCompare(b.subject.code);
        if (codeCmp !== 0) return codeCmp;
        const partOrder = (p: SubjectPart) => (p === 'theory' ? 0 : 1);
        return partOrder(a.assignment.part) - partOrder(b.assignment.part);
      });
  };

  const getClassStudents = (classId: string) => {
    return students.filter(s => s.classId === classId && s.status === 'active');
  };

  const getSubjectsBySemester = (semester: string) => {
    return subjects.filter(s => s.semester === semester);
  };

  const recordAuditLog = useCallback(
    async (params: {
      action: string;
      category: AuditLogCategory;
      severity?: AuditLogSeverity;
      summary: string;
      actor?: Pick<User, 'id' | 'name' | 'email' | 'role'> | null;
      targetType?: string;
      targetId?: string;
      targetLabel?: string;
      subjectId?: string;
      subjectCode?: string;
      part?: SubjectPart;
      classId?: string;
      semester?: string;
      metadata?: Record<string, unknown>;
    }) => {
      const effectiveActor = params.actor || currentUser;
      if (!effectiveActor) return;
      const entry = buildAuditLogEntry({
        action: params.action,
        category: params.category,
        severity: params.severity,
        actor: effectiveActor,
        summary: params.summary,
        targetType: params.targetType,
        targetId: params.targetId,
        targetLabel: params.targetLabel,
        subjectId: params.subjectId,
        subjectCode: params.subjectCode,
        part: params.part,
        classId: params.classId,
        semester: params.semester,
        metadata: params.metadata,
      });

      setAuditLogs(prev => [entry, ...prev].slice(0, 300));

      if (!isDevPreview) {
        try {
          const cleanLog: Record<string, unknown> = { ...entry };
          Object.keys(cleanLog).forEach(k => cleanLog[k] === undefined && delete cleanLog[k]);
          await setDoc(doc(db, 'auditLogs', entry.id), cleanLog);
        } catch (err) {
          const info = buildFirestoreErrorInfo(err, OperationType.CREATE, `auditLogs/${entry.id}`);
          console.warn('Firestore audit log write skipped:', info);
        }
      }
    },
    [currentUser, isDevPreview]
  );

  const setDailyClassTarget = async (target: number) => {
    const validTarget = Math.max(1, Math.min(20, Math.round(target || 1)));
    if (!currentUser) return;

    const updatedUser: User = {
      ...currentUser,
      dailyClassTarget: validTarget,
    };

    setCurrentUserState(updatedUser);
    try {
      localStorage.setItem(`presently_daily_target_${currentUser.id}`, validTarget.toString());
    } catch {
      // Ignore storage restrictions
    }

    setUsers(prev => prev.map(u => (u.id === currentUser.id ? updatedUser : u)));

    if (!isDevPreview) {
      try {
        await updateDoc(doc(db, 'users', currentUser.id), {
          dailyClassTarget: validTarget,
        });
      } catch (e) {
        console.warn('Syncing dailyClassTarget to Firestore:', e);
      }
    }

    await recordAuditLog({
      action: 'account.daily_target_updated',
      category: 'account',
      severity: 'info',
      summary: `Updated daily class target to ${validTarget} classes/day`,
      targetType: 'user',
      targetId: currentUser.id,
      targetLabel: currentUser.name,
      metadata: { dailyClassTarget: validTarget },
    });
  };

  const updateCurrentUserProfile = async (input: UserProfileEditableInput): Promise<User> => {
    if (!currentUser) {
      throw new Error('You must be signed in to update your profile.');
    }

    const validation = buildUserProfileUpdatePayload(currentUser, input);
    if (!validation.valid || !validation.updatedUser) {
      throw new Error(validation.error || 'Please check your profile details and try again.');
    }

    const updatedUser = validation.updatedUser;

    setCurrentUserState(updatedUser);
    if (typeof updatedUser.dailyClassTarget === 'number') {
      try {
        localStorage.setItem(
          `presently_daily_target_${updatedUser.id}`,
          updatedUser.dailyClassTarget.toString()
        );
      } catch {
        // Ignore storage restrictions
      }
    }
    setUsers(prev => prev.map(u => (u.id === updatedUser.id ? updatedUser : u)));

    if (!isDevPreview) {
      try {
        const editablePatch: Record<string, unknown> = {
          name: updatedUser.name,
          avatar: updatedUser.avatar || '',
          department: updatedUser.department,
          employeeId: updatedUser.employeeId,
          dailyClassTarget: updatedUser.dailyClassTarget,
          profileUpdatedAt: updatedUser.profileUpdatedAt,
        };
        const optionalProfileKeys = [
          'title',
          'phone',
          'qualification',
          'specialization',
          'officeRoom',
          'officeHours',
          'joiningDate',
          'bloodGroup',
          'bio',
          'firebaseAuthUid',
        ] as const;
        for (const key of optionalProfileKeys) {
          const val = updatedUser[key];
          if (val !== undefined) {
            editablePatch[key] = val;
          }
        }
        await updateDoc(doc(db, 'users', updatedUser.id), editablePatch);
      } catch (e) {
        console.warn('Syncing updated user profile to Firestore:', e);
        throw new Error('Profile saved locally, but Cloud Firestore sync failed. Please retry.');
      }
    }

    await recordAuditLog({
      action: 'account.profile_updated',
      category: 'account',
      severity: 'info',
      actor: updatedUser,
      summary: `Updated personal faculty profile (${updatedUser.name})`,
      targetType: 'user',
      targetId: updatedUser.id,
      targetLabel: updatedUser.name,
      metadata: { department: updatedUser.department, employeeId: updatedUser.employeeId },
    });

    return updatedUser;
  };

  const syncUsersDirectoryToServer = useCallback(async (_userList: User[], _tokenOverride?: string | null) => {
    // Authentication and user directory run directly on Firebase Auth + Firestore
    return;
  }, []);

  const buildInstitutionalProfile = (cleanEmail: string, uid: string): User => {
    const isRoot = isPrimaryAdminEmail(cleanEmail);
    const role: UserRole = resolveRegistrationRole(cleanEmail);

    if (isRoot) {
      return {
        id: uid,
        name: 'Engr. Payel Ahmed',
        email: cleanEmail,
        role: 'admin',
        avatar: '',
        department: 'Polytechnic Administration & Academic Affairs',
        employeeId: 'BTEB-DIR-70',
        title: 'Root User & Academic Director',
      };
    }

    return {
      id: uid,
      name: cleanEmail.split('@')[0],
      email: cleanEmail,
      role,
      avatar: '',
      department: 'Computer Science & Technology',
      employeeId: `BTEB-TCH-${uid.slice(-4)}`,
      title: 'Instructor (Computer Technology)',
      dailyClassTarget: 4,
    };
  };

  const loadOwnUserDoc = async (uid: string): Promise<User | undefined> => {
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (snap.exists()) {
        return { id: snap.id, ...(snap.data() as any) };
      }
      return undefined;
    } catch {
      return undefined;
    }
  };

  // Synchronize React session state with Firebase Auth persistence
  useEffect(() => {
    if (isDevPreview) return;
    const unsubAuth = onAuthStateChanged(auth, async fbUser => {
      if (isAuthTransitionRef.current) return;

      if (!fbUser || !fbUser.email) {
        setAccessToken(null);
        setCurrentUserState(null);
        clearWorkspaceData();
        try {
          localStorage.removeItem('presently_active_user');
        } catch {
          // Ignore storage restrictions
        }
        return;
      }

      const cleanEmail = fbUser.email.trim().toLowerCase();
      const matched = await loadOwnUserDoc(fbUser.uid);
      const isVerifiedPrimary = isPrimaryAdminEmail(cleanEmail) && fbUser.emailVerified;

      const profile: User = matched
        ? {
            ...matched,
            id: fbUser.uid,
            firebaseAuthUid: fbUser.uid,
          }
        : {
            ...buildInstitutionalProfile(cleanEmail, fbUser.uid),
            firebaseAuthUid: fbUser.uid,
            approvalStatus: isVerifiedPrimary ? 'approved' : 'pending',
          };

      const access = evaluateLoginAccess(profile);
      if (!access.allowed) {
        setAccessToken(null);
        setCurrentUserState(null);
        clearWorkspaceData();
        try {
          localStorage.removeItem('presently_active_user');
        } catch {
          // Ignore storage restrictions
        }
        await signOut(auth).catch(() => {});
        return;
      }

      const customTarget = localStorage.getItem(`presently_daily_target_${profile.id}`);
      const hydrated = customTarget
        ? { ...profile, dailyClassTarget: parseInt(customTarget, 10) }
        : profile.dailyClassTarget === undefined
          ? { ...profile, dailyClassTarget: 4 }
          : profile;

      try {
        const idToken = await fbUser.getIdToken();
        if (!idToken) {
          throw new Error('Missing Firebase Auth ID token');
        }
        setAccessToken(idToken);
        setCurrentUserState(hydrated);
      } catch {
        setAccessToken(null);
        setCurrentUserState(null);
        clearWorkspaceData();
      }
    });

    return () => unsubAuth();
  }, [isDevPreview, clearWorkspaceData]);

  const persistActiveFirebaseUser = async (
    profile: User,
    idToken: string,
    existingDocExists: boolean
  ): Promise<User> => {
    const customTarget = localStorage.getItem(`presently_daily_target_${profile.id}`);
    const hydrated = customTarget
      ? { ...profile, dailyClassTarget: parseInt(customTarget, 10) }
      : profile.dailyClassTarget === undefined
        ? { ...profile, dailyClassTarget: 4 }
        : profile;

    setAccessToken(idToken);
    setCurrentUserState(hydrated);
    setUsers(prev => [
      ...prev.filter(u => u.id !== hydrated.id && u.email.toLowerCase() !== hydrated.email.toLowerCase()),
      hydrated,
    ]);

    try {
      if (existingDocExists) {
        await Promise.race([
          updateDoc(doc(db, 'users', hydrated.id), {
            firebaseAuthUid: hydrated.firebaseAuthUid || hydrated.id,
            dailyClassTarget: hydrated.dailyClassTarget ?? 4,
          }),
          new Promise<void>(resolve => setTimeout(resolve, 1500)),
        ]);
      } else {
        const cleanUser: Record<string, unknown> = { ...hydrated };
        Object.keys(cleanUser).forEach(k => cleanUser[k] === undefined && delete cleanUser[k]);
        await Promise.race([
          setDoc(doc(db, 'users', hydrated.id), cleanUser),
          new Promise<void>(resolve => setTimeout(resolve, 1500)),
        ]);
      }
    } catch (err) {
      console.warn('Firestore user profile sync error:', err);
    }

    return hydrated;
  };

  const loginWithEmail = async (email: string, pass: string): Promise<User> => {
    const emailValidation = validateEmailAddress(email);
    if (!emailValidation.valid) {
      throw new Error(emailValidation.error || 'Please enter a valid email address.');
    }
    const cleanEmail = emailValidation.email;

    isAuthTransitionRef.current = true;
    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, pass);
      const matched = await loadOwnUserDoc(cred.user.uid);
      const isPrimary = isPrimaryAdminEmail(cleanEmail);

      if (!matched && isPrimary && !cred.user.emailVerified) {
        await sendEmailVerification(cred.user).catch(() => {});
        await signOut(auth).catch(() => {});
        throw new Error(
          `A verification email has been sent to ${cleanEmail}. Please verify your email address before activating Root Admin access.`
        );
      }

      const userProfile: User = matched
        ? {
            ...matched,
            id: cred.user.uid,
            firebaseAuthUid: cred.user.uid,
          }
        : {
            ...buildInstitutionalProfile(cleanEmail, cred.user.uid),
            firebaseAuthUid: cred.user.uid,
            approvalStatus: isPrimary && cred.user.emailVerified ? 'approved' : 'pending',
          };

      const access = evaluateLoginAccess(userProfile);
      if (!access.allowed) {
        await signOut(auth).catch(() => {});
        throw new Error(access.reason);
      }

      const idToken = await cred.user.getIdToken();
      return await persistActiveFirebaseUser(userProfile, idToken, Boolean(matched));
    } catch (firebaseErr: any) {
      if (
        firebaseErr?.message &&
        (firebaseErr.message.includes('pending administrator approval') ||
          firebaseErr.message.includes('declined by the administrator') ||
          firebaseErr.message.includes('verify your email address'))
      ) {
        throw firebaseErr;
      }

      throw new Error(mapFirebaseAuthError(firebaseErr?.code, firebaseErr?.message));
    } finally {
      isAuthTransitionRef.current = false;
    }
  };

  const registerWithEmail = async (
    email: string,
    pass: string,
    name: string
  ): Promise<RegisterResult> => {
    const emailValidation = validateEmailAddress(email);
    if (!emailValidation.valid) {
      throw new Error(emailValidation.error || 'Please enter a valid email address.');
    }
    const cleanEmail = emailValidation.email;

    const complexity = validatePasswordComplexity(pass);
    if (!complexity.valid) {
      throw new Error(complexity.errors[0] || 'Password does not meet security requirements.');
    }

    const isPrimary = isPrimaryAdminEmail(cleanEmail);
    const assignedRole: UserRole = isPrimary ? resolveRegistrationRole(cleanEmail) : 'teacher';

    isAuthTransitionRef.current = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, pass);
      const registeredAt = new Date().toISOString();

      if (isPrimary && !cred.user.emailVerified) {
        await sendEmailVerification(cred.user).catch(() => {});
        await signOut(auth).catch(() => {});
        throw new Error(
          `Account created for ${cleanEmail}. A verification link has been sent to your inbox — verify your email and sign in to activate Root Admin access.`
        );
      }

      const approvalStatus = isPrimary && cred.user.emailVerified ? 'approved' : 'pending';

      const newUser: User = {
        id: cred.user.uid,
        firebaseAuthUid: cred.user.uid,
        name: name.trim(),
        email: cleanEmail,
        role: assignedRole,
        avatar: '',
        department: isPrimary
          ? 'Polytechnic Administration & Academic Affairs'
          : 'Computer Science & Technology',
        employeeId: isPrimary
          ? 'BTEB-DIR-70'
          : `BTEB-${Date.now().toString().slice(-4)}`,
        title: isPrimary
          ? 'Root User & Academic Director'
          : 'Instructor (Computer Technology)',
        dailyClassTarget: 4,
        approvalStatus,
        registeredAt,
        ...(approvalStatus === 'approved' ? { approvedAt: registeredAt, approvedBy: cleanEmail } : {}),
      };

      try {
        const cleanUser: Record<string, unknown> = { ...newUser };
        Object.keys(cleanUser).forEach(k => cleanUser[k] === undefined && delete cleanUser[k]);
        await Promise.race([
          setDoc(doc(db, 'users', newUser.id), cleanUser),
          new Promise<void>(resolve => setTimeout(resolve, 1500)),
        ]);
      } catch (err) {
        console.warn('Firestore user write error:', err);
      }

      if (approvalStatus === 'pending') {
        await signOut(auth).catch(() => {});
        return { user: newUser, requiresApproval: true };
      }

      const idToken = await cred.user.getIdToken();
      const hydrated = await persistActiveFirebaseUser(newUser, idToken, true);
      return { user: hydrated, requiresApproval: false };
    } catch (firebaseErr: any) {
      if (firebaseErr?.message?.includes('verify your email')) {
        throw firebaseErr;
      }
      throw new Error(mapFirebaseAuthError(firebaseErr?.code, firebaseErr?.message));
    } finally {
      isAuthTransitionRef.current = false;
    }
  };

  const requestPasswordReset = async (email: string): Promise<string> => {
    const emailValidation = validateEmailAddress(email);
    if (!emailValidation.valid) {
      throw new Error(emailValidation.error || 'Please enter a valid email address.');
    }
    const cleanEmail = emailValidation.email;

    // Verify Firebase Email/Password provider is enabled before sending so disabled projects report clearly
    const apiKey = auth.app.options.apiKey;
    if (apiKey) {
      try {
        const probeRes = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: 'provider-probe@invalid.local',
              password: 'ProbePassword#123',
              returnSecureToken: true,
            }),
          }
        );
        const probeData = await probeRes.json().catch(() => ({}));
        const probeErr = probeData?.error?.message;
        if (probeErr === 'PASSWORD_LOGIN_DISABLED' || probeErr === 'OPERATION_NOT_ALLOWED') {
          throw new Error(
            'Firebase Email/Password sign-in is disabled for this project. Enable Email/Password in Firebase Console (Authentication → Sign-in method) to send password reset emails.'
          );
        }
      } catch (probeErr: any) {
        if (probeErr?.message?.includes('Firebase Email/Password sign-in is disabled')) {
          throw probeErr;
        }
      }
    }

    const appBasePath =
      import.meta.env.BASE_URL && import.meta.env.BASE_URL !== './'
        ? import.meta.env.BASE_URL
        : '/';
    const continueUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${appBasePath}` : undefined;

    try {
      if (continueUrl) {
        await sendPasswordResetEmail(auth, cleanEmail, {
          url: continueUrl,
          handleCodeInApp: true,
        });
      } else {
        await sendPasswordResetEmail(auth, cleanEmail);
      }
    } catch (err: any) {
      if (
        err?.code === 'auth/unauthorized-continue-uri' ||
        err?.code === 'auth/invalid-continue-uri'
      ) {
        await sendPasswordResetEmail(auth, cleanEmail);
      } else if (err?.code === 'auth/operation-not-allowed') {
        throw new Error(
          'Firebase Email/Password sign-in is disabled for this project. Enable it in Firebase Console → Authentication → Sign-in method.'
        );
      } else if (err?.code && !['auth/user-not-found', 'auth/invalid-email'].includes(err.code)) {
        throw new Error(mapFirebaseAuthError(err.code, err.message));
      }
    }

    return `If a Firebase Email/Password account exists for ${cleanEmail}, a password reset link has been sent. Please check your inbox and spam folder.`;
  };

  const logout = async () => {
    setAccessToken(null);
    setCurrentUserState(null);
    clearWorkspaceData();
    try {
      localStorage.removeItem('presently_active_user');
    } catch {
      // Ignore storage restrictions
    }
    try {
      await signOut(auth);
    } catch {
      // Ignore Firebase Auth cleanup error
    }
  };

  // Admin: Add / Remove Real Faculty Teachers
  const addTeacher = async (teacherInput: NewTeacherInput): Promise<User> => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrator can add faculty members.');
    }

    const cleanEmail = teacherInput.email.trim().toLowerCase();
    const cleanName = teacherInput.name.trim();
    if (!cleanName || !cleanEmail) {
      throw new Error('Teacher full name and institutional email are required.');
    }

    const existing = users.find(u => u.email.toLowerCase() === cleanEmail);
    if (existing) {
      throw new Error(`A faculty account with email "${cleanEmail}" already exists.`);
    }

    const now = new Date().toISOString();
    const newTeacher: User = {
      id: `tch-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      name: cleanName,
      email: cleanEmail,
      role: 'teacher',
      avatar: '',
      department: teacherInput.department?.trim() || 'Computer Science & Technology',
      employeeId: teacherInput.employeeId?.trim() || `BTEB-TCH-${Date.now().toString().slice(-4)}`,
      title: teacherInput.title?.trim() || 'Instructor (Computer Technology)',
      dailyClassTarget: teacherInput.dailyClassTarget || 4,
      approvalStatus: 'approved',
      registeredAt: now,
      approvedAt: now,
      approvedBy: currentUser?.email || currentUser?.name || 'Admin',
    };

    setUsers(prev => [...prev, newTeacher]);
    await syncUsersDirectoryToServer([newTeacher]);

    try {
      const cleanUser: any = { ...newTeacher };
      Object.keys(cleanUser).forEach(k => cleanUser[k] === undefined && delete cleanUser[k]);
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', newTeacher.id), cleanUser);
      const initialScope = buildTeacherScopeDocument({
        teacherId: newTeacher.id,
        assignments,
        formFillupResponsibilities,
        updatedAt: now,
        updatedBy: currentUser?.email || currentUser?.name || 'Admin',
      });
      batch.set(doc(db, 'teacherScopes', newTeacher.id), initialScope);
      await Promise.race([
        batch.commit(),
        new Promise<void>(resolve => setTimeout(resolve, 1500)),
      ]);
    } catch (e) {
      console.warn('Firestore addTeacher error:', e);
    }

    await recordAuditLog({
      action: 'faculty.teacher_added',
      category: 'faculty_allocation',
      severity: 'info',
      summary: `Added faculty member ${newTeacher.name} (${newTeacher.email})`,
      targetType: 'user',
      targetId: newTeacher.id,
      targetLabel: newTeacher.name,
      metadata: { email: newTeacher.email, department: newTeacher.department },
    });

    return newTeacher;
  };

  const deleteTeacher = async (teacherId: string): Promise<void> => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrator can remove faculty members.');
    }

    const target = users.find(u => u.id === teacherId);
    if (target && checkIsRootUser(target)) {
      throw new Error('The Root User account cannot be removed.');
    }
    if (target?.role === 'admin' && !isRootUser) {
      throw new Error('Only the Root User can remove an Administrator account.');
    }

    const teacherAssignments = assignments.filter(a => a.teacherId === teacherId);
    const teacherFormResps = formFillupResponsibilities.filter(r => r.teacherId === teacherId);
    setUsers(prev => prev.filter(u => u.id !== teacherId));
    setAssignments(prev => prev.filter(a => a.teacherId !== teacherId));
    setFormFillupResponsibilities(prev => prev.filter(r => r.teacherId !== teacherId));

    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', teacherId));
      batch.delete(doc(db, 'teacherScopes', teacherId));
      teacherAssignments.forEach(a => {
        batch.delete(doc(db, 'assignments', a.id));
      });
      teacherFormResps.forEach(r => {
        batch.delete(doc(db, 'formFillupResponsibilities', r.id));
      });
      await Promise.race([
        batch.commit(),
        new Promise<void>(resolve => setTimeout(resolve, 1500)),
      ]);
    } catch (e) {
      console.warn('Firestore deleteTeacher error:', e);
    }

    await recordAuditLog({
      action: 'faculty.teacher_deleted',
      category: 'faculty_allocation',
      severity: 'critical',
      summary: `Removed faculty account ${target?.name || teacherId} and ${teacherAssignments.length} subject allocation(s)`,
      targetType: 'user',
      targetId: teacherId,
      targetLabel: target?.name || teacherId,
      metadata: { removedAssignments: teacherAssignments.length, email: target?.email },
    });
  };

  const setUserRole = async (userId: string, nextRole: UserRole): Promise<void> => {
    const targetUser = users.find(u => u.id === userId);
    const validation = validateUserRoleChange({
      actor: currentUser,
      targetUser,
      nextRole,
    });
    if (!validation.valid || !targetUser) {
      throw new Error(validation.error || 'Unable to update user role.');
    }

    const nowIso = new Date().toISOString();
    const roleUpdatedBy = currentUser?.email || currentUser?.name || 'Root User';
    const nextTitle =
      nextRole === 'admin'
        ? !targetUser.title || targetUser.title === 'Instructor (Computer Technology)'
          ? 'Institutional Administrator'
          : targetUser.title
        : !targetUser.title || targetUser.title === 'Institutional Administrator'
          ? 'Instructor (Computer Technology)'
          : targetUser.title;

    const patch: Partial<User> = {
      role: nextRole,
      approvalStatus: 'approved',
      approvedAt: targetUser.approvedAt || nowIso,
      approvedBy: targetUser.approvedBy || roleUpdatedBy,
      roleUpdatedAt: nowIso,
      roleUpdatedBy,
      title: nextTitle,
    };

    const targetEmail = targetUser.email.trim().toLowerCase();
    const matchingUsers = users.filter(
      u => u.id === userId || u.email.trim().toLowerCase() === targetEmail
    );

    setUsers(prev =>
      prev.map(u =>
        u.id === userId || u.email.trim().toLowerCase() === targetEmail
          ? { ...u, ...patch }
          : u
      )
    );

    try {
      const batch = writeBatch(db);
      const idsToUpdate = matchingUsers.length > 0 ? matchingUsers.map(u => u.id) : [userId];
      idsToUpdate.forEach(id => {
        batch.set(doc(db, 'users', id), patch, { merge: true });
        if (nextRole === 'teacher') {
          batch.set(
            doc(db, 'teacherScopes', id),
            buildTeacherScopeDocument({
              teacherId: id,
              assignments,
              formFillupResponsibilities,
              updatedAt: nowIso,
              updatedBy: roleUpdatedBy,
            })
          );
        } else {
          batch.delete(doc(db, 'teacherScopes', id));
        }
      });
      await Promise.race([
        batch.commit(),
        new Promise<void>(resolve => setTimeout(resolve, 1500)),
      ]);
    } catch (e) {
      console.warn('Firestore setUserRole error:', e);
    }

    await recordAuditLog({
      action: 'user.role_updated',
      category: 'governance',
      severity: 'critical',
      summary: `Changed ${targetUser.name} (${targetUser.email}) role from ${targetUser.role} to ${nextRole}`,
      targetType: 'user',
      targetId: targetUser.id,
      targetLabel: targetUser.name,
      metadata: { previousRole: targetUser.role, nextRole, email: targetUser.email },
    });
  };

  const approveUserRegistration = async (userId: string): Promise<void> => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrator can approve registrations.');
    }

    const target = users.find(u => u.id === userId);
    const resolvedRole: UserRole =
      target && isPrimaryAdminEmail(target.email) ? 'admin' : 'teacher';
    const approvedAt = new Date().toISOString();
    const approvedBy = currentUser?.email || currentUser?.name || 'Admin';

    setUsers(prev =>
      prev.map(u =>
        u.id === userId
          ? { ...u, role: resolvedRole, approvalStatus: 'approved', approvedAt, approvedBy }
          : u
      )
    );

    try {
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'users', userId),
        {
          role: resolvedRole,
          approvalStatus: 'approved',
          approvedAt,
          approvedBy,
        },
        { merge: true }
      );
      if (resolvedRole === 'teacher') {
        batch.set(
          doc(db, 'teacherScopes', userId),
          buildTeacherScopeDocument({
            teacherId: userId,
            assignments,
            formFillupResponsibilities,
            updatedAt: approvedAt,
            updatedBy: approvedBy,
          })
        );
      }
      await Promise.race([
        batch.commit(),
        new Promise<void>(resolve => setTimeout(resolve, 1500)),
      ]);
    } catch (e) {
      console.warn('Firestore approveUserRegistration error:', e);
    }

    await recordAuditLog({
      action: 'user.registration_approved',
      category: 'governance',
      severity: 'info',
      summary: `Approved registration for ${target?.name || userId} as ${resolvedRole}`,
      targetType: 'user',
      targetId: userId,
      targetLabel: target?.name || userId,
      metadata: { email: target?.email, resolvedRole },
    });
  };

  const rejectUserRegistration = async (userId: string, removeRecord = false): Promise<void> => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrator can decline registrations.');
    }

    const target = users.find(u => u.id === userId);
    if (target && checkIsRootUser(target)) {
      throw new Error('The Root User account cannot be declined or removed.');
    }

    if (removeRecord) {
      setUsers(prev => prev.filter(u => u.id !== userId));
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'users', userId));
        batch.delete(doc(db, 'teacherScopes', userId));
        await Promise.race([
          batch.commit(),
          new Promise<void>(resolve => setTimeout(resolve, 1500)),
        ]);
      } catch (e) {
        console.warn('Firestore delete rejected user error:', e);
      }
      await recordAuditLog({
        action: 'user.registration_rejected',
        category: 'governance',
        severity: 'warning',
        summary: `Declined and removed registration record for ${target?.name || userId}`,
        targetType: 'user',
        targetId: userId,
        targetLabel: target?.name || userId,
        metadata: { email: target?.email, removeRecord: true },
      });
      return;
    }

    setUsers(prev =>
      prev.map(u =>
        u.id === userId
          ? { ...u, approvalStatus: 'rejected' }
          : u
      )
    );

    try {
      await Promise.race([
        setDoc(
          doc(db, 'users', userId),
          { approvalStatus: 'rejected' },
          { merge: true }
        ),
        new Promise<void>(resolve => setTimeout(resolve, 1500)),
      ]);
    } catch (e) {
      console.warn('Firestore rejectUserRegistration error:', e);
    }

    await recordAuditLog({
      action: 'user.registration_rejected',
      category: 'governance',
      severity: 'warning',
      summary: `Declined pending registration request for ${target?.name || userId}`,
      targetType: 'user',
      targetId: userId,
      targetLabel: target?.name || userId,
      metadata: { email: target?.email, removeRecord: false },
    });
  };

  // Admin: Assign Subject Part (Theory or Practical) to Teacher — Theory & Practical are tracked separately (can share or use different teachers)
  const assignSubjectToTeacher = async (
    subjectId: string,
    teacherId: string,
    classId: string,
    part: SubjectPart = 'theory'
  ) => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrators can assign subjects.');
    }
    const validation = validateSubjectPartAssignment(assignments, subjectId, classId, part, teacherId);
    if (!validation.valid) {
      throw new Error(validation.error || 'Invalid subject part assignment.');
    }

    const deterministicId = `bteb-asg-${subjectId}-${classId}-${part}`;
    const newAsg: SubjectAssignment = {
      id: deterministicId,
      subjectId,
      teacherId,
      classId,
      part,
      academicYear: '2026-2027',
      assignedAt: new Date().toISOString().split('T')[0],
    };

    const replacedAssignments = assignments.filter(
      a => a.subjectId === subjectId && a.classId === classId && (a.part || 'theory') === part
    );
    const nextAssignments = [
      ...assignments.filter(
        a => !(a.subjectId === subjectId && a.classId === classId && (a.part || 'theory') === part)
      ),
      newAsg,
    ];

    setAssignments(nextAssignments);

    try {
      const batch = writeBatch(db);
      replacedAssignments
        .filter(oldAsg => oldAsg.id !== deterministicId)
        .forEach(oldAsg => {
          batch.delete(doc(db, 'assignments', oldAsg.id));
        });
      batch.set(doc(db, 'assignments', newAsg.id), newAsg);

      const affectedTeachers = new Set<string>([
        teacherId,
        ...replacedAssignments.map(a => a.teacherId).filter(Boolean),
      ]);
      const nowIso = new Date().toISOString();
      const updatedBy = currentUser?.email || currentUser?.name || 'Admin';
      affectedTeachers.forEach(tid => {
        batch.set(
          doc(db, 'teacherScopes', tid),
          buildTeacherScopeDocument({
            teacherId: tid,
            assignments: nextAssignments,
            formFillupResponsibilities,
            updatedAt: nowIso,
            updatedBy,
          })
        );
      });

      await batch.commit();
    } catch (e) {
      console.warn('Firestore assignment sync error:', e);
    }

    const subj = subjects.find(s => s.id === subjectId);
    const tch = users.find(u => u.id === teacherId);
    const cls = classes.find(c => c.id === classId);
    await recordAuditLog({
      action: 'allocation.subject_assigned',
      category: 'faculty_allocation',
      severity: 'info',
      summary: `Assigned ${subj?.code || subjectId} (${part}) to ${tch?.name || teacherId} for ${cls?.semester || ''} Semester`,
      targetType: 'assignment',
      targetId: newAsg.id,
      targetLabel: `${subj?.code || subjectId} · ${part}`,
      subjectId,
      subjectCode: subj?.code,
      part,
      classId,
      semester: cls?.semester || subj?.semester,
      metadata: { teacherId, teacherName: tch?.name },
    });
  };

  const unassignSubject = async (assignmentId: string) => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrators can remove subject assignments.');
    }
    const targetAsg = assignments.find(a => a.id === assignmentId);
    const nextAssignments = assignments.filter(a => a.id !== assignmentId);
    setAssignments(nextAssignments);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'assignments', assignmentId));
      if (targetAsg?.teacherId) {
        batch.set(
          doc(db, 'teacherScopes', targetAsg.teacherId),
          buildTeacherScopeDocument({
            teacherId: targetAsg.teacherId,
            assignments: nextAssignments,
            formFillupResponsibilities,
            updatedAt: new Date().toISOString(),
            updatedBy: currentUser?.email || currentUser?.name || 'Admin',
          })
        );
      }
      await batch.commit();
    } catch (e) {
      console.warn('Firestore unassign sync error:', e);
    }
    if (targetAsg) {
      const subj = subjects.find(s => s.id === targetAsg.subjectId);
      const tch = users.find(u => u.id === targetAsg.teacherId);
      const cls = classes.find(c => c.id === targetAsg.classId);
      await recordAuditLog({
        action: 'allocation.subject_unassigned',
        category: 'faculty_allocation',
        severity: 'warning',
        summary: `Unassigned ${subj?.code || targetAsg.subjectId} (${targetAsg.part}) from ${tch?.name || targetAsg.teacherId}`,
        targetType: 'assignment',
        targetId: assignmentId,
        targetLabel: `${subj?.code || targetAsg.subjectId} · ${targetAsg.part}`,
        subjectId: targetAsg.subjectId,
        subjectCode: subj?.code,
        part: targetAsg.part,
        classId: targetAsg.classId,
        semester: cls?.semester || subj?.semester,
      });
    }
  };

  const createSubject = async (newSub: Omit<Subject, 'id'>) => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrators can create curriculum subjects.');
    }
    const subject: Subject = {
      ...newSub,
      id: `bteb-${newSub.code}`,
      curriculum: 'BTEB Probidhan 2022',
      technology: 'Computer Science and Technology (85)',
    };

    setSubjects(prev => [...prev, subject]);

    try {
      await setDoc(doc(db, 'subjects', subject.id), subject);
    } catch (e) {
      console.warn('Firestore subject write:', e);
    }

    await recordAuditLog({
      action: 'catalog.subject_created',
      category: 'faculty_allocation',
      severity: 'info',
      summary: `Added curriculum subject ${subject.code} — ${subject.name} (${subject.semester} Semester)`,
      targetType: 'subject',
      targetId: subject.id,
      targetLabel: `${subject.code} · ${subject.name}`,
      subjectId: subject.id,
      subjectCode: subject.code,
      classId: subject.classId,
      semester: subject.semester,
      metadata: { credits: subject.credits },
    });

    return subject;
  };

  // Admin ONLY: Bulk Import Students
  const bulkImportStudents = async (classId: string, newStudents: Omit<Student, 'id'>[]) => {
    if (!canImportStudents) {
      throw new Error('Access Denied: Student bulk import is restricted to Administrator role.');
    }

    const targetClass = classes.find(c => c.id === classId);
    const timestamp = Date.now();
    const createdList: Student[] = newStudents.map((s, idx) => {
      const { session, admissionYear } = normalizeStudentSessionFields({
        session: s.session,
        admissionYear: s.admissionYear,
      });
      return {
        ...s,
        id: `stu-${s.rollNumber || timestamp + '-' + idx}`,
        classId,
        semester: s.semester || targetClass?.semester,
        session,
        admissionYear,
        status: 'active',
        avatar: s.avatar || '',
      };
    });

    setStudents(prev => {
      const newRolls = new Set(createdList.map(item => item.rollNumber.toLowerCase()));
      const filtered = prev.filter(existing => !(existing.classId === classId && newRolls.has(existing.rollNumber.toLowerCase())));
      return [...filtered, ...createdList];
    });

    try {
      const batch = writeBatch(db);
      createdList.forEach(stu => {
        const cleanStu: any = { ...stu };
        Object.keys(cleanStu).forEach(k => cleanStu[k] === undefined && delete cleanStu[k]);
        batch.set(doc(db, 'students', stu.id), cleanStu);
      });
      await Promise.race([
        batch.commit(),
        new Promise<void>(resolve => setTimeout(resolve, 1500)),
      ]);
    } catch (e) {
      console.warn('Firestore batch student import:', e);
    }

    await recordAuditLog({
      action: 'student.bulk_imported',
      category: 'student_roster',
      severity: 'warning',
      summary: `Bulk imported ${createdList.length} student record(s) into ${targetClass?.semester || ''} Semester (${targetClass?.section || classId})`,
      targetType: 'class',
      targetId: classId,
      targetLabel: targetClass ? `${targetClass.semester} Sem · ${targetClass.section}` : classId,
      classId,
      semester: targetClass?.semester,
      metadata: { importedCount: createdList.length },
    });

    return createdList.length;
  };

  const addStudent = async (stu: Omit<Student, 'id'>) => {
    if (!canImportStudents) {
      throw new Error('Access Denied: Only Admin can enroll students.');
    }

    const targetClass = classes.find(c => c.id === stu.classId);
    const { session, admissionYear } = normalizeStudentSessionFields({
      session: stu.session,
      admissionYear: stu.admissionYear,
    });

    const newStudent: Student = {
      ...stu,
      id: `stu-${stu.rollNumber || Date.now()}`,
      semester: stu.semester || targetClass?.semester,
      session,
      admissionYear,
      status: 'active',
    };

    setStudents(prev => [...prev, newStudent]);

    try {
      const cleanStu: any = { ...newStudent };
      Object.keys(cleanStu).forEach(k => cleanStu[k] === undefined && delete cleanStu[k]);
      await setDoc(doc(db, 'students', newStudent.id), cleanStu);
    } catch (e) {
      console.warn('Firestore add student:', e);
    }

    await recordAuditLog({
      action: 'student.enrolled',
      category: 'student_roster',
      severity: 'info',
      summary: `Enrolled student ${newStudent.name} (Roll ${newStudent.rollNumber}) in ${newStudent.semester || ''} Semester`,
      targetType: 'student',
      targetId: newStudent.id,
      targetLabel: `${newStudent.rollNumber} · ${newStudent.name}`,
      classId: newStudent.classId,
      semester: newStudent.semester,
      metadata: { rollNumber: newStudent.rollNumber, session: newStudent.session },
    });

    return newStudent;
  };

  const updateStudent = async (stu: Student) => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrators can update official student profile records.');
    }
    const { session, admissionYear } = normalizeStudentSessionFields({
      session: stu.session,
      admissionYear: stu.admissionYear,
    });
    const normalizedStu: Student = {
      ...stu,
      session,
      admissionYear,
    };
    const cleanStu: any = { ...normalizedStu };
    Object.keys(cleanStu).forEach(k => cleanStu[k] === undefined && delete cleanStu[k]);
    setStudents(prev => prev.map(s => (s.id === normalizedStu.id ? normalizedStu : s)));
    try {
      await setDoc(doc(db, 'students', normalizedStu.id), cleanStu, { merge: true });
    } catch (e) {
      console.warn('Firestore update student:', e);
    }

    await recordAuditLog({
      action: 'student.profile_updated',
      category: 'student_roster',
      severity: 'info',
      summary: `Updated student record for ${normalizedStu.name} (Roll ${normalizedStu.rollNumber})`,
      targetType: 'student',
      targetId: normalizedStu.id,
      targetLabel: `${normalizedStu.rollNumber} · ${normalizedStu.name}`,
      classId: normalizedStu.classId,
      semester: normalizedStu.semester,
      metadata: { status: normalizedStu.status },
    });
  };

  const promoteStudents = async (
    sourceClassId: string,
    studentIds: string[],
    targetClassId: string | null
  ): Promise<PromotionPlanResult> => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrators can promote students to the next semester.');
    }
    const sourceClass = classes.find(c => c.id === sourceClassId);
    if (!sourceClass) {
      throw new Error('Source semester class could not be found.');
    }
    const targetClass = targetClassId ? classes.find(c => c.id === targetClassId) || null : null;
    if (targetClassId && !targetClass) {
      throw new Error('Destination semester class could not be found.');
    }

    const plan = buildPromotedStudentsPlan({
      allStudents: students,
      selectedStudentIds: studentIds,
      sourceClass,
      targetClass,
      promotedBy: currentUser?.email || currentUser?.name,
    });

    if (plan.promotedStudents.length === 0) {
      return plan;
    }

    const updatedMap = new Map(plan.promotedStudents.map(s => [s.id, s]));
    setStudents(prev => prev.map(s => updatedMap.get(s.id) || s));

    try {
      const batch = writeBatch(db);
      plan.promotedStudents.forEach(stu => {
        const cleanStu: any = { ...stu };
        Object.keys(cleanStu).forEach(k => cleanStu[k] === undefined && delete cleanStu[k]);
        batch.set(doc(db, 'students', stu.id), cleanStu, { merge: true });
      });
      await Promise.race([
        batch.commit(),
        new Promise<void>(resolve => setTimeout(resolve, 1500)),
      ]);
    } catch (e) {
      console.warn('Firestore student promotion commit:', e);
    }

    await recordAuditLog({
      action: 'student.semester_promoted',
      category: 'student_roster',
      severity: 'warning',
      summary: `Promoted ${plan.promotedStudents.length} student(s) from ${sourceClass.semester} to ${targetClass ? targetClass.semester : 'Graduated/Alumni'}`,
      targetType: 'class',
      targetId: targetClass?.id || sourceClass.id,
      targetLabel: `${sourceClass.semester} → ${targetClass?.semester || 'Alumni'}`,
      classId: targetClass?.id || sourceClass.id,
      semester: targetClass?.semester || sourceClass.semester,
      metadata: { promotedCount: plan.promotedStudents.length, sourceClassId },
    });

    return plan;
  };

  const deleteStudent = async (studentId: string) => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Admin can delete students.');
    }
    const targetStu = students.find(s => s.id === studentId);
    setStudents(prev => prev.filter(s => s.id !== studentId));
    try {
      await deleteDoc(doc(db, 'students', studentId));
    } catch (e) {
      console.warn(e);
    }

    await recordAuditLog({
      action: 'student.deleted',
      category: 'student_roster',
      severity: 'critical',
      summary: `Deleted student profile ${targetStu ? `${targetStu.name} (Roll ${targetStu.rollNumber})` : studentId}`,
      targetType: 'student',
      targetId: studentId,
      targetLabel: targetStu ? `${targetStu.rollNumber} · ${targetStu.name}` : studentId,
      classId: targetStu?.classId,
      semester: targetStu?.semester,
    });
  };

  // Teacher / Admin: Create or Edit Roll Call Attendance Session
  const saveAttendanceSession = async (
    sessionDetails: {
      id?: string;
      subjectId: string;
      classId: string;
      teacherId: string;
      part?: SubjectPart;
      date: string;
      timeSlot?: string;
      topic?: string;
    },
    studentStatuses: Record<string, RollCallDraftEntry>
  ) => {
    if (!currentUser) {
      throw new Error('Authentication required to save attendance.');
    }

    const todayStr = new Date().toISOString().split('T')[0];
    if (!sessionDetails.date) {
      throw new Error('Validation Error: Session date is required.');
    }
    if (sessionDetails.date > todayStr) {
      throw new Error(`Validation Error: Attendance cannot be taken for tomorrow or future dates (${sessionDetails.date}). Please select today (${todayStr}) or a previous class date.`);
    }

    const resolvedPart: SubjectPart = sessionDetails.part || 'theory';

    // Match explicit session being edited, or fall back to existing session on same subject/part/date to avoid duplicates
    const explicitExisting = sessionDetails.id
      ? sessions.find(s => s.id === sessionDetails.id)
      : undefined;
    const sameDateExisting = sessions.find(
      s =>
        s.subjectId === sessionDetails.subjectId &&
        (s.part || 'theory') === resolvedPart &&
        s.date === sessionDetails.date
    );

    if (explicitExisting) {
      const collision = findConflictingSessionOnDate(sessions, {
        subjectId: sessionDetails.subjectId,
        part: resolvedPart,
        date: sessionDetails.date,
        excludeSessionId: explicitExisting.id,
      });
      if (collision) {
        throw new Error(
          `An attendance session for this course part already exists on ${sessionDetails.date}. Open that session directly to edit it.`
        );
      }
    }

    const existingSession = explicitExisting || sameDateExisting;

    if (existingSession) {
      if (!canEditAttendanceSession(currentUser, existingSession, assignments)) {
        throw new Error('Access Denied: You do not have permission to edit this attendance session.');
      }
    } else if (!isAdmin) {
      const hasAssignment = assignments.some(
        a =>
          a.teacherId === currentUser.id &&
          a.subjectId === sessionDetails.subjectId &&
          (a.part || 'theory') === resolvedPart
      );
      if (!hasAssignment) {
        throw new Error('Access Denied: You can only record attendance for your assigned course parts.');
      }
    }

    const classStudents = getClassStudents(sessionDetails.classId);
    const existingRecords = existingSession ? getSessionRecords(existingSession.id) : [];
    const targetStudents = buildSessionEditRoster(classStudents, existingRecords, students);
    const targetClass = classes.find(c => c.id === sessionDetails.classId);

    const { session: newSession, records: newRecords, removedRecordIds } = buildUpdatedSessionPayload({
      existingSession,
      existingRecords,
      sessionDetails: {
        ...sessionDetails,
        part: resolvedPart,
        academicYear: targetClass?.academicYear,
      },
      targetStudents,
      draftStatuses: studentStatuses,
      actor: currentUser,
    });

    const removedSet = new Set(removedRecordIds);
    setSessions(prev => {
      const filtered = prev.filter(s => s.id !== newSession.id);
      return [newSession, ...filtered];
    });

    setRecords(prev => {
      const filtered = prev.filter(r => r.sessionId !== newSession.id && !removedSet.has(r.id));
      return [...filtered, ...newRecords];
    });

    if (!isDevPreview) {
      try {
        const batch = writeBatch(db);
        const cleanSession: Record<string, unknown> = { ...newSession };
        Object.keys(cleanSession).forEach(k => cleanSession[k] === undefined && delete cleanSession[k]);
        batch.set(doc(db, 'sessions', newSession.id), cleanSession);
        removedRecordIds.forEach(remId => {
          batch.delete(doc(db, 'records', remId));
        });
        newRecords.forEach(r => {
          const cleanRec: Record<string, unknown> = { ...r };
          Object.keys(cleanRec).forEach(k => cleanRec[k] === undefined && delete cleanRec[k]);
          batch.set(doc(db, 'records', r.id), cleanRec);
        });
        await Promise.race([
          batch.commit(),
          new Promise<void>(resolve => setTimeout(resolve, 2500)),
        ]);
      } catch (e) {
        console.warn('Firestore attendance commit:', e);
      }
    }

    const subj = subjects.find(s => s.id === newSession.subjectId);
    const cls = classes.find(c => c.id === newSession.classId);
    await recordAuditLog({
      action: existingSession ? 'attendance.session_updated' : 'attendance.session_recorded',
      category: 'attendance',
      severity: existingSession ? 'warning' : 'info',
      summary: `${existingSession ? 'Updated' : 'Recorded'} ${resolvedPart === 'practical' ? 'Practical' : 'Theory'} roll call for ${subj?.code || newSession.subjectId} on ${newSession.date} (${newSession.presentCount}P/${newSession.absentCount}A/${newSession.lateCount}L)`,
      targetType: 'session',
      targetId: newSession.id,
      targetLabel: `${subj?.code || newSession.subjectId} · ${newSession.date}`,
      subjectId: newSession.subjectId,
      subjectCode: subj?.code,
      part: resolvedPart,
      classId: newSession.classId,
      semester: cls?.semester || subj?.semester,
      metadata: {
        date: newSession.date,
        presentCount: newSession.presentCount,
        absentCount: newSession.absentCount,
        lateCount: newSession.lateCount,
        excusedCount: newSession.excusedCount,
        totalStudents: newSession.totalStudents,
      },
    });

    return newSession;
  };

  // Teacher / Admin: Quick single-student record edit with automatic session summary recalculation
  const updateStudentSessionRecord = async (
    sessionId: string,
    studentId: string,
    status: AttendanceStatus,
    remarks?: string
  ): Promise<AttendanceSession> => {
    if (!currentUser) {
      throw new Error('Authentication required to edit attendance records.');
    }

    const targetSession = sessions.find(s => s.id === sessionId);
    if (!targetSession) {
      throw new Error('Attendance session could not be found.');
    }

    if (!canEditAttendanceSession(currentUser, targetSession, assignments)) {
      throw new Error('Access Denied: You do not have permission to edit this attendance record.');
    }

    const sessionRecords = records.filter(r => r.sessionId === sessionId);
    const { updatedSession, updatedRecord } = buildSingleRecordUpdatePlan({
      session: targetSession,
      sessionRecords,
      studentId,
      status,
      remarks,
      actor: currentUser,
    });

    setSessions(prev => prev.map(s => (s.id === sessionId ? updatedSession : s)));
    setRecords(prev => {
      const exists = prev.some(r => r.id === updatedRecord.id);
      if (exists) {
        return prev.map(r => (r.id === updatedRecord.id ? updatedRecord : r));
      }
      return [...prev, updatedRecord];
    });

    if (!isDevPreview) {
      try {
        const batch = writeBatch(db);
        const cleanSession: Record<string, unknown> = { ...updatedSession };
        Object.keys(cleanSession).forEach(k => cleanSession[k] === undefined && delete cleanSession[k]);
        const cleanRecord: Record<string, unknown> = { ...updatedRecord };
        Object.keys(cleanRecord).forEach(k => cleanRecord[k] === undefined && delete cleanRecord[k]);
        batch.set(doc(db, 'sessions', updatedSession.id), cleanSession);
        batch.set(doc(db, 'records', updatedRecord.id), cleanRecord);
        await Promise.race([
          batch.commit(),
          new Promise<void>(resolve => setTimeout(resolve, 2500)),
        ]);
      } catch (e) {
        console.warn('Firestore single record attendance update:', e);
      }
    }

    const subj = subjects.find(s => s.id === targetSession.subjectId);
    const cls = classes.find(c => c.id === targetSession.classId);
    const stu = students.find(s => s.id === studentId);
    await recordAuditLog({
      action: 'attendance.record_edited',
      category: 'attendance',
      severity: 'warning',
      summary: `Edited ${stu?.name || studentId} attendance to "${status}" in ${subj?.code || targetSession.subjectId} (${targetSession.date})`,
      targetType: 'attendance_record',
      targetId: updatedRecord.id,
      targetLabel: stu ? `${stu.rollNumber} · ${stu.name}` : studentId,
      subjectId: targetSession.subjectId,
      subjectCode: subj?.code,
      part: targetSession.part || 'theory',
      classId: targetSession.classId,
      semester: cls?.semester || subj?.semester,
      metadata: { sessionDate: targetSession.date, newStatus: status, remarks: remarks || '' },
    });

    return updatedSession;
  };

  const getSessionByDate = (subjectId: string, date: string, part?: SubjectPart) => {
    if (part) {
      return sessions.find(
        s => s.subjectId === subjectId && s.date === date && (s.part || 'theory') === part
      );
    }
    return sessions.find(s => s.subjectId === subjectId && s.date === date);
  };

  const getSessionRecords = (sessionId: string) => {
    return records.filter(r => r.sessionId === sessionId);
  };

  // Coursework & Student Evaluation actions
  const createCourseworkAssignment = async (input: {
    title: string;
    description?: string;
    subjectId: string;
    classId: string;
    part: SubjectPart;
    assignedDate: string;
    dueDate: string;
    maxMarks: number;
    taskType?: CourseworkTaskType;
    projectMode?: ProjectMode;
    markingMode?: ProjectMarkingMode;
    projectGroups?: ProjectGroup[];
  }): Promise<CourseworkAssignment> => {
    if (!currentUser) {
      throw new Error('Authentication required to create coursework assignments.');
    }

    if (!isAdmin) {
      const hasAssignment = assignments.some(
        a =>
          a.teacherId === currentUser.id &&
          a.subjectId === input.subjectId &&
          a.classId === input.classId &&
          (a.part || 'theory') === input.part
      );
      if (!hasAssignment) {
        throw new Error('Access Denied: You can only create assignments for your assigned subject parts.');
      }
    }

    const resolvedTaskType: CourseworkTaskType = input.taskType === 'project' ? 'project' : 'assignment';
    const resolvedProjectMode: ProjectMode | undefined =
      resolvedTaskType === 'project'
        ? input.projectMode === 'group'
          ? 'group'
          : 'individual'
        : undefined;
    const resolvedMarkingMode: ProjectMarkingMode | undefined =
      resolvedTaskType === 'project'
        ? resolvedProjectMode === 'group'
          ? input.markingMode === 'individual'
            ? 'individual'
            : 'group'
          : 'individual'
        : undefined;
    const cleanedGroups =
      resolvedTaskType === 'project' && resolvedProjectMode === 'group' && input.projectGroups
        ? sanitizeProjectGroups(input.projectGroups)
        : undefined;

    const validation = validateCourseworkInput({
      ...input,
      taskType: resolvedTaskType,
      projectMode: resolvedProjectMode,
      markingMode: resolvedMarkingMode,
      projectGroups: cleanedGroups,
    });
    if (!validation.valid) {
      throw new Error(validation.error || 'Invalid coursework assignment details.');
    }

    const newCoursework: CourseworkAssignment = {
      id: `cw-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      title: input.title.trim(),
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
      subjectId: input.subjectId,
      classId: input.classId,
      part: input.part,
      scopeKey: buildPartScopeKey(input.subjectId, input.classId, input.part),
      teacherId: currentUser.id,
      assignedDate: input.assignedDate,
      dueDate: input.dueDate,
      maxMarks: Number(input.maxMarks),
      ...(resolvedTaskType === 'project'
        ? {
            taskType: 'project' as const,
            projectMode: resolvedProjectMode,
            markingMode: resolvedMarkingMode,
            ...(resolvedProjectMode === 'group' ? { projectGroups: cleanedGroups || [] } : {}),
          }
        : { taskType: 'assignment' as const }),
      createdAt: new Date().toISOString(),
    };

    setCourseworkAssignments(prev => [newCoursework, ...prev]);

    try {
      const cleanDoc: Record<string, unknown> = { ...newCoursework };
      Object.keys(cleanDoc).forEach(k => cleanDoc[k] === undefined && delete cleanDoc[k]);
      await setDoc(doc(db, 'courseworkAssignments', newCoursework.id), cleanDoc);
    } catch (e) {
      console.warn('Firestore createCourseworkAssignment sync:', e);
    }

    const subj = subjects.find(s => s.id === newCoursework.subjectId);
    const cls = classes.find(c => c.id === newCoursework.classId);
    const kindLabel =
      resolvedTaskType === 'project'
        ? `${resolvedProjectMode} project (${resolvedMarkingMode} marking)`
        : 'assignment';
    await recordAuditLog({
      action: 'coursework.assignment_created',
      category: 'coursework',
      severity: 'info',
      summary: `Created ${kindLabel} "${newCoursework.title}" for ${subj?.code || newCoursework.subjectId} (${newCoursework.part}, max ${newCoursework.maxMarks})`,
      targetType: 'coursework',
      targetId: newCoursework.id,
      targetLabel: newCoursework.title,
      subjectId: newCoursework.subjectId,
      subjectCode: subj?.code,
      part: newCoursework.part,
      classId: newCoursework.classId,
      semester: cls?.semester || subj?.semester,
      metadata: {
        dueDate: newCoursework.dueDate,
        maxMarks: newCoursework.maxMarks,
        taskType: resolvedTaskType,
        ...(resolvedProjectMode ? { projectMode: resolvedProjectMode } : {}),
        ...(resolvedMarkingMode ? { markingMode: resolvedMarkingMode } : {}),
        ...(cleanedGroups ? { groupCount: cleanedGroups.length } : {}),
      },
    });

    return newCoursework;
  };

  const updateCourseworkAssignment = async (
    courseworkId: string,
    updates: {
      title?: string;
      description?: string;
      assignedDate?: string;
      dueDate?: string;
      maxMarks?: number;
      taskType?: CourseworkTaskType;
      projectMode?: ProjectMode;
      markingMode?: ProjectMarkingMode;
      projectGroups?: ProjectGroup[];
    }
  ): Promise<CourseworkAssignment> => {
    if (!currentUser) {
      throw new Error('Authentication required to update coursework assignments.');
    }

    const existing = courseworkAssignments.find(cw => cw.id === courseworkId);
    if (!existing) {
      throw new Error('Selected assignment or project no longer exists.');
    }

    if (!isAdmin) {
      const hasAssignment = assignments.some(
        a =>
          a.teacherId === currentUser.id &&
          a.subjectId === existing.subjectId &&
          a.classId === existing.classId &&
          (a.part || 'theory') === existing.part
      );
      if (!hasAssignment || existing.teacherId !== currentUser.id) {
        throw new Error('Access Denied: Only the creator teacher or admin can update this task.');
      }
    }

    const nextTaskType: CourseworkTaskType =
      updates.taskType !== undefined ? updates.taskType : existing.taskType || 'assignment';
    const nextProjectMode: ProjectMode | undefined =
      nextTaskType === 'project'
        ? (updates.projectMode !== undefined ? updates.projectMode : existing.projectMode) === 'group'
          ? 'group'
          : 'individual'
        : undefined;
    const nextMarkingMode: ProjectMarkingMode | undefined =
      nextTaskType === 'project'
        ? nextProjectMode === 'group'
          ? (updates.markingMode !== undefined ? updates.markingMode : existing.markingMode) === 'individual'
            ? 'individual'
            : 'group'
          : 'individual'
        : undefined;
    const nextGroups =
      nextTaskType === 'project' && nextProjectMode === 'group'
        ? sanitizeProjectGroups(
            updates.projectGroups !== undefined ? updates.projectGroups : existing.projectGroups || []
          )
        : undefined;

    const mergedValidation = validateCourseworkInput({
      title: updates.title !== undefined ? updates.title : existing.title,
      subjectId: existing.subjectId,
      classId: existing.classId,
      part: existing.part,
      assignedDate: updates.assignedDate !== undefined ? updates.assignedDate : existing.assignedDate,
      dueDate: updates.dueDate !== undefined ? updates.dueDate : existing.dueDate,
      maxMarks: updates.maxMarks !== undefined ? Number(updates.maxMarks) : existing.maxMarks,
      taskType: nextTaskType,
      projectMode: nextProjectMode,
      markingMode: nextMarkingMode,
      projectGroups: nextGroups,
    });
    if (!mergedValidation.valid) {
      throw new Error(mergedValidation.error || 'Invalid coursework update.');
    }

    const nextDescription =
      updates.description !== undefined ? updates.description.trim() : existing.description?.trim();
    const updated: CourseworkAssignment = {
      id: existing.id,
      title: (updates.title !== undefined ? updates.title : existing.title).trim(),
      ...(nextDescription ? { description: nextDescription } : {}),
      subjectId: existing.subjectId,
      classId: existing.classId,
      part: existing.part,
      scopeKey: existing.scopeKey || buildPartScopeKey(existing.subjectId, existing.classId, existing.part),
      teacherId: existing.teacherId,
      assignedDate: updates.assignedDate !== undefined ? updates.assignedDate : existing.assignedDate,
      dueDate: updates.dueDate !== undefined ? updates.dueDate : existing.dueDate,
      maxMarks: updates.maxMarks !== undefined ? Number(updates.maxMarks) : existing.maxMarks,
      ...(nextTaskType === 'project'
        ? {
            taskType: 'project' as const,
            projectMode: nextProjectMode,
            markingMode: nextMarkingMode,
            ...(nextProjectMode === 'group' ? { projectGroups: nextGroups || [] } : {}),
          }
        : { taskType: 'assignment' as const }),
      createdAt: existing.createdAt,
    };

    setCourseworkAssignments(prev => prev.map(cw => (cw.id === courseworkId ? updated : cw)));

    try {
      const cleanDoc: Record<string, unknown> = { ...updated };
      Object.keys(cleanDoc).forEach(k => cleanDoc[k] === undefined && delete cleanDoc[k]);
      await setDoc(doc(db, 'courseworkAssignments', courseworkId), cleanDoc);
    } catch (e) {
      console.warn('Firestore updateCourseworkAssignment sync:', e);
    }

    const subj = subjects.find(s => s.id === updated.subjectId);
    const cls = classes.find(c => c.id === updated.classId);
    await recordAuditLog({
      action: 'coursework.assignment_updated',
      category: 'coursework',
      severity: 'info',
      summary: `Updated "${updated.title}" (${nextTaskType}${nextProjectMode ? ` · ${nextProjectMode}` : ''}${nextMarkingMode ? ` · ${nextMarkingMode} marking` : ''})`,
      targetType: 'coursework',
      targetId: updated.id,
      targetLabel: updated.title,
      subjectId: updated.subjectId,
      subjectCode: subj?.code,
      part: updated.part,
      classId: updated.classId,
      semester: cls?.semester || subj?.semester,
      metadata: {
        taskType: nextTaskType,
        ...(nextProjectMode ? { projectMode: nextProjectMode } : {}),
        ...(nextMarkingMode ? { markingMode: nextMarkingMode } : {}),
        ...(nextGroups ? { groupCount: nextGroups.length } : {}),
      },
    });

    return updated;
  };

  const deleteCourseworkAssignment = async (courseworkId: string): Promise<void> => {
    if (!currentUser) {
      throw new Error('Authentication required.');
    }

    const target = courseworkAssignments.find(cw => cw.id === courseworkId);
    if (!target) return;

    if (!isAdmin) {
      const hasAccess = assignments.some(
        a =>
          a.teacherId === currentUser.id &&
          a.subjectId === target.subjectId &&
          a.classId === target.classId &&
          (a.part || 'theory') === target.part
      );
      if (!hasAccess) {
        throw new Error('Access Denied: You cannot delete an assignment from an unassigned course.');
      }
    }

    const matchingEvaluations = studentEvaluations.filter(ev => ev.courseworkId === courseworkId);
    setCourseworkAssignments(prev => prev.filter(cw => cw.id !== courseworkId));
    setStudentEvaluations(prev => prev.filter(ev => ev.courseworkId !== courseworkId));

    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'courseworkAssignments', courseworkId));
      matchingEvaluations.forEach(ev => {
        batch.delete(doc(db, 'studentEvaluations', ev.id));
      });
      await batch.commit();
    } catch (e) {
      console.warn('Firestore deleteCourseworkAssignment sync:', e);
    }

    const subj = subjects.find(s => s.id === target.subjectId);
    const cls = classes.find(c => c.id === target.classId);
    await recordAuditLog({
      action: 'coursework.assignment_deleted',
      category: 'coursework',
      severity: 'warning',
      summary: `Deleted assignment "${target.title}" and ${matchingEvaluations.length} student evaluation(s)`,
      targetType: 'coursework',
      targetId: courseworkId,
      targetLabel: target.title,
      subjectId: target.subjectId,
      subjectCode: subj?.code,
      part: target.part,
      classId: target.classId,
      semester: cls?.semester || subj?.semester,
      metadata: { removedEvaluations: matchingEvaluations.length },
    });
  };

  const saveStudentEvaluations = async (
    courseworkId: string,
    entries: Array<{
      studentId: string;
      status: AssignmentSubmissionStatus;
      marksObtained?: number | null;
      feedback?: string;
      groupId?: string | null;
    }>
  ): Promise<void> => {
    if (!currentUser) {
      throw new Error('Authentication required to evaluate students.');
    }

    const coursework = courseworkAssignments.find(cw => cw.id === courseworkId);
    if (!coursework) {
      throw new Error('Selected assignment no longer exists.');
    }

    if (!isAdmin) {
      const hasAccess = assignments.some(
        a =>
          a.teacherId === currentUser.id &&
          a.subjectId === coursework.subjectId &&
          a.classId === coursework.classId &&
          (a.part || 'theory') === coursework.part
      );
      if (!hasAccess) {
        throw new Error('Access Denied: You can only evaluate students in your assigned courses.');
      }
    }

    for (const entry of entries) {
      const check = validateEvaluationScore(entry.marksObtained, coursework.maxMarks);
      if (!check.valid) {
        throw new Error(check.error || 'Invalid evaluation marks.');
      }
    }

    const nowIso = new Date().toISOString();
    const evalScopeKey = buildPartScopeKey(coursework.subjectId, coursework.classId, coursework.part);
    const updatedEvaluations: StudentAssignmentEvaluation[] = entries.map(entry => {
      const evalId = `eval-${courseworkId}-${entry.studentId}`;
      const existingEval = studentEvaluations.find(ev => ev.id === evalId);
      const hasNumericMark =
        entry.marksObtained !== null &&
        entry.marksObtained !== undefined &&
        Number.isFinite(Number(entry.marksObtained));
      const trimmedFeedback = entry.feedback?.trim();

      const resolvedSubmittedAt =
        entry.status === 'submitted' || entry.status === 'late' || entry.status === 'graded'
          ? existingEval?.submittedAt || nowIso
          : undefined;

      const docObj: StudentAssignmentEvaluation = {
        id: evalId,
        courseworkId,
        studentId: entry.studentId,
        subjectId: coursework.subjectId,
        classId: coursework.classId,
        part: coursework.part,
        scopeKey: evalScopeKey,
        status: entry.status,
        marksObtained: hasNumericMark ? Number(entry.marksObtained) : null,
        evaluatedBy: currentUser.email || currentUser.name,
        evaluatedAt: nowIso,
      };
      const resolvedGroupId =
        entry.groupId !== undefined ? entry.groupId : existingEval?.groupId;
      if (resolvedGroupId !== undefined) {
        docObj.groupId = resolvedGroupId;
      }
      if (resolvedSubmittedAt) {
        docObj.submittedAt = resolvedSubmittedAt;
      }
      if (trimmedFeedback) {
        docObj.feedback = trimmedFeedback;
      }
      return docObj;
    });

    const updatedIds = new Set(updatedEvaluations.map(ev => ev.id));
    setStudentEvaluations(prev => [
      ...prev.filter(ev => !updatedIds.has(ev.id)),
      ...updatedEvaluations,
    ]);

    try {
      for (let i = 0; i < updatedEvaluations.length; i += 400) {
        const chunk = updatedEvaluations.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach(ev => {
          const cleanEv: Record<string, unknown> = { ...ev };
          Object.keys(cleanEv).forEach(k => cleanEv[k] === undefined && delete cleanEv[k]);
          batch.set(doc(db, 'studentEvaluations', ev.id), cleanEv);
        });
        await batch.commit();
      }
    } catch (e) {
      console.warn('Firestore saveStudentEvaluations sync:', e);
    }

    const subj = subjects.find(s => s.id === coursework.subjectId);
    const cls = classes.find(c => c.id === coursework.classId);
    await recordAuditLog({
      action: 'coursework.evaluations_saved',
      category: 'coursework',
      severity: 'info',
      summary: `Graded/updated ${updatedEvaluations.length} student submission(s) for "${coursework.title}"`,
      targetType: 'coursework',
      targetId: coursework.id,
      targetLabel: coursework.title,
      subjectId: coursework.subjectId,
      subjectCode: subj?.code,
      part: coursework.part,
      classId: coursework.classId,
      semester: cls?.semester || subj?.semester,
      metadata: { updatedCount: updatedEvaluations.length, maxMarks: coursework.maxMarks },
    });
  };

  // Form Fill-up Coordinator & Fee Calculation actions
  const assignFormFillupCoordinator = async (
    semester: string,
    classId: string,
    teacherId: string
  ): Promise<void> => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrator can assign semester form fill-up responsibility.');
    }
    if (!teacherId) {
      throw new Error('Please select a teacher to assign form fill-up responsibility.');
    }

    const respId = `ff-resp-${classId}`;
    const newResp: FormFillupResponsibility = {
      id: respId,
      semester,
      classId,
      teacherId,
      academicYear: '2026-2027',
      assignedAt: new Date().toISOString().split('T')[0],
      assignedBy: currentUser?.email || currentUser?.name || 'Admin',
    };

    const replaced = formFillupResponsibilities.filter(
      r => (r.classId === classId || r.semester === semester)
    );
    const nextFormResps = [
      ...formFillupResponsibilities.filter(r => r.classId !== classId && r.id !== respId),
      newResp,
    ];

    setFormFillupResponsibilities(nextFormResps);

    try {
      const batch = writeBatch(db);
      replaced
        .filter(oldItem => oldItem.id !== respId)
        .forEach(oldItem => batch.delete(doc(db, 'formFillupResponsibilities', oldItem.id)));
      batch.set(doc(db, 'formFillupResponsibilities', newResp.id), newResp);

      const affectedTeachers = new Set<string>([
        teacherId,
        ...replaced.map(r => r.teacherId).filter(Boolean),
      ]);
      const nowIso = new Date().toISOString();
      const updatedBy = currentUser?.email || currentUser?.name || 'Admin';
      affectedTeachers.forEach(tid => {
        batch.set(
          doc(db, 'teacherScopes', tid),
          buildTeacherScopeDocument({
            teacherId: tid,
            assignments,
            formFillupResponsibilities: nextFormResps,
            updatedAt: nowIso,
            updatedBy,
          })
        );
      });

      await batch.commit();
    } catch (e) {
      console.warn('Firestore assignFormFillupCoordinator sync:', e);
    }

    const tch = users.find(u => u.id === teacherId);
    await recordAuditLog({
      action: 'form_fillup.coordinator_assigned',
      category: 'faculty_allocation',
      severity: 'info',
      summary: `Assigned ${tch?.name || teacherId} as Form Fill-up Coordinator for ${semester} Semester`,
      targetType: 'form_fillup_responsibility',
      targetId: newResp.id,
      targetLabel: `${semester} Semester · ${tch?.name || teacherId}`,
      classId,
      semester,
      metadata: { teacherId, teacherName: tch?.name },
    });
  };

  const unassignFormFillupCoordinator = async (responsibilityId: string): Promise<void> => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrator can remove form fill-up coordinator allocation.');
    }

    const targetResp = formFillupResponsibilities.find(r => r.id === responsibilityId);
    const nextFormResps = formFillupResponsibilities.filter(r => r.id !== responsibilityId);
    setFormFillupResponsibilities(nextFormResps);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'formFillupResponsibilities', responsibilityId));
      if (targetResp?.teacherId) {
        batch.set(
          doc(db, 'teacherScopes', targetResp.teacherId),
          buildTeacherScopeDocument({
            teacherId: targetResp.teacherId,
            assignments,
            formFillupResponsibilities: nextFormResps,
            updatedAt: new Date().toISOString(),
            updatedBy: currentUser?.email || currentUser?.name || 'Admin',
          })
        );
      }
      await batch.commit();
    } catch (e) {
      console.warn('Firestore unassignFormFillupCoordinator sync:', e);
    }

    if (targetResp) {
      const tch = users.find(u => u.id === targetResp.teacherId);
      await recordAuditLog({
        action: 'form_fillup.coordinator_removed',
        category: 'faculty_allocation',
        severity: 'warning',
        summary: `Removed ${tch?.name || targetResp.teacherId} from ${targetResp.semester} Semester Form Fill-up coordination`,
        targetType: 'form_fillup_responsibility',
        targetId: responsibilityId,
        targetLabel: `${targetResp.semester} Semester Coordinator`,
        classId: targetResp.classId,
        semester: targetResp.semester,
      });
    }
  };

  const canManageFormFillupForClass = (classId: string): boolean => {
    if (!currentUser) return false;
    if (isAdmin) return true;
    return formFillupResponsibilities.some(
      r => r.classId === classId && r.teacherId === currentUser.id
    );
  };

  const saveFormFillupFeeConfig = async (
    configInput: Omit<FormFillupFeeConfig, 'id' | 'updatedAt' | 'updatedBy'>
  ): Promise<FormFillupFeeConfig> => {
    if (!canEditFormFillupFeeConfig(currentUser)) {
      throw new Error('Access Denied: Only Administrators can modify examination fee rates.');
    }

    const validation = validateFeeConfig(configInput);
    if (!validation.valid) {
      throw new Error(validation.error || 'Invalid form fill-up fee schedule.');
    }

    const nowIso = new Date().toISOString();
    const updatedBy = currentUser?.email || currentUser?.name || 'Admin';
    const savedConfig: FormFillupFeeConfig = {
      id: `ff-fee-${configInput.classId}`,
      semester: configInput.semester,
      classId: configInput.classId,
      examFee: Number(configInput.examFee) || 0,
      referredExamFeePerSubject: Number(configInput.referredExamFeePerSubject) || 0,
      marksheetFeeRegular: Number(configInput.marksheetFeeRegular) || 0,
      marksheetFeeReferredPerSemester: Number(configInput.marksheetFeeReferredPerSemester) || 0,
      centerFeeRegular: Number(configInput.centerFeeRegular) || 0,
      centerFeeReferredPerSemester: Number(configInput.centerFeeReferredPerSemester) || 0,
      practicalFeePerSubject: Number(configInput.practicalFeePerSubject) || 0,
      questionFee: Number(configInput.questionFee) || 0,
      delayFee: Number(configInput.delayFee) || 0,
      ...(typeof configInput.ictFee === 'number'
        ? { ictFee: Math.max(0, Number(configInput.ictFee) || 0) }
        : {}),
      ...(typeof configInput.academicTranscriptFee === 'number'
        ? { academicTranscriptFee: Math.max(0, Number(configInput.academicTranscriptFee) || 0) }
        : {}),
      ...(typeof configInput.certificateFee === 'number'
        ? { certificateFee: Math.max(0, Number(configInput.certificateFee) || 0) }
        : {}),
      ...(typeof configInput.industrialAttachmentReportBookFee === 'number'
        ? {
            industrialAttachmentReportBookFee: Math.max(
              0,
              Number(configInput.industrialAttachmentReportBookFee) || 0
            ),
          }
        : {}),
      ...(typeof configInput.industrialAttachmentBoardFee === 'number'
        ? {
            industrialAttachmentBoardFee: Math.max(
              0,
              Number(configInput.industrialAttachmentBoardFee) || 0
            ),
          }
        : {}),
      ...(typeof configInput.industrialAttachmentInstituteFee === 'number'
        ? {
            industrialAttachmentInstituteFee: Math.max(
              0,
              Number(configInput.industrialAttachmentInstituteFee) || 0
            ),
          }
        : {}),
      ...(typeof configInput.industrialAttachmentCenterInstituteFee === 'number'
        ? {
            industrialAttachmentCenterInstituteFee: Math.max(
              0,
              Number(configInput.industrialAttachmentCenterInstituteFee) || 0
            ),
          }
        : {}),
      ...(typeof configInput.industrialAttachmentCenterPracticalFee === 'number'
        ? {
            industrialAttachmentCenterPracticalFee: Math.max(
              0,
              Number(configInput.industrialAttachmentCenterPracticalFee) || 0
            ),
          }
        : {}),
      updatedAt: nowIso,
      updatedBy,
    };

    const classRecordsToRecalculate = formFillupRecords
      .filter(r => r.classId === savedConfig.classId)
      .map(rec => {
        const breakdown = calculateStudentFormFillupFee(savedConfig, {
          resultStatus: rec.resultStatus,
          referredSubjectsCount: rec.referredSubjectsCount,
          referredSemestersCount: rec.referredSemestersCount,
          practicalSubjectsCount: rec.practicalSubjectsCount,
          applyDelayFee: rec.applyDelayFee,
          ...(typeof rec.includeIndustrialAttachment === 'boolean'
            ? { includeIndustrialAttachment: rec.includeIndustrialAttachment }
            : {}),
        });
        return {
          ...rec,
          calculatedAmountTk: breakdown.totalAmountTk,
          updatedAt: nowIso,
          updatedBy,
        };
      });

    setFormFillupFeeConfigs(prev => [
      ...prev.filter(c => c.classId !== savedConfig.classId && c.id !== savedConfig.id),
      savedConfig,
    ]);

    if (classRecordsToRecalculate.length > 0) {
      const updatedRecordIds = new Set(classRecordsToRecalculate.map(r => r.id));
      setFormFillupRecords(prev => [
        ...prev.filter(r => !updatedRecordIds.has(r.id)),
        ...classRecordsToRecalculate,
      ]);
    }

    try {
      const batch = writeBatch(db);
      const cleanConfig: Record<string, unknown> = { ...savedConfig };
      Object.keys(cleanConfig).forEach(k => cleanConfig[k] === undefined && delete cleanConfig[k]);
      batch.set(doc(db, 'formFillupFeeConfigs', savedConfig.id), cleanConfig);
      classRecordsToRecalculate.forEach(rec => {
        const cleanRec: Record<string, unknown> = { ...rec };
        Object.keys(cleanRec).forEach(k => cleanRec[k] === undefined && delete cleanRec[k]);
        batch.set(doc(db, 'formFillupRecords', rec.id), cleanRec);
      });
      await batch.commit();
    } catch (e) {
      console.warn('Firestore saveFormFillupFeeConfig sync:', e);
    }

    await recordAuditLog({
      action: 'form_fillup.fee_config_saved',
      category: 'form_fillup',
      severity: 'warning',
      summary: `Updated ${savedConfig.semester} Semester Form Fill-up fee schedule (Exam ৳${savedConfig.examFee}, Delay ৳${savedConfig.delayFee})`,
      targetType: 'form_fillup_fee_config',
      targetId: savedConfig.id,
      targetLabel: `${savedConfig.semester} Semester Fee Schedule`,
      classId: savedConfig.classId,
      semester: savedConfig.semester,
      metadata: {
        examFee: savedConfig.examFee,
        delayFee: savedConfig.delayFee,
        recalculatedRecords: classRecordsToRecalculate.length,
      },
    });

    return savedConfig;
  };

  const saveFormFillupRecords = async (
    semester: string,
    classId: string,
    entries: Array<{
      studentId: string;
      resultStatus: FormFillupResultStatus;
      referredSubjectsCount: number;
      referredSemestersCount: number;
      practicalSubjectsCount: number;
      applyDelayFee: boolean;
      includeIndustrialAttachment?: boolean;
      resultSummaryNote?: string;
      paymentStatus: FormFillupPaymentStatus;
    }>,
    feeConfigOverride?: FormFillupFeeConfig
  ): Promise<void> => {
    if (!canManageFormFillupForClass(classId)) {
      throw new Error('Access Denied: You are not assigned as the form fill-up coordinator for this semester.');
    }

    // Only administrators may supply an unsaved fee config override; teachers always compute from official admin-saved rates.
    const effectiveConfig =
      (canEditFormFillupFeeConfig(currentUser) ? feeConfigOverride : undefined) ||
      formFillupFeeConfigs.find(c => c.classId === classId) ||
      createDefaultFeeConfig(semester, classId);

    const nowIso = new Date().toISOString();
    const updatedRecords: FormFillupStudentRecord[] = entries.map(entry => {
      const normalized = normalizeResultInput({
        resultStatus: entry.resultStatus,
        referredSubjectsCount: entry.referredSubjectsCount,
        referredSemestersCount: entry.referredSemestersCount,
        practicalSubjectsCount: entry.practicalSubjectsCount,
        applyDelayFee: entry.applyDelayFee,
        ...(typeof entry.includeIndustrialAttachment === 'boolean'
          ? { includeIndustrialAttachment: entry.includeIndustrialAttachment }
          : {}),
      });

      const breakdown = calculateStudentFormFillupFee(effectiveConfig, normalized);
      const trimmedNote = entry.resultSummaryNote?.trim().slice(0, 200);

      const recordObj: FormFillupStudentRecord = {
        id: `ff-rec-${classId}-${entry.studentId}`,
        semester,
        classId,
        studentId: entry.studentId,
        resultStatus: normalized.resultStatus,
        referredSubjectsCount: normalized.referredSubjectsCount,
        referredSemestersCount: normalized.referredSemestersCount,
        practicalSubjectsCount: normalized.practicalSubjectsCount,
        applyDelayFee: normalized.applyDelayFee,
        ...(typeof normalized.includeIndustrialAttachment === 'boolean'
          ? { includeIndustrialAttachment: normalized.includeIndustrialAttachment }
          : {}),
        calculatedAmountTk: breakdown.totalAmountTk,
        paymentStatus: entry.paymentStatus,
        updatedAt: nowIso,
        updatedBy: currentUser?.email || currentUser?.name || 'Coordinator',
      };
      if (trimmedNote) {
        recordObj.resultSummaryNote = trimmedNote;
      }
      return recordObj;
    });

    const updatedIds = new Set(updatedRecords.map(r => r.id));
    setFormFillupRecords(prev => [
      ...prev.filter(r => !updatedIds.has(r.id)),
      ...updatedRecords,
    ]);

    try {
      for (let i = 0; i < updatedRecords.length; i += 400) {
        const chunk = updatedRecords.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach(rec => {
          const cleanRec: Record<string, unknown> = { ...rec };
          Object.keys(cleanRec).forEach(k => cleanRec[k] === undefined && delete cleanRec[k]);
          batch.set(doc(db, 'formFillupRecords', rec.id), cleanRec);
        });
        await batch.commit();
      }
    } catch (e) {
      console.warn('Firestore saveFormFillupRecords sync:', e);
    }

    await recordAuditLog({
      action: 'form_fillup.records_saved',
      category: 'form_fillup',
      severity: 'info',
      summary: `Saved Form Fill-up eligibility & payment records for ${updatedRecords.length} student(s) in ${semester} Semester`,
      targetType: 'form_fillup_ledger',
      targetId: classId,
      targetLabel: `${semester} Semester Ledger`,
      classId,
      semester,
      metadata: { updatedCount: updatedRecords.length },
    });
  };

  // Official Semester Result Entry actions (Strictly Admin-authorized & backend-validated)
  const saveSemesterResult = async (
    input: SemesterResultDraftInput
  ): Promise<StudentSemesterResult> => {
    if (!currentUser || !canUserManageSemesterResults(currentUser)) {
      throw new Error(
        'Access Denied: Only authorized Administrators can enter or modify official student semester results.'
      );
    }

    const targetStudent = students.find(s => s.id === input.studentId);
    if (!targetStudent) {
      throw new Error('Selected student record could not be found.');
    }

    const validation = validateSemesterResultDraft(
      {
        ...input,
        classId: targetStudent.classId,
      },
      subjects
    );
    if (!validation.valid || !validation.normalized) {
      throw new Error(validation.error || 'Please review the entered semester result fields.');
    }

    if (!isDevPreview) {
      const sessionValid = await verifyActiveSession();
      if (!sessionValid) {
        throw new Error(
          'Your authentication session has expired or is unverified. Please sign in again before saving official results.'
        );
      }
    }

    const normalized = validation.normalized;
    let existing = semesterResults.find(r => r.id === normalized.id);
    const nowIso = new Date().toISOString();
    const activeUid =
      !isDevPreview && auth.currentUser?.uid ? auth.currentUser.uid : currentUser.id;
    const actorLabel =
      (!isDevPreview && auth.currentUser?.email) || currentUser.email || currentUser.name || 'Admin';

    const buildSinglePayloadDoc = (baseExisting?: StudentSemesterResult): StudentSemesterResult => ({
      id: normalized.id,
      studentId: normalized.studentId,
      classId: normalized.classId,
      semester: normalized.semester,
      status: normalized.status,
      gpa: normalized.gpa,
      referredSubjectCodes: normalized.referredSubjectCodes,
      referredSubjectsCount: normalized.referredSubjectsCount,
      referredSemestersCount: normalized.referredSemestersCount,
      ...(normalized.referredSemesters.length > 0 ? { referredSemesters: normalized.referredSemesters } : {}),
      ...(normalized.semesterGpas ? { semesterGpas: normalized.semesterGpas } : {}),
      ...(normalized.publicationSection ? { publicationSection: normalized.publicationSection } : {}),
      ...(normalized.academicYear ? { academicYear: normalized.academicYear } : {}),
      ...(normalized.examSession ? { examSession: normalized.examSession } : {}),
      ...(normalized.remarks ? { remarks: normalized.remarks } : {}),
      enteredBy: baseExisting?.enteredBy || actorLabel,
      enteredById: baseExisting?.enteredById || activeUid,
      enteredAt: baseExisting?.enteredAt || nowIso,
      updatedBy: actorLabel,
      updatedById: activeUid,
      updatedAt: nowIso,
    });

    let nextDoc = buildSinglePayloadDoc(existing);

    if (!isDevPreview) {
      const writeSingleDoc = async (docToSave: StudentSemesterResult) => {
        const cleanPayload: Record<string, unknown> = { ...docToSave };
        Object.keys(cleanPayload).forEach(k => cleanPayload[k] === undefined && delete cleanPayload[k]);
        await setDoc(doc(db, 'semesterResults', docToSave.id), cleanPayload);
      };

      try {
        await writeSingleDoc(nextDoc);
      } catch (err: any) {
        let retried = false;
        if (!existing) {
          try {
            const serverSnap = await getDoc(doc(db, 'semesterResults', nextDoc.id));
            if (serverSnap.exists()) {
              existing = {
                id: serverSnap.id,
                ...(serverSnap.data() as Record<string, any>),
              } as StudentSemesterResult;
              nextDoc = buildSinglePayloadDoc(existing);
              await writeSingleDoc(nextDoc);
              retried = true;
            }
          } catch {
            // Fall through to structured error reporting below
          }
        }
        if (!retried) {
          const info = buildFirestoreErrorInfo(
            err,
            existing ? OperationType.UPDATE : OperationType.CREATE,
            `semesterResults/${nextDoc.id}`
          );
          console.error('Firestore saveSemesterResult rejected:', info);
          const errCode = err?.code ? `${err.code}: ` : '';
          throw new Error(
            `Backend database denied this semester result write (${errCode}${err?.message || 'Permission denied'}). Verify your administrator authorization and input values.`
          );
        }
      }
    }

    setSemesterResults(prev => [...prev.filter(r => r.id !== nextDoc.id), nextDoc]);

    await recordAuditLog({
      action: existing ? 'semester_result.updated' : 'semester_result.created',
      category: 'semester_result',
      severity: existing ? 'warning' : 'info',
      summary:
        nextDoc.status === 'passed'
          ? `Recorded ${nextDoc.semester} Semester Passed GPA ${nextDoc.gpa?.toFixed(2)} for ${targetStudent.name} (Roll ${targetStudent.rollNumber})`
          : `Recorded ${nextDoc.semester} Semester Referred (${nextDoc.referredSubjectsCount} subject(s) across ${nextDoc.referredSemestersCount ?? 1} semester(s): ${nextDoc.referredSubjectCodes.join(', ')}) for ${targetStudent.name} (Roll ${targetStudent.rollNumber})`,
      targetType: 'semester_result',
      targetId: nextDoc.id,
      targetLabel: `${targetStudent.rollNumber} · ${nextDoc.semester} Semester`,
      classId: nextDoc.classId,
      semester: nextDoc.semester,
      metadata: {
        status: nextDoc.status,
        gpa: nextDoc.gpa,
        referredSubjectsCount: nextDoc.referredSubjectsCount,
        referredSemestersCount: nextDoc.referredSemestersCount ?? 0,
        referredSemesters: nextDoc.referredSemesters?.join(', ') || '',
        referredCodes: nextDoc.referredSubjectCodes.join(', '),
      },
    });

    return nextDoc;
  };

  const saveSemesterResultsBatch = async (
    inputs: SemesterResultDraftInput[]
  ): Promise<StudentSemesterResult[]> => {
    if (!currentUser || !canUserManageSemesterResults(currentUser)) {
      throw new Error(
        'Access Denied: Only authorized Administrators can import or save official student semester results.'
      );
    }
    if (!inputs || inputs.length === 0) return [];

    if (!isDevPreview) {
      const sessionValid = await verifyActiveSession();
      if (!sessionValid) {
        throw new Error(
          'Your authentication session has expired or is unverified. Please sign in again before saving imported results.'
        );
      }
    }

    const nowIso = new Date().toISOString();
    const activeUid =
      !isDevPreview && auth.currentUser?.uid ? auth.currentUser.uid : currentUser.id;
    const actorLabel =
      (!isDevPreview && auth.currentUser?.email) || currentUser.email || currentUser.name || 'Admin';
    const studentById = new Map(students.map(s => [s.id, s]));
    const existingById = new Map(semesterResults.map(r => [r.id, r]));
    const docsById = new Map<string, StudentSemesterResult>();

    for (const input of inputs) {
      const targetStudent = studentById.get(input.studentId);
      if (!targetStudent) {
        throw new Error(`Student record ${input.studentId} could not be found in batch.`);
      }
      const validation = validateSemesterResultDraft(
        {
          ...input,
          classId: targetStudent.classId,
        },
        subjects
      );
      if (!validation.valid || !validation.normalized) {
        throw new Error(
          `Roll ${targetStudent.rollNumber}: ${validation.error || 'Invalid semester result entry.'}`
        );
      }

      const normalized = validation.normalized;
      const existing = existingById.get(normalized.id);
      const nextDoc: StudentSemesterResult = {
        id: normalized.id,
        studentId: normalized.studentId,
        classId: normalized.classId,
        semester: normalized.semester,
        status: normalized.status,
        gpa: normalized.gpa,
        referredSubjectCodes: normalized.referredSubjectCodes,
        referredSubjectsCount: normalized.referredSubjectsCount,
        referredSemestersCount: normalized.referredSemestersCount,
        ...(normalized.referredSemesters.length > 0
          ? { referredSemesters: normalized.referredSemesters }
          : {}),
        ...(normalized.semesterGpas ? { semesterGpas: normalized.semesterGpas } : {}),
        ...(normalized.publicationSection
          ? { publicationSection: normalized.publicationSection }
          : {}),
        ...(normalized.academicYear ? { academicYear: normalized.academicYear } : {}),
        ...(normalized.examSession ? { examSession: normalized.examSession } : {}),
        ...(normalized.remarks ? { remarks: normalized.remarks } : {}),
        enteredBy: existing?.enteredBy || actorLabel,
        enteredById: existing?.enteredById || activeUid,
        enteredAt: existing?.enteredAt || nowIso,
        updatedBy: actorLabel,
        updatedById: activeUid,
        updatedAt: nowIso,
      };
      docsById.set(nextDoc.id, nextDoc);
    }

    const savedDocs = Array.from(docsById.values());
    if (savedDocs.length === 0) return [];

    if (!isDevPreview) {
      const commitChunk = async (chunkToCommit: StudentSemesterResult[]) => {
        const batch = writeBatch(db);
        chunkToCommit.forEach(docItem => {
          const cleanPayload: Record<string, unknown> = { ...docItem };
          Object.keys(cleanPayload).forEach(
            k => cleanPayload[k] === undefined && delete cleanPayload[k]
          );
          batch.set(doc(db, 'semesterResults', docItem.id), cleanPayload);
        });
        await batch.commit();
      };

      const committedDocs: StudentSemesterResult[] = [];
      const chunks = chunkSemesterResultWrites(savedDocs);

      try {
        for (const chunk of chunks) {
          try {
            await commitChunk(chunk);
            committedDocs.push(...chunk);
          } catch (chunkErr: any) {
            // If an uncached existing server doc exists (e.g. listener had not synced it yet),
            // hydrate immutable enteredBy/enteredById/enteredAt fields and retry this small chunk once.
            let hydratedAny = false;
            const repairedChunk = await Promise.all(
              chunk.map(async docItem => {
                if (existingById.has(docItem.id)) return docItem;
                try {
                  const serverSnap = await getDoc(doc(db, 'semesterResults', docItem.id));
                  if (serverSnap.exists()) {
                    const serverData = serverSnap.data() as Partial<StudentSemesterResult>;
                    if (serverData.enteredById && serverData.enteredAt) {
                      hydratedAny = true;
                      const merged: StudentSemesterResult = {
                        ...docItem,
                        enteredBy: serverData.enteredBy || docItem.enteredBy,
                        enteredById: serverData.enteredById,
                        enteredAt: serverData.enteredAt,
                      };
                      docsById.set(merged.id, merged);
                      return merged;
                    }
                  }
                } catch {
                  // Ignore read probe failure and surface original write error below
                }
                return docItem;
              })
            );

            if (hydratedAny) {
              await commitChunk(repairedChunk);
              committedDocs.push(...repairedChunk);
            } else {
              throw chunkErr;
            }
          }
        }
      } catch (err: any) {
        if (committedDocs.length > 0) {
          setSemesterResults(prev => {
            const next = new Map(prev.map(r => [r.id, r]));
            committedDocs.forEach(docItem => next.set(docItem.id, docItem));
            return Array.from(next.values());
          });
        }
        const info = buildFirestoreErrorInfo(
          err,
          OperationType.WRITE,
          'semesterResults/batch'
        );
        console.error('Firestore saveSemesterResultsBatch rejected:', info);

        let extraHint = '';
        try {
          const uniqueStudentsInBatch = Array.from(new Set(savedDocs.map(d => d.studentId))).slice(0, 4);
          const studentChecks = await Promise.all(
            uniqueStudentsInBatch.map(async sid => {
              const sSnap = await getDoc(doc(db, 'students', sid));
              const localStu = studentById.get(sid);
              if (!sSnap.exists()) {
                return `Student Roll ${localStu?.rollNumber || sid} is missing from Firestore /students.`;
              }
              const remoteClassId = (sSnap.data() as any)?.classId;
              if (localStu && remoteClassId !== localStu.classId) {
                return `Student Roll ${localStu.rollNumber} classId mismatch (local=${localStu.classId}, db=${remoteClassId}).`;
              }
              return null;
            })
          );
          const firstHint = studentChecks.find(Boolean);
          if (firstHint) extraHint = ` ${firstHint}`;
        } catch {
          // Ignore secondary diagnostic probe errors
        }

        const errCode = err?.code ? `${err.code}: ` : '';
        throw new Error(
          `Backend database denied batch semester result import (${errCode}${err?.message || 'Permission denied'}).${extraHint} Verify administrator credentials and BTEB notice data.`
        );
      }
    }

    const finalDocs = Array.from(docsById.values());
    setSemesterResults(prev => {
      const next = new Map(prev.map(r => [r.id, r]));
      finalDocs.forEach(docItem => next.set(docItem.id, docItem));
      return Array.from(next.values());
    });

    const passedCount = savedDocs.filter(d => d.status === 'passed').length;
    const referredCount = savedDocs.length - passedCount;
    const uniqueStudentCount = new Set(savedDocs.map(d => d.studentId)).size;
    const distinctSemesters = Array.from(new Set(savedDocs.map(d => d.semester))).sort(
      compareSemesterLabels
    );
    const semesterRangeLabel =
      distinctSemesters.length > 1
        ? `${distinctSemesters[0]}–${distinctSemesters[distinctSemesters.length - 1]}`
        : distinctSemesters[0] || '';
    const sampleDoc = savedDocs[0];

    await recordAuditLog({
      action: 'semester_result.batch_imported',
      category: 'semester_result',
      severity: 'info',
      summary: `Imported BTEB ${semesterRangeLabel} Semester official notice (${savedDocs.length} record(s) across ${uniqueStudentCount} student(s): ${passedCount} Passed, ${referredCount} Referred)`,
      targetType: 'semester_result_batch',
      targetId: sampleDoc.classId,
      targetLabel: `${semesterRangeLabel} Semester Board Notice`,
      classId: sampleDoc.classId,
      semester: distinctSemesters[distinctSemesters.length - 1] || sampleDoc.semester,
      metadata: {
        totalRecords: savedDocs.length,
        uniqueStudents: uniqueStudentCount,
        semesters: distinctSemesters.join(', '),
        passedCount,
        referredCount,
      },
    });

    return finalDocs;
  };

  const deleteSemesterResult = async (resultId: string): Promise<void> => {
    if (!currentUser || !canUserManageSemesterResults(currentUser)) {
      throw new Error(
        'Access Denied: Only authorized Administrators can delete official student semester results.'
      );
    }

    const existing = semesterResults.find(r => r.id === resultId);
    if (!existing) return;

    if (!isDevPreview) {
      const sessionValid = await verifyActiveSession();
      if (!sessionValid) {
        throw new Error(
          'Your authentication session has expired. Please sign in again before removing a result record.'
        );
      }
      try {
        await deleteDoc(doc(db, 'semesterResults', resultId));
      } catch (err) {
        const info = buildFirestoreErrorInfo(
          err,
          OperationType.DELETE,
          `semesterResults/${resultId}`
        );
        console.error('Firestore deleteSemesterResult rejected:', info);
        throw new Error(
          'Backend database denied deletion of this official semester result.'
        );
      }
    }

    setSemesterResults(prev => prev.filter(r => r.id !== resultId));

    const targetStudent = students.find(s => s.id === existing.studentId);
    await recordAuditLog({
      action: 'semester_result.deleted',
      category: 'semester_result',
      severity: 'critical',
      summary: `Deleted ${existing.semester} Semester result record for ${targetStudent ? `${targetStudent.name} (Roll ${targetStudent.rollNumber})` : existing.studentId}`,
      targetType: 'semester_result',
      targetId: resultId,
      targetLabel: targetStudent
        ? `${targetStudent.rollNumber} · ${existing.semester} Semester`
        : resultId,
      classId: existing.classId,
      semester: existing.semester,
      metadata: { previousStatus: existing.status, previousGpa: existing.gpa },
    });
  };

  // Continuous Assessment Configuration & Student Marks actions
  const saveContinuousAssessmentConfig = async (input: {
    semester: string;
    subjectId: string;
    subjectCode: string;
    assessmentType: AssessmentType;
    maxContinuousMarks: number;
    components: ContinuousAssessmentComponentsMap;
  }): Promise<ContinuousAssessmentConfig> => {
    if (!isAdmin) {
      throw new Error(
        'Access Denied: Only Administrators may configure continuous assessment weights and maximum marks.'
      );
    }

    const validation = validateContinuousAssessmentConfig({
      maxContinuousMarks: input.maxContinuousMarks,
      components: input.components,
    });
    if (!validation.valid) {
      throw new Error(validation.error || 'Invalid continuous assessment configuration.');
    }

    const configId = buildContinuousConfigId(
      input.semester,
      input.subjectId,
      input.assessmentType
    );
    const savedConfig: ContinuousAssessmentConfig = {
      id: configId,
      semester: input.semester,
      subjectId: input.subjectId,
      subjectCode: input.subjectCode,
      assessmentType: input.assessmentType,
      scopeKey: buildContinuousConfigScopeKey(input.subjectId, input.assessmentType),
      maxContinuousMarks: Number(input.maxContinuousMarks),
      components: {
        attendance: { ...input.components.attendance },
        assignments: { ...input.components.assignments },
        classTest: { ...getComponentConfig(input.components, 'classTest') },
        midExam: { ...input.components.midExam },
        project: { ...input.components.project },
      },
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.email || currentUser?.name || 'Admin',
    };

    setContinuousAssessmentConfigs(prev => [
      ...prev.filter(c => c.id !== configId),
      savedConfig,
    ]);

    if (!isDevPreview) {
      try {
        await setDoc(doc(db, 'continuousAssessmentConfigs', configId), savedConfig);
      } catch (e) {
        console.warn('Firestore saveContinuousAssessmentConfig sync:', e);
      }
    }

    const subj = subjects.find(s => s.id === input.subjectId);
    await recordAuditLog({
      action: 'continuous_assessment.config_saved',
      category: 'continuous_assessment',
      severity: 'warning',
      summary: `Configured ${input.assessmentType} weights & max ${input.maxContinuousMarks} marks for ${input.subjectCode} (${input.semester} Semester)`,
      targetType: 'continuous_assessment_config',
      targetId: configId,
      targetLabel: `${input.subjectCode} · ${input.assessmentType}`,
      subjectId: input.subjectId,
      subjectCode: input.subjectCode,
      part: input.assessmentType === 'PC' ? 'practical' : 'theory',
      classId: subj?.classId,
      semester: input.semester,
      metadata: {
        assessmentType: input.assessmentType,
        maxContinuousMarks: savedConfig.maxContinuousMarks,
      },
    });

    return savedConfig;
  };

  const saveContinuousAssessmentMarks = async (params: {
    semester: string;
    subjectId: string;
    classId: string;
    assessmentType: AssessmentType;
    entries: Array<{
      studentId: string;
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
    }>;
    configOverride?: ContinuousAssessmentConfig;
  }): Promise<StudentContinuousAssessmentMark[]> => {
    if (!currentUser) {
      throw new Error('Authentication required to save continuous assessment marks.');
    }

    const hasPermission = canUserAccessSubjectAssessment({
      user: currentUser,
      subjectId: params.subjectId,
      assessmentType: params.assessmentType,
      assignments,
    });
    if (!hasPermission) {
      throw new Error(
        `Access Denied: You are not assigned to the ${params.assessmentType === 'TC' ? 'Theory' : 'Practical'} part of this subject.`
      );
    }

    const subject = subjects.find(s => s.id === params.subjectId);
    if (!subject) {
      throw new Error('Selected subject could not be found.');
    }

    const configId = buildContinuousConfigId(
      params.semester,
      params.subjectId,
      params.assessmentType
    );
    const matchingPart: SubjectPart = params.assessmentType === 'TC' ? 'theory' : 'practical';
    const ctSummaryFallback = summarizeStudentClassTestMarks({
      classTests,
      classTestMarks,
      students: [],
      subjectId: params.subjectId,
      part: matchingPart,
      semester: params.semester,
    });
    const activeConfig =
      (isAdmin ? params.configOverride : undefined) ||
      continuousAssessmentConfigs.find(c => c.id === configId) ||
      getDefaultContinuousAssessmentConfig({
        subject,
        semester: params.semester,
        assessmentType: params.assessmentType,
        classTestDefault: ctSummaryFallback.hasAnyRecordedMarks
          ? { enabled: true, maxMarks: ctSummaryFallback.totalActiveFullMarks }
          : undefined,
      });

    const configCheck = validateContinuousAssessmentConfig(activeConfig);
    if (!configCheck.valid) {
      throw new Error(configCheck.error || 'Active assessment configuration is invalid.');
    }

    const ctCfg = getComponentConfig(activeConfig.components, 'classTest');

    // Validate student entries for enabled components before saving
    for (const entry of params.entries) {
      const checks: Array<{ key: AssessmentComponentKey; score: number; max: number }> = [
        { key: 'attendance', score: entry.attendanceScore, max: entry.attendanceMax },
        { key: 'assignments', score: entry.assignmentsScore, max: entry.assignmentsMax },
        {
          key: 'classTest',
          score: entry.classTestScore ?? 0,
          max: entry.classTestMax ?? (ctCfg.maxMarks || 20),
        },
        { key: 'midExam', score: entry.midExamScore, max: entry.midExamMax },
        { key: 'project', score: entry.projectScore, max: entry.projectMax },
      ];
      for (const item of checks) {
        if (getComponentConfig(activeConfig.components, item.key).enabled) {
          const scoreValidation = validateComponentScoreInput(
            item.score,
            item.max,
            COMPONENT_METADATA[item.key].label
          );
          if (!scoreValidation.valid) {
            throw new Error(scoreValidation.error || 'Invalid student assessment score.');
          }
        }
      }
    }

    const nowIso = new Date().toISOString();
    const actorLabel = currentUser.email || currentUser.name || 'Faculty';

    const caMarkScopeKey = buildContinuousMarkScopeKey(
      params.subjectId,
      params.classId,
      params.assessmentType
    );

    const savedMarks: StudentContinuousAssessmentMark[] = params.entries.map(entry => {
      const resolvedCtScore = Number(entry.classTestScore) || 0;
      const resolvedCtMax = Number(entry.classTestMax) || ctCfg.maxMarks || 20;

      const calc = calculateContinuousAssessmentScore({
        config: activeConfig,
        scores: {
          attendance: { obtained: entry.attendanceScore, max: entry.attendanceMax },
          assignments: { obtained: entry.assignmentsScore, max: entry.assignmentsMax },
          classTest: { obtained: resolvedCtScore, max: resolvedCtMax },
          midExam: { obtained: entry.midExamScore, max: entry.midExamMax },
          project: { obtained: entry.projectScore, max: entry.projectMax },
        },
      });

      return {
        id: buildContinuousMarkId(
          params.semester,
          params.subjectId,
          params.assessmentType,
          entry.studentId
        ),
        semester: params.semester,
        subjectId: params.subjectId,
        subjectCode: subject.code,
        classId: params.classId,
        studentId: entry.studentId,
        assessmentType: params.assessmentType,
        scopeKey: caMarkScopeKey,
        attendanceScore: Number(entry.attendanceScore) || 0,
        attendanceMax: Number(entry.attendanceMax) || activeConfig.components.attendance.maxMarks,
        assignmentsScore: Number(entry.assignmentsScore) || 0,
        assignmentsMax: Number(entry.assignmentsMax) || activeConfig.components.assignments.maxMarks,
        classTestScore: resolvedCtScore,
        classTestMax: resolvedCtMax,
        midExamScore: Number(entry.midExamScore) || 0,
        midExamMax: Number(entry.midExamMax) || activeConfig.components.midExam.maxMarks,
        projectScore: Number(entry.projectScore) || 0,
        projectMax: Number(entry.projectMax) || activeConfig.components.project.maxMarks,
        totalPercentage: calc.totalPercentage,
        finalMarks: calc.finalMarks,
        maxContinuousMarks: activeConfig.maxContinuousMarks,
        configSnapshot: {
          maxContinuousMarks: activeConfig.maxContinuousMarks,
          components: {
            attendance: { ...activeConfig.components.attendance },
            assignments: { ...activeConfig.components.assignments },
            classTest: { ...ctCfg },
            midExam: { ...activeConfig.components.midExam },
            project: { ...activeConfig.components.project },
          },
        },
        updatedAt: nowIso,
        updatedBy: actorLabel,
      };
    });

    const savedIds = new Set(savedMarks.map(m => m.id));
    setContinuousAssessmentMarks(prev => [
      ...prev.filter(m => !savedIds.has(m.id)),
      ...savedMarks,
    ]);

    if (!isDevPreview) {
      try {
        for (let i = 0; i < savedMarks.length; i += 400) {
          const chunk = savedMarks.slice(i, i + 400);
          const batch = writeBatch(db);
          chunk.forEach(m => {
            const cleanMark: Record<string, unknown> = { ...m };
            Object.keys(cleanMark).forEach(k => cleanMark[k] === undefined && delete cleanMark[k]);
            batch.set(doc(db, 'continuousAssessmentMarks', m.id), cleanMark);
          });
          await batch.commit();
        }
      } catch (e) {
        console.warn('Firestore saveContinuousAssessmentMarks sync:', e);
      }
    }

    await recordAuditLog({
      action: 'continuous_assessment.marks_saved',
      category: 'continuous_assessment',
      severity: 'info',
      summary: `Saved ${params.assessmentType} continuous assessment marks for ${savedMarks.length} student(s) in ${subject.code} (${params.semester} Semester)`,
      targetType: 'continuous_assessment_marks',
      targetId: configId,
      targetLabel: `${subject.code} · ${params.assessmentType}`,
      subjectId: params.subjectId,
      subjectCode: subject.code,
      part: matchingPart,
      classId: params.classId,
      semester: params.semester,
      metadata: {
        studentsSaved: savedMarks.length,
        assessmentType: params.assessmentType,
        maxContinuousMarks: activeConfig.maxContinuousMarks,
      },
    });

    return savedMarks;
  };

  // Mid Exam Configuration & Student Marks actions
  const saveMidExamConfig = async (input: {
    semester: string;
    subjectId: string;
    subjectCode: string;
    classId: string;
    part: SubjectPart;
    examTitle: string;
    examDate: string;
    fullMarks: number;
    passMarks: number;
  }): Promise<MidExamConfig> => {
    if (!currentUser) {
      throw new Error('Authentication required to save mid exam setup.');
    }

    const hasPermission = canUserAccessMidExamPart({
      user: currentUser,
      subjectId: input.subjectId,
      part: input.part,
      assignments,
    });
    if (!hasPermission) {
      throw new Error(
        `Access Denied: You are not assigned to the ${input.part === 'practical' ? 'Practical' : 'Theory'} part of this subject.`
      );
    }

    const validation = validateMidExamConfigInput({
      examTitle: input.examTitle,
      examDate: input.examDate,
      fullMarks: input.fullMarks,
      passMarks: input.passMarks,
    });
    if (!validation.valid) {
      throw new Error(validation.error || 'Invalid mid exam configuration.');
    }

    const configId = buildMidExamConfigId(input.semester, input.subjectId, input.part);
    const savedConfig: MidExamConfig = {
      id: configId,
      semester: input.semester,
      subjectId: input.subjectId,
      subjectCode: input.subjectCode,
      classId: input.classId,
      part: input.part,
      scopeKey: buildPartScopeKey(input.subjectId, input.classId, input.part),
      examTitle: input.examTitle.trim(),
      examDate: input.examDate.trim(),
      fullMarks: Number(input.fullMarks),
      passMarks: Number(input.passMarks),
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser.email || currentUser.name || 'Faculty',
    };

    setMidExamConfigs(prev => [...prev.filter(c => c.id !== configId), savedConfig]);

    if (!isDevPreview) {
      try {
        await setDoc(doc(db, 'midExamConfigs', configId), savedConfig);
      } catch (e) {
        console.warn('Firestore saveMidExamConfig sync:', e);
      }
    }

    await recordAuditLog({
      action: 'mid_exam.config_saved',
      category: 'mid_exam',
      severity: 'info',
      summary: `Configured Mid Exam "${savedConfig.examTitle}" for ${savedConfig.subjectCode} (${savedConfig.part}, Full Marks ${savedConfig.fullMarks})`,
      targetType: 'mid_exam_config',
      targetId: configId,
      targetLabel: `${savedConfig.subjectCode} · ${savedConfig.examTitle}`,
      subjectId: savedConfig.subjectId,
      subjectCode: savedConfig.subjectCode,
      part: savedConfig.part,
      classId: savedConfig.classId,
      semester: savedConfig.semester,
      metadata: {
        examDate: savedConfig.examDate,
        fullMarks: savedConfig.fullMarks,
        passMarks: savedConfig.passMarks,
      },
    });

    return savedConfig;
  };

  const saveMidExamMarks = async (params: {
    semester: string;
    subjectId: string;
    classId: string;
    part: SubjectPart;
    entries: Array<{
      studentId: string;
      status: MidExamAttendanceStatus;
      marksObtained: number | null;
      remarks?: string;
    }>;
    configOverride?: MidExamConfig;
  }): Promise<StudentMidExamMark[]> => {
    if (!currentUser) {
      throw new Error('Authentication required to save mid exam marks.');
    }

    const hasPermission = canUserAccessMidExamPart({
      user: currentUser,
      subjectId: params.subjectId,
      part: params.part,
      assignments,
    });
    if (!hasPermission) {
      throw new Error(
        `Access Denied: You are not assigned to the ${params.part === 'practical' ? 'Practical' : 'Theory'} part of this subject.`
      );
    }

    const subject = subjects.find(s => s.id === params.subjectId);
    if (!subject) {
      throw new Error('Selected subject could not be found.');
    }

    const configId = buildMidExamConfigId(params.semester, params.subjectId, params.part);
    const activeConfig =
      params.configOverride ||
      midExamConfigs.find(c => c.id === configId) ||
      getDefaultMidExamConfig({
        subject,
        semester: params.semester,
        classId: params.classId,
        part: params.part,
      });

    const cfgCheck = validateMidExamConfigInput(activeConfig);
    if (!cfgCheck.valid) {
      throw new Error(cfgCheck.error || 'Active mid exam setup is invalid.');
    }

    for (const entry of params.entries) {
      const check = validateMidExamStudentScore({
        status: entry.status,
        marksObtained: entry.marksObtained,
        fullMarks: activeConfig.fullMarks,
      });
      if (!check.valid) {
        throw new Error(check.error || 'Invalid student mid exam score.');
      }
    }

    const nowIso = new Date().toISOString();
    const actorLabel = currentUser.email || currentUser.name || 'Faculty';

    const midMarkScopeKey = buildPartScopeKey(params.subjectId, params.classId, params.part);
    const savedMarks: StudentMidExamMark[] = params.entries.map(entry => {
      const resolvedMark =
        entry.status === 'absent'
          ? 0
          : entry.marksObtained !== null &&
              entry.marksObtained !== undefined &&
              Number.isFinite(Number(entry.marksObtained))
            ? Number(entry.marksObtained)
            : null;
      const trimmedRemarks = entry.remarks?.trim();

      const docObj: StudentMidExamMark = {
        id: buildMidExamMarkId(params.semester, params.subjectId, params.part, entry.studentId),
        semester: params.semester,
        subjectId: params.subjectId,
        subjectCode: subject.code,
        classId: params.classId,
        part: params.part,
        scopeKey: midMarkScopeKey,
        studentId: entry.studentId,
        status: entry.status,
        marksObtained: resolvedMark,
        fullMarks: activeConfig.fullMarks,
        updatedAt: nowIso,
        updatedBy: actorLabel,
      };
      if (trimmedRemarks) {
        docObj.remarks = trimmedRemarks;
      }
      return docObj;
    });

    const savedIds = new Set(savedMarks.map(m => m.id));
    setMidExamMarks(prev => [...prev.filter(m => !savedIds.has(m.id)), ...savedMarks]);

    if (!isDevPreview) {
      try {
        for (let i = 0; i < savedMarks.length; i += 400) {
          const chunk = savedMarks.slice(i, i + 400);
          const batch = writeBatch(db);
          chunk.forEach(m => {
            const cleanMark: Record<string, unknown> = { ...m };
            Object.keys(cleanMark).forEach(k => cleanMark[k] === undefined && delete cleanMark[k]);
            batch.set(doc(db, 'midExamMarks', m.id), cleanMark);
          });
          await batch.commit();
        }
      } catch (e) {
        console.warn('Firestore saveMidExamMarks sync:', e);
      }
    }

    await recordAuditLog({
      action: 'mid_exam.marks_saved',
      category: 'mid_exam',
      severity: 'info',
      summary: `Saved ${params.part} Mid Exam marks for ${savedMarks.length} student(s) in ${subject.code} (Full Marks ${activeConfig.fullMarks})`,
      targetType: 'mid_exam_marks',
      targetId: configId,
      targetLabel: `${subject.code} · ${params.part} Mid Exam`,
      subjectId: params.subjectId,
      subjectCode: subject.code,
      part: params.part,
      classId: params.classId,
      semester: params.semester,
      metadata: { studentsSaved: savedMarks.length, fullMarks: activeConfig.fullMarks },
    });

    return savedMarks;
  };

  // Class Test Management & Student Marks Entry actions
  const createOrUpdateClassTest = async (input: {
    id?: string;
    semester: string;
    subjectId: string;
    subjectCode: string;
    classId: string;
    part: SubjectPart;
    title: string;
    testDate: string;
    fullMarks: number;
    passMarks: number;
  }): Promise<ClassTest> => {
    if (!currentUser) {
      throw new Error('Authentication required to manage class tests.');
    }

    const hasPermission = canUserAccessClassTestPart({
      user: currentUser,
      subjectId: input.subjectId,
      part: input.part,
      assignments,
    });
    if (!hasPermission) {
      throw new Error(
        `Access Denied: You are not assigned to the ${input.part === 'practical' ? 'Practical' : 'Theory'} part of this subject.`
      );
    }

    const validation = validateClassTestInput({
      title: input.title,
      testDate: input.testDate,
      fullMarks: input.fullMarks,
      passMarks: input.passMarks,
    });
    if (!validation.valid) {
      throw new Error(validation.error || 'Invalid class test configuration.');
    }

    const existing = input.id ? classTests.find(ct => ct.id === input.id) : undefined;
    const ctId =
      existing?.id ||
      input.id ||
      buildClassTestId(input.semester, input.subjectId, input.part);
    const nowIso = new Date().toISOString();

    const savedTest: ClassTest = {
      id: ctId,
      semester: input.semester,
      subjectId: input.subjectId,
      subjectCode: input.subjectCode,
      classId: input.classId,
      part: input.part,
      scopeKey: buildPartScopeKey(input.subjectId, input.classId, input.part),
      title: input.title.trim(),
      testDate: input.testDate.trim(),
      fullMarks: Number(input.fullMarks),
      passMarks: Number(input.passMarks),
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
      updatedBy: currentUser.email || currentUser.name || 'Faculty',
    };

    setClassTests(prev => [...prev.filter(ct => ct.id !== ctId), savedTest]);

    if (!isDevPreview) {
      try {
        await setDoc(doc(db, 'classTests', ctId), savedTest);
      } catch (e) {
        console.warn('Firestore createOrUpdateClassTest sync:', e);
      }
    }

    await recordAuditLog({
      action: existing ? 'class_test.updated' : 'class_test.created',
      category: 'class_test',
      severity: 'info',
      summary: `${existing ? 'Updated' : 'Created'} Class Test "${savedTest.title}" for ${savedTest.subjectCode} (${savedTest.part}, Max ${savedTest.fullMarks})`,
      targetType: 'class_test',
      targetId: savedTest.id,
      targetLabel: `${savedTest.title} · ${savedTest.subjectCode}`,
      subjectId: savedTest.subjectId,
      subjectCode: savedTest.subjectCode,
      part: savedTest.part,
      classId: savedTest.classId,
      semester: savedTest.semester,
      metadata: { testDate: savedTest.testDate, fullMarks: savedTest.fullMarks },
    });

    return savedTest;
  };

  const deleteClassTest = async (classTestId: string): Promise<void> => {
    if (!currentUser) {
      throw new Error('Authentication required to delete a class test.');
    }
    const target = classTests.find(ct => ct.id === classTestId);
    if (!target) return;

    const hasPermission = canUserAccessClassTestPart({
      user: currentUser,
      subjectId: target.subjectId,
      part: target.part,
      assignments,
    });
    if (!hasPermission) {
      throw new Error('Access Denied: You cannot delete class tests for an unassigned subject.');
    }

    setClassTests(prev => prev.filter(ct => ct.id !== classTestId));
    const relatedMarks = classTestMarks.filter(m => m.classTestId === classTestId);
    setClassTestMarks(prev => prev.filter(m => m.classTestId !== classTestId));

    if (!isDevPreview) {
      try {
        await deleteDoc(doc(db, 'classTests', classTestId));
        if (relatedMarks.length > 0) {
          for (let i = 0; i < relatedMarks.length; i += 400) {
            const batch = writeBatch(db);
            relatedMarks.slice(i, i + 400).forEach(m => {
              batch.delete(doc(db, 'classTestMarks', m.id));
            });
            await batch.commit();
          }
        }
      } catch (e) {
        console.warn('Firestore deleteClassTest sync:', e);
      }
    }

    await recordAuditLog({
      action: 'class_test.deleted',
      category: 'class_test',
      severity: 'warning',
      summary: `Deleted Class Test "${target.title}" (${target.subjectCode}, ${relatedMarks.length} mark records removed)`,
      targetType: 'class_test',
      targetId: classTestId,
      targetLabel: `${target.title} · ${target.subjectCode}`,
      subjectId: target.subjectId,
      subjectCode: target.subjectCode,
      part: target.part,
      classId: target.classId,
      semester: target.semester,
      metadata: { removedMarksCount: relatedMarks.length },
    });
  };

  const saveClassTestMarks = async (params: {
    classTestId: string;
    entries: Array<{
      studentId: string;
      status: ClassTestAttendanceStatus;
      marksObtained: number | null;
      remarks?: string;
    }>;
  }): Promise<StudentClassTestMark[]> => {
    if (!currentUser) {
      throw new Error('Authentication required to save class test marks.');
    }

    const ct = classTests.find(item => item.id === params.classTestId);
    if (!ct) {
      throw new Error('Selected Class Test could not be found.');
    }

    const hasPermission = canUserAccessClassTestPart({
      user: currentUser,
      subjectId: ct.subjectId,
      part: ct.part,
      assignments,
    });
    if (!hasPermission) {
      throw new Error(
        `Access Denied: You are not assigned to the ${ct.part === 'practical' ? 'Practical' : 'Theory'} part of this subject.`
      );
    }

    for (const entry of params.entries) {
      const check = validateClassTestStudentScore({
        status: entry.status,
        marksObtained: entry.marksObtained,
        fullMarks: ct.fullMarks,
      });
      if (!check.valid) {
        throw new Error(check.error || 'Invalid student class test score.');
      }
    }

    const nowIso = new Date().toISOString();
    const actorLabel = currentUser.email || currentUser.name || 'Faculty';

    const ctMarkScopeKey = buildPartScopeKey(ct.subjectId, ct.classId, ct.part);
    const savedMarks: StudentClassTestMark[] = params.entries.map(entry => {
      const resolvedMark =
        entry.status === 'absent'
          ? 0
          : entry.marksObtained !== null &&
              entry.marksObtained !== undefined &&
              Number.isFinite(Number(entry.marksObtained))
            ? Number(entry.marksObtained)
            : null;
      const trimmedRemarks = entry.remarks?.trim();

      const docObj: StudentClassTestMark = {
        id: buildClassTestMarkId(ct.id, entry.studentId),
        classTestId: ct.id,
        semester: ct.semester,
        subjectId: ct.subjectId,
        subjectCode: ct.subjectCode,
        classId: ct.classId,
        part: ct.part,
        scopeKey: ctMarkScopeKey,
        studentId: entry.studentId,
        status: entry.status,
        marksObtained: resolvedMark,
        fullMarks: ct.fullMarks,
        updatedAt: nowIso,
        updatedBy: actorLabel,
      };
      if (trimmedRemarks) {
        docObj.remarks = trimmedRemarks;
      }
      return docObj;
    });

    const savedIds = new Set(savedMarks.map(m => m.id));
    setClassTestMarks(prev => [...prev.filter(m => !savedIds.has(m.id)), ...savedMarks]);

    if (!isDevPreview) {
      try {
        for (let i = 0; i < savedMarks.length; i += 400) {
          const chunk = savedMarks.slice(i, i + 400);
          const batch = writeBatch(db);
          chunk.forEach(m => {
            const cleanMark: Record<string, unknown> = { ...m };
            Object.keys(cleanMark).forEach(k => cleanMark[k] === undefined && delete cleanMark[k]);
            batch.set(doc(db, 'classTestMarks', m.id), cleanMark);
          });
          await batch.commit();
        }
      } catch (e) {
        console.warn('Firestore saveClassTestMarks sync:', e);
      }
    }

    await recordAuditLog({
      action: 'class_test.marks_saved',
      category: 'class_test',
      severity: 'info',
      summary: `Saved marks for "${ct.title}" (${savedMarks.length} student(s), ${ct.subjectCode} ${ct.part})`,
      targetType: 'class_test',
      targetId: ct.id,
      targetLabel: `${ct.title} · ${ct.subjectCode}`,
      subjectId: ct.subjectId,
      subjectCode: ct.subjectCode,
      part: ct.part,
      classId: ct.classId,
      semester: ct.semester,
      metadata: { studentsSaved: savedMarks.length, fullMarks: ct.fullMarks },
    });

    return savedMarks;
  };

  const resetToDefaultBTEBData = async () => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrators can reset curriculum data.');
    }
    setSubjects(BTEB_CURRICULUM_2022_SUBJECTS);
    setClasses(BTEB_CLASSES);
    setAssignments([]);
    setStudents([]);
    setSessions([]);
    setRecords([]);
    setCourseworkAssignments([]);
    setStudentEvaluations([]);
    setFormFillupResponsibilities([]);
    setFormFillupFeeConfigs([]);
    setFormFillupRecords([]);
    setContinuousAssessmentConfigs([]);
    setContinuousAssessmentMarks([]);
    setMidExamConfigs([]);
    setMidExamMarks([]);
    setClassTests([]);
    setClassTestMarks([]);
    await seedInitialFirestore();
  };

  const clearAllDemoData = async () => {
    if (!isAdmin) {
      throw new Error('Access Denied: Only Administrators can clear institutional data.');
    }
    setSessions([]);
    setRecords([]);
    setStudents([]);
    setAssignments([]);
    setCourseworkAssignments([]);
    setStudentEvaluations([]);
    setFormFillupResponsibilities([]);
    setFormFillupFeeConfigs([]);
    setFormFillupRecords([]);
    setContinuousAssessmentConfigs([]);
    setContinuousAssessmentMarks([]);
    setMidExamConfigs([]);
    setMidExamMarks([]);
    setClassTests([]);
    setClassTestMarks([]);
    setUsers(prev => prev.filter(u => !DEMO_USER_IDS.has(u.id)));

    try {
      const collectionsToWipe = [
        'sessions',
        'records',
        'students',
        'assignments',
        'teacherScopes',
        'courseworkAssignments',
        'studentEvaluations',
        'formFillupResponsibilities',
        'formFillupFeeConfigs',
        'formFillupRecords',
        'continuousAssessmentConfigs',
        'continuousAssessmentMarks',
        'midExamConfigs',
        'midExamMarks',
        'classTests',
        'classTestMarks',
      ];
      for (const col of collectionsToWipe) {
        const snap = await getDocs(collection(db, col));
        if (!snap.empty) {
          for (let i = 0; i < snap.docs.length; i += 400) {
            const batch = writeBatch(db);
            snap.docs.slice(i, i + 400).forEach(d => batch.delete(doc(db, col, d.id)));
            await batch.commit();
          }
        }
      }

      const userSnap = await getDocs(collection(db, 'users'));
      if (!userSnap.empty) {
        const batch = writeBatch(db);
        let hasDemoUser = false;
        userSnap.forEach(d => {
          if (DEMO_USER_IDS.has(d.id)) {
            batch.delete(doc(db, 'users', d.id));
            hasDemoUser = true;
          }
        });
        if (hasDemoUser) {
          await batch.commit();
        }
      }
    } catch (e) {
      console.warn('Clearing Firestore demo collections:', e);
    }
  };

  return (
    <AttendanceContext.Provider
      value={{
        currentUser,
        setCurrentUser,
        accessToken,
        users,
        teachers,
        pendingUsers,
        classes,
        subjects,
        assignments,
        students,
        sessions,
        records,
        courseworkAssignments,
        studentEvaluations,
        formFillupResponsibilities,
        formFillupFeeConfigs,
        formFillupRecords,
        semesterResults,
        continuousAssessmentConfigs,
        continuousAssessmentMarks,
        midExamConfigs,
        midExamMarks,
        classTests,
        classTestMarks,
        auditLogs,
        isAuthenticated,
        isAdmin,
        isRootUser,
        canImportStudents,
        loginWithEmail,
        registerWithEmail,
        requestPasswordReset,
        verifyActiveSession,
        logout,
        isFirebaseLive,
        getTeacherSubjects,
        getClassStudents,
        getSubjectsBySemester,
        setDailyClassTarget,
        updateCurrentUserProfile,
        addTeacher,
        deleteTeacher,
        setUserRole,
        approveUserRegistration,
        rejectUserRegistration,
        assignSubjectToTeacher,
        unassignSubject,
        createSubject,
        bulkImportStudents,
        addStudent,
        updateStudent,
        promoteStudents,
        deleteStudent,
        saveAttendanceSession,
        updateStudentSessionRecord,
        getSessionByDate,
        getSessionRecords,
        createCourseworkAssignment,
        updateCourseworkAssignment,
        deleteCourseworkAssignment,
        saveStudentEvaluations,
        assignFormFillupCoordinator,
        unassignFormFillupCoordinator,
        saveFormFillupFeeConfig,
        saveFormFillupRecords,
        saveSemesterResult,
        saveSemesterResultsBatch,
        deleteSemesterResult,
        saveContinuousAssessmentConfig,
        saveContinuousAssessmentMarks,
        saveMidExamConfig,
        saveMidExamMarks,
        createOrUpdateClassTest,
        deleteClassTest,
        saveClassTestMarks,
        resetToDefaultBTEBData,
        clearAllDemoData,
      }}
    >
      {children}
    </AttendanceContext.Provider>
  );
};

export const useAttendance = () => {
  const context = useContext(AttendanceContext);
  if (!context) {
    throw new Error('useAttendance must be used within an AttendanceProvider');
  }
  return context;
};
