import React, { useEffect, useMemo, useState } from 'react';
import { useAttendance } from '../context/AttendanceContext';
import { Avatar } from './Avatar';
import {
  AssessmentComponentConfig,
  AssessmentComponentKey,
  AssessmentType,
  ClassGroup,
  ContinuousAssessmentConfig,
  Student,
  Subject,
  SubjectPart,
} from '../types/attendance';
import {
  applyQuickMaxMarksToDrafts,
  buildContinuousConfigId,
  buildContinuousMarkId,
  calculateContinuousAssessmentScore,
  calculateContinuousLedgerSummaryStats,
  calculateCourseworkAssignmentSummaryStats,
  canUserAccessSubjectAssessment,
  COMPONENT_KEYS,
  COMPONENT_METADATA,
  computeSyncedComponentScores,
  ContinuousStudentDraft,
  exportContinuousAssessmentToCSV,
  filterSubjectsForAssessment,
  getBtebContinuousMarkDistribution,
  getComponentConfig,
  getDefaultContinuousAssessmentConfig,
  GradeBucket,
  isMarkSnapshotOutdated,
  QuickMaxMarkMode,
  QuickMaxMarkTarget,
  round2,
  StudentComponentScoresInput,
  validateComponentScoreInput,
  validateContinuousAssessmentConfig,
} from '../utils/continuousAssessmentLogic';
import { summarizeStudentClassTestMarks } from '../utils/classTestLogic';
import { generateContinuousAssessmentPDF } from '../utils/pdfContinuousAssessment';
import {
  AlertTriangle,
  Award,
  BarChart3,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Download,
  Eye,
  FileCheck2,
  FileText,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';

interface ContinuousAssessmentManagerProps {
  initialSubjectId?: string;
  initialAssessmentType?: AssessmentType;
  onOpenMidExam?: (subjectId?: string, part?: SubjectPart) => void;
  onOpenClassTests?: (subjectId?: string, part?: SubjectPart) => void;
}

type StudentDraftScores = ContinuousStudentDraft;

function toNumericOrZero(raw: string): number {
  if (raw.trim() === '') return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function buildDraftFromConfigAndMark(
  config: ContinuousAssessmentConfig,
  existing?: {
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
  }
): StudentDraftScores {
  const ctDefaultMax = getComponentConfig(config.components, 'classTest').maxMarks || 20;
  if (existing) {
    return {
      attendanceScore: String(existing.attendanceScore),
      attendanceMax: String(existing.attendanceMax || config.components.attendance.maxMarks),
      assignmentsScore: String(existing.assignmentsScore),
      assignmentsMax: String(existing.assignmentsMax || config.components.assignments.maxMarks),
      classTestScore: String(existing.classTestScore ?? 0),
      classTestMax: String(existing.classTestMax || ctDefaultMax),
      midExamScore: String(existing.midExamScore),
      midExamMax: String(existing.midExamMax || config.components.midExam.maxMarks),
      projectScore: String(existing.projectScore),
      projectMax: String(existing.projectMax || config.components.project.maxMarks),
    };
  }
  return {
    attendanceScore: '0',
    attendanceMax: String(config.components.attendance.maxMarks || 100),
    assignmentsScore: '0',
    assignmentsMax: String(config.components.assignments.maxMarks || 100),
    classTestScore: '0',
    classTestMax: String(ctDefaultMax),
    midExamScore: '0',
    midExamMax: String(config.components.midExam.maxMarks || 30),
    projectScore: '0',
    projectMax: String(config.components.project.maxMarks || 100),
  };
}

function draftToComponentScores(draft: StudentDraftScores): StudentComponentScoresInput {
  return {
    attendance: {
      obtained: toNumericOrZero(draft.attendanceScore),
      max: Math.max(1, toNumericOrZero(draft.attendanceMax) || 100),
    },
    assignments: {
      obtained: toNumericOrZero(draft.assignmentsScore),
      max: Math.max(1, toNumericOrZero(draft.assignmentsMax) || 100),
    },
    classTest: {
      obtained: toNumericOrZero(draft.classTestScore ?? '0'),
      max: Math.max(1, toNumericOrZero(draft.classTestMax ?? '20') || 20),
    },
    midExam: {
      obtained: toNumericOrZero(draft.midExamScore),
      max: Math.max(1, toNumericOrZero(draft.midExamMax) || 30),
    },
    project: {
      obtained: toNumericOrZero(draft.projectScore),
      max: Math.max(1, toNumericOrZero(draft.projectMax) || 100),
    },
  };
}

export const ContinuousAssessmentManager: React.FC<ContinuousAssessmentManagerProps> = ({
  initialSubjectId,
  initialAssessmentType,
  onOpenMidExam,
  onOpenClassTests,
}) => {
  const {
    currentUser,
    isAdmin,
    classes,
    subjects,
    assignments,
    students,
    sessions,
    records,
    courseworkAssignments,
    studentEvaluations,
    midExamMarks,
    classTests,
    classTestMarks,
    continuousAssessmentConfigs,
    continuousAssessmentMarks,
    saveContinuousAssessmentConfig,
    saveContinuousAssessmentMarks,
  } = useAttendance();

  const visibleSubjects = useMemo(
    () =>
      filterSubjectsForAssessment({
        user: currentUser,
        subjects,
        assignments,
      }),
    [currentUser, subjects, assignments]
  );

  const availableSemesters = useMemo(() => {
    const semSet = new Set(visibleSubjects.map(s => s.semester));
    return Array.from(semSet).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );
  }, [visibleSubjects]);

  const initialSubjectObj = useMemo(
    () =>
      (initialSubjectId && visibleSubjects.find(s => s.id === initialSubjectId)) ||
      visibleSubjects[0],
    [initialSubjectId, visibleSubjects]
  );

  const [selectedSemester, setSelectedSemester] = useState<string>(
    () => initialSubjectObj?.semester || availableSemesters[0] || '1st'
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    () => initialSubjectObj?.id || ''
  );
  const [selectedAssessmentType, setSelectedAssessmentType] = useState<AssessmentType>(
    () => initialAssessmentType || 'TC'
  );

  // Sync semester if visible semesters load or change
  useEffect(() => {
    if (availableSemesters.length === 0) return;
    if (!availableSemesters.includes(selectedSemester)) {
      setSelectedSemester(availableSemesters[0]);
    }
  }, [availableSemesters, selectedSemester]);

  const semesterSubjects = useMemo(
    () =>
      visibleSubjects
        .filter(s => s.semester === selectedSemester)
        .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
    [visibleSubjects, selectedSemester]
  );

  // Sync selected subject within semester
  useEffect(() => {
    if (semesterSubjects.length === 0) {
      setSelectedSubjectId('');
      return;
    }
    if (!semesterSubjects.some(s => s.id === selectedSubjectId)) {
      setSelectedSubjectId(semesterSubjects[0].id);
    }
  }, [semesterSubjects, selectedSubjectId]);

  const selectedSubject: Subject | undefined = useMemo(
    () => semesterSubjects.find(s => s.id === selectedSubjectId) || semesterSubjects[0],
    [semesterSubjects, selectedSubjectId]
  );

  const selectedClass: ClassGroup | undefined = useMemo(() => {
    if (!selectedSubject) return classes.find(c => c.semester === selectedSemester);
    return (
      classes.find(c => c.id === selectedSubject.classId) ||
      classes.find(c => c.semester === selectedSubject.semester)
    );
  }, [selectedSubject, classes, selectedSemester]);

  const markDistribution = useMemo(
    () => getBtebContinuousMarkDistribution(selectedSubject),
    [selectedSubject]
  );

  const canAccessTC = useMemo(() => {
    if (!selectedSubject) return false;
    if (markDistribution.theoryContinuousMax <= 0) return false;
    return canUserAccessSubjectAssessment({
      user: currentUser,
      subjectId: selectedSubject.id,
      assessmentType: 'TC',
      assignments,
    });
  }, [selectedSubject, markDistribution.theoryContinuousMax, currentUser, assignments]);

  const canAccessPC = useMemo(() => {
    if (!selectedSubject) return false;
    if (markDistribution.practicalContinuousMax <= 0) return false;
    return canUserAccessSubjectAssessment({
      user: currentUser,
      subjectId: selectedSubject.id,
      assessmentType: 'PC',
      assignments,
    });
  }, [selectedSubject, markDistribution.practicalContinuousMax, currentUser, assignments]);

  // Auto-switch assessment type if current subject does not support or assign the selected type
  useEffect(() => {
    if (!selectedSubject) return;
    if (selectedAssessmentType === 'TC' && !canAccessTC && canAccessPC) {
      setSelectedAssessmentType('PC');
    } else if (selectedAssessmentType === 'PC' && !canAccessPC && canAccessTC) {
      setSelectedAssessmentType('TC');
    }
  }, [selectedSubject, selectedAssessmentType, canAccessTC, canAccessPC]);

  const classStudents: Student[] = useMemo(() => {
    if (!selectedClass) return [];
    return [...students]
      .filter(s => s.classId === selectedClass.id && s.status === 'active')
      .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));
  }, [students, selectedClass]);

  const targetPartForCT: SubjectPart = selectedAssessmentType === 'PC' ? 'practical' : 'theory';

  const ctAggregateSummary = useMemo(() => {
    if (!selectedSubject) {
      return summarizeStudentClassTestMarks({
        classTests: [],
        classTestMarks: [],
        students: [],
        subjectId: '',
        part: targetPartForCT,
        semester: selectedSemester,
      });
    }
    return summarizeStudentClassTestMarks({
      classTests,
      classTestMarks,
      students: classStudents,
      subjectId: selectedSubject.id,
      part: targetPartForCT,
      semester: selectedSemester,
    });
  }, [classTests, classTestMarks, classStudents, selectedSubject, targetPartForCT, selectedSemester]);

  // Active persisted or BTEB-default config for (semester, subjectId, assessmentType)
  const persistedConfig: ContinuousAssessmentConfig | null = useMemo(() => {
    if (!selectedSubject) return null;
    const cfgId = buildContinuousConfigId(
      selectedSemester,
      selectedSubject.id,
      selectedAssessmentType
    );
    return (
      continuousAssessmentConfigs.find(c => c.id === cfgId) ||
      getDefaultContinuousAssessmentConfig({
        subject: selectedSubject,
        semester: selectedSemester,
        assessmentType: selectedAssessmentType,
        classTestDefault: ctAggregateSummary.hasAnyRecordedMarks
          ? { enabled: true, maxMarks: ctAggregateSummary.totalActiveFullMarks }
          : undefined,
      })
    );
  }, [
    selectedSubject,
    selectedSemester,
    selectedAssessmentType,
    continuousAssessmentConfigs,
    ctAggregateSummary.hasAnyRecordedMarks,
    ctAggregateSummary.totalActiveFullMarks,
  ]);

  const hasSavedCustomConfig = useMemo(() => {
    if (!selectedSubject) return false;
    const cfgId = buildContinuousConfigId(
      selectedSemester,
      selectedSubject.id,
      selectedAssessmentType
    );
    return continuousAssessmentConfigs.some(c => c.id === cfgId);
  }, [selectedSubject, selectedSemester, selectedAssessmentType, continuousAssessmentConfigs]);

  const [showConfigPanel, setShowConfigPanel] = useState<boolean>(isAdmin);
  const [configDraft, setConfigDraft] = useState<ContinuousAssessmentConfig | null>(null);
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  useEffect(() => {
    if (persistedConfig) {
      setConfigDraft({
        ...persistedConfig,
        components: {
          attendance: { ...getComponentConfig(persistedConfig.components, 'attendance') },
          assignments: { ...getComponentConfig(persistedConfig.components, 'assignments') },
          classTest: { ...getComponentConfig(persistedConfig.components, 'classTest') },
          midExam: { ...getComponentConfig(persistedConfig.components, 'midExam') },
          project: { ...getComponentConfig(persistedConfig.components, 'project') },
        },
      });
    } else {
      setConfigDraft(null);
    }
  }, [persistedConfig]);

  // For live calculation, Admin sees live effect of draft edits; Teacher uses persisted admin config
  const effectiveConfig: ContinuousAssessmentConfig | null = isAdmin
    ? configDraft || persistedConfig
    : persistedConfig;

  const configValidation = useMemo(() => {
    if (!effectiveConfig) {
      return { valid: false, error: 'Select a subject first.', activeWeightTotal: 0, enabledCount: 0 };
    }
    return validateContinuousAssessmentConfig(effectiveConfig);
  }, [effectiveConfig]);

  const [studentDrafts, setStudentDrafts] = useState<Record<string, StudentDraftScores>>({});
  const [hasUnsavedMarks, setHasUnsavedMarks] = useState<boolean>(false);
  const [isSavingMarks, setIsSavingMarks] = useState<boolean>(false);
  const [quickMaxTarget, setQuickMaxTarget] = useState<QuickMaxMarkTarget>('all');
  const [quickMaxMode, setQuickMaxMode] = useState<QuickMaxMarkMode>('fill_max_scores');
  const [quickScaleInput, setQuickScaleInput] = useState<string>('30');
  const [isApplyingQuickMax, setIsApplyingQuickMax] = useState<boolean>(false);
  const [summaryScopeId, setSummaryScopeId] = useState<string>('ca_ledger');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [breakdownStudentId, setBreakdownStudentId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Sync student draft rows whenever subject, semester, assessmentType, students, or saved marks change
  useEffect(() => {
    if (!selectedSubject || !persistedConfig) {
      setStudentDrafts({});
      setHasUnsavedMarks(false);
      return;
    }

    const nextDrafts: Record<string, StudentDraftScores> = {};
    classStudents.forEach(stu => {
      const markId = buildContinuousMarkId(
        selectedSemester,
        selectedSubject.id,
        selectedAssessmentType,
        stu.id
      );
      const existing = continuousAssessmentMarks.find(m => m.id === markId);
      nextDrafts[stu.id] = buildDraftFromConfigAndMark(persistedConfig, existing);
    });
    setStudentDrafts(nextDrafts);
    setHasUnsavedMarks(false);
  }, [
    selectedSubject,
    selectedSemester,
    selectedAssessmentType,
    classStudents,
    continuousAssessmentMarks,
    persistedConfig,
  ]);

  // Keep quickMaxTarget enabled and quickScaleInput synced with config default scale
  useEffect(() => {
    if (!effectiveConfig) return;
    if (quickMaxTarget !== 'all' && !getComponentConfig(effectiveConfig.components, quickMaxTarget).enabled) {
      setQuickMaxTarget('all');
      return;
    }
    if (quickMaxTarget !== 'all') {
      setQuickScaleInput(String(getComponentConfig(effectiveConfig.components, quickMaxTarget).maxMarks || 100));
    }
  }, [quickMaxTarget, effectiveConfig]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return classStudents;
    return classStudents.filter(
      s =>
        s.name.toLowerCase().includes(q) ||
        s.rollNumber.toLowerCase().includes(q) ||
        (s.registrationNumber && s.registrationNumber.toLowerCase().includes(q))
    );
  }, [classStudents, searchQuery]);

  // Live calculations per student
  const studentCalculations = useMemo(() => {
    const map: Record<string, ReturnType<typeof calculateContinuousAssessmentScore>> = {};
    if (!effectiveConfig) return map;

    classStudents.forEach(stu => {
      const draft =
        studentDrafts[stu.id] || buildDraftFromConfigAndMark(effectiveConfig);
      map[stu.id] = calculateContinuousAssessmentScore({
        config: effectiveConfig,
        scores: draftToComponentScores(draft),
      });
    });
    return map;
  }, [classStudents, studentDrafts, effectiveConfig]);

  const summaryKPI = useMemo(() => {
    const totalStudents = classStudents.length;
    if (!selectedSubject || !effectiveConfig || totalStudents === 0) {
      return {
        totalStudents,
        savedCount: 0,
        avgPercentage: 0,
        avgMarks: 0,
      };
    }

    let savedCount = 0;
    let sumPct = 0;
    let sumMarks = 0;

    classStudents.forEach(stu => {
      const markId = buildContinuousMarkId(
        selectedSemester,
        selectedSubject.id,
        selectedAssessmentType,
        stu.id
      );
      if (continuousAssessmentMarks.some(m => m.id === markId)) {
        savedCount++;
      }
      const calc = studentCalculations[stu.id];
      if (calc) {
        sumPct += calc.totalPercentage;
        sumMarks += calc.finalMarks;
      }
    });

    return {
      totalStudents,
      savedCount,
      avgPercentage: round2(sumPct / totalStudents),
      avgMarks: round2(sumMarks / totalStudents),
    };
  }, [
    classStudents,
    selectedSubject,
    selectedSemester,
    selectedAssessmentType,
    effectiveConfig,
    continuousAssessmentMarks,
    studentCalculations,
  ]);

  const matchingCourseworkForPart = useMemo(() => {
    if (!selectedSubject) return [];
    const targetPart = selectedAssessmentType === 'TC' ? 'theory' : 'practical';
    return courseworkAssignments
      .filter(
        cw => cw.subjectId === selectedSubject.id && (cw.part || 'theory') === targetPart
      )
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate));
  }, [selectedSubject, selectedAssessmentType, courseworkAssignments]);

  useEffect(() => {
    if (
      summaryScopeId !== 'ca_ledger' &&
      !matchingCourseworkForPart.some(cw => cw.id === summaryScopeId)
    ) {
      setSummaryScopeId('ca_ledger');
    }
  }, [matchingCourseworkForPart, summaryScopeId]);

  const savedStudentIds = useMemo(() => {
    const ids = new Set<string>();
    if (!selectedSubject) return ids;
    classStudents.forEach(stu => {
      const markId = buildContinuousMarkId(
        selectedSemester,
        selectedSubject.id,
        selectedAssessmentType,
        stu.id
      );
      if (continuousAssessmentMarks.some(m => m.id === markId)) {
        ids.add(stu.id);
      }
    });
    return ids;
  }, [
    classStudents,
    selectedSubject,
    selectedSemester,
    selectedAssessmentType,
    continuousAssessmentMarks,
  ]);

  const assignmentSummaryStats = useMemo(() => {
    if (!selectedSubject || !effectiveConfig) return null;
    if (summaryScopeId !== 'ca_ledger') {
      const selectedCoursework = matchingCourseworkForPart.find(
        cw => cw.id === summaryScopeId
      );
      if (selectedCoursework) {
        return calculateCourseworkAssignmentSummaryStats({
          coursework: selectedCoursework,
          students: classStudents,
          evaluations: studentEvaluations,
        });
      }
    }

    return calculateContinuousLedgerSummaryStats({
      scopeLabel: `${selectedSubject.code} ${selectedSubject.name} · ${
        selectedAssessmentType === 'TC'
          ? 'Theory Continuous (T.C)'
          : 'Practical Continuous (P.C)'
      }`,
      students: classStudents,
      config: effectiveConfig,
      drafts: studentDrafts,
      calculations: studentCalculations,
      savedStudentIds,
    });
  }, [
    selectedSubject,
    effectiveConfig,
    summaryScopeId,
    matchingCourseworkForPart,
    classStudents,
    studentEvaluations,
    selectedAssessmentType,
    studentDrafts,
    studentCalculations,
    savedStudentIds,
  ]);

  if (!currentUser) return null;

  const isAssessmentEditable =
    selectedAssessmentType === 'TC' ? canAccessTC : canAccessPC;

  const updateConfigComponent = (
    key: AssessmentComponentKey,
    patch: Partial<AssessmentComponentConfig>
  ) => {
    if (!isAdmin || !configDraft) return;
    const prevComp = getComponentConfig(configDraft.components, key);
    setConfigDraft({
      ...configDraft,
      components: {
        ...configDraft.components,
        [key]: {
          ...prevComp,
          ...patch,
        },
      },
    });
  };

  const handleSaveConfig = async () => {
    if (!isAdmin || !configDraft || !selectedSubject) return;
    const check = validateContinuousAssessmentConfig(configDraft);
    if (!check.valid) {
      setStatusMessage({
        type: 'error',
        text: check.error || 'Configuration weights must sum to 100%.',
      });
      return;
    }

    setIsSavingConfig(true);
    setStatusMessage(null);
    try {
      const saved = await saveContinuousAssessmentConfig({
        semester: selectedSemester,
        subjectId: selectedSubject.id,
        subjectCode: selectedSubject.code,
        assessmentType: selectedAssessmentType,
        maxContinuousMarks: configDraft.maxContinuousMarks,
        components: configDraft.components,
      });
      setConfigDraft(saved);
      setStatusMessage({
        type: 'success',
        text: `Saved ${selectedAssessmentType} assessment configuration for ${selectedSemester} Sem · ${selectedSubject.code} ${selectedSubject.name}.`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Unable to save assessment configuration.',
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleResetConfigToBtebDefault = () => {
    if (!isAdmin || !selectedSubject) return;
    const def = getDefaultContinuousAssessmentConfig({
      subject: selectedSubject,
      semester: selectedSemester,
      assessmentType: selectedAssessmentType,
    });
    setConfigDraft(def);
    setStatusMessage({
      type: 'success',
      text: `Loaded BTEB Probidhan 2022 defaults for ${selectedSubject.code} (${selectedAssessmentType}: ${def.maxContinuousMarks} marks). Click Save Configuration to persist.`,
    });
  };

  const handleApplyClassTestsPreset = () => {
    if (!isAdmin || !selectedSubject) return;
    const ctMax =
      ctAggregateSummary.totalActiveFullMarks > 0
        ? ctAggregateSummary.totalActiveFullMarks
        : ctAggregateSummary.totalDefinedFullMarks > 0
          ? ctAggregateSummary.totalDefinedFullMarks
          : 20;
    const def = getDefaultContinuousAssessmentConfig({
      subject: selectedSubject,
      semester: selectedSemester,
      assessmentType: selectedAssessmentType,
      classTestDefault: { enabled: true, maxMarks: ctMax },
    });
    setConfigDraft(def);
    setStatusMessage({
      type: 'success',
      text: `Enabled Class Tests (Sum) at 15% weight (Max ${ctMax}) for ${selectedSubject.code}. Click Save Configuration to persist.`,
    });
  };

  const updateStudentScoreField = (
    studentId: string,
    field: keyof StudentDraftScores,
    value: string
  ) => {
    if (!effectiveConfig) return;
    setStudentDrafts(prev => {
      const current = prev[studentId] || buildDraftFromConfigAndMark(effectiveConfig);
      return {
        ...prev,
        [studentId]: {
          ...current,
          [field]: value,
        },
      };
    });
    setHasUnsavedMarks(true);
  };

  const handleSyncAttendanceAndAssignments = () => {
    if (!selectedSubject || !effectiveConfig || classStudents.length === 0) return;

    const synced = computeSyncedComponentScores({
      students: classStudents,
      subjectId: selectedSubject.id,
      assessmentType: selectedAssessmentType,
      semester: selectedSemester,
      sessions,
      records,
      courseworkAssignments,
      studentEvaluations,
      classTests,
      classTestMarks,
      midExamMarks,
    });

    let attendanceUpdatedCount = 0;
    let assignmentsUpdatedCount = 0;
    let classTestUpdatedCount = 0;
    let midExamUpdatedCount = 0;

    classStudents.forEach(stu => {
      const stuSync = synced[stu.id];
      if (stuSync?.attendancePct !== null && stuSync?.attendancePct !== undefined) {
        attendanceUpdatedCount++;
      }
      if (stuSync?.assignmentsPct !== null && stuSync?.assignmentsPct !== undefined) {
        assignmentsUpdatedCount++;
      }
      if (stuSync?.classTestScore !== null && stuSync?.classTestScore !== undefined) {
        classTestUpdatedCount++;
      }
      if (stuSync?.midExamScore !== null && stuSync?.midExamScore !== undefined) {
        midExamUpdatedCount++;
      }
    });

    const ctConfigMax = getComponentConfig(effectiveConfig.components, 'classTest').maxMarks || 20;

    setStudentDrafts(prev => {
      const next = { ...prev };
      classStudents.forEach(stu => {
        const cur = next[stu.id] || buildDraftFromConfigAndMark(effectiveConfig);
        const stuSync = synced[stu.id];
        const updated = { ...cur };

        if (stuSync?.attendancePct !== null && stuSync?.attendancePct !== undefined) {
          updated.attendanceScore = String(stuSync.attendancePct);
          updated.attendanceMax = '100';
        }
        if (stuSync?.assignmentsPct !== null && stuSync?.assignmentsPct !== undefined) {
          updated.assignmentsScore = String(stuSync.assignmentsPct);
          updated.assignmentsMax = '100';
        }
        if (stuSync?.classTestScore !== null && stuSync?.classTestScore !== undefined) {
          updated.classTestScore = String(stuSync.classTestScore);
          updated.classTestMax = String(stuSync.classTestMax || ctConfigMax);
        }
        if (stuSync?.midExamScore !== null && stuSync?.midExamScore !== undefined) {
          updated.midExamScore = String(stuSync.midExamScore);
          updated.midExamMax = String(
            stuSync.midExamMax || effectiveConfig.components.midExam.maxMarks || 30
          );
        }
        next[stu.id] = updated;
      });
      return next;
    });

    if (
      attendanceUpdatedCount > 0 ||
      assignmentsUpdatedCount > 0 ||
      classTestUpdatedCount > 0 ||
      midExamUpdatedCount > 0
    ) {
      setHasUnsavedMarks(true);
      setStatusMessage({
        type: 'success',
        text: `Synced ${attendanceUpdatedCount} attendance %, ${assignmentsUpdatedCount} assignment score(s), ${classTestUpdatedCount} summed Class Test total(s), and ${midExamUpdatedCount} Mid Exam score(s) for ${selectedSubject.code} (${selectedAssessmentType}). Review and click Save ${selectedAssessmentType} Marks to store.`,
      });
    } else {
      setStatusMessage({
        type: 'error',
        text: `No recorded ${selectedAssessmentType === 'TC' ? 'Theory' : 'Practical'} attendance sessions, graded assignments, class tests, or mid exam marks found yet for ${selectedSubject.code}. You can enter scores directly below.`,
      });
    }
  };

  const handleQuickMaxMarksOneClick = async () => {
    if (!selectedSubject || !selectedClass || !effectiveConfig || !isAssessmentEditable) return;
    const targetIds = filteredStudents.map(s => s.id);
    if (targetIds.length === 0) return;

    setStatusMessage(null);
    const parsedScale =
      quickScaleInput.trim() === '' ? undefined : Number(quickScaleInput);

    const applied = applyQuickMaxMarksToDrafts({
      targetStudentIds: targetIds,
      allStudentIds: classStudents.map(s => s.id),
      currentDrafts: studentDrafts,
      config: effectiveConfig,
      target: quickMaxTarget,
      mode: quickMaxMode,
      customMaxScale: parsedScale,
    });

    if (!applied.valid) {
      setStatusMessage({
        type: 'error',
        text: applied.error || 'Unable to apply quick max marks.',
      });
      return;
    }

    // Validate all enabled rows before persisting
    for (const stu of classStudents) {
      const draft = applied.drafts[stu.id] || buildDraftFromConfigAndMark(effectiveConfig);
      const scores = draftToComponentScores(draft);
      for (const key of COMPONENT_KEYS) {
        if (!getComponentConfig(effectiveConfig.components, key).enabled) continue;
        const scoreEntry = scores[key] || { obtained: 0, max: 20 };
        const check = validateComponentScoreInput(
          scoreEntry.obtained,
          scoreEntry.max,
          `${stu.name} (${stu.rollNumber}) — ${COMPONENT_METADATA[key].label}`
        );
        if (!check.valid) {
          setStudentDrafts(applied.drafts);
          setHasUnsavedMarks(true);
          setStatusMessage({
            type: 'error',
            text: check.error || 'Please fix invalid student marks before saving.',
          });
          return;
        }
      }
    }

    setStudentDrafts(applied.drafts);

    const targetLabel =
      quickMaxTarget === 'all'
        ? 'all enabled components'
        : COMPONENT_METADATA[quickMaxTarget].label;

    if (!configValidation.valid) {
      setHasUnsavedMarks(true);
      setStatusMessage({
        type: 'error',
        text: `Updated ${targetLabel} in drafts for ${applied.updatedStudentCount} student(s). Fix total weights to 100% and click Save ${selectedAssessmentType} Marks.`,
      });
      return;
    }

    setIsApplyingQuickMax(true);
    try {
      const ctFallbackMax = getComponentConfig(effectiveConfig.components, 'classTest').maxMarks || 20;
      const entries = classStudents.map(stu => {
        const draft = applied.drafts[stu.id] || buildDraftFromConfigAndMark(effectiveConfig);
        return {
          studentId: stu.id,
          attendanceScore: toNumericOrZero(draft.attendanceScore),
          attendanceMax: Math.max(1, toNumericOrZero(draft.attendanceMax) || 100),
          assignmentsScore: toNumericOrZero(draft.assignmentsScore),
          assignmentsMax: Math.max(1, toNumericOrZero(draft.assignmentsMax) || 100),
          classTestScore: toNumericOrZero(draft.classTestScore ?? '0'),
          classTestMax: Math.max(1, toNumericOrZero(draft.classTestMax ?? '') || ctFallbackMax),
          midExamScore: toNumericOrZero(draft.midExamScore),
          midExamMax: Math.max(1, toNumericOrZero(draft.midExamMax) || 30),
          projectScore: toNumericOrZero(draft.projectScore),
          projectMax: Math.max(1, toNumericOrZero(draft.projectMax) || 100),
        };
      });

      await saveContinuousAssessmentMarks({
        semester: selectedSemester,
        subjectId: selectedSubject.id,
        classId: selectedClass.id,
        assessmentType: selectedAssessmentType,
        entries,
        configOverride: isAdmin ? effectiveConfig : undefined,
      });

      setHasUnsavedMarks(false);
      setStatusMessage({
        type: 'success',
        text:
          quickMaxMode === 'fill_max_scores'
            ? `Set ${targetLabel} to max marks for ${applied.updatedStudentCount} student${
                applied.updatedStudentCount === 1 ? '' : 's'
              } and saved ${selectedAssessmentType} marks.`
            : `Updated ${targetLabel} max scale${
                quickMaxTarget !== 'all' ? ` (/${parsedScale})` : ''
              } for ${applied.updatedStudentCount} student${
                applied.updatedStudentCount === 1 ? '' : 's'
              } and saved ${selectedAssessmentType} marks.`,
      });
    } catch (err: any) {
      setHasUnsavedMarks(true);
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Unable to save continuous assessment marks.',
      });
    } finally {
      setIsApplyingQuickMax(false);
    }
  };

  const handleSaveMarks = async () => {
    if (!selectedSubject || !selectedClass || !effectiveConfig) return;
    if (!configValidation.valid) {
      setStatusMessage({
        type: 'error',
        text: configValidation.error || 'Fix assessment configuration weights before saving marks.',
      });
      return;
    }

    // Validate student rows cleanly before sending
    for (const stu of classStudents) {
      const draft = studentDrafts[stu.id] || buildDraftFromConfigAndMark(effectiveConfig);
      const scores = draftToComponentScores(draft);
      for (const key of COMPONENT_KEYS) {
        if (!getComponentConfig(effectiveConfig.components, key).enabled) continue;
        const scoreEntry = scores[key] || { obtained: 0, max: 20 };
        const check = validateComponentScoreInput(
          scoreEntry.obtained,
          scoreEntry.max,
          `${stu.name} (${stu.rollNumber}) — ${COMPONENT_METADATA[key].label}`
        );
        if (!check.valid) {
          setStatusMessage({
            type: 'error',
            text: check.error || 'Please fix invalid student marks.',
          });
          return;
        }
      }
    }

    setIsSavingMarks(true);
    setStatusMessage(null);
    try {
      const ctFallbackMax = getComponentConfig(effectiveConfig.components, 'classTest').maxMarks || 20;
      const entries = classStudents.map(stu => {
        const draft = studentDrafts[stu.id] || buildDraftFromConfigAndMark(effectiveConfig);
        return {
          studentId: stu.id,
          attendanceScore: toNumericOrZero(draft.attendanceScore),
          attendanceMax: Math.max(1, toNumericOrZero(draft.attendanceMax) || 100),
          assignmentsScore: toNumericOrZero(draft.assignmentsScore),
          assignmentsMax: Math.max(1, toNumericOrZero(draft.assignmentsMax) || 100),
          classTestScore: toNumericOrZero(draft.classTestScore ?? '0'),
          classTestMax: Math.max(1, toNumericOrZero(draft.classTestMax ?? '') || ctFallbackMax),
          midExamScore: toNumericOrZero(draft.midExamScore),
          midExamMax: Math.max(1, toNumericOrZero(draft.midExamMax) || 30),
          projectScore: toNumericOrZero(draft.projectScore),
          projectMax: Math.max(1, toNumericOrZero(draft.projectMax) || 100),
        };
      });

      await saveContinuousAssessmentMarks({
        semester: selectedSemester,
        subjectId: selectedSubject.id,
        classId: selectedClass.id,
        assessmentType: selectedAssessmentType,
        entries,
        configOverride: isAdmin ? effectiveConfig : undefined,
      });

      setHasUnsavedMarks(false);
      setStatusMessage({
        type: 'success',
        text: `Saved ${selectedAssessmentType} continuous assessment marks for ${entries.length} students in ${selectedSubject.code} (${selectedSubject.name}).`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Unable to save continuous assessment marks.',
      });
    } finally {
      setIsSavingMarks(false);
    }
  };

  const handleExportCSV = () => {
    if (!selectedSubject || !selectedClass || !effectiveConfig) return;
    const csv = exportContinuousAssessmentToCSV({
      subject: selectedSubject,
      classGroup: selectedClass,
      assessmentType: selectedAssessmentType,
      config: effectiveConfig,
      students: classStudents,
      getStudentScores: studentId => {
        const draft =
          studentDrafts[studentId] || buildDraftFromConfigAndMark(effectiveConfig);
        return draftToComponentScores(draft);
      },
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `BTEB_${selectedAssessmentType}_${selectedSubject.code}_${selectedSemester}_Sem.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportPDF = () => {
    if (!selectedSubject || !selectedClass || !effectiveConfig) return;
    const pdf = generateContinuousAssessmentPDF({
      subject: selectedSubject,
      classGroup: selectedClass,
      assessmentType: selectedAssessmentType,
      config: effectiveConfig,
      students: classStudents,
      getStudentScores: studentId => {
        const draft =
          studentDrafts[studentId] || buildDraftFromConfigAndMark(effectiveConfig);
        return draftToComponentScores(draft);
      },
      generatedBy: currentUser,
    });
    pdf.save(`BTEB_${selectedAssessmentType}_${selectedSubject.code}_${selectedSemester}_Sem.pdf`);
  };

  const breakdownStudent = breakdownStudentId
    ? classStudents.find(s => s.id === breakdownStudentId)
    : undefined;
  const breakdownCalculation =
    breakdownStudent && effectiveConfig
      ? studentCalculations[breakdownStudent.id]
      : undefined;

  const activeWeightSummary = effectiveConfig
    ? COMPONENT_KEYS.filter(k => getComponentConfig(effectiveConfig.components, k).enabled)
        .map(k => `${COMPONENT_METADATA[k].shortLabel} ${getComponentConfig(effectiveConfig.components, k).weight}%`)
        .join(' · ')
    : '';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="pb-5 sm:pb-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-emerald-700 inline-flex items-center gap-1">
              <Award className="w-3.5 h-3.5" />
              Continuous Assessment Desk
            </span>
            <span>·</span>
            <span>BTEB Probidhan 2022 (CST 85)</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mt-1">
            T.C &amp; P.C Marks Management
          </h1>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl">
            Evaluate Attendance, Assignments, Class Tests (Sum), Mid Examination, and optional Project marks using configurable subject-wise and semester-wise weight rules.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
          <button
            type="button"
            onClick={() => setShowConfigPanel(prev => !prev)}
            className={`h-10 sm:h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              showConfigPanel
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>{isAdmin ? 'Configure Rules' : 'Weight Rules'}</span>
            {showConfigPanel ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0 opacity-75" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-75" />
            )}
          </button>

          {selectedSubject && effectiveConfig && (
            <>
              {onOpenClassTests && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenClassTests(
                      selectedSubject.id,
                      selectedAssessmentType === 'PC' ? 'practical' : 'theory'
                    )
                  }
                  className="h-10 sm:h-9 px-3 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                  title="Enter Class Test marks (all CTs sum into this assessment)"
                >
                  <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Input Class Tests</span>
                </button>
              )}
              {onOpenMidExam && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenMidExam(
                      selectedSubject.id,
                      selectedAssessmentType === 'PC' ? 'practical' : 'theory'
                    )
                  }
                  className="h-10 sm:h-9 px-3 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                  title="Open Mid Exam Marks Entry for this subject"
                >
                  <FileCheck2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Input Mid Exam</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleSyncAttendanceAndAssignments}
                disabled={classStudents.length === 0 || !isAssessmentEditable}
                className="h-10 sm:h-9 px-3 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                title="Auto-fill Attendance %, Assignment %, summed Class Test totals, and Mid Exam marks"
              >
                <RefreshCw className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Sync Att, CT, Tasks &amp; Mid</span>
              </button>
              <button
                type="button"
                onClick={handleExportCSV}
                disabled={classStudents.length === 0}
                className="h-10 sm:h-9 px-3 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportPDF}
                disabled={classStudents.length === 0}
                className="h-10 sm:h-9 px-3 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <FileText className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                <span>PDF Sheet</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {statusMessage && (
        <div
          role={statusMessage.type === 'error' ? 'alert' : 'status'}
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs font-medium ${
            statusMessage.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMessage.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-slate-500 hover:text-slate-800 p-1 rounded"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Empty State if Teacher has no assigned subjects */}
      {visibleSubjects.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center">
          <Award className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h2 className="text-base font-bold text-slate-900">
            No Subjects Assigned Yet
          </h2>
          <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">
            Continuous assessment marks (T.C &amp; P.C) are unlocked once an administrator assigns theory or practical subjects to your faculty profile.
          </p>
        </div>
      ) : (
        <>
          {/* Selectors Card: Semester, Subject & Assessment Type (T.C / P.C) */}
          <section
            aria-label="Semester, Subject, and Assessment Type Selection"
            className="bg-white rounded-xl border border-slate-200 p-4 space-y-4"
          >
            {/* Semester Selector Row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 shrink-0 mr-1">
                  Semester
                </span>
                {availableSemesters.map(sem => {
                  const active = sem === selectedSemester;
                  return (
                    <button
                      key={sem}
                      type="button"
                      onClick={() => setSelectedSemester(sem)}
                      className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {sem} Sem
                    </button>
                  );
                })}
              </div>

              {selectedSubject && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 shrink-0">
                  <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono font-semibold text-slate-700">
                    T-P-C: {markDistribution.tpc}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200 font-medium text-slate-600">
                    {markDistribution.category === 'theory_only'
                      ? 'Theory-Only Subject'
                      : markDistribution.category === 'practical_only'
                        ? 'Practical-Only Subject'
                        : 'Theory + Practical Subject'}
                  </span>
                </div>
              )}
            </div>

            {/* Subject & Assessment Type Row */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end pt-3 border-t border-slate-100">
              <div className="lg:col-span-6">
                <label
                  htmlFor="ca-subject-select"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                >
                  Subject ({selectedSemester} Semester)
                </label>
                <select
                  id="ca-subject-select"
                  value={selectedSubject?.id || ''}
                  onChange={e => setSelectedSubjectId(e.target.value)}
                  className="w-full h-10 px-3 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                >
                  {semesterSubjects.map(sub => {
                    const dist = getBtebContinuousMarkDistribution(sub);
                    const tag =
                      dist.category === 'theory_only'
                        ? `Theory Only · TC ${dist.theoryContinuousMax}`
                        : dist.category === 'practical_only'
                          ? `Practical Only · PC ${dist.practicalContinuousMax}`
                          : `TC ${dist.theoryContinuousMax} / PC ${dist.practicalContinuousMax}`;
                    return (
                      <option key={sub.id} value={sub.id}>
                        {sub.code} — {sub.name} ({tag})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="lg:col-span-6">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Assessment Type (Independent T.C / P.C Rules)
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!canAccessTC}
                    onClick={() => setSelectedAssessmentType('TC')}
                    className={`h-10 px-2.5 sm:px-3 rounded-lg border text-xs font-semibold flex items-center justify-between gap-1.5 sm:gap-2 transition-colors ${
                      selectedAssessmentType === 'TC' && canAccessTC
                        ? 'bg-slate-900 text-white border-slate-900'
                        : canAccessTC
                          ? 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          : 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed'
                    }`}
                  >
                    <span className="sm:hidden">T.C · Theory</span>
                    <span className="hidden sm:inline truncate">T.C · Theory Cont.</span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0 ${
                        selectedAssessmentType === 'TC' && canAccessTC
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {markDistribution.theoryContinuousMax > 0
                        ? canAccessTC
                          ? `Max ${markDistribution.theoryContinuousMax}`
                          : 'Unassigned'
                        : 'N/A'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!canAccessPC}
                    onClick={() => setSelectedAssessmentType('PC')}
                    className={`h-10 px-2.5 sm:px-3 rounded-lg border text-xs font-semibold flex items-center justify-between gap-1.5 sm:gap-2 transition-colors ${
                      selectedAssessmentType === 'PC' && canAccessPC
                        ? 'bg-slate-900 text-white border-slate-900'
                        : canAccessPC
                          ? 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          : 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed'
                    }`}
                  >
                    <span className="sm:hidden">P.C · Practical</span>
                    <span className="hidden sm:inline truncate">P.C · Practical Cont.</span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0 ${
                        selectedAssessmentType === 'PC' && canAccessPC
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {markDistribution.practicalContinuousMax > 0
                        ? canAccessPC
                          ? `Max ${markDistribution.practicalContinuousMax}`
                          : 'Unassigned'
                        : 'N/A'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Subject-wise & Semester-wise Configuration Panel */}
          {showConfigPanel && selectedSubject && effectiveConfig && (
            <section
              aria-label="Continuous Assessment Weight and Maximum Marks Configuration"
              className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold text-slate-900">
                      {selectedAssessmentType === 'TC'
                        ? 'Theory Continuous (T.C) Configuration'
                        : 'Practical Continuous (P.C) Configuration'}
                    </h2>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                      {selectedSemester} Sem · {selectedSubject.code}
                    </span>
                    {!hasSavedCustomConfig && (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700">
                        BTEB Default Active
                      </span>
                    )}
                    {!isAdmin && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 inline-flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        Admin Managed
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Stored per semester, subject, and assessment type ({selectedAssessmentType}) — updating future rules will not alter other semesters or previously saved mark snapshots.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums border ${
                      configValidation.valid
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    Total Weight: {configValidation.activeWeightTotal}%
                  </span>
                </div>
              </div>

              {/* Max Continuous Marks + Component Rules Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
                {/* Applicable Max Marks Card */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-2">
                  <div>
                    <label
                      htmlFor="ca-max-marks-input"
                      className="text-xs font-bold text-slate-900 block"
                    >
                      Max {selectedAssessmentType} Marks
                    </label>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                      Official BTEB scale for {selectedSubject.code}:{' '}
                      <span className="font-semibold text-slate-700">
                        {selectedAssessmentType === 'TC'
                          ? markDistribution.theoryContinuousMax
                          : markDistribution.practicalContinuousMax}
                      </span>
                    </p>
                  </div>
                  <input
                    id="ca-max-marks-input"
                    type="number"
                    min={1}
                    max={500}
                    step="0.5"
                    disabled={!isAdmin}
                    value={effectiveConfig.maxContinuousMarks}
                    onChange={e => {
                      if (!isAdmin || !configDraft) return;
                      const val = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value));
                      setConfigDraft({
                        ...configDraft,
                        maxContinuousMarks: Number.isFinite(val) ? val : 0,
                      });
                    }}
                    className="w-full h-9 px-2.5 text-sm font-mono font-bold bg-white disabled:bg-slate-100 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                {/* Five Component Config Cards */}
                {COMPONENT_KEYS.map(key => {
                  const meta = COMPONENT_METADATA[key];
                  const comp = getComponentConfig(effectiveConfig.components, key);
                  return (
                    <div
                      key={key}
                      className={`p-3.5 rounded-xl border transition-colors flex flex-col justify-between gap-2.5 ${
                        comp.enabled
                          ? 'border-slate-200 bg-white'
                          : 'border-slate-200 bg-slate-50/70 opacity-75'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-slate-900">
                              {meta.label}
                            </span>
                            {meta.optional && (
                              <span className="text-[10px] font-medium px-1.5 py-0.2 bg-slate-100 text-slate-600 rounded">
                                Optional
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-500 mt-0.5 leading-tight">
                            {meta.description}
                          </p>
                        </div>

                        <label className="inline-flex items-center gap-1 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            aria-label={`Enable ${meta.label}`}
                            disabled={!isAdmin}
                            checked={comp.enabled}
                            onChange={e =>
                              updateConfigComponent(key, {
                                enabled: e.target.checked,
                                weight: e.target.checked ? comp.weight : 0,
                              })
                            }
                            className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor={`ca-weight-${key}`}
                            className="block text-[10px] font-semibold text-slate-500 mb-1"
                          >
                            Weight (%)
                          </label>
                          <input
                            id={`ca-weight-${key}`}
                            type="number"
                            min={0}
                            max={100}
                            step="1"
                            disabled={!isAdmin || !comp.enabled}
                            value={comp.enabled ? comp.weight : 0}
                            onChange={e =>
                              updateConfigComponent(key, {
                                weight:
                                  e.target.value === ''
                                    ? 0
                                    : Math.max(0, Math.min(100, Number(e.target.value))),
                              })
                            }
                            className="w-full h-8 px-2 text-xs font-mono font-semibold bg-white disabled:bg-slate-100 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`ca-scale-${key}`}
                            className="block text-[10px] font-semibold text-slate-500 mb-1"
                          >
                            Default Scale
                          </label>
                          <input
                            id={`ca-scale-${key}`}
                            type="number"
                            min={1}
                            max={1000}
                            step="1"
                            disabled={!isAdmin || !comp.enabled}
                            value={comp.maxMarks}
                            onChange={e =>
                              updateConfigComponent(key, {
                                maxMarks:
                                  e.target.value === ''
                                    ? 100
                                    : Math.max(1, Number(e.target.value)),
                              })
                            }
                            className="w-full h-8 px-2 text-xs font-mono bg-white disabled:bg-slate-100 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Validation Error + Admin Action Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <div className="text-xs">
                  {!configValidation.valid ? (
                    <span className="text-rose-700 font-semibold inline-flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{configValidation.error}</span>
                    </span>
                  ) : (
                    <span className="text-slate-500">
                      Formula: <span className="font-mono text-slate-700">Final {selectedAssessmentType} = (Σ Normalized % × Weight) ÷ 100 × {effectiveConfig.maxContinuousMarks}</span>
                    </span>
                  )}
                </div>

                {isAdmin && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!getComponentConfig(effectiveConfig.components, 'classTest').enabled && (
                      <button
                        type="button"
                        onClick={handleApplyClassTestsPreset}
                        className="h-9 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Include Class Tests (15%)</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleResetConfigToBtebDefault}
                      className="h-9 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                      <span>BTEB Default</span>
                    </button>
                    <button
                      type="button"
                      disabled={!configValidation.valid || isSavingConfig}
                      onClick={handleSaveConfig}
                      className="h-9 px-3.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{isSavingConfig ? 'Saving...' : 'Save Configuration'}</span>
                    </button>
                  </div>
                )}
              </div>

              {!getComponentConfig(effectiveConfig.components, 'classTest').enabled &&
                ctAggregateSummary.hasAnyRecordedMarks && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span>
                      <strong>{ctAggregateSummary.activeTestsCount} Class Test(s)</strong> (Max{' '}
                      <span className="font-mono font-semibold">{ctAggregateSummary.totalActiveFullMarks}</span>) are recorded for this subject, but Class Tests (Sum) weight is currently 0% in Weight Rules.
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={handleApplyClassTestsPreset}
                        className="h-7 px-2.5 bg-white hover:bg-amber-100 border border-amber-300 rounded-md text-[11px] font-semibold text-amber-900 whitespace-nowrap shrink-0"
                      >
                        Enable Class Tests (15%)
                      </button>
                    )}
                  </div>
                )}
            </section>
          )}

          {/* 4-Card KPI Summary Strip */}
          {selectedSubject && effectiveConfig && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
              <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Batch Students
                  </span>
                  <Users className="w-4 h-4 text-slate-400 shrink-0" />
                </div>
                <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-2">
                  {summaryKPI.totalStudents}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {summaryKPI.savedCount} saved · {selectedClass?.name || `${selectedSemester} Sem`}
                </p>
              </div>

              <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    {selectedAssessmentType} Max Marks
                  </span>
                  <Award className="w-4 h-4 text-emerald-600 shrink-0" />
                </div>
                <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-2 font-mono">
                  {effectiveConfig.maxContinuousMarks}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {selectedAssessmentType === 'TC' ? 'Theory Continuous' : 'Practical Continuous'}
                </p>
              </div>

              <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Class Average
                  </span>
                  <CheckCircle2 className="w-4 h-4 text-indigo-500 shrink-0" />
                </div>
                <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-2 font-mono">
                  {summaryKPI.avgMarks.toFixed(2)}{' '}
                  <span className="text-sm font-normal text-slate-400">
                    / {effectiveConfig.maxContinuousMarks}
                  </span>
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {summaryKPI.avgPercentage.toFixed(1)}% weighted average
                </p>
              </div>

              <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Weight Split
                  </span>
                  <SlidersHorizontal className="w-4 h-4 text-slate-400 shrink-0" />
                </div>
                <p className="text-sm sm:text-base font-bold text-slate-900 mt-2 leading-snug">
                  {activeWeightSummary || '—'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Normalized to 100% scale
                </p>
              </div>
            </div>
          )}

          {/* Assignment & Grade Distribution Summary Cards Section */}
          {selectedSubject && effectiveConfig && assignmentSummaryStats && (
            <section
              aria-label="Assignment Submissions, Average Marks, and Grade Distribution"
              className="space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Submissions &amp; Grade Distribution
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {assignmentSummaryStats.scopeLabel}
                  </p>
                </div>

                {matchingCourseworkForPart.length > 0 && (
                  <div className="flex items-center gap-2 shrink-0">
                    <label
                      htmlFor="ca-summary-scope-select"
                      className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap"
                    >
                      Scope
                    </label>
                    <select
                      id="ca-summary-scope-select"
                      aria-label="Summary assignment scope"
                      value={summaryScopeId}
                      onChange={e => setSummaryScopeId(e.target.value)}
                      className="h-9 px-2.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 max-w-[260px] truncate focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    >
                      <option value="ca_ledger">
                        Continuous Assessment ({selectedAssessmentType})
                      </option>
                      {matchingCourseworkForPart.map(cw => (
                        <option key={cw.id} value={cw.id}>
                          Assignment: {cw.title} (/{cw.maxMarks})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 tabular-nums">
                {/* Summary Card 1: Number of Submissions */}
                <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Submissions
                    </span>
                    <ClipboardCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <p
                        data-testid="summary-submissions-count"
                        className="text-2xl font-bold text-slate-900 font-mono"
                      >
                        {assignmentSummaryStats.submittedCount}{' '}
                        <span className="text-sm font-normal text-slate-400">
                          / {assignmentSummaryStats.totalStudents}
                        </span>
                      </p>
                      <span className="text-xs font-mono font-semibold text-emerald-700">
                        {assignmentSummaryStats.submissionRate.toFixed(0)}%
                      </span>
                    </div>

                    <svg
                      viewBox="0 0 100 6"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden mt-2.5"
                    >
                      <rect
                        x="0"
                        y="0"
                        width={Math.min(100, Math.max(0, assignmentSummaryStats.submissionRate))}
                        height="6"
                        className="fill-emerald-600"
                      />
                    </svg>
                  </div>

                  <p className="text-xs text-slate-500">
                    {assignmentSummaryStats.pendingCount} pending ·{' '}
                    {summaryScopeId === 'ca_ledger' && matchingCourseworkForPart.length > 0
                      ? `${matchingCourseworkForPart.length} linked task${
                          matchingCourseworkForPart.length === 1 ? '' : 's'
                        }`
                      : `${assignmentSummaryStats.evaluatedCount} graded`}
                  </p>
                </div>

                {/* Summary Card 2: Average Marks */}
                <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Average Marks
                    </span>
                    <TrendingUp className="w-4 h-4 text-sky-600 shrink-0" />
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <p
                        data-testid="summary-average-marks"
                        className="text-2xl font-bold text-slate-900 font-mono"
                      >
                        {assignmentSummaryStats.averageMarks !== null
                          ? assignmentSummaryStats.averageMarks.toFixed(2)
                          : '—'}{' '}
                        <span className="text-sm font-normal text-slate-400">
                          / {assignmentSummaryStats.maxMarks}
                        </span>
                      </p>
                      <span className="text-xs font-mono font-semibold text-sky-700">
                        {assignmentSummaryStats.averagePercentage !== null
                          ? `${assignmentSummaryStats.averagePercentage.toFixed(1)}%`
                          : '—'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1.5">
                      {assignmentSummaryStats.evaluatedCount > 0
                        ? `Across ${assignmentSummaryStats.evaluatedCount} evaluated student${
                            assignmentSummaryStats.evaluatedCount === 1 ? '' : 's'
                          }`
                        : 'Enter or save marks to compute average'}
                    </p>
                  </div>

                  <p className="text-xs text-slate-500 font-mono">
                    High{' '}
                    {assignmentSummaryStats.highestMarks !== null
                      ? assignmentSummaryStats.highestMarks.toFixed(1)
                      : '—'}{' '}
                    · Low{' '}
                    {assignmentSummaryStats.lowestMarks !== null
                      ? assignmentSummaryStats.lowestMarks.toFixed(1)
                      : '—'}
                  </p>
                </div>

                {/* Summary Card 3: Distribution of Grades (A+ to F) */}
                <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 flex flex-col justify-between gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Grade Distribution
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500">
                      <BarChart3 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{assignmentSummaryStats.evaluatedCount} graded</span>
                    </div>
                  </div>

                  <div
                    data-testid="summary-grade-distribution"
                    className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2 gap-x-4 gap-y-1.5"
                  >
                    {assignmentSummaryStats.gradeDistribution.map(item => {
                      const barFillMap: Record<GradeBucket, string> = {
                        'A+': 'fill-emerald-600',
                        A: 'fill-emerald-500',
                        'A-': 'fill-teal-500',
                        'B+': 'fill-sky-600',
                        B: 'fill-sky-500',
                        'B-': 'fill-cyan-500',
                        'C+': 'fill-indigo-500',
                        C: 'fill-amber-500',
                        D: 'fill-orange-500',
                        F: 'fill-rose-600',
                      };
                      return (
                        <div
                          key={item.grade}
                          title={`${item.grade} (${item.rangeLabel}): ${item.count} (${item.percentage}%)`}
                          className="flex items-center gap-2 text-xs min-w-0"
                        >
                          <span className="font-mono font-bold text-slate-900 w-5 shrink-0">
                            {item.grade}
                          </span>
                          <svg
                            viewBox="0 0 100 6"
                            preserveAspectRatio="none"
                            aria-hidden="true"
                            className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden min-w-[24px]"
                          >
                            <rect
                              x="0"
                              y="0"
                              width={item.percentage}
                              height="6"
                              className={barFillMap[item.grade]}
                            />
                          </svg>
                          <span className="font-mono text-[11px] text-slate-700 whitespace-nowrap min-w-[50px] text-right shrink-0">
                            {item.count} ({item.percentage}%)
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Student Marks Entry & Live Calculation Workspace */}
          {selectedSubject && effectiveConfig && (
            <section
              aria-label="Student Continuous Assessment Marks Table"
              className="bg-white rounded-xl border border-slate-200 overflow-hidden"
            >
              {/* Toolbar & One-Click Quick Max Marks Control */}
              <div className="p-4 border-b border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder="Search student by roll or name..."
                      aria-label="Search student by roll or name"
                      className="w-full h-9 pl-9 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {hasUnsavedMarks && (
                      <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                        Unsaved edits
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={
                        classStudents.length === 0 ||
                        !isAssessmentEditable ||
                        !configValidation.valid ||
                        isSavingMarks ||
                        isApplyingQuickMax
                      }
                      onClick={handleSaveMarks}
                      className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        {isSavingMarks
                          ? 'Saving...'
                          : `Save ${selectedAssessmentType} Marks`}
                      </span>
                    </button>
                  </div>
                </div>

                {/* One-Click Max Marks Control Bar */}
                {classStudents.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        htmlFor="ca-quick-max-target"
                        className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 shrink-0"
                      >
                        Quick Max
                      </label>
                      <select
                        id="ca-quick-max-target"
                        aria-label="Quick max mark component"
                        disabled={!isAssessmentEditable || isApplyingQuickMax}
                        value={quickMaxTarget}
                        onChange={e => setQuickMaxTarget(e.target.value as QuickMaxMarkTarget)}
                        className="h-8 px-2.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                      >
                        <option value="all">All Enabled Components</option>
                        {COMPONENT_KEYS.filter(k => getComponentConfig(effectiveConfig.components, k).enabled).map(k => (
                          <option key={k} value={k}>
                            {COMPONENT_METADATA[k].label} (Max {getComponentConfig(effectiveConfig.components, k).maxMarks})
                          </option>
                        ))}
                      </select>

                      <select
                        id="ca-quick-max-mode"
                        aria-label="Quick max mark action"
                        disabled={!isAssessmentEditable || isApplyingQuickMax}
                        value={quickMaxMode}
                        onChange={e => setQuickMaxMode(e.target.value as QuickMaxMarkMode)}
                        className="h-8 px-2.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                      >
                        <option value="fill_max_scores">Set Score to Max (100%)</option>
                        <option value="apply_max_scale">Update Max Scale (/ Max)</option>
                      </select>

                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {filteredStudents.length} student{filteredStudents.length === 1 ? '' : 's'}
                        {searchQuery.trim() ? ' matching filter' : ''}
                        {quickMaxMode === 'fill_max_scores'
                          ? ' · sets score = max'
                          : quickMaxTarget === 'all'
                            ? ' · syncs / Max to config defaults'
                            : ''}
                      </span>
                    </div>

                    <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5 self-start lg:self-auto">
                      {quickMaxMode === 'apply_max_scale' && quickMaxTarget !== 'all' && (
                        <div className="inline-flex items-center pl-1.5">
                          <span className="text-[11px] font-mono text-slate-500 mr-1">/</span>
                          <input
                            type="number"
                            min={1}
                            max={1000}
                            step="1"
                            aria-label="New max scale value"
                            disabled={!isAssessmentEditable || isApplyingQuickMax}
                            value={quickScaleInput}
                            onChange={e => setQuickScaleInput(e.target.value)}
                            className="w-14 h-8 px-1.5 text-xs font-mono font-semibold text-center bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={
                          filteredStudents.length === 0 ||
                          !isAssessmentEditable ||
                          isApplyingQuickMax ||
                          isSavingMarks
                        }
                        onClick={handleQuickMaxMarksOneClick}
                        className="h-8 px-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                        title={
                          quickMaxMode === 'fill_max_scores'
                            ? `Set ${quickMaxTarget === 'all' ? 'all enabled components' : COMPONENT_METADATA[quickMaxTarget].label} to max marks for ${filteredStudents.length} student(s) and save`
                            : `Apply max scale to ${filteredStudents.length} student(s) and save`
                        }
                      >
                        <CheckCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>
                          {isApplyingQuickMax
                            ? 'Applying...'
                            : quickMaxMode === 'fill_max_scores'
                              ? `Set Max Marks (${filteredStudents.length})`
                              : `Apply Max Scale (${filteredStudents.length})`}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {classStudents.length === 0 ? (
                <div className="p-10 text-center">
                  <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-800">
                    No active students enrolled in {selectedClass?.name || `${selectedSemester} Semester`}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Import or add students to this semester batch to record continuous assessment marks.
                  </p>
                </div>
              ) : filteredStudents.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No students match &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          <th className="py-3 px-3">Student</th>
                          {COMPONENT_KEYS.map(key => {
                            const comp = getComponentConfig(effectiveConfig.components, key);
                            if (!comp.enabled) return null;
                            return (
                              <th key={key} className="py-3 px-2">
                                <div className="whitespace-nowrap">{COMPONENT_METADATA[key].label}</div>
                                <div className="text-[10px] font-normal normal-case text-slate-400 whitespace-nowrap">
                                  Wt {comp.weight}% (Score / Max)
                                </div>
                              </th>
                            );
                          })}
                          <th className="py-3 px-2 text-right whitespace-nowrap">Weighted %</th>
                          <th className="py-3 px-2 text-right whitespace-nowrap">
                            Final {selectedAssessmentType} (/{effectiveConfig.maxContinuousMarks})
                          </th>
                          <th className="py-3 px-3 text-right whitespace-nowrap">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {filteredStudents.map(stu => {
                          const draft =
                            studentDrafts[stu.id] ||
                            buildDraftFromConfigAndMark(effectiveConfig);
                          const calc = studentCalculations[stu.id];
                          const markId = buildContinuousMarkId(
                            selectedSemester,
                            selectedSubject.id,
                            selectedAssessmentType,
                            stu.id
                          );
                          const existingMark = continuousAssessmentMarks.find(
                            m => m.id === markId
                          );
                          const snapshotOutdated = isMarkSnapshotOutdated(
                            existingMark,
                            effectiveConfig
                          );

                          return (
                            <tr
                              key={stu.id}
                              className="hover:bg-slate-50/70 transition-colors align-top"
                            >
                              <td className="py-3 px-3">
                                <div className="flex items-center gap-2 min-w-[140px]">
                                  <Avatar src={stu.avatar} name={stu.name} size="sm" />
                                  <div className="min-w-0">
                                    <p className="font-semibold text-slate-900 truncate">
                                      {stu.name}
                                    </p>
                                    <p className="text-[11px] font-mono text-slate-500">
                                      Roll {stu.rollNumber}
                                    </p>
                                  </div>
                                </div>
                              </td>

                              {COMPONENT_KEYS.map(key => {
                                const comp = getComponentConfig(effectiveConfig.components, key);
                                if (!comp.enabled) return null;

                                const scoreField = `${key}Score` as keyof StudentDraftScores;
                                const maxField = `${key}Max` as keyof StudentDraftScores;
                                const compCalc = calc?.breakdown[key];
                                const scoreNum = toNumericOrZero(draft[scoreField] ?? '0');
                                const maxNum = Math.max(1, toNumericOrZero(draft[maxField] ?? '') || comp.maxMarks || 100);
                                const isInvalid = scoreNum < 0 || scoreNum > maxNum;
                                const stuCtAgg = key === 'classTest' ? ctAggregateSummary.byStudentId[stu.id] : undefined;

                                return (
                                  <td key={key} className="py-3 px-2">
                                    <div className="flex items-center gap-0.5">
                                      <input
                                        type="number"
                                        min={0}
                                        step="0.5"
                                        disabled={!isAssessmentEditable}
                                        aria-label={`${stu.name} ${COMPONENT_METADATA[key].label} score`}
                                        value={draft[scoreField] ?? '0'}
                                        onChange={e =>
                                          updateStudentScoreField(
                                            stu.id,
                                            scoreField,
                                            e.target.value
                                          )
                                        }
                                        className={`w-[54px] h-8 px-1.5 text-xs font-mono font-semibold rounded-md border focus:outline-none focus:ring-2 ${
                                          isInvalid
                                            ? 'border-rose-400 bg-rose-50 text-rose-800 focus:ring-rose-500/20'
                                            : 'border-slate-200 bg-white text-slate-900 focus:ring-emerald-600/20 focus:border-emerald-600'
                                        }`}
                                      />
                                      <span className="text-slate-400 text-[11px]">/</span>
                                      <input
                                        type="number"
                                        min={1}
                                        step="1"
                                        disabled={!isAssessmentEditable}
                                        aria-label={`${stu.name} ${COMPONENT_METADATA[key].label} max marks`}
                                        value={draft[maxField] ?? String(comp.maxMarks || 20)}
                                        onChange={e =>
                                          updateStudentScoreField(
                                            stu.id,
                                            maxField,
                                            e.target.value
                                          )
                                        }
                                        className="w-[46px] h-8 px-1 text-[11px] font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                                      />
                                    </div>
                                    <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-slate-500">
                                      <span>{compCalc?.normalizedPct.toFixed(0)}%</span>
                                      <span className="text-emerald-700 font-semibold">
                                        +{compCalc?.contributionPct.toFixed(1)}%
                                      </span>
                                    </div>
                                    {stuCtAgg && stuCtAgg.activeTestsCount > 0 && (
                                      <div className="mt-0.5 text-[10px] text-slate-500 font-mono truncate max-w-[110px]">
                                        Sum of {stuCtAgg.activeTestsCount} CT{stuCtAgg.activeTestsCount === 1 ? '' : 's'}
                                      </div>
                                    )}
                                  </td>
                                );
                              })}

                              <td className="py-3 px-2 text-right font-mono font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                                {calc ? `${calc.totalPercentage.toFixed(2)}%` : '0.00%'}
                              </td>

                              <td className="py-3 px-2 text-right tabular-nums whitespace-nowrap">
                                <span className="inline-flex items-baseline gap-1 px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-mono font-bold whitespace-nowrap">
                                  <span>{calc ? calc.finalMarks.toFixed(2) : '0.00'}</span>
                                  <span className="text-[10px] font-normal text-emerald-700">
                                    / {effectiveConfig.maxContinuousMarks}
                                  </span>
                                </span>
                                {snapshotOutdated && existingMark && (
                                  <div className="text-[10px] text-amber-700 mt-1">
                                    Saved: {existingMark.finalMarks.toFixed(2)} (old rule)
                                  </div>
                                )}
                              </td>

                              <td className="py-3 px-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setBreakdownStudentId(stu.id)}
                                  className="h-8 px-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                                  aria-label={`View breakdown for ${stu.name}`}
                                >
                                  <Eye className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                  <span>Breakdown</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Card List */}
                  <div className="md:hidden divide-y divide-slate-200">
                    {filteredStudents.map(stu => {
                      const draft =
                        studentDrafts[stu.id] ||
                        buildDraftFromConfigAndMark(effectiveConfig);
                      const calc = studentCalculations[stu.id];

                      return (
                        <div key={stu.id} className="p-4 space-y-3">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar src={stu.avatar} name={stu.name} size="sm" />
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900 truncate">
                                  {stu.name}
                                </p>
                                <p className="text-xs font-mono text-slate-500">
                                  Roll {stu.rollNumber}
                                </p>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <div className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-mono text-xs font-bold tabular-nums">
                                {calc ? calc.finalMarks.toFixed(2) : '0.00'} /{' '}
                                {effectiveConfig.maxContinuousMarks}
                              </div>
                              <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                                {calc ? calc.totalPercentage.toFixed(1) : '0.0'}% total
                              </p>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            {COMPONENT_KEYS.map(key => {
                              const comp = getComponentConfig(effectiveConfig.components, key);
                              if (!comp.enabled) return null;
                              const scoreField = `${key}Score` as keyof StudentDraftScores;
                              const maxField = `${key}Max` as keyof StudentDraftScores;
                              const compCalc = calc?.breakdown[key];

                              return (
                                <div
                                  key={key}
                                  className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5"
                                >
                                  <div className="flex items-center justify-between text-[11px]">
                                    <span className="font-semibold text-slate-800">
                                      {COMPONENT_METADATA[key].shortLabel} ({comp.weight}%)
                                    </span>
                                    <span className="font-mono font-semibold text-emerald-700">
                                      +{compCalc?.contributionPct.toFixed(1)}%
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="number"
                                      min={0}
                                      step="0.5"
                                      disabled={!isAssessmentEditable}
                                      aria-label={`${stu.name} ${COMPONENT_METADATA[key].label} score`}
                                      value={draft[scoreField] ?? '0'}
                                      onChange={e =>
                                        updateStudentScoreField(
                                          stu.id,
                                          scoreField,
                                          e.target.value
                                        )
                                      }
                                      className="w-full h-8 px-2 text-xs font-mono font-semibold bg-white border border-slate-200 rounded text-slate-900"
                                    />
                                    <span className="text-slate-400 text-xs">/</span>
                                    <input
                                      type="number"
                                      min={1}
                                      step="1"
                                      disabled={!isAssessmentEditable}
                                      aria-label={`${stu.name} ${COMPONENT_METADATA[key].label} max`}
                                      value={draft[maxField] ?? String(comp.maxMarks || 20)}
                                      onChange={e =>
                                        updateStudentScoreField(
                                          stu.id,
                                          maxField,
                                          e.target.value
                                        )
                                      }
                                      className="w-14 h-8 px-1.5 text-[11px] font-mono bg-white border border-slate-200 rounded text-slate-600"
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <button
                            type="button"
                            onClick={() => setBreakdownStudentId(stu.id)}
                            className="w-full h-9 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                          >
                            <Eye className="w-3.5 h-3.5 text-slate-500" />
                            <span>View Student Breakdown</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </section>
          )}
        </>
      )}

      {/* Student-Wise Assessment Breakdown Modal */}
      {breakdownStudent && breakdownCalculation && selectedSubject && effectiveConfig && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setBreakdownStudentId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Continuous assessment breakdown for ${breakdownStudent.name}`}
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-xl max-w-xl w-full shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                  {selectedAssessmentType === 'TC'
                    ? 'Theory Continuous (T.C) Breakdown'
                    : 'Practical Continuous (P.C) Breakdown'}
                </p>
                <h3 className="text-base font-bold text-slate-900 truncate mt-0.5">
                  {breakdownStudent.name} · Roll {breakdownStudent.rollNumber}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {selectedSubject.code} — {selectedSubject.name} ({selectedSemester} Semester)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBreakdownStudentId(null)}
                aria-label="Close breakdown dialog"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                      <th className="py-2.5 px-3">Component</th>
                      <th className="py-2.5 px-3 text-right">Score</th>
                      <th className="py-2.5 px-3 text-right">Norm. %</th>
                      <th className="py-2.5 px-3 text-right">Weight</th>
                      <th className="py-2.5 px-3 text-right">Contrib. %</th>
                      <th className="py-2.5 px-3 text-right">Marks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {COMPONENT_KEYS.map(key => {
                      const item = breakdownCalculation.breakdown[key];
                      const stuCtBreakdown =
                        key === 'classTest' && breakdownStudent
                          ? ctAggregateSummary.byStudentId[breakdownStudent.id]
                          : undefined;
                      return (
                        <tr
                          key={key}
                          className={item.enabled ? 'text-slate-800' : 'text-slate-400 bg-slate-50/50'}
                        >
                          <td className="py-2.5 px-3 font-sans font-semibold">
                            <div>
                              {item.label}
                              {!item.enabled && (
                                <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                                  (Disabled)
                                </span>
                              )}
                            </div>
                            {stuCtBreakdown && stuCtBreakdown.activeTestsCount > 0 && (
                              <div className="text-[10px] font-mono font-normal text-slate-500 mt-0.5">
                                {stuCtBreakdown.perTest
                                  .filter(t => t.isActiveTest)
                                  .map(t => `${t.title}: ${t.obtained ?? 0}/${t.fullMarks}`)
                                  .join(' + ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {item.enabled ? `${item.obtained} / ${item.max}` : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {item.enabled ? `${item.normalizedPct.toFixed(2)}%` : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {item.enabled ? `${item.weight}%` : '0%'}
                          </td>
                          <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">
                            {item.enabled ? `${item.contributionPct.toFixed(2)}%` : '0.00%'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold">
                            {item.enabled ? item.contributionMarks.toFixed(2) : '0.00'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                      <td className="py-3 px-3" colSpan={4}>
                        Total Weighted Score (Scaled to {effectiveConfig.maxContinuousMarks} Max)
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-emerald-700">
                        {breakdownCalculation.totalPercentage.toFixed(2)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-base">
                        {breakdownCalculation.finalMarks.toFixed(2)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 font-mono">
                Final {selectedAssessmentType} = ({breakdownCalculation.totalPercentage.toFixed(2)} ÷ 100) × {effectiveConfig.maxContinuousMarks} ={' '}
                <span className="font-bold text-slate-900">
                  {breakdownCalculation.finalMarks.toFixed(2)} / {effectiveConfig.maxContinuousMarks}
                </span>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setBreakdownStudentId(null)}
                className="h-9 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
