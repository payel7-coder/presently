import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAttendance } from '../context/AttendanceContext';
import { Avatar } from './Avatar';
import {
  AssessmentType,
  ClassGroup,
  MidExamAttendanceStatus,
  MidExamConfig,
  Student,
  Subject,
  SubjectPart,
} from '../types/attendance';
import {
  applyQuickMidExamMarks,
  buildMidExamConfigId,
  buildMidExamMarkId,
  calculateDefaultPassMarks,
  calculateMidExamSummaryStats,
  canUserAccessMidExamPart,
  DEFAULT_MID_EXAM_FULL_MARKS,
  exportMidExamMarksToCSV,
  filterVisibleSubjectsForMidExam,
  getDefaultMidExamConfig,
  getSupportedMidExamPartsForSubject,
  MidExamDraftEntry,
  sanitizeMidExamMarksForBatch,
  validateMidExamConfigInput,
} from '../utils/midExamLogic';
import { resolveLetterGrade } from '../utils/continuousAssessmentLogic';
import { generateMidExamMarksPDF } from '../utils/pdfMidExamMarks';
import {
  AlertTriangle,
  Award,
  BarChart3,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileCheck2,
  FileText,
  Lock,
  Save,
  Search,
  SlidersHorizontal,
  TrendingUp,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';

interface MidExamMarksManagerProps {
  initialSubjectId?: string;
  initialPart?: SubjectPart;
  onOpenContinuousAssessment?: (subjectId: string, assessmentType: AssessmentType) => void;
}

type StatusFilterOption = 'all' | MidExamAttendanceStatus | 'pending';

const FULL_MARKS_PRESETS = [20, 25, 30, 40, 50];

export const MidExamMarksManager: React.FC<MidExamMarksManagerProps> = ({
  initialSubjectId,
  initialPart,
  onOpenContinuousAssessment,
}) => {
  const {
    currentUser,
    classes,
    subjects,
    assignments,
    students,
    midExamConfigs,
    midExamMarks,
    saveMidExamConfig,
    saveMidExamMarks,
  } = useAttendance();

  const visibleSubjects = useMemo(
    () =>
      filterVisibleSubjectsForMidExam({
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
  const [selectedPart, setSelectedPart] = useState<SubjectPart>(
    () => initialPart || 'theory'
  );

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

  const supportedParts = useMemo(
    () => getSupportedMidExamPartsForSubject(selectedSubject),
    [selectedSubject]
  );

  const canAccessTheory = useMemo(() => {
    if (!selectedSubject || !supportedParts.includes('theory')) return false;
    return canUserAccessMidExamPart({
      user: currentUser,
      subjectId: selectedSubject.id,
      part: 'theory',
      assignments,
    });
  }, [selectedSubject, supportedParts, currentUser, assignments]);

  const canAccessPractical = useMemo(() => {
    if (!selectedSubject || !supportedParts.includes('practical')) return false;
    return canUserAccessMidExamPart({
      user: currentUser,
      subjectId: selectedSubject.id,
      part: 'practical',
      assignments,
    });
  }, [selectedSubject, supportedParts, currentUser, assignments]);

  useEffect(() => {
    if (!selectedSubject) return;
    if (selectedPart === 'theory' && !canAccessTheory && canAccessPractical) {
      setSelectedPart('practical');
    } else if (selectedPart === 'practical' && !canAccessPractical && canAccessTheory) {
      setSelectedPart('theory');
    }
  }, [selectedSubject, selectedPart, canAccessTheory, canAccessPractical]);

  const persistedConfig: MidExamConfig | null = useMemo(() => {
    if (!selectedSubject || !selectedClass) return null;
    const cfgId = buildMidExamConfigId(selectedSemester, selectedSubject.id, selectedPart);
    return (
      midExamConfigs.find(c => c.id === cfgId) ||
      getDefaultMidExamConfig({
        subject: selectedSubject,
        semester: selectedSemester,
        classId: selectedClass.id,
        part: selectedPart,
      })
    );
  }, [selectedSubject, selectedClass, selectedSemester, selectedPart, midExamConfigs]);

  const [showSetupPanel, setShowSetupPanel] = useState<boolean>(false);
  const [configDraft, setConfigDraft] = useState<MidExamConfig | null>(null);
  const [passMarksManuallyEdited, setPassMarksManuallyEdited] = useState<boolean>(false);
  const [isSavingConfig, setIsSavingConfig] = useState<boolean>(false);

  useEffect(() => {
    if (persistedConfig) {
      setConfigDraft({ ...persistedConfig });
      setPassMarksManuallyEdited(false);
    } else {
      setConfigDraft(null);
    }
  }, [persistedConfig]);

  const effectiveConfig = configDraft || persistedConfig;

  const classStudents: Student[] = useMemo(() => {
    if (!selectedClass) return [];
    return [...students]
      .filter(s => s.classId === selectedClass.id && s.status === 'active')
      .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));
  }, [students, selectedClass]);

  const [studentDrafts, setStudentDrafts] = useState<Record<string, MidExamDraftEntry>>({});
  const [hasUnsavedMarks, setHasUnsavedMarks] = useState<boolean>(false);
  const [isSavingMarks, setIsSavingMarks] = useState<boolean>(false);
  const [quickFillInput, setQuickFillInput] = useState<string>(
    String(DEFAULT_MID_EXAM_FULL_MARKS)
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilterOption>('all');
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const marksInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (!selectedSubject || !effectiveConfig) {
      setStudentDrafts({});
      setHasUnsavedMarks(false);
      return;
    }

    const nextDrafts: Record<string, MidExamDraftEntry> = {};
    classStudents.forEach(stu => {
      const markId = buildMidExamMarkId(
        selectedSemester,
        selectedSubject.id,
        selectedPart,
        stu.id
      );
      const existing = midExamMarks.find(m => m.id === markId);
      if (existing) {
        nextDrafts[stu.id] = {
          status: existing.status,
          marksInput:
            existing.status === 'absent'
              ? '0'
              : existing.marksObtained !== null && existing.marksObtained !== undefined
                ? String(existing.marksObtained)
                : '',
          remarks: existing.remarks || '',
        };
      } else {
        nextDrafts[stu.id] = {
          status: 'present',
          marksInput: '',
          remarks: '',
        };
      }
    });

    setStudentDrafts(nextDrafts);
    setHasUnsavedMarks(false);
    setQuickFillInput(String(effectiveConfig.fullMarks));
  }, [
    selectedSubject,
    selectedSemester,
    selectedPart,
    classStudents,
    midExamMarks,
    persistedConfig,
  ]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classStudents.filter(stu => {
      if (q) {
        const matchesQuery =
          stu.name.toLowerCase().includes(q) ||
          stu.rollNumber.toLowerCase().includes(q) ||
          (stu.registrationNumber && stu.registrationNumber.toLowerCase().includes(q));
        if (!matchesQuery) return false;
      }

      if (statusFilter !== 'all') {
        const draft = studentDrafts[stu.id];
        const status = draft?.status || 'present';
        const hasMark = (draft?.marksInput ?? '').trim() !== '';
        if (statusFilter === 'pending') {
          return status !== 'absent' && !hasMark;
        }
        return status === statusFilter;
      }

      return true;
    });
  }, [classStudents, searchQuery, statusFilter, studentDrafts]);

  const summaryStats = useMemo(() => {
    const fullMarks = effectiveConfig?.fullMarks || DEFAULT_MID_EXAM_FULL_MARKS;
    const passMarks = effectiveConfig?.passMarks ?? calculateDefaultPassMarks(fullMarks);
    return calculateMidExamSummaryStats({
      students: classStudents,
      drafts: studentDrafts,
      fullMarks,
      passMarks,
    });
  }, [classStudents, studentDrafts, effectiveConfig]);

  const savedMarksCount = useMemo(() => {
    if (!selectedSubject) return 0;
    return classStudents.filter(stu => {
      const markId = buildMidExamMarkId(
        selectedSemester,
        selectedSubject.id,
        selectedPart,
        stu.id
      );
      return midExamMarks.some(m => m.id === markId);
    }).length;
  }, [classStudents, selectedSubject, selectedSemester, selectedPart, midExamMarks]);

  if (!currentUser) return null;

  const isPartEditable =
    selectedPart === 'theory' ? canAccessTheory : canAccessPractical;

  const updateFullMarksDraft = (nextFull: number) => {
    if (!configDraft) return;
    const safeFull = Number.isFinite(nextFull) ? nextFull : 0;
    setConfigDraft(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        fullMarks: safeFull,
        passMarks: passMarksManuallyEdited
          ? Math.min(prev.passMarks, Math.max(0, safeFull))
          : calculateDefaultPassMarks(safeFull),
      };
    });
    if (safeFull > 0) {
      setQuickFillInput(String(safeFull));
    }
  };

  const handleSaveSetup = async () => {
    if (!selectedSubject || !selectedClass || !configDraft || !isPartEditable) return;
    const check = validateMidExamConfigInput(configDraft);
    if (!check.valid) {
      setStatusMessage({
        type: 'error',
        text: check.error || 'Please verify mid exam configuration details.',
      });
      return;
    }

    setIsSavingConfig(true);
    setStatusMessage(null);
    try {
      const saved = await saveMidExamConfig({
        semester: selectedSemester,
        subjectId: selectedSubject.id,
        subjectCode: selectedSubject.code,
        classId: selectedClass.id,
        part: selectedPart,
        examTitle: configDraft.examTitle,
        examDate: configDraft.examDate,
        fullMarks: configDraft.fullMarks,
        passMarks: configDraft.passMarks,
      });
      setConfigDraft(saved);
      setStatusMessage({
        type: 'success',
        text: `Saved Mid Exam setup for ${selectedSubject.code} (${selectedPart === 'practical' ? 'Practical' : 'Theory'}): Full Marks ${saved.fullMarks}, Pass Marks ${saved.passMarks}.`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Unable to save mid exam setup.',
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const updateStudentStatus = (studentId: string, status: MidExamAttendanceStatus) => {
    if (!isPartEditable) return;
    setStudentDrafts(prev => {
      const cur = prev[studentId] || { status: 'present', marksInput: '', remarks: '' };
      return {
        ...prev,
        [studentId]: {
          ...cur,
          status,
          marksInput:
            status === 'absent'
              ? '0'
              : cur.status === 'absent' && cur.marksInput === '0'
                ? ''
                : cur.marksInput,
        },
      };
    });
    setHasUnsavedMarks(true);
  };

  const updateStudentMarks = (studentId: string, marksInput: string) => {
    if (!isPartEditable) return;
    setStudentDrafts(prev => {
      const cur = prev[studentId] || { status: 'present', marksInput: '', remarks: '' };
      return {
        ...prev,
        [studentId]: {
          ...cur,
          marksInput,
        },
      };
    });
    setHasUnsavedMarks(true);
  };

  const updateStudentRemarks = (studentId: string, remarks: string) => {
    if (!isPartEditable) return;
    setStudentDrafts(prev => {
      const cur = prev[studentId] || { status: 'present', marksInput: '', remarks: '' };
      return {
        ...prev,
        [studentId]: {
          ...cur,
          remarks,
        },
      };
    });
    setHasUnsavedMarks(true);
  };

  const handleQuickFillPresent = () => {
    if (!effectiveConfig || !isPartEditable || filteredStudents.length === 0) return;
    const parsed = quickFillInput.trim() === '' ? null : Number(quickFillInput);
    const res = applyQuickMidExamMarks({
      targetStudentIds: filteredStudents.map(s => s.id),
      allStudentIds: classStudents.map(s => s.id),
      currentDrafts: studentDrafts,
      fullMarks: effectiveConfig.fullMarks,
      mode: 'fill_present',
      targetMarks: parsed,
    });

    if (!res.valid) {
      setStatusMessage({
        type: 'error',
        text: res.error || 'Enter a valid numeric mark within full marks.',
      });
      return;
    }

    setStudentDrafts(res.drafts);
    setHasUnsavedMarks(true);
    setStatusMessage({
      type: 'success',
      text: `Applied ${parsed} / ${effectiveConfig.fullMarks} to ${res.updatedCount} present student${res.updatedCount === 1 ? '' : 's'}${res.absentCount > 0 ? ` (${res.absentCount} absent kept at 0)` : ''}. Click Save Mid Exam Marks to persist.`,
    });
  };

  const handleMarkUnenteredAbsent = () => {
    if (!effectiveConfig || !isPartEditable || filteredStudents.length === 0) return;
    const res = applyQuickMidExamMarks({
      targetStudentIds: filteredStudents.map(s => s.id),
      allStudentIds: classStudents.map(s => s.id),
      currentDrafts: studentDrafts,
      fullMarks: effectiveConfig.fullMarks,
      mode: 'mark_unentered_absent',
    });

    if (!res.valid) {
      setStatusMessage({
        type: 'error',
        text: res.error || 'Unable to mark unentered students as absent.',
      });
      return;
    }

    setStudentDrafts(res.drafts);
    if (res.updatedCount > 0) {
      setHasUnsavedMarks(true);
    }
    setStatusMessage({
      type: 'success',
      text:
        res.updatedCount > 0
          ? `Marked ${res.updatedCount} unentered student${res.updatedCount === 1 ? '' : 's'} as Absent (0 marks). Click Save Mid Exam Marks to persist.`
          : 'All visible students already have marks or are marked Absent.',
    });
  };

  const handleSaveMarks = async () => {
    if (!selectedSubject || !selectedClass || !effectiveConfig || !isPartEditable) return;

    const cfgCheck = validateMidExamConfigInput(effectiveConfig);
    if (!cfgCheck.valid) {
      setStatusMessage({
        type: 'error',
        text: cfgCheck.error || 'Fix Mid Exam setup before saving marks.',
      });
      return;
    }

    const sanitized = sanitizeMidExamMarksForBatch({
      students: classStudents,
      drafts: studentDrafts,
      fullMarks: effectiveConfig.fullMarks,
    });
    if (!sanitized.valid) {
      setStatusMessage({
        type: 'error',
        text: sanitized.error || 'Please fix invalid student marks.',
      });
      return;
    }

    setIsSavingMarks(true);
    setStatusMessage(null);
    try {
      const savedConfig = await saveMidExamConfig({
        semester: selectedSemester,
        subjectId: selectedSubject.id,
        subjectCode: selectedSubject.code,
        classId: selectedClass.id,
        part: selectedPart,
        examTitle: effectiveConfig.examTitle,
        examDate: effectiveConfig.examDate,
        fullMarks: effectiveConfig.fullMarks,
        passMarks: effectiveConfig.passMarks,
      });

      await saveMidExamMarks({
        semester: selectedSemester,
        subjectId: selectedSubject.id,
        classId: selectedClass.id,
        part: selectedPart,
        entries: sanitized.entries,
        configOverride: savedConfig,
      });

      setHasUnsavedMarks(false);
      setStatusMessage({
        type: 'success',
        text: `Saved Mid Exam marks for ${sanitized.entries.length} students in ${selectedSubject.code} (${selectedPart === 'practical' ? 'Practical' : 'Theory'}, out of ${savedConfig.fullMarks}).`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Unable to save mid exam marks.',
      });
    } finally {
      setIsSavingMarks(false);
    }
  };

  const handleExportCSV = () => {
    if (!selectedSubject || !selectedClass || !effectiveConfig) return;
    const csv = exportMidExamMarksToCSV({
      subject: selectedSubject,
      classGroup: selectedClass,
      config: effectiveConfig,
      students: classStudents,
      drafts: studentDrafts,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `BTEB_MidExam_${selectedSubject.code}_${selectedPart}_${selectedSemester}_Sem.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportPDF = () => {
    if (!selectedSubject || !selectedClass || !effectiveConfig) return;
    const pdf = generateMidExamMarksPDF({
      subject: selectedSubject,
      classGroup: selectedClass,
      config: effectiveConfig,
      students: classStudents,
      drafts: studentDrafts,
      generatedBy: currentUser,
    });
    pdf.save(`BTEB_MidExam_${selectedSubject.code}_${selectedPart}_${selectedSemester}_Sem.pdf`);
  };

  const handleRowKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, rowIndex: number) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    for (let nextIdx = rowIndex + 1; nextIdx < filteredStudents.length; nextIdx++) {
      const nextStu = filteredStudents[nextIdx];
      const nextEl = marksInputRefs.current[nextStu.id];
      if (nextEl && !nextEl.disabled) {
        nextEl.focus();
        nextEl.select();
        return;
      }
    }
  };

  const maxBucketCount = Math.max(
    1,
    ...summaryStats.gradeDistribution.map(g => g.count)
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="pb-5 sm:pb-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-emerald-700 inline-flex items-center gap-1">
              <FileCheck2 className="w-3.5 h-3.5" />
              Mid Examination Desk
            </span>
            <span>·</span>
            <span>BTEB Probidhan 2022 (CST 85)</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mt-1">
            Mid Exam Marks Entry
          </h1>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl">
            Record student midterm examination marks (default full marks 30), track exam attendance, and sync directly into Continuous Assessment (T.C / P.C).
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
          {selectedSubject && effectiveConfig && (
            <>
              <button
                type="button"
                onClick={() => setShowSetupPanel(prev => !prev)}
                className={`h-10 sm:h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  showSetupPanel
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>Exam Setup</span>
                {showSetupPanel ? (
                  <ChevronUp className="w-3.5 h-3.5 shrink-0 opacity-75" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-75" />
                )}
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
              {onOpenContinuousAssessment && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenContinuousAssessment(
                      selectedSubject.id,
                      selectedPart === 'practical' ? 'PC' : 'TC'
                    )
                  }
                  className="h-10 sm:h-9 px-3 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Award className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Open {selectedPart === 'practical' ? 'P.C' : 'T.C'} Ledger</span>
                </button>
              )}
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

      {/* Empty State if no assigned subjects */}
      {visibleSubjects.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center">
          <FileCheck2 className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h2 className="text-base font-bold text-slate-900">No Subjects Assigned Yet</h2>
          <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">
            Mid Exam marks entry becomes available once an administrator allocates Theory or Practical subjects to your faculty profile.
          </p>
        </div>
      ) : (
        <>
          {/* Scope Selector Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label
                  htmlFor="mid-semester-select"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                >
                  Semester
                </label>
                <select
                  id="mid-semester-select"
                  value={selectedSemester}
                  onChange={e => setSelectedSemester(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                >
                  {availableSemesters.map(sem => (
                    <option key={sem} value={sem}>
                      {sem} Semester
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="mid-subject-select"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                >
                  Subject
                </label>
                <select
                  id="mid-subject-select"
                  value={selectedSubject?.id || ''}
                  onChange={e => setSelectedSubjectId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                >
                  {semesterSubjects.map(sub => (
                    <option key={sub.id} value={sub.id}>
                      {sub.code} — {sub.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Subject Component
                </span>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg border border-slate-200 h-10">
                  <button
                    type="button"
                    disabled={!canAccessTheory}
                    onClick={() => setSelectedPart('theory')}
                    className={`rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      selectedPart === 'theory'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed'
                    }`}
                  >
                    Theory
                  </button>
                  <button
                    type="button"
                    disabled={!canAccessPractical}
                    onClick={() => setSelectedPart('practical')}
                    className={`rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      selectedPart === 'practical'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed'
                    }`}
                  >
                    Practical
                  </button>
                </div>
              </div>
            </div>

            {selectedSubject && effectiveConfig && (
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">
                    {effectiveConfig.examTitle}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    Batch: <strong className="text-slate-900">{selectedClass?.name || selectedSemester}</strong>
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    Exam Date: <strong className="font-mono text-slate-900">{effectiveConfig.examDate}</strong>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 font-mono font-semibold text-slate-900">
                    Full Marks: {effectiveConfig.fullMarks}
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 font-mono font-semibold text-emerald-800">
                    Pass Marks: {effectiveConfig.passMarks}
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-white border border-slate-200 font-mono text-slate-700">
                    Saved: {savedMarksCount}/{classStudents.length}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Collapsible Exam Setup Panel */}
          {showSetupPanel && configDraft && selectedSubject && (
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Mid Exam Setup ({selectedSubject.code} · {selectedPart === 'practical' ? 'Practical' : 'Theory'})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Configure exam title, date, full marks (default 30), and passing threshold for this subject and semester.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 mr-1">
                    Full Marks Preset:
                  </span>
                  {FULL_MARKS_PRESETS.map(preset => (
                    <button
                      key={preset}
                      type="button"
                      disabled={!isPartEditable}
                      onClick={() => updateFullMarksDraft(preset)}
                      className={`h-7 px-2.5 rounded-md text-xs font-mono font-semibold border transition-colors ${
                        Number(configDraft.fullMarks) === preset
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label
                    htmlFor="mid-exam-title-input"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Exam Title
                  </label>
                  <input
                    id="mid-exam-title-input"
                    type="text"
                    value={configDraft.examTitle}
                    disabled={!isPartEditable}
                    onChange={e =>
                      setConfigDraft(prev => (prev ? { ...prev, examTitle: e.target.value } : prev))
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    placeholder="Theory Mid Examination"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mid-exam-date-input"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Exam Date
                  </label>
                  <input
                    id="mid-exam-date-input"
                    type="date"
                    value={configDraft.examDate}
                    disabled={!isPartEditable}
                    onChange={e =>
                      setConfigDraft(prev => (prev ? { ...prev, examDate: e.target.value } : prev))
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mid-exam-full-marks-input"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Full Marks
                  </label>
                  <input
                    id="mid-exam-full-marks-input"
                    type="number"
                    min={1}
                    max={500}
                    step="0.5"
                    value={configDraft.fullMarks}
                    disabled={!isPartEditable}
                    onChange={e => updateFullMarksDraft(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mid-exam-pass-marks-input"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Pass Marks (40% default)
                  </label>
                  <input
                    id="mid-exam-pass-marks-input"
                    type="number"
                    min={0}
                    max={configDraft.fullMarks || 500}
                    step="0.5"
                    value={configDraft.passMarks}
                    disabled={!isPartEditable}
                    onChange={e => {
                      setPassMarksManuallyEdited(true);
                      setConfigDraft(prev =>
                        prev ? { ...prev, passMarks: Number(e.target.value) } : prev
                      );
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleSaveSetup}
                  disabled={!isPartEditable || isSavingConfig}
                  className="h-9 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{isSavingConfig ? 'Saving Setup...' : 'Save Exam Setup'}</span>
                </button>
              </div>
            </div>
          )}

          {/* 3 Summary Cards: Exam Participation, Average & Pass Rate, Grade Distribution */}
          {selectedSubject && effectiveConfig && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 tabular-nums">
              {/* Card 1: Participation */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Marks Entry Progress
                  </span>
                  <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                </div>
                <div className="mt-2.5 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-slate-900">
                    {summaryStats.enteredCount}
                  </span>
                  <span className="text-xs font-medium text-slate-500">
                    / {summaryStats.totalStudents} students entered
                  </span>
                </div>
                <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-[11px] text-slate-500 block">Present</span>
                    <span className="font-semibold text-emerald-700">{summaryStats.presentCount}</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">Absent</span>
                    <span className="font-semibold text-rose-700">{summaryStats.absentCount}</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">Pending</span>
                    <span className="font-semibold text-amber-700">{summaryStats.pendingCount}</span>
                  </div>
                </div>
              </div>

              {/* Card 2: Average & Pass Rate */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Average &amp; Pass Rate
                  </span>
                  <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
                </div>
                <div className="mt-2.5 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-slate-900">
                    {summaryStats.averageMarks !== null
                      ? `${summaryStats.averageMarks} / ${effectiveConfig.fullMarks}`
                      : '—'}
                  </span>
                  {summaryStats.averagePercentage !== null && (
                    <span className="text-xs font-semibold text-emerald-700">
                      ({summaryStats.averagePercentage}%)
                    </span>
                  )}
                </div>
                <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-[11px] text-slate-500 block">Pass Rate</span>
                    <span className="font-semibold text-slate-900">{summaryStats.passRate}%</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">Highest</span>
                    <span className="font-semibold text-emerald-700">
                      {summaryStats.highestMarks !== null ? summaryStats.highestMarks : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">Lowest</span>
                    <span className="font-semibold text-slate-700">
                      {summaryStats.lowestMarks !== null ? summaryStats.lowestMarks : '—'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Card 3: Grade Distribution (A+ to F) */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Grade Distribution
                  </span>
                  <BarChart3 className="w-4 h-4 text-slate-400 shrink-0" />
                </div>
                <div
                  data-testid="mid-exam-grade-distribution"
                  className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2 gap-x-4 gap-y-1.5"
                >
                  {summaryStats.gradeDistribution.map(item => {
                    const barFillWidth = Math.round((item.count / maxBucketCount) * 100);
                    const barColorMap: Record<string, string> = {
                      'A+': '#059669',
                      A: '#10b981',
                      'A-': '#14b8a6',
                      'B+': '#0284c7',
                      B: '#0ea5e9',
                      'B-': '#06b6d4',
                      'C+': '#6366f1',
                      C: '#f59e0b',
                      D: '#f97316',
                      F: '#e11d48',
                    };
                    const barColor = barColorMap[item.grade] || '#64748b';
                    return (
                      <div
                        key={item.grade}
                        title={`${item.grade} (${item.rangeLabel}): ${item.count} (${item.percentage}%)`}
                        className="flex items-center gap-2 text-[11px] min-w-0"
                      >
                        <span className="font-mono font-bold text-slate-800 w-5 shrink-0">
                          {item.grade}
                        </span>
                        <svg
                          className="flex-1 h-1.5 min-w-[24px]"
                          viewBox="0 0 100 6"
                          preserveAspectRatio="none"
                          aria-hidden="true"
                        >
                          <rect x="0" y="0" width="100" height="6" rx="3" fill="#f1f5f9" />
                          {barFillWidth > 0 && (
                            <rect
                              x="0"
                              y="0"
                              width={barFillWidth}
                              height="6"
                              rx="3"
                              fill={barColor}
                            />
                          )}
                        </svg>
                        <span className="text-right font-mono text-slate-600 whitespace-nowrap min-w-[50px] shrink-0">
                          {item.count} ({item.percentage}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Access Guard Warning if selected part is unassigned */}
          {selectedSubject && !isPartEditable && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center gap-3 text-xs text-amber-900">
              <Lock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                You are not assigned to the <strong>{selectedPart}</strong> component of{' '}
                <strong>{selectedSubject.code} {selectedSubject.name}</strong>. Switch to your assigned part to edit marks.
              </span>
            </div>
          )}

          {/* Student Marks Entry Roster */}
          {selectedSubject && effectiveConfig && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              {/* Toolbar: Search, Filter, 1-Click Quick Fill, Save */}
              <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3.5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
                    <div className="relative flex-1 max-w-xs">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Search roll, reg no, or name..."
                        className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'present', label: 'Present' },
                          { id: 'absent', label: 'Absent' },
                          { id: 'excused', label: 'Excused' },
                          { id: 'pending', label: 'Pending' },
                        ] as const
                      ).map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setStatusFilter(tab.id)}
                          className={`h-7 px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                            statusFilter === tab.id
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleSaveMarks}
                    disabled={!isPartEditable || isSavingMarks || classStudents.length === 0}
                    className={`h-10 sm:h-9 px-4 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                      hasUnsavedMarks
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-slate-900 hover:bg-slate-800 text-white'
                    } disabled:opacity-50`}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>
                      {isSavingMarks
                        ? 'Saving...'
                        : hasUnsavedMarks
                          ? 'Save Mid Exam Marks *'
                          : 'Save Mid Exam Marks'}
                    </span>
                  </button>
                </div>

                {/* 1-Click Quick Fill Strip */}
                {isPartEditable && classStudents.length > 0 && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-3 border-t border-slate-100 bg-slate-50/70 -mx-4 sm:-mx-5 px-4 sm:px-5 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Quick Fill:
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={effectiveConfig.fullMarks}
                        step="0.5"
                        value={quickFillInput}
                        onChange={e => setQuickFillInput(e.target.value)}
                        aria-label="Quick fill mark value"
                        className="w-20 h-8 px-2.5 rounded-md border border-slate-200 bg-white text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                      />
                      <span className="text-xs font-mono text-slate-500">
                        / {effectiveConfig.fullMarks}
                      </span>
                      <button
                        type="button"
                        onClick={handleQuickFillPresent}
                        className="h-8 px-3 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <CheckCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>Apply to Present ({filteredStudents.filter(s => (studentDrafts[s.id]?.status || 'present') !== 'absent').length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleMarkUnenteredAbsent}
                        className="h-8 px-3 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <UserX className="w-3.5 h-3.5 shrink-0" />
                        <span>Mark Unentered Absent (0)</span>
                      </button>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Press <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">Enter</kbd> in marks field to move to next student
                    </span>
                  </div>
                )}
              </div>

              {classStudents.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-semibold text-slate-900">No Active Students Enrolled</p>
                  <p className="text-xs text-slate-500 mt-1">
                    No active students found in {selectedClass?.name || `${selectedSemester} Semester`}.
                  </p>
                </div>
              ) : filteredStudents.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-semibold text-slate-900">No Matching Students</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Clear your search or status filter to view all enrolled students.
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          <th className="py-3 px-4">Roll &amp; Student</th>
                          <th className="py-3 px-3">Exam Status</th>
                          <th className="py-3 px-3">
                            Marks (/ {effectiveConfig.fullMarks})
                          </th>
                          <th className="py-3 px-3">% &amp; Grade</th>
                          <th className="py-3 px-3">Result</th>
                          <th className="py-3 px-4">Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {filteredStudents.map((stu, idx) => {
                          const draft = studentDrafts[stu.id] || {
                            status: 'present',
                            marksInput: '',
                            remarks: '',
                          };
                          const isAbsent = draft.status === 'absent';
                          const trimmed = draft.marksInput.trim();
                          const numeric = isAbsent
                            ? 0
                            : trimmed !== '' && Number.isFinite(Number(trimmed))
                              ? Number(trimmed)
                              : null;
                          const isOutOfBounds =
                            numeric !== null &&
                            (numeric < 0 || numeric > effectiveConfig.fullMarks);
                          const pct =
                            numeric !== null && !isOutOfBounds && effectiveConfig.fullMarks > 0
                              ? Math.min(100, Math.max(0, (numeric / effectiveConfig.fullMarks) * 100))
                              : null;
                          const grade = pct !== null ? resolveLetterGrade(pct) : '—';
                          const resultState = isAbsent
                            ? 'ABSENT'
                            : numeric === null
                              ? 'PENDING'
                              : isOutOfBounds
                                ? 'INVALID'
                                : numeric >= effectiveConfig.passMarks
                                  ? 'PASS'
                                  : 'FAIL';

                          return (
                            <tr
                              key={stu.id}
                              className="hover:bg-slate-50/80 transition-colors"
                            >
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2.5">
                                  <Avatar name={stu.name} size="xs" />
                                  <div className="min-w-0">
                                    <p className="font-semibold text-slate-900 truncate">
                                      {stu.name}
                                    </p>
                                    <p className="text-[11px] font-mono text-slate-500">
                                      Roll {stu.rollNumber}
                                      {stu.registrationNumber
                                        ? ` · Reg ${stu.registrationNumber}`
                                        : ''}
                                    </p>
                                  </div>
                                </div>
                              </td>

                              <td className="py-3 px-3">
                                <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                                  {(
                                    [
                                      { id: 'present', label: 'Present' },
                                      { id: 'absent', label: 'Absent' },
                                      { id: 'excused', label: 'Excused' },
                                    ] as const
                                  ).map(opt => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      disabled={!isPartEditable}
                                      onClick={() => updateStudentStatus(stu.id, opt.id)}
                                      className={`px-2.5 h-7 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                        draft.status === opt.id
                                          ? opt.id === 'absent'
                                            ? 'bg-rose-600 text-white'
                                            : opt.id === 'excused'
                                              ? 'bg-amber-600 text-white'
                                              : 'bg-slate-900 text-white'
                                          : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </td>

                              <td className="py-3 px-3">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    ref={el => {
                                      marksInputRefs.current[stu.id] = el;
                                    }}
                                    type="number"
                                    min={0}
                                    max={effectiveConfig.fullMarks}
                                    step="0.5"
                                    value={isAbsent ? '0' : draft.marksInput}
                                    disabled={!isPartEditable || isAbsent}
                                    onChange={e => updateStudentMarks(stu.id, e.target.value)}
                                    onKeyDown={e => handleRowKeyDown(e, idx)}
                                    placeholder="—"
                                    aria-label={`Mid exam marks for ${stu.name}`}
                                    className={`w-24 h-8 px-2.5 rounded-md border font-mono text-xs font-semibold focus:outline-none focus:ring-2 ${
                                      isOutOfBounds
                                        ? 'border-rose-400 bg-rose-50 text-rose-900 focus:ring-rose-500/20'
                                        : isAbsent
                                          ? 'border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                                          : 'border-slate-200 bg-white text-slate-900 focus:ring-emerald-600/20 focus:border-emerald-600'
                                    }`}
                                  />
                                  <span className="font-mono text-[11px] text-slate-400">
                                    / {effectiveConfig.fullMarks}
                                  </span>
                                </div>
                              </td>

                              <td className="py-3 px-3 font-mono">
                                {pct !== null ? (
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-slate-900">
                                      {pct.toFixed(1)}%
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-800">
                                      {grade}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>

                              <td className="py-3 px-3">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                    resultState === 'PASS'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : resultState === 'FAIL' || resultState === 'INVALID'
                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                        : resultState === 'ABSENT'
                                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                                          : 'bg-slate-100 text-slate-600 border-slate-200'
                                  }`}
                                >
                                  {resultState}
                                </span>
                              </td>

                              <td className="py-3 px-4">
                                <input
                                  type="text"
                                  value={draft.remarks}
                                  disabled={!isPartEditable}
                                  onChange={e => updateStudentRemarks(stu.id, e.target.value)}
                                  placeholder="Optional note..."
                                  aria-label={`Remarks for ${stu.name}`}
                                  className="w-full min-w-[140px] h-8 px-2.5 rounded-md border border-slate-200 bg-white text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Card List */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {filteredStudents.map(stu => {
                      const draft = studentDrafts[stu.id] || {
                        status: 'present',
                        marksInput: '',
                        remarks: '',
                      };
                      const isAbsent = draft.status === 'absent';
                      const trimmed = draft.marksInput.trim();
                      const numeric = isAbsent
                        ? 0
                        : trimmed !== '' && Number.isFinite(Number(trimmed))
                          ? Number(trimmed)
                          : null;
                      const isOutOfBounds =
                        numeric !== null &&
                        (numeric < 0 || numeric > effectiveConfig.fullMarks);
                      const pct =
                        numeric !== null && !isOutOfBounds && effectiveConfig.fullMarks > 0
                          ? Math.min(100, Math.max(0, (numeric / effectiveConfig.fullMarks) * 100))
                          : null;
                      const grade = pct !== null ? resolveLetterGrade(pct) : '—';
                      const resultState = isAbsent
                        ? 'ABSENT'
                        : numeric === null
                          ? 'PENDING'
                          : isOutOfBounds
                            ? 'INVALID'
                            : numeric >= effectiveConfig.passMarks
                              ? 'PASS'
                              : 'FAIL';

                      return (
                        <div key={stu.id} className="p-4 space-y-3 tabular-nums">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar name={stu.name} size="xs" />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-900 truncate">
                                  {stu.name}
                                </p>
                                <p className="text-[11px] font-mono text-slate-500">
                                  Roll {stu.rollNumber}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 ${
                                resultState === 'PASS'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : resultState === 'FAIL' ||
                                      resultState === 'ABSENT' ||
                                      resultState === 'INVALID'
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              {resultState}
                              {pct !== null ? ` · ${pct.toFixed(0)}% (${grade})` : ''}
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200">
                            {(
                              [
                                { id: 'present', label: 'Present' },
                                { id: 'absent', label: 'Absent' },
                                { id: 'excused', label: 'Excused' },
                              ] as const
                            ).map(opt => (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={!isPartEditable}
                                onClick={() => updateStudentStatus(stu.id, opt.id)}
                                className={`h-8 rounded-md text-xs font-semibold transition-colors ${
                                  draft.status === opt.id
                                    ? opt.id === 'absent'
                                      ? 'bg-rose-600 text-white'
                                      : opt.id === 'excused'
                                        ? 'bg-amber-600 text-white'
                                        : 'bg-slate-900 text-white'
                                    : 'text-slate-600'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">
                                Marks (/ {effectiveConfig.fullMarks})
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={effectiveConfig.fullMarks}
                                step="0.5"
                                value={isAbsent ? '0' : draft.marksInput}
                                disabled={!isPartEditable || isAbsent}
                                onChange={e => updateStudentMarks(stu.id, e.target.value)}
                                placeholder="—"
                                className={`w-full h-9 px-2.5 rounded-lg border font-mono text-xs font-semibold ${
                                  isOutOfBounds
                                    ? 'border-rose-400 bg-rose-50 text-rose-900'
                                    : isAbsent
                                      ? 'border-slate-200 bg-slate-100 text-slate-500'
                                      : 'border-slate-200 bg-white text-slate-900'
                                }`}
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">
                                Remarks
                              </label>
                              <input
                                type="text"
                                value={draft.remarks}
                                disabled={!isPartEditable}
                                onChange={e => updateStudentRemarks(stu.id, e.target.value)}
                                placeholder="Note..."
                                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
