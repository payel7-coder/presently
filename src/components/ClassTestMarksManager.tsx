import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAttendance } from '../context/AttendanceContext';
import { Avatar } from './Avatar';
import {
  AssessmentType,
  ClassGroup,
  ClassTest,
  ClassTestAttendanceStatus,
  Student,
  Subject,
  SubjectPart,
} from '../types/attendance';
import {
  applyQuickFillToClassTestDrafts,
  buildClassTestMarkId,
  calculateClassTestPassMarks,
  calculateClassTestSummaryStats,
  canUserAccessClassTestPart,
  ClassTestDraftEntry,
  DEFAULT_CLASS_TEST_FULL_MARKS,
  exportClassTestMarksToCSV,
  filterVisibleSubjectsForClassTest,
  sanitizeClassTestMarksForBatch,
  summarizeStudentClassTestMarks,
  validateClassTestInput,
} from '../utils/classTestLogic';
import {
  getBtebContinuousMarkDistribution,
  resolveLetterGrade,
} from '../utils/continuousAssessmentLogic';
import {
  AlertTriangle,
  Award,
  BarChart3,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  Lock,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  TrendingUp,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';

interface ClassTestMarksManagerProps {
  initialSubjectId?: string;
  initialPart?: SubjectPart;
  onOpenContinuousAssessment?: (subjectId: string, assessmentType: AssessmentType) => void;
}

type StatusFilterOption = 'all' | ClassTestAttendanceStatus | 'pending';

const CT_FULL_MARKS_PRESETS = [10, 15, 20, 25, 30];

function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getSupportedPartsForSubject(subject?: Subject): SubjectPart[] {
  if (!subject) return ['theory'];
  const dist = getBtebContinuousMarkDistribution(subject);
  const parts: SubjectPart[] = [];
  if (dist.theoryContinuousMax > 0) parts.push('theory');
  if (dist.practicalContinuousMax > 0) parts.push('practical');
  return parts.length > 0 ? parts : ['theory'];
}

export const ClassTestMarksManager: React.FC<ClassTestMarksManagerProps> = ({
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
    classTests,
    classTestMarks,
    createOrUpdateClassTest,
    deleteClassTest,
    saveClassTestMarks,
  } = useAttendance();

  const visibleSubjects = useMemo(
    () =>
      filterVisibleSubjectsForClassTest({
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

  // Sync if caller routes directly with initialSubjectId / initialPart
  useEffect(() => {
    if (!initialSubjectId) return;
    const matched = visibleSubjects.find(s => s.id === initialSubjectId);
    if (matched) {
      setSelectedSemester(matched.semester);
      setSelectedSubjectId(matched.id);
    }
  }, [initialSubjectId, visibleSubjects]);

  useEffect(() => {
    if (initialPart) {
      setSelectedPart(initialPart);
    }
  }, [initialPart]);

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
    () => getSupportedPartsForSubject(selectedSubject),
    [selectedSubject]
  );

  const canAccessTheory = useMemo(() => {
    if (!selectedSubject || !supportedParts.includes('theory')) return false;
    return canUserAccessClassTestPart({
      user: currentUser,
      subjectId: selectedSubject.id,
      part: 'theory',
      assignments,
    });
  }, [selectedSubject, supportedParts, currentUser, assignments]);

  const canAccessPractical = useMemo(() => {
    if (!selectedSubject || !supportedParts.includes('practical')) return false;
    return canUserAccessClassTestPart({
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

  const classStudents: Student[] = useMemo(() => {
    if (!selectedClass) return [];
    return [...students]
      .filter(s => s.classId === selectedClass.id && s.status === 'active')
      .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));
  }, [students, selectedClass]);

  const aggregateSummary = useMemo(() => {
    if (!selectedSubject) {
      return summarizeStudentClassTestMarks({
        classTests: [],
        classTestMarks: [],
        students: [],
        subjectId: '',
        part: selectedPart,
        semester: selectedSemester,
      });
    }
    return summarizeStudentClassTestMarks({
      classTests,
      classTestMarks,
      students: classStudents,
      subjectId: selectedSubject.id,
      part: selectedPart,
      semester: selectedSemester,
    });
  }, [classTests, classTestMarks, classStudents, selectedSubject, selectedPart, selectedSemester]);

  const orderedTests = aggregateSummary.orderedTests;
  const [selectedTestId, setSelectedTestId] = useState<string>('');

  useEffect(() => {
    if (orderedTests.length === 0) {
      setSelectedTestId('');
      return;
    }
    if (!orderedTests.some(ct => ct.id === selectedTestId)) {
      setSelectedTestId(orderedTests[orderedTests.length - 1].id);
    }
  }, [orderedTests, selectedTestId]);

  const activeTest: ClassTest | undefined = useMemo(
    () => orderedTests.find(ct => ct.id === selectedTestId) || orderedTests[0],
    [orderedTests, selectedTestId]
  );

  // Create / Edit Class Test form state
  const [testFormMode, setTestFormMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [testTitleInput, setTestTitleInput] = useState<string>('Class Test 1');
  const [testDateInput, setTestDateInput] = useState<string>(() => getTodayIso());
  const [testFullMarksInput, setTestFullMarksInput] = useState<number>(
    DEFAULT_CLASS_TEST_FULL_MARKS
  );
  const [testPassMarksInput, setTestPassMarksInput] = useState<number>(
    calculateClassTestPassMarks(DEFAULT_CLASS_TEST_FULL_MARKS)
  );
  const [passManuallyEdited, setPassManuallyEdited] = useState<boolean>(false);
  const [isSavingTestMeta, setIsSavingTestMeta] = useState<boolean>(false);
  const [confirmDeleteTestId, setConfirmDeleteTestId] = useState<string | null>(null);

  // Marks entry state for selected Class Test
  const [studentDrafts, setStudentDrafts] = useState<Record<string, ClassTestDraftEntry>>({});
  const [hasUnsavedMarks, setHasUnsavedMarks] = useState<boolean>(false);
  const [isSavingMarks, setIsSavingMarks] = useState<boolean>(false);
  const [quickFillInput, setQuickFillInput] = useState<string>(
    String(DEFAULT_CLASS_TEST_FULL_MARKS)
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilterOption>('all');
  const [breakdownStudentId, setBreakdownStudentId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const marksInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    setConfirmDeleteTestId(null);
    if (!activeTest) {
      setStudentDrafts({});
      setHasUnsavedMarks(false);
      return;
    }

    const nextDrafts: Record<string, ClassTestDraftEntry> = {};
    classStudents.forEach(stu => {
      const markId = buildClassTestMarkId(activeTest.id, stu.id);
      const existing =
        classTestMarks.find(m => m.id === markId) ||
        classTestMarks.find(m => m.classTestId === activeTest.id && m.studentId === stu.id);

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
    setQuickFillInput(String(activeTest.fullMarks));
  }, [activeTest, classStudents, classTestMarks]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classStudents.filter(stu => {
      const matchesSearch =
        !q ||
        stu.name.toLowerCase().includes(q) ||
        stu.rollNumber.toLowerCase().includes(q) ||
        (stu.registrationNumber && stu.registrationNumber.toLowerCase().includes(q));
      if (!matchesSearch) return false;

      if (statusFilter === 'all') return true;
      const draft = studentDrafts[stu.id];
      const st = draft?.status || 'present';
      const hasMarks =
        st === 'absent' || Boolean(draft?.marksInput && draft.marksInput.trim() !== '');
      if (statusFilter === 'pending') return !hasMarks;
      return st === statusFilter;
    });
  }, [classStudents, searchQuery, statusFilter, studentDrafts]);

  const summaryStats = useMemo(
    () =>
      calculateClassTestSummaryStats({
        students: classStudents,
        drafts: studentDrafts,
        fullMarks: activeTest?.fullMarks || DEFAULT_CLASS_TEST_FULL_MARKS,
        passMarks:
          activeTest?.passMarks ?? calculateClassTestPassMarks(DEFAULT_CLASS_TEST_FULL_MARKS),
      }),
    [classStudents, studentDrafts, activeTest]
  );

  if (!currentUser) return null;

  const isPartEditable = selectedPart === 'theory' ? canAccessTheory : canAccessPractical;

  const savedMarksForActiveTest = activeTest
    ? classStudents.filter(stu => {
        const markId = buildClassTestMarkId(activeTest.id, stu.id);
        const rec =
          classTestMarks.find(m => m.id === markId) ||
          classTestMarks.find(m => m.classTestId === activeTest.id && m.studentId === stu.id);
        return Boolean(
          rec &&
            (rec.status === 'absent' ||
              (rec.marksObtained !== null && rec.marksObtained !== undefined))
        );
      }).length
    : 0;

  const openCreateClassTestForm = () => {
    const nextNumber = orderedTests.length + 1;
    setTestTitleInput(`Class Test ${nextNumber}`);
    setTestDateInput(getTodayIso());
    setTestFullMarksInput(DEFAULT_CLASS_TEST_FULL_MARKS);
    setTestPassMarksInput(calculateClassTestPassMarks(DEFAULT_CLASS_TEST_FULL_MARKS));
    setPassManuallyEdited(false);
    setTestFormMode('create');
    setConfirmDeleteTestId(null);
  };

  const openEditClassTestForm = () => {
    if (!activeTest) return;
    setTestTitleInput(activeTest.title);
    setTestDateInput(activeTest.testDate);
    setTestFullMarksInput(activeTest.fullMarks);
    setTestPassMarksInput(activeTest.passMarks);
    setPassManuallyEdited(true);
    setTestFormMode('edit');
    setConfirmDeleteTestId(null);
  };

  const updateFullMarksInForm = (nextFull: number) => {
    const safeFull = Number.isFinite(nextFull) ? nextFull : DEFAULT_CLASS_TEST_FULL_MARKS;
    setTestFullMarksInput(safeFull);
    if (!passManuallyEdited) {
      setTestPassMarksInput(calculateClassTestPassMarks(safeFull));
    }
  };

  const handleSaveClassTestMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSubject || !selectedClass || !isPartEditable) return;

    const validation = validateClassTestInput({
      title: testTitleInput,
      testDate: testDateInput,
      fullMarks: testFullMarksInput,
      passMarks: testPassMarksInput,
    });
    if (!validation.valid) {
      setStatusMessage({
        type: 'error',
        text: validation.error || 'Please verify class test details.',
      });
      return;
    }

    setIsSavingTestMeta(true);
    setStatusMessage(null);
    try {
      const saved = await createOrUpdateClassTest({
        id: testFormMode === 'edit' && activeTest ? activeTest.id : undefined,
        semester: selectedSemester,
        subjectId: selectedSubject.id,
        subjectCode: selectedSubject.code,
        classId: selectedClass.id,
        part: selectedPart,
        title: testTitleInput.trim(),
        testDate: testDateInput.trim(),
        fullMarks: Number(testFullMarksInput),
        passMarks: Number(testPassMarksInput),
      });
      setSelectedTestId(saved.id);
      setTestFormMode('closed');
      setStatusMessage({
        type: 'success',
        text:
          testFormMode === 'edit'
            ? `Updated "${saved.title}" (${saved.fullMarks} full marks).`
            : `Created "${saved.title}" (${saved.fullMarks} full marks). Enter marks below and click Save Class Test Marks.`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Unable to save Class Test.',
      });
    } finally {
      setIsSavingTestMeta(false);
    }
  };

  const handleConfirmDeleteTest = async () => {
    if (!confirmDeleteTestId) return;
    const deletedTitle = orderedTests.find(t => t.id === confirmDeleteTestId)?.title || 'Class Test';
    setStatusMessage(null);
    try {
      await deleteClassTest(confirmDeleteTestId);
      setConfirmDeleteTestId(null);
      if (testFormMode === 'edit') {
        setTestFormMode('closed');
      }
      setStatusMessage({
        type: 'success',
        text: `Removed "${deletedTitle}" and updated All CTs Sum totals.`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Unable to delete Class Test.',
      });
    }
  };

  const updateStudentStatus = (studentId: string, status: ClassTestAttendanceStatus) => {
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

  const updateStudentMarks = (studentId: string, value: string) => {
    if (!isPartEditable) return;
    setStudentDrafts(prev => {
      const cur = prev[studentId] || { status: 'present', marksInput: '', remarks: '' };
      return {
        ...prev,
        [studentId]: {
          ...cur,
          marksInput: value,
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
    if (!activeTest || !isPartEditable || filteredStudents.length === 0) return;
    const parsedTarget = quickFillInput.trim() === '' ? NaN : Number(quickFillInput);
    const res = applyQuickFillToClassTestDrafts({
      targetStudentIds: filteredStudents.map(s => s.id),
      allStudentIds: classStudents.map(s => s.id),
      currentDrafts: studentDrafts,
      fullMarks: activeTest.fullMarks,
      mode: 'fill_present',
      targetMarks: parsedTarget,
    });
    if (!res.valid) {
      setStatusMessage({ type: 'error', text: res.error || 'Invalid quick fill mark value.' });
      return;
    }
    setStudentDrafts(res.drafts);
    setHasUnsavedMarks(true);
    setStatusMessage({
      type: 'success',
      text: `Applied ${parsedTarget}/${activeTest.fullMarks} to ${res.updatedCount} present student(s)${res.absentCount > 0 ? ` (${res.absentCount} absent kept at 0)` : ''}. Click Save Class Test Marks to persist.`,
    });
  };

  const handleMarkUnenteredAbsent = () => {
    if (!activeTest || !isPartEditable || filteredStudents.length === 0) return;
    const res = applyQuickFillToClassTestDrafts({
      targetStudentIds: filteredStudents.map(s => s.id),
      allStudentIds: classStudents.map(s => s.id),
      currentDrafts: studentDrafts,
      fullMarks: activeTest.fullMarks,
      mode: 'mark_unentered_absent',
    });
    if (!res.valid) {
      setStatusMessage({ type: 'error', text: res.error || 'Unable to update absent rows.' });
      return;
    }
    setStudentDrafts(res.drafts);
    if (res.updatedCount > 0) {
      setHasUnsavedMarks(true);
      setStatusMessage({
        type: 'success',
        text: `Marked ${res.updatedCount} unentered student(s) as Absent (0 marks).`,
      });
    } else {
      setStatusMessage({
        type: 'success',
        text: 'All visible students already have marks or absent status entered.',
      });
    }
  };

  const handleSaveMarks = async () => {
    if (!activeTest || !isPartEditable) return;
    const sanitized = sanitizeClassTestMarksForBatch({
      students: classStudents,
      drafts: studentDrafts,
      fullMarks: activeTest.fullMarks,
    });
    if (!sanitized.valid) {
      setStatusMessage({
        type: 'error',
        text: sanitized.error || 'Please correct invalid student marks before saving.',
      });
      return;
    }

    setIsSavingMarks(true);
    setStatusMessage(null);
    try {
      await saveClassTestMarks({
        classTestId: activeTest.id,
        entries: sanitized.entries,
      });
      setHasUnsavedMarks(false);
      setStatusMessage({
        type: 'success',
        text: `Saved "${activeTest.title}" marks for ${sanitized.entries.length} students. All CT sums are ready to sync into Continuous Assessment.`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Failed to save Class Test marks.',
      });
    } finally {
      setIsSavingMarks(false);
    }
  };

  const handleExportCSV = () => {
    if (!selectedSubject || !selectedClass || !activeTest) return;
    const csv = exportClassTestMarksToCSV({
      subject: selectedSubject,
      classGroup: selectedClass,
      classTest: activeTest,
      students: classStudents,
      drafts: studentDrafts,
      aggregateSummary,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `BTEB_ClassTest_${selectedSubject.code}_${selectedSemester}_${activeTest.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleRowKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    for (let nextIdx = index + 1; nextIdx < filteredStudents.length; nextIdx++) {
      const nextStu = filteredStudents[nextIdx];
      const nextStatus = studentDrafts[nextStu.id]?.status || 'present';
      if (nextStatus !== 'absent') {
        const nextInput = marksInputRefs.current[nextStu.id];
        if (nextInput) {
          nextInput.focus();
          nextInput.select();
          return;
        }
      }
    }
  };

  const maxBucketCount = Math.max(
    1,
    ...summaryStats.gradeDistribution.map(item => item.count)
  );

  const breakdownStudent = breakdownStudentId
    ? classStudents.find(s => s.id === breakdownStudentId)
    : undefined;
  const breakdownAgg = breakdownStudent
    ? aggregateSummary.byStudentId[breakdownStudent.id]
    : undefined;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="pb-5 sm:pb-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-emerald-700 inline-flex items-center gap-1">
              <ClipboardCheck className="w-3.5 h-3.5" />
              Class Test Marks Desk
            </span>
            <span>·</span>
            <span>BTEB Probidhan 2022 (CST 85)</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mt-1">
            Class Test Marks Entry &amp; Cumulative Sum
          </h1>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl">
            Create Class Tests (CT-1, CT-2, CT-3) and enter student marks. All conducted Class Test scores automatically sum per student and feed directly into Continuous Assessment (T.C / P.C).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
          {selectedSubject && isPartEditable && (
            <button
              type="button"
              onClick={openCreateClassTestForm}
              className="h-10 sm:h-9 px-3.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>New Class Test</span>
            </button>
          )}

          {selectedSubject && activeTest && (
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={classStudents.length === 0}
              className="h-10 sm:h-9 px-3 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>Export CSV</span>
            </button>
          )}

          {onOpenContinuousAssessment && selectedSubject && (
            <button
              type="button"
              onClick={() =>
                onOpenContinuousAssessment(
                  selectedSubject.id,
                  selectedPart === 'practical' ? 'PC' : 'TC'
                )
              }
              className="h-10 sm:h-9 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              title="Open Continuous Assessment (T.C / P.C) ledger with summed Class Test marks"
            >
              <Award className="w-3.5 h-3.5 shrink-0" />
              <span>Open T.C/P.C Ledger</span>
            </button>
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
          <ClipboardCheck className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h2 className="text-base font-bold text-slate-900">No Subjects Assigned Yet</h2>
          <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">
            Class Test marks entry becomes available once an administrator allocates Theory or Practical subjects to your faculty profile.
          </p>
        </div>
      ) : (
        <>
          {/* Scope Selector & Class Test Switcher Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label
                  htmlFor="ct-semester-select"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                >
                  Semester
                </label>
                <select
                  id="ct-semester-select"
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
                  htmlFor="ct-subject-select"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                >
                  Subject
                </label>
                <select
                  id="ct-subject-select"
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

            {/* Class Tests List & Cumulative Sum Strip */}
            {selectedSubject && (
              <div className="pt-3.5 border-t border-slate-100 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mr-1">
                      Class Tests:
                    </span>
                    {orderedTests.map(ct => {
                      const isActive = activeTest?.id === ct.id;
                      return (
                        <button
                          key={ct.id}
                          type="button"
                          onClick={() => {
                            setSelectedTestId(ct.id);
                            setTestFormMode('closed');
                            setConfirmDeleteTestId(null);
                          }}
                          className={`h-8 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                            isActive
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          <span>{ct.title}</span>
                          <span
                            className={`font-mono text-[10px] px-1.5 py-0.2 rounded ${
                              isActive
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-white text-slate-500 border border-slate-200'
                            }`}
                          >
                            /{ct.fullMarks}
                          </span>
                        </button>
                      );
                    })}

                    {orderedTests.length === 0 && (
                      <span className="text-xs text-slate-500">
                        No Class Tests created yet for this component.
                      </span>
                    )}
                  </div>

                  {/* Cumulative Sum Readout Badge */}
                  <div
                    data-testid="class-test-cumulative-summary"
                    className="flex flex-wrap items-center gap-2 text-xs tabular-nums"
                  >
                    <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 font-semibold text-emerald-900">
                      Assessment Feed:{' '}
                      <span className="font-mono">
                        {aggregateSummary.activeTestsCount} CT
                        {aggregateSummary.activeTestsCount === 1 ? '' : 's'} summed · Max{' '}
                        {aggregateSummary.totalActiveFullMarks}
                      </span>
                    </span>
                    {aggregateSummary.definedTestsCount > aggregateSummary.activeTestsCount && (
                      <span className="px-2 py-1 rounded-md bg-slate-100 border border-slate-200 text-[11px] text-slate-600">
                        +{aggregateSummary.definedTestsCount - aggregateSummary.activeTestsCount} ungraded
                      </span>
                    )}
                    {activeTest && isPartEditable && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={openEditClassTestForm}
                          className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 whitespace-nowrap"
                          title="Edit selected Class Test details"
                        >
                          <Pencil className="w-3 h-3 text-slate-500" />
                          <span>Edit</span>
                        </button>
                        {confirmDeleteTestId === activeTest.id ? (
                          <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 h-8">
                            <span className="text-[11px] font-semibold text-rose-800 whitespace-nowrap">
                              Delete?
                            </span>
                            <button
                              type="button"
                              onClick={handleConfirmDeleteTest}
                              className="px-2 py-0.5 bg-rose-600 hover:bg-rose-700 text-white rounded text-[11px] font-semibold"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTestId(null)}
                              className="px-1.5 py-0.5 text-slate-600 hover:text-slate-900 text-[11px] font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTestId(activeTest.id)}
                            className="h-8 px-2.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-xs font-semibold text-rose-700 inline-flex items-center gap-1 whitespace-nowrap"
                            title="Delete selected Class Test"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {activeTest && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{activeTest.title}</span>
                      <span className="text-slate-300">·</span>
                      <span>
                        Batch: <strong className="text-slate-900">{selectedClass?.name || selectedSemester}</strong>
                      </span>
                      <span className="text-slate-300">·</span>
                      <span>
                        Date: <strong className="font-mono text-slate-900">{activeTest.testDate}</strong>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 font-mono font-semibold text-slate-900">
                        Full Marks: {activeTest.fullMarks}
                      </span>
                      <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 font-mono font-semibold text-emerald-800">
                        Pass Marks: {activeTest.passMarks}
                      </span>
                      <span className="px-2.5 py-1 rounded-md bg-white border border-slate-200 font-mono text-slate-700">
                        Saved: {savedMarksForActiveTest}/{classStudents.length}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Collapsible Create / Edit Class Test Panel */}
          {testFormMode !== 'closed' && selectedSubject && isPartEditable && (
            <form
              onSubmit={handleSaveClassTestMeta}
              className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {testFormMode === 'edit' ? 'Edit Class Test' : 'Create New Class Test'} (
                    {selectedSubject.code} · {selectedPart === 'practical' ? 'Practical' : 'Theory'})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Each Class Test adds to the cumulative All CTs Sum used in Continuous Assessment ({selectedPart === 'practical' ? 'P.C' : 'T.C'}).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 mr-1">
                    Full Marks Preset:
                  </span>
                  {CT_FULL_MARKS_PRESETS.map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => updateFullMarksInForm(preset)}
                      className={`h-7 px-2.5 rounded-md text-xs font-mono font-semibold border transition-colors ${
                        Number(testFullMarksInput) === preset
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
                    htmlFor="ct-title-input"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Class Test Title
                  </label>
                  <input
                    id="ct-title-input"
                    type="text"
                    required
                    value={testTitleInput}
                    onChange={e => setTestTitleInput(e.target.value)}
                    placeholder="Class Test 1"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ct-date-input"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Test Date
                  </label>
                  <input
                    id="ct-date-input"
                    type="date"
                    required
                    value={testDateInput}
                    onChange={e => setTestDateInput(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ct-full-marks-input"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Full Marks
                  </label>
                  <input
                    id="ct-full-marks-input"
                    type="number"
                    min={1}
                    max={500}
                    step="0.5"
                    required
                    value={testFullMarksInput}
                    onChange={e => updateFullMarksInForm(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ct-pass-marks-input"
                    className="block text-[11px] font-semibold text-slate-600 mb-1"
                  >
                    Pass Marks (40% default)
                  </label>
                  <input
                    id="ct-pass-marks-input"
                    type="number"
                    min={0}
                    max={testFullMarksInput || 500}
                    step="0.5"
                    required
                    value={testPassMarksInput}
                    onChange={e => {
                      setPassManuallyEdited(true);
                      setTestPassMarksInput(Number(e.target.value));
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTestFormMode('closed')}
                  className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingTestMeta}
                  className="h-9 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5 text-emerald-400" />
                  <span>
                    {isSavingTestMeta
                      ? 'Saving...'
                      : testFormMode === 'edit'
                        ? 'Update Class Test'
                        : 'Create Class Test'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* Access Guard Warning if selected part is unassigned */}
          {selectedSubject && !isPartEditable && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center gap-3 text-xs text-amber-900">
              <Lock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                You are not assigned to the <strong>{selectedPart}</strong> component of{' '}
                <strong>{selectedSubject.code} {selectedSubject.name}</strong>. Switch to your assigned part to edit Class Test marks.
              </span>
            </div>
          )}

          {/* Empty State if no Class Tests created for this subject/part */}
          {selectedSubject && !activeTest && (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-3">
              <ClipboardCheck className="w-9 h-9 text-slate-300 mx-auto" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  No Class Tests Yet for {selectedSubject.code} ({selectedPart === 'practical' ? 'Practical' : 'Theory'})
                </h2>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Create Class Test 1, Class Test 2, and any additional quizzes. All entered CT marks will automatically sum per student into Continuous Assessment.
                </p>
              </div>
              {isPartEditable && (
                <button
                  type="button"
                  onClick={openCreateClassTestForm}
                  className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create First Class Test</span>
                </button>
              )}
            </div>
          )}

          {/* 3 Summary Cards (Progress, Average & Pass Rate, Grade Distribution) */}
          {selectedSubject && activeTest && (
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
                      ? `${summaryStats.averageMarks} / ${activeTest.fullMarks}`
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
                  data-testid="class-test-grade-distribution"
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

          {/* Student Marks Entry Roster */}
          {selectedSubject && activeTest && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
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
                          ? 'Save Class Test Marks *'
                          : 'Save Class Test Marks'}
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
                        max={activeTest.fullMarks}
                        step="0.5"
                        value={quickFillInput}
                        onChange={e => setQuickFillInput(e.target.value)}
                        aria-label="Quick fill class test mark value"
                        className="w-20 h-8 px-2.5 rounded-md border border-slate-200 bg-white text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                      />
                      <span className="text-xs font-mono text-slate-500">
                        / {activeTest.fullMarks}
                      </span>
                      <button
                        type="button"
                        onClick={handleQuickFillPresent}
                        className="h-8 px-3 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <CheckCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>
                          Apply to Present (
                          {
                            filteredStudents.filter(
                              s => (studentDrafts[s.id]?.status || 'present') !== 'absent'
                            ).length
                          }
                          )
                        </span>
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
                      Press{' '}
                      <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">
                        Enter
                      </kbd>{' '}
                      to move to next student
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
                          <th className="py-3 px-3">Status</th>
                          <th className="py-3 px-3">Marks (/ {activeTest.fullMarks})</th>
                          <th className="py-3 px-3">% &amp; Grade</th>
                          <th className="py-3 px-3">All CTs Sum</th>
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
                            (numeric < 0 || numeric > activeTest.fullMarks);
                          const pct =
                            numeric !== null && !isOutOfBounds && activeTest.fullMarks > 0
                              ? Math.min(100, Math.max(0, (numeric / activeTest.fullMarks) * 100))
                              : null;
                          const grade = pct !== null ? resolveLetterGrade(pct) : '—';
                          const resultState = isAbsent
                            ? 'ABSENT'
                            : numeric === null
                              ? 'PENDING'
                              : isOutOfBounds
                                ? 'INVALID'
                                : numeric >= activeTest.passMarks
                                  ? 'PASS'
                                  : 'FAIL';
                          const stuAgg = aggregateSummary.byStudentId[stu.id];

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
                                    max={activeTest.fullMarks}
                                    step="0.5"
                                    value={isAbsent ? '0' : draft.marksInput}
                                    disabled={!isPartEditable || isAbsent}
                                    onChange={e => updateStudentMarks(stu.id, e.target.value)}
                                    onKeyDown={e => handleRowKeyDown(e, idx)}
                                    placeholder="—"
                                    aria-label={`Class test marks for ${stu.name}`}
                                    className={`w-24 h-8 px-2.5 rounded-md border font-mono text-xs font-semibold focus:outline-none focus:ring-2 ${
                                      isOutOfBounds
                                        ? 'border-rose-400 bg-rose-50 text-rose-900 focus:ring-rose-500/20'
                                        : isAbsent
                                          ? 'border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                                          : 'border-slate-200 bg-white text-slate-900 focus:ring-emerald-600/20 focus:border-emerald-600'
                                    }`}
                                  />
                                  <span className="font-mono text-[11px] text-slate-400">
                                    / {activeTest.fullMarks}
                                  </span>
                                </div>
                              </td>

                              <td className="py-3 px-3 font-mono">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {pct !== null ? (
                                    <>
                                      <span className="font-semibold text-slate-900">
                                        {pct.toFixed(1)}%
                                      </span>
                                      <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-800">
                                        {grade}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                  <span
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                      resultState === 'PASS'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : resultState === 'FAIL' ||
                                            resultState === 'INVALID' ||
                                            resultState === 'ABSENT'
                                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                                          : 'bg-slate-100 text-slate-600 border-slate-200'
                                    }`}
                                  >
                                    {resultState}
                                  </span>
                                </div>
                              </td>

                              <td className="py-3 px-3">
                                {stuAgg && stuAgg.hasRecordedMarks && stuAgg.totalObtained !== null ? (
                                  <button
                                    type="button"
                                    onClick={() => setBreakdownStudentId(stu.id)}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 font-mono text-xs font-bold whitespace-nowrap transition-colors"
                                    title="View breakdown of all Class Tests summed for this student"
                                  >
                                    <span>
                                      {stuAgg.totalObtained} / {stuAgg.totalFullMarks}
                                    </span>
                                    <Eye className="w-3 h-3 text-emerald-700 shrink-0" />
                                  </button>
                                ) : (
                                  <span className="text-slate-400 font-mono">—</span>
                                )}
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
                        (numeric < 0 || numeric > activeTest.fullMarks);
                      const pct =
                        numeric !== null && !isOutOfBounds && activeTest.fullMarks > 0
                          ? Math.min(100, Math.max(0, (numeric / activeTest.fullMarks) * 100))
                          : null;
                      const grade = pct !== null ? resolveLetterGrade(pct) : '—';
                      const resultState = isAbsent
                        ? 'ABSENT'
                        : numeric === null
                          ? 'PENDING'
                          : isOutOfBounds
                            ? 'INVALID'
                            : numeric >= activeTest.passMarks
                              ? 'PASS'
                              : 'FAIL';
                      const stuAgg = aggregateSummary.byStudentId[stu.id];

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
                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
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
                              {stuAgg && stuAgg.hasRecordedMarks && stuAgg.totalObtained !== null && (
                                <button
                                  type="button"
                                  onClick={() => setBreakdownStudentId(stu.id)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 font-mono text-[10px] font-bold"
                                >
                                  <span>
                                    Sum {stuAgg.totalObtained}/{stuAgg.totalFullMarks}
                                  </span>
                                  <Eye className="w-3 h-3 text-emerald-700" />
                                </button>
                              )}
                            </div>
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
                                Marks (/ {activeTest.fullMarks})
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={activeTest.fullMarks}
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

      {/* Per-Student All Class Tests Sum Breakdown Modal */}
      {breakdownStudent && breakdownAgg && selectedSubject && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setBreakdownStudentId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`All Class Tests sum breakdown for ${breakdownStudent.name}`}
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                  Cumulative Class Tests Sum
                </p>
                <h3 className="text-base font-bold text-slate-900 truncate mt-0.5">
                  {breakdownStudent.name} · Roll {breakdownStudent.rollNumber}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {selectedSubject.code} — {selectedSubject.name} ({selectedPart === 'practical' ? 'Practical' : 'Theory'})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBreakdownStudentId(null)}
                aria-label="Close class tests breakdown dialog"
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
                      <th className="py-2.5 px-3">Class Test</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Marks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {breakdownAgg.perTest.map(item => (
                      <tr key={item.classTestId} className="text-slate-800">
                        <td className="py-2.5 px-3 font-sans font-semibold">
                          {item.title}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500">{item.testDate}</td>
                        <td className="py-2.5 px-3 font-sans capitalize">
                          {item.status}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold">
                          {item.obtained !== null
                            ? `${item.obtained} / ${item.fullMarks}`
                            : item.isActiveTest
                              ? `0 / ${item.fullMarks} (Unentered)`
                              : `Ungraded (/${item.fullMarks})`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                      <td className="py-3 px-3" colSpan={3}>
                        Sum Sent to {selectedPart === 'practical' ? 'P.C' : 'T.C'} Assessment
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-emerald-700">
                        {breakdownAgg.totalObtained !== null
                          ? `${breakdownAgg.totalObtained} / ${breakdownAgg.totalFullMarks}`
                          : '—'}
                      </td>
                    </tr>
                  </tfoot>
                </table>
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
