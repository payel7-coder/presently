import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAttendance } from '../context/AttendanceContext';
import { Avatar } from './Avatar';
import {
  BtebPublicationSection,
  ClassGroup,
  SemesterResultStatus,
  Student,
} from '../types/attendance';
import { BTEB_CURRICULUM_2022_SUBJECTS } from '../data/btebCurriculum';
import {
  BTEB_SEMESTERS,
  canUserManageSemesterResults,
  compareSemesterLabels,
  exportSemesterResultsToCSV,
  extractBaseSubjectCode,
  groupReferredSubjectsBySemester,
  MAX_REFERRED_CODES_PER_RESULT,
  parseReferredSubjectCodesInput,
  projectStudentSemesterSummaryWithDraft,
  ReferredSubjectComponent,
  resolveSubjectNamesForCodes,
  SEMESTER_ORDER_MAP,
  setReferredCodeComponent,
  summarizeBatchSemesterResults,
  summarizeStudentSemesterResults,
} from '../utils/semesterResultLogic';
import {
  expandBtebEntryToSemesterDrafts,
  formatSemesterGpaSummaryStrip,
  getLatestCompletedExamSemester,
  ParsedBtebStudentEntry,
  parseSingleBtebResultSnippet,
} from '../utils/btebNoticeParser';
import { ImportBtebNoticeModal } from './ImportBtebNoticeModal';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  Download,
  ExternalLink,
  GraduationCap,
  Lock,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';

interface SemesterResultManagerProps {
  onViewStudentProfile?: (studentId: string) => void;
}

type ResultStatusFilter = 'all' | 'passed' | 'referred' | 'pending';

export const SemesterResultManager: React.FC<SemesterResultManagerProps> = ({
  onViewStudentProfile,
}) => {
  const {
    currentUser,
    isAdmin,
    classes,
    subjects,
    students,
    assignments,
    formFillupResponsibilities,
    semesterResults,
    saveSemesterResult,
    saveSemesterResultsBatch,
    deleteSemesterResult,
  } = useAttendance();

  const canWrite = canUserManageSemesterResults(currentUser);

  const visibleClasses: ClassGroup[] = useMemo(() => {
    const sorted = [...classes].sort((a, b) =>
      compareSemesterLabels(a.semester, b.semester)
    );
    if (!currentUser) return [];
    if (isAdmin) return sorted;

    const allowedClassIds = new Set<string>();
    assignments.forEach(a => {
      if (a.teacherId === currentUser.id) allowedClassIds.add(a.classId);
    });
    formFillupResponsibilities.forEach(r => {
      if (r.teacherId === currentUser.id) allowedClassIds.add(r.classId);
    });
    students.forEach(s => allowedClassIds.add(s.classId));

    return sorted.filter(c => allowedClassIds.has(c.id));
  }, [classes, currentUser, isAdmin, assignments, formFillupResponsibilities, students]);

  const [selectedClassId, setSelectedClassId] = useState<string>(
    () => visibleClasses[0]?.id || ''
  );

  useEffect(() => {
    if (!visibleClasses.some(c => c.id === selectedClassId)) {
      setSelectedClassId(visibleClasses[0]?.id || '');
    }
  }, [visibleClasses, selectedClassId]);

  const selectedClass = useMemo(
    () => visibleClasses.find(c => c.id === selectedClassId) || visibleClasses[0],
    [visibleClasses, selectedClassId]
  );

  const latestCompletedExamSemester = useMemo(
    () => getLatestCompletedExamSemester(selectedClass?.semester),
    [selectedClass?.semester]
  );
  const maxCompletedExamRank = useMemo(
    () => SEMESTER_ORDER_MAP[latestCompletedExamSemester] ?? 1,
    [latestCompletedExamSemester]
  );

  const [targetSemester, setTargetSemester] = useState<string>(() =>
    getLatestCompletedExamSemester(selectedClass?.semester)
  );

  useEffect(() => {
    if (selectedClass?.semester) {
      setTargetSemester(latestCompletedExamSemester);
    }
  }, [selectedClass?.id, selectedClass?.semester, latestCompletedExamSemester]);

  const batchStudents: Student[] = useMemo(() => {
    if (!selectedClass) return [];
    return [...students]
      .filter(s => s.classId === selectedClass.id && s.status === 'active')
      .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));
  }, [students, selectedClass]);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ResultStatusFilter>('all');

  const studentSummaryMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof summarizeStudentSemesterResults>>();
    for (const s of batchStudents) {
      map.set(s.id, summarizeStudentSemesterResults(s.id, semesterResults, subjects));
    }
    return map;
  }, [batchStudents, semesterResults, subjects]);

  const batchMetrics = useMemo(
    () =>
      summarizeBatchSemesterResults({
        students: batchStudents,
        results: semesterResults,
        targetSemester,
        subjects,
      }),
    [batchStudents, semesterResults, targetSemester, subjects]
  );

  const filteredStudents = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return batchStudents.filter(stu => {
      const summary = studentSummaryMap.get(stu.id);
      const semEntry = summary?.results.find(r => r.semester === targetSemester);

      if (statusFilter === 'passed' && semEntry?.status !== 'passed') return false;
      if (statusFilter === 'referred' && semEntry?.status !== 'referred') return false;
      if (statusFilter === 'pending' && semEntry) return false;

      if (needle) {
        const hay = [
          stu.name,
          stu.rollNumber,
          stu.registrationNumber || '',
          ...(semEntry?.referredSubjectCodes || []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [batchStudents, studentSummaryMap, targetSemester, statusFilter, searchQuery]);

  // Selected student + editor state
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    () => batchStudents[0]?.id || ''
  );
  const [editorSemester, setEditorSemester] = useState<string>(targetSemester);
  const [isMobileModalOpen, setIsMobileModalOpen] = useState(false);

  useEffect(() => {
    if (!batchStudents.some(s => s.id === selectedStudentId)) {
      setSelectedStudentId(batchStudents[0]?.id || '');
    }
  }, [batchStudents, selectedStudentId]);

  useEffect(() => {
    setEditorSemester(targetSemester);
  }, [targetSemester]);

  const activeStudent = useMemo(
    () => batchStudents.find(s => s.id === selectedStudentId) || batchStudents[0] || null,
    [batchStudents, selectedStudentId]
  );

  const activeStudentSummary = useMemo(
    () =>
      activeStudent
        ? summarizeStudentSemesterResults(activeStudent.id, semesterResults, subjects)
        : null,
    [activeStudent, semesterResults, subjects]
  );

  const existingEditorRecord = useMemo(
    () =>
      activeStudentSummary?.results.find(r => r.semester === editorSemester) || null,
    [activeStudentSummary, editorSemester]
  );

  // Form fields
  const [draftStatus, setDraftStatus] = useState<SemesterResultStatus>('passed');
  const [draftGpa, setDraftGpa] = useState<string>('');
  const [draftAllowCurrentSemGpaWithPriorRef, setDraftAllowCurrentSemGpaWithPriorRef] = useState(false);
  const [draftCodes, setDraftCodes] = useState<string[]>([]);
  const [draftReferredSemesters, setDraftReferredSemesters] = useState<string[]>([]);
  const [draftSemesterGpas, setDraftSemesterGpas] = useState<Record<string, number | 'ref'> | null>(null);
  const [draftPublicationSection, setDraftPublicationSection] = useState<BtebPublicationSection>('passed');
  const [btebSnippetInput, setBtebSnippetInput] = useState<string>('');
  const [isBtebNoticeModalOpen, setIsBtebNoticeModalOpen] = useState<boolean>(false);
  const [codeInput, setCodeInput] = useState<string>('');
  const [quickPickSemester, setQuickPickSemester] = useState<string>(editorSemester);
  const [draftExamSession, setDraftExamSession] = useState<string>('');
  const [draftRemarks, setDraftRemarks] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const pendingSnippetOverlayRef = useRef<{
    studentId: string;
    semester: string;
    parsed: ParsedBtebStudentEntry;
  } | null>(null);

  // Sync draft form whenever active student, semester, or persisted record changes
  useEffect(() => {
    const overlay = pendingSnippetOverlayRef.current;
    if (
      overlay &&
      activeStudent?.id === overlay.studentId &&
      editorSemester === overlay.semester
    ) {
      pendingSnippetOverlayRef.current = null;
      const p = overlay.parsed;
      setConfirmDelete(false);
      setCodeInput('');
      setBtebSnippetInput('');
      setQuickPickSemester(editorSemester);
      setDraftStatus(p.status);
      setDraftAllowCurrentSemGpaWithPriorRef(p.hasCurrentSemesterGpaWithPriorRef);
      setDraftGpa(typeof p.gpa === 'number' ? p.gpa.toFixed(2) : '');
      setDraftCodes([...p.referredSubjectCodes]);
      setDraftReferredSemesters([...p.referredSemesters]);
      setDraftSemesterGpas(
        Object.keys(p.semesterGpas).length > 0 ? { ...p.semesterGpas } : null
      );
      setDraftPublicationSection(p.publicationSection);
      return;
    }

    setFormError(null);
    setConfirmDelete(false);
    setCodeInput('');
    setBtebSnippetInput('');
    setQuickPickSemester(editorSemester);
    if (existingEditorRecord) {
      const hasNumericGpa =
        typeof existingEditorRecord.gpa === 'number' && Number.isFinite(existingEditorRecord.gpa);
      setDraftStatus(existingEditorRecord.status);
      setDraftAllowCurrentSemGpaWithPriorRef(
        existingEditorRecord.status === 'referred' && hasNumericGpa
      );
      setDraftGpa(hasNumericGpa ? existingEditorRecord.gpa!.toFixed(2) : '');
      setDraftCodes(
        existingEditorRecord.status === 'referred'
          ? [...existingEditorRecord.referredSubjectCodes]
          : []
      );
      setDraftReferredSemesters(
        existingEditorRecord.referredSemesters
          ? [...existingEditorRecord.referredSemesters]
          : []
      );
      setDraftSemesterGpas(
        existingEditorRecord.semesterGpas ? { ...existingEditorRecord.semesterGpas } : null
      );
      setDraftPublicationSection(
        existingEditorRecord.publicationSection ||
          (existingEditorRecord.status === 'passed' ? 'passed' : 'promoted_referred')
      );
      setDraftExamSession(existingEditorRecord.examSession || '');
      setDraftRemarks(existingEditorRecord.remarks || '');
    } else {
      setDraftStatus('passed');
      setDraftAllowCurrentSemGpaWithPriorRef(false);
      setDraftGpa('');
      setDraftCodes([]);
      setDraftReferredSemesters([]);
      setDraftSemesterGpas(null);
      setDraftPublicationSection('passed');
      setDraftExamSession('');
      setDraftRemarks('');
    }
  }, [activeStudent?.id, editorSemester, existingEditorRecord]);

  // Authoritative BTEB pathway projection from stored history + active editor draft
  const projectedSummary = useMemo(() => {
    if (!activeStudent) return null;
    return projectStudentSemesterSummaryWithDraft({
      studentId: activeStudent.id,
      classId: activeStudent.classId,
      existingResults: semesterResults,
      editorSemester,
      draftStatus,
      draftGpa,
      draftCodes,
      draftReferredSemesters,
      draftSemesterGpas,
      draftAllowCurrentSemGpaWithPriorRef,
      subjects,
    });
  }, [
    activeStudent,
    semesterResults,
    editorSemester,
    draftStatus,
    draftGpa,
    draftCodes,
    draftReferredSemesters,
    draftSemesterGpas,
    draftAllowCurrentSemGpaWithPriorRef,
    subjects,
  ]);

  const draftBreakdownBuckets = useMemo(
    () =>
      draftStatus === 'referred' && draftCodes.length > 0
        ? groupReferredSubjectsBySemester(draftCodes, editorSemester, subjects)
        : [],
    [draftStatus, draftCodes, editorSemester, subjects]
  );

  const effectiveDraftReferredSemesters = useMemo(() => {
    if (draftStatus !== 'referred') return [];
    if (draftReferredSemesters.length > 0) return draftReferredSemesters;
    return draftBreakdownBuckets.map(b => b.semester);
  }, [draftStatus, draftReferredSemesters, draftBreakdownBuckets]);

  // Check if an earlier semester (strictly before editorSemester) has active referred codes for 1-click carry-over
  const previousSemesterReferredRecord = useMemo(() => {
    if (!activeStudentSummary) return null;
    const editorRank = SEMESTER_ORDER_MAP[editorSemester] ?? 99;
    const earlierReferred = activeStudentSummary.results.filter(
      r =>
        (SEMESTER_ORDER_MAP[r.semester] ?? 99) < editorRank &&
        r.status === 'referred' &&
        r.referredSubjectCodes.length > 0
    );
    return earlierReferred.length > 0 ? earlierReferred[earlierReferred.length - 1] : null;
  }, [activeStudentSummary, editorSemester]);

  const eligibleQuickPickSemesters = useMemo(() => {
    const editorRank = SEMESTER_ORDER_MAP[editorSemester] ?? 1;
    return BTEB_SEMESTERS.filter(s => (SEMESTER_ORDER_MAP[s] ?? 99) <= editorRank);
  }, [editorSemester]);

  const mergedCatalogSubjects = useMemo(() => {
    const byCode = new Map<string, (typeof subjects)[number]>();
    for (const s of BTEB_CURRICULUM_2022_SUBJECTS) {
      byCode.set(s.code.trim().toUpperCase(), s);
    }
    for (const s of subjects) {
      byCode.set(s.code.trim().toUpperCase(), s);
    }
    return Array.from(byCode.values());
  }, [subjects]);

  const curriculumSubjectsForQuickPick = useMemo(() => {
    const editorRank = SEMESTER_ORDER_MAP[editorSemester] ?? 1;
    return mergedCatalogSubjects
      .filter(s => {
        const semRank = SEMESTER_ORDER_MAP[s.semester] ?? 99;
        if (quickPickSemester === 'ALL') {
          return semRank <= editorRank;
        }
        return s.semester === quickPickSemester;
      })
      .sort((a, b) => {
        const semDiff = (SEMESTER_ORDER_MAP[a.semester] ?? 99) - (SEMESTER_ORDER_MAP[b.semester] ?? 99);
        if (semDiff !== 0) return semDiff;
        return a.code.localeCompare(b.code, undefined, { numeric: true });
      });
  }, [mergedCatalogSubjects, editorSemester, quickPickSemester]);

  const resolvedDraftCodeMeta = useMemo(
    () => resolveSubjectNamesForCodes(draftCodes, subjects, editorSemester),
    [draftCodes, subjects, editorSemester]
  );

  const selectedBaseCodeSet = useMemo(
    () => new Set(draftCodes.map(c => extractBaseSubjectCode(c))),
    [draftCodes]
  );

  const handleSelectStatus = (nextStatus: SemesterResultStatus) => {
    if (!canWrite) return;
    setDraftStatus(nextStatus);
    setFormError(null);
    if (nextStatus === 'passed') {
      setDraftAllowCurrentSemGpaWithPriorRef(false);
      setDraftCodes([]);
      setDraftReferredSemesters([]);
      setDraftSemesterGpas(null);
      setDraftPublicationSection('passed');
      setCodeInput('');
    } else {
      if (!draftAllowCurrentSemGpaWithPriorRef) {
        setDraftGpa('');
      }
      setDraftPublicationSection(prev => (prev === 'not_promoted' ? 'not_promoted' : 'promoted_referred'));
    }
  };

  const handleTogglePartialPassBacklog = (checked: boolean) => {
    if (!canWrite) return;
    setDraftAllowCurrentSemGpaWithPriorRef(checked);
    setFormError(null);
    if (checked) {
      setDraftReferredSemesters(prev => {
        const base = prev.length > 0 ? prev : draftBreakdownBuckets.map(b => b.semester);
        const filtered = base.filter(s => s !== editorSemester);
        return filtered.length > 0 ? filtered : base.filter(s => s !== editorSemester);
      });
    } else {
      setDraftGpa('');
    }
  };

  const handleToggleReferredSemesterChip = (sem: string) => {
    if (!canWrite) return;
    setFormError(null);
    setDraftReferredSemesters(prev => {
      const current = prev.length > 0 ? [...prev] : [...effectiveDraftReferredSemesters];
      const exists = current.includes(sem);
      let next: string[];
      if (exists) {
        next = current.filter(s => s !== sem);
      } else {
        next = [...current, sem].sort(compareSemesterLabels);
        if (sem === editorSemester && draftAllowCurrentSemGpaWithPriorRef) {
          setDraftAllowCurrentSemGpaWithPriorRef(false);
          setDraftGpa('');
        }
      }
      return next;
    });
  };

  const handleApplyBtebSnippet = async (snippetOverride?: string) => {
    if (!canWrite || !activeStudent || isSaving) return;
    const rawSnippet = snippetOverride !== undefined ? snippetOverride : btebSnippetInput;
    setFormError(null);
    setFormNotice(null);
    const parsed = parseSingleBtebResultSnippet(
      rawSnippet,
      editorSemester,
      subjects,
      latestCompletedExamSemester
    );
    if (!parsed) {
      setFormError(
        'Could not parse BTEB result snippet. Paste formats like "(gpa5: 3.64, ...)" or "{ gpa5: ref, gpa4: 3.25, ..., ref_sub: 26853(T) }".'
      );
      return;
    }

    const drafts = expandBtebEntryToSemesterDrafts({
      studentId: activeStudent.id,
      classId: activeStudent.classId,
      entry: parsed,
      academicYear: selectedClass?.academicYear,
      examSession: draftExamSession.trim() || undefined,
      maxSemester: latestCompletedExamSemester,
      subjects,
    });

    const missingTargetCodes =
      parsed.status === 'referred' && parsed.referredSubjectCodes.length === 0;
    if (missingTargetCodes || drafts.length === 0) {
      pendingSnippetOverlayRef.current = {
        studentId: activeStudent.id,
        semester: parsed.targetSemester,
        parsed,
      };
    } else {
      pendingSnippetOverlayRef.current = null;
    }

    setEditorSemester(parsed.targetSemester);
    setDraftStatus(parsed.status);
    setDraftPublicationSection(parsed.publicationSection);
    setDraftSemesterGpas(Object.keys(parsed.semesterGpas).length > 0 ? parsed.semesterGpas : null);
    setDraftAllowCurrentSemGpaWithPriorRef(parsed.hasCurrentSemesterGpaWithPriorRef);
    setDraftGpa(typeof parsed.gpa === 'number' ? parsed.gpa.toFixed(2) : '');
    setDraftCodes(parsed.referredSubjectCodes);
    setDraftReferredSemesters(parsed.referredSemesters);

    if (drafts.length === 0) {
      setBtebSnippetInput('');
      setFormError(
        `Parsed ${parsed.targetSemester} Semester as Referred, but no ref_sub subject codes were present. Enter referred subject codes below and click Save.`
      );
      return;
    }

    setIsSaving(true);
    try {
      const saved = await saveSemesterResultsBatch(drafts);
      setBtebSnippetInput('');
      const savedSemesters = saved
        .map(r => r.semester)
        .sort(compareSemesterLabels);
      const semSummary =
        savedSemesters.length > 1
          ? `${savedSemesters[0]}–${savedSemesters[savedSemesters.length - 1]}`
          : savedSemesters[0] || parsed.targetSemester;

      const skippedNote =
        parsed.skippedFutureSemesters && parsed.skippedFutureSemesters.length > 0
          ? ` Skipped future ${parsed.skippedFutureSemesters.join(', ')} beyond ${latestCompletedExamSemester} Sem.`
          : '';

      if (missingTargetCodes) {
        setFormNotice(
          `Filled ${saved.length} passed semester result(s) (${savedSemesters.join(', ')}) for ${activeStudent.name}. Enter ref_sub codes for ${parsed.targetSemester} Semester and save.${skippedNote}`
        );
      } else {
        setFormNotice(
          `Filled and saved ${saved.length} semester result(s) (${semSummary}) for ${activeStudent.name}.${skippedNote}`
        );
      }
    } catch (err: any) {
      pendingSnippetOverlayRef.current = null;
      setFormError(
        err?.message || 'Parsed BTEB result, but failed to save semester records to database.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddReferredCodes = (raw?: string) => {
    if (!canWrite) return;
    const source = raw !== undefined ? raw : codeInput;
    const tokens = parseReferredSubjectCodesInput(source);
    if (tokens.length === 0) return;

    const merged = parseReferredSubjectCodesInput([...draftCodes, ...tokens]).slice(
      0,
      MAX_REFERRED_CODES_PER_RESULT
    );
    setDraftCodes(merged);
    if (raw === undefined) {
      setCodeInput('');
    }
    setFormError(null);
  };

  const handleToggleQuickCode = (code: string) => {
    if (!canWrite) return;
    const base = extractBaseSubjectCode(code);
    setDraftCodes(prev => {
      const exists = prev.some(c => extractBaseSubjectCode(c) === base);
      if (exists) {
        return prev.filter(c => extractBaseSubjectCode(c) !== base);
      }
      return parseReferredSubjectCodesInput([...prev, base]).slice(
        0,
        MAX_REFERRED_CODES_PER_RESULT
      );
    });
    setFormError(null);
  };

  const handleSetCodeComponent = (
    code: string,
    nextComponent: ReferredSubjectComponent | null
  ) => {
    if (!canWrite) return;
    const targetBase = extractBaseSubjectCode(code);
    setDraftCodes(prev =>
      prev.map(existing =>
        extractBaseSubjectCode(existing) === targetBase
          ? setReferredCodeComponent(existing, nextComponent)
          : existing
      )
    );
  };

  const handleImportPreviousReferred = () => {
    if (!canWrite || !previousSemesterReferredRecord) return;
    const merged = parseReferredSubjectCodesInput([
      ...draftCodes,
      ...previousSemesterReferredRecord.referredSubjectCodes,
    ]).slice(0, MAX_REFERRED_CODES_PER_RESULT);
    setDraftCodes(merged);
    setFormError(null);
  };

  const handleRemoveCode = (code: string) => {
    if (!canWrite) return;
    const targetBase = extractBaseSubjectCode(code);
    setDraftCodes(prev => prev.filter(c => extractBaseSubjectCode(c) !== targetBase));
  };

  const handleSaveResult = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStudent || !canWrite) return;

    // Auto-include any pending typed subject code if user didn't click "Add" first
    let codesToSubmit = [...draftCodes];
    if (draftStatus === 'referred' && codeInput.trim()) {
      codesToSubmit = parseReferredSubjectCodesInput([
        ...codesToSubmit,
        ...parseReferredSubjectCodesInput(codeInput),
      ]);
      setDraftCodes(codesToSubmit);
      setCodeInput('');
    }

    setIsSaving(true);
    setFormError(null);
    setFormNotice(null);
    try {
      const saved = await saveSemesterResult({
        studentId: activeStudent.id,
        classId: activeStudent.classId,
        semester: editorSemester,
        status: draftStatus,
        gpa:
          draftStatus === 'passed' || draftAllowCurrentSemGpaWithPriorRef
            ? draftGpa
            : null,
        referredSubjectCodes: draftStatus === 'referred' ? codesToSubmit : [],
        referredSemesters:
          draftStatus === 'referred' && draftReferredSemesters.length > 0
            ? draftReferredSemesters
            : undefined,
        semesterGpas: draftSemesterGpas,
        publicationSection:
          draftStatus === 'passed' ? 'passed' : draftPublicationSection,
        allowCurrentSemGpaWithPriorRef:
          draftStatus === 'referred' && draftAllowCurrentSemGpaWithPriorRef,
        academicYear: selectedClass?.academicYear,
        examSession: draftExamSession,
        remarks: draftRemarks,
      });

      const updatedSummary = summarizeStudentSemesterResults(
        activeStudent.id,
        [...semesterResults.filter(r => r.id !== saved.id), saved],
        subjects
      );

      setFormNotice(
        saved.status === 'passed'
          ? `Saved ${saved.semester} Semester Passed result (GPA ${saved.gpa?.toFixed(2)}) for ${activeStudent.name}.`
          : typeof saved.gpa === 'number'
            ? `Saved ${saved.semester} Sem GPA ${saved.gpa.toFixed(2)} + ${saved.referredSubjectsCount} prior ref (${updatedSummary.referredSemestersCount} sem: ${updatedSummary.referredSemesterLabels.join(', ')}) for ${activeStudent.name}.`
            : `Saved ${saved.semester} Semester Referred (${saved.referredSubjectsCount} subj across ${updatedSummary.referredSemestersCount} sem: ${updatedSummary.referredSemesterLabels.join(', ')}).`
      );
      setIsMobileModalOpen(false);
    } catch (err: any) {
      setFormError(err?.message || 'Unable to save semester result to database.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteEntry = async () => {
    if (!existingEditorRecord || !canWrite || !activeStudent) return;
    setIsDeleting(true);
    setFormError(null);
    setFormNotice(null);
    try {
      await deleteSemesterResult(existingEditorRecord.id);
      setConfirmDelete(false);
      setFormNotice(
        `Removed ${existingEditorRecord.semester} Semester result record for ${activeStudent.name}.`
      );
    } catch (err: any) {
      setFormError(err?.message || 'Unable to delete semester result.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportCsv = () => {
    if (!selectedClass) return;
    const csv = exportSemesterResultsToCSV({
      students: batchStudents,
      results: semesterResults,
      targetSemester,
      batchLabel: selectedClass.name,
      subjects,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Semester_Results_${targetSemester}_${selectedClass.name.replace(/\s+/g, '_')}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleOpenStudentRow = (studentId: string, openMobileSheet: boolean) => {
    setSelectedStudentId(studentId);
    setFormNotice(null);
    setFormError(null);
    if (openMobileSheet) {
      setIsMobileModalOpen(true);
    }
  };

  const renderEditorBody = (isModalView: boolean) => {
    if (!activeStudent) {
      return (
        <div className="p-8 text-center text-xs text-slate-500">
          Select a student from the batch ledger to inspect or record semester results.
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {/* Student Identity Banner */}
        <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar src={activeStudent.avatar} name={activeStudent.name} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-slate-900 truncate">
                  {activeStudent.name}
                </h2>
                <span className="font-mono text-xs font-semibold text-emerald-700">
                  Roll {activeStudent.rollNumber}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                Reg: {activeStudent.registrationNumber || 'N/A'} ·{' '}
                {selectedClass?.name || `${activeStudent.semester || 'Active'} Sem`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onViewStudentProfile && (
              <button
                type="button"
                onClick={() => onViewStudentProfile(activeStudent.id)}
                className="h-8 px-2.5 text-[11px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg inline-flex items-center gap-1 transition-colors"
                title="Open full student academic dossier"
              >
                <span>Dossier</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            )}
            {isModalView && (
              <button
                type="button"
                onClick={() => setIsMobileModalOpen(false)}
                aria-label="Close result editor"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Pathway Auto-Count Strip */}
        <div className="grid grid-cols-3 gap-2 tabular-nums">
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Ref. Subjects
            </p>
            <p
              data-testid="student-auto-referred-subjects"
              className={`text-lg font-bold font-mono mt-0.5 ${
                (projectedSummary?.totalReferredSubjectsCount || 0) > 0
                  ? 'text-rose-700'
                  : 'text-emerald-700'
              }`}
            >
              {projectedSummary?.totalReferredSubjectsCount || 0}
            </p>
            <p className="text-[10px] text-slate-500">Active pathway</p>
          </div>

          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Ref. Semesters
            </p>
            <p
              data-testid="student-auto-referred-semesters"
              className={`text-lg font-bold font-mono mt-0.5 ${
                (projectedSummary?.referredSemestersCount || 0) > 0
                  ? 'text-amber-700'
                  : 'text-emerald-700'
              }`}
            >
              {projectedSummary?.referredSemestersCount || 0}
            </p>
            <p className="text-[10px] text-slate-500 truncate">
              {projectedSummary && projectedSummary.referredSemesterLabels.length > 0
                ? projectedSummary.referredSemesterLabels.join(', ')
                : projectedSummary?.hasClearedPreviousReferred
                  ? 'Cleared backlog'
                  : 'Distinct sem.'}
            </p>
          </div>

          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Passed Avg GPA
            </p>
            <p className="text-lg font-bold font-mono text-slate-900 mt-0.5">
              {projectedSummary?.averagePassedGpa !== null &&
              projectedSummary?.averagePassedGpa !== undefined
                ? projectedSummary.averagePassedGpa.toFixed(2)
                : '—'}
            </p>
            <p className="text-[10px] text-slate-500">
              {projectedSummary?.passedSemestersCount || 0} passed sem.
            </p>
          </div>
        </div>

        {/* 1st–8th Semester Progression Bar */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Select Semester to {canWrite ? 'Record / Edit' : 'Inspect'}
            </span>
            <span className="text-[11px] font-mono text-slate-500">
              {editorSemester} Semester
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {BTEB_SEMESTERS.map(sem => {
              const semRec = activeStudentSummary?.results.find(r => r.semester === sem);
              const isSelected = editorSemester === sem;
              return (
                <button
                  key={sem}
                  type="button"
                  onClick={() => setEditorSemester(sem)}
                  className={`px-2 py-1.5 rounded-lg border text-left transition-colors tabular-nums ${
                    isSelected
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-bold">{sem}</span>
                    {semRec?.status === 'passed' && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected ? 'bg-emerald-400' : 'bg-emerald-500'
                        }`}
                      />
                    )}
                    {semRec?.status === 'referred' && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected ? 'bg-rose-400' : 'bg-rose-500'
                        }`}
                      />
                    )}
                  </div>
                  <p
                    className={`text-[10px] font-mono truncate mt-0.5 ${
                      isSelected ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {semRec
                      ? semRec.status === 'passed'
                        ? `GPA ${semRec.gpa?.toFixed(2)}`
                        : typeof semRec.gpa === 'number' && Number.isFinite(semRec.gpa)
                          ? `${semRec.gpa.toFixed(2)} + Ref`
                          : `Ref (${semRec.referredSubjectsCount})`
                      : (SEMESTER_ORDER_MAP[sem] ?? 99) > maxCompletedExamRank
                        ? 'Upcoming'
                        : 'Pending'}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Read-only Guard Banner for Non-Admin Users */}
        {!canWrite && (
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-900">
                Read-Only Verified Result View
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                Official GPA and referred subject records are authenticated by the database and may only be entered or modified by an authorized Administrator.
              </p>
            </div>
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {formNotice && (
          <div
            role="status"
            className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>{formNotice}</span>
          </div>
        )}

        {/* Quick-Paste Official BTEB Board Snippet Bar */}
        {canWrite && (
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="bteb-single-snippet-input"
                className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500"
              >
                Quick-Paste Official BTEB Sheet Entry
              </label>
              <span className="text-[10px] text-slate-500">
                Imports till {latestCompletedExamSemester} Sem
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                id="bteb-single-snippet-input"
                type="text"
                disabled={isSaving}
                placeholder="Paste BTEB line e.g. { gpa5: 2.28, gpa4: ref, ..., ref_sub: 26431(T) }"
                value={btebSnippetInput}
                onChange={e => setBtebSnippetInput(e.target.value)}
                onPaste={e => {
                  const pasted = e.clipboardData?.getData('text') || '';
                  if (!pasted.trim()) return;
                  const candidate = parseSingleBtebResultSnippet(
                    pasted,
                    editorSemester,
                    subjects,
                    latestCompletedExamSemester
                  );
                  if (candidate) {
                    e.preventDefault();
                    void handleApplyBtebSnippet(pasted);
                  }
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleApplyBtebSnippet();
                  }
                }}
                className="flex-1 h-8 px-2.5 bg-white border border-slate-300 rounded-md font-mono text-[11px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 disabled:bg-slate-100"
              />
              <button
                type="button"
                onClick={() => void handleApplyBtebSnippet()}
                disabled={!btebSnippetInput.trim() || isSaving}
                className="h-8 px-2.5 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-md text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
              >
                <ClipboardPaste className="w-3 h-3" />
                <span>{isSaving ? 'Filling...' : 'Fill Semesters'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Board Semester GPA Chain Strip */}
        {draftSemesterGpas && Object.keys(draftSemesterGpas).length > 0 && (
          <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-700 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-sans font-semibold text-slate-500">Board Sheet GPAs:</span>{' '}
            <span>{formatSemesterGpaSummaryStrip(draftSemesterGpas)}</span>
          </div>
        )}

        {/* Result Entry Form */}
        <form onSubmit={handleSaveResult} className="space-y-4 text-xs">
          {/* Status Segmented Control */}
          <div>
            <label className="block font-semibold text-slate-700 mb-1.5">
              {editorSemester} Semester Result Outcome
            </label>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                disabled={!canWrite}
                onClick={() => handleSelectStatus('passed')}
                className={`h-9 px-3 rounded-md font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors ${
                  draftStatus === 'passed'
                    ? 'bg-white text-emerald-800 shadow-2xs border border-emerald-200'
                    : 'text-slate-600 hover:text-slate-900 disabled:opacity-70'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>Passed All Subjects</span>
              </button>
              <button
                type="button"
                disabled={!canWrite}
                onClick={() => handleSelectStatus('referred')}
                className={`h-9 px-3 rounded-md font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors ${
                  draftStatus === 'referred'
                    ? 'bg-white text-rose-800 shadow-2xs border border-rose-200'
                    : 'text-slate-600 hover:text-slate-900 disabled:opacity-70'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                <span>Referred</span>
              </button>
            </div>
          </div>

          {/* Mutual Exclusivity Branch: Passed GPA vs Referred Subject Codes (+ optional current-sem GPA with prior ref) */}
          {draftStatus === 'passed' ? (
            <div className="p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200/80 space-y-2.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="semester-gpa-input"
                  className="font-semibold text-slate-800"
                >
                  Earned Semester GPA (BTEB 4.00 Scale) *
                </label>
                <span className="text-[11px] font-mono text-emerald-700">
                  0.00 – 4.00
                </span>
              </div>
              <input
                id="semester-gpa-input"
                type="number"
                step="0.01"
                min="0"
                max="4"
                required
                disabled={!canWrite}
                placeholder="e.g. 3.65"
                value={draftGpa}
                onChange={e => setDraftGpa(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-slate-300 rounded-lg font-mono text-sm font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 disabled:bg-slate-100"
              />
              <p className="text-[11px] text-slate-500">
                Passed students carry zero referred subjects for {editorSemester} Semester (auto-set to 0).
              </p>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-rose-50/40 border border-rose-200/80 space-y-3">
              {/* Current-semester GPA lock or Partial-Pass + Prior Backlog toggle */}
              <div className="p-2.5 rounded-lg bg-white border border-rose-200/70 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-600">
                    {editorSemester} Semester GPA
                  </span>
                  {draftAllowCurrentSemGpaWithPriorRef ? (
                    <span className="font-mono text-[11px] font-bold text-amber-800">
                      Current Sem Passed + Prior Ref
                    </span>
                  ) : (
                    <span
                      data-testid="referred-no-gpa-indicator"
                      className="font-mono text-xs font-bold text-rose-700"
                    >
                      N/A — No GPA (Referred)
                    </span>
                  )}
                </div>

                {eligibleQuickPickSemesters.length > 1 && canWrite && (
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer pt-1 border-t border-slate-100">
                    <input
                      type="checkbox"
                      checked={draftAllowCurrentSemGpaWithPriorRef}
                      onChange={e => handleTogglePartialPassBacklog(e.target.checked)}
                      className="w-3.5 h-3.5 accent-amber-600 rounded border-slate-300"
                    />
                    <span>
                      Passed {editorSemester} Sem exam (carrying only prior-semester ref)
                    </span>
                  </label>
                )}

                {draftAllowCurrentSemGpaWithPriorRef && (
                  <input
                    id="partial-pass-gpa-input"
                    type="number"
                    step="0.01"
                    min="0"
                    max="4"
                    disabled={!canWrite}
                    placeholder={`Enter ${editorSemester} Sem GPA (e.g. 2.28)`}
                    value={draftGpa}
                    onChange={e => setDraftGpa(e.target.value)}
                    className="w-full h-9 px-2.5 bg-amber-50/40 border border-amber-300 rounded-lg font-mono text-xs font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-600"
                  />
                )}
              </div>

              {/* Official Referred Semesters (from BTEB gpa1..gpaN ref flags) */}
              {eligibleQuickPickSemesters.length > 1 && (
                <div className="p-2.5 rounded-lg bg-white border border-rose-200/70 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-700">
                      Referred Semesters on Board Notice
                    </span>
                    <span className="font-mono text-[11px] font-bold text-amber-800">
                      {effectiveDraftReferredSemesters.length} Sem
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Official referred semesters">
                    {eligibleQuickPickSemesters.map(sem => {
                      const isRefSem = effectiveDraftReferredSemesters.includes(sem);
                      return (
                        <button
                          key={sem}
                          type="button"
                          disabled={!canWrite}
                          onClick={() => handleToggleReferredSemesterChip(sem)}
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                            isRefSem
                              ? 'bg-amber-600 border-amber-600 text-white'
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {sem}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Referred Subject Code Input */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="referred-code-input"
                    className="font-semibold text-slate-800"
                  >
                    Board Published Referred Codes *
                  </label>
                  <span className="font-mono text-[11px] font-semibold text-rose-700 tabular-nums">
                    {draftCodes.length} Subj · {draftBreakdownBuckets.length} Sem
                  </span>
                </div>

                {canWrite && (
                  <>
                    <div className="flex items-center gap-2">
                      <input
                        id="referred-code-input"
                        type="text"
                        placeholder="e.g. { 25911(T), 25711(P), 28541(T,P) }"
                        value={codeInput}
                        onChange={e => setCodeInput(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ',') {
                            e.preventDefault();
                            handleAddReferredCodes();
                          }
                        }}
                        className="flex-1 h-9 px-3 bg-white border border-slate-300 rounded-lg font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-600/20 focus:border-rose-600"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddReferredCodes()}
                        className="h-9 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[10px] text-slate-500">
                        Supports BTEB board notation: <span className="font-mono">(T)</span> Theory, <span className="font-mono">(P)</span> Practical, <span className="font-mono">(T,P)</span> Both.
                      </p>
                      {previousSemesterReferredRecord && (
                        <button
                          type="button"
                          onClick={handleImportPreviousReferred}
                          className="text-[10px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-md transition-colors"
                        >
                          Carry over {previousSemesterReferredRecord.referredSubjectCodes.length} from {previousSemesterReferredRecord.semester} Sem
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Active Referred Subject Tags with Origin Semester & Component Selector */}
              {resolvedDraftCodeMeta.length > 0 ? (
                <div className="space-y-2.5">
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-600">
                      Listed Referred Subjects ({editorSemester} Sem Sheet):
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {resolvedDraftCodeMeta.map(item => (
                        <div
                          key={item.code}
                          className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-white border border-rose-200 text-xs"
                        >
                          <span className="font-mono font-bold text-rose-800">
                            {item.code}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-700">
                            {item.semester} Sem
                          </span>
                          {item.name && (
                            <span
                              className="text-[11px] text-slate-600 max-w-[115px] truncate"
                              title={item.name}
                            >
                              {item.name}
                            </span>
                          )}
                          {canWrite && (
                            <div
                              className="inline-flex items-center border border-slate-200 rounded overflow-hidden ml-0.5"
                              role="group"
                              aria-label={`Failure type for ${item.baseCode}`}
                            >
                              {(['T', 'P', 'T,P'] as const).map(tag => {
                                const isActiveTag = item.component === tag;
                                return (
                                  <button
                                    key={tag}
                                    type="button"
                                    onClick={() =>
                                      handleSetCodeComponent(
                                        item.code,
                                        isActiveTag ? null : tag
                                      )
                                    }
                                    title={
                                      isActiveTag
                                        ? `Clear (${tag}) component tag`
                                        : `Mark as (${tag}) referred`
                                    }
                                    className={`px-1 py-0.5 text-[9px] font-mono font-bold transition-colors ${
                                      isActiveTag
                                        ? 'bg-rose-700 text-white'
                                        : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
                                    }`}
                                  >
                                    {tag}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCode(item.code)}
                              aria-label={`Remove referred code ${item.code}`}
                              className="text-slate-400 hover:text-rose-700 ml-0.5"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Auto-Calculated Breakdown by Referred Semester */}
                  <div
                    data-testid="referred-semester-breakdown"
                    className="p-2.5 rounded-lg bg-white border border-rose-200/80 space-y-1"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-700">
                        Auto-Calculated Referred Breakdown
                      </span>
                      <span className="font-mono font-bold text-rose-700">
                        {draftCodes.length} Subj · {draftBreakdownBuckets.length} Sem
                      </span>
                    </div>
                    <div className="space-y-0.5 text-[11px] font-mono text-slate-600">
                      {draftBreakdownBuckets.map(bucket => (
                        <div key={bucket.semester} className="flex items-baseline gap-1.5">
                          <span className="font-semibold text-amber-800 shrink-0">
                            {bucket.semester} Sem ({bucket.count}):
                          </span>
                          <span className="break-words">
                            {bucket.items.map(i => i.code).join(', ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-rose-700">
                  Paste the BTEB board referred string or pick any current/previous semester courses below.
                </p>
              )}

              {/* Multi-Semester Quick Curriculum Subject Picker */}
              {canWrite && (
                <div className="pt-2 border-t border-rose-200/60 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                      <BookOpen className="w-3 h-3" />
                      <span>Pathway Subject Quick-Pick (1st–{editorSemester})</span>
                    </p>
                    <div className="flex flex-wrap gap-1" role="group" aria-label="Filter quick-pick by semester">
                      {eligibleQuickPickSemesters.map(sem => (
                        <button
                          key={sem}
                          type="button"
                          onClick={() => setQuickPickSemester(sem)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                            quickPickSemester === sem
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {sem}
                        </button>
                      ))}
                      {eligibleQuickPickSemesters.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setQuickPickSemester('ALL')}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                            quickPickSemester === 'ALL'
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          All
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-0.5">
                    {curriculumSubjectsForQuickPick.map(subj => {
                      const base = extractBaseSubjectCode(subj.code);
                      const active = selectedBaseCodeSet.has(base);
                      return (
                        <button
                          key={subj.id}
                          type="button"
                          onClick={() => handleToggleQuickCode(subj.code)}
                          className={`px-2 py-1 rounded-md border text-[11px] transition-colors inline-flex items-center gap-1 ${
                            active
                              ? 'bg-rose-700 border-rose-700 text-white font-semibold'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                          title={`${subj.semester} Sem · ${subj.name}`}
                        >
                          <span className="font-mono">{subj.code}</span>
                          {quickPickSemester === 'ALL' && (
                            <span className="text-[9px] opacity-75">
                              {subj.semester}
                            </span>
                          )}
                          <span className="truncate max-w-[100px] opacity-85">
                            {subj.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Optional Exam Session & Remarks */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="result-exam-session"
                className="block font-semibold text-slate-700 mb-1"
              >
                Exam Session
              </label>
              <input
                id="result-exam-session"
                type="text"
                maxLength={64}
                disabled={!canWrite}
                placeholder="e.g. May-June 2026"
                value={draftExamSession}
                onChange={e => setDraftExamSession(e.target.value)}
                className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-slate-900 disabled:bg-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="result-remarks"
                className="block font-semibold text-slate-700 mb-1"
              >
                Registrar Note
              </label>
              <input
                id="result-remarks"
                type="text"
                maxLength={300}
                disabled={!canWrite}
                placeholder="Optional note..."
                value={draftRemarks}
                onChange={e => setDraftRemarks(e.target.value)}
                className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-slate-900 disabled:bg-slate-100"
              />
            </div>
          </div>

          {existingEditorRecord && (
            <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100 flex items-center justify-between gap-2">
              <span className="truncate">
                Last verified by {existingEditorRecord.updatedBy}
              </span>
              <span className="font-mono shrink-0">
                {existingEditorRecord.updatedAt.slice(0, 10)}
              </span>
            </div>
          )}

          {canWrite && (
            <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                {existingEditorRecord && !confirmDelete && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="h-9 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-lg inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                )}
                {existingEditorRecord && confirmDelete && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={handleDeleteEntry}
                      className="h-9 px-3 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold"
                    >
                      {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="h-9 px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={isSaving}
                className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ml-auto"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {isSaving
                    ? 'Authenticating & Saving...'
                    : existingEditorRecord
                      ? `Update ${editorSemester} Result`
                      : `Save ${editorSemester} Result`}
                </span>
              </button>
            </div>
          )}
        </form>
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Page Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 mb-1">
            <GraduationCap className="w-4 h-4 shrink-0" />
            <span>BTEB Official Academic Result Ledger</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Semester Result Entry &amp; Referred Tracker
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Record passed semester GPA (0.00–4.00) or referred subject codes; referred subjects and referred semesters are counted automatically per student.
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          <div
            className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              canWrite
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-slate-100 border-slate-200 text-slate-700'
            }`}
          >
            {canWrite ? (
              <>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Admin Verified Write Access</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>Scoped Read-Only</span>
              </>
            )}
          </div>

          {canWrite && (
            <button
              type="button"
              disabled={!selectedClass || batchStudents.length === 0}
              onClick={() => setIsBtebNoticeModalOpen(true)}
              className="h-9 px-3.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-emerald-400" />
              <span>Import BTEB Notice</span>
            </button>
          )}

          <button
            type="button"
            disabled={!selectedClass || batchStudents.length === 0}
            onClick={handleExportCsv}
            className="h-9 px-3.5 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Unified 4-Cell KPI Strip */}
      <section
        aria-label="Semester Results Batch Summary"
        className="bg-white rounded-xl border border-slate-200 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 tabular-nums"
      >
        <div className="p-4 sm:p-5 border-r lg:border-r-0 border-slate-200">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Assessed ({targetSemester} Sem)
          </p>
          <p className="text-2xl font-bold font-mono text-slate-900 mt-1">
            {batchMetrics.assessedInSemester}
            <span className="text-sm font-normal text-slate-400">
              {' '}
              / {batchMetrics.totalStudents}
            </span>
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {batchMetrics.pendingInSemester} awaiting result entry
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Passed All Subjects
          </p>
          <p className="text-2xl font-bold font-mono text-emerald-700 mt-1">
            {batchMetrics.passedInSemester}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {batchMetrics.averageGpaInSemester !== null
              ? `Avg GPA ${batchMetrics.averageGpaInSemester.toFixed(2)}`
              : 'No passed GPAs entered'}
          </p>
        </div>

        <div className="p-4 sm:p-5 border-r lg:border-r-0 border-slate-200">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Referred ({targetSemester} Sem)
          </p>
          <p className="text-2xl font-bold font-mono text-rose-700 mt-1">
            {batchMetrics.referredInSemester}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {batchMetrics.referredSubjectsInSemester} referred subject code(s)
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Active Pathway Referred
          </p>
          <p className="text-2xl font-bold font-mono text-slate-900 mt-1 flex items-baseline gap-1.5">
            <span>{batchMetrics.totalReferredSubjectsCumulative}</span>
            <span className="text-xs font-sans font-semibold text-slate-500">
              Subj
            </span>
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Across {batchMetrics.totalReferredSemestersCumulative} referred semester(s)
          </p>
        </div>
      </section>

      {/* Toolbar: Batch, Semester, Status Filter, Search */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div>
            <label
              htmlFor="results-batch-select"
              className="sr-only"
            >
              Select Class Batch
            </label>
            <select
              id="results-batch-select"
              value={selectedClass?.id || ''}
              onChange={e => setSelectedClassId(e.target.value)}
              className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            >
              {visibleClasses.length === 0 ? (
                <option value="">No assigned batches</option>
              ) : (
                visibleClasses.map(cls => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} ({cls.section})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label
              htmlFor="results-semester-select"
              className="sr-only"
            >
              Filter Target Semester
            </label>
            <select
              id="results-semester-select"
              value={targetSemester}
              onChange={e => setTargetSemester(e.target.value)}
              className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            >
              {BTEB_SEMESTERS.map(sem => {
                const isLastExam =
                  sem === latestCompletedExamSemester &&
                  (SEMESTER_ORDER_MAP[selectedClass?.semester || ''] ?? 1) > 1;
                return (
                  <option key={sem} value={sem}>
                    {sem} Semester Result{isLastExam ? ' (Last Exam)' : ''}
                  </option>
                );
              })}
            </select>
          </div>

          <div
            role="group"
            aria-label="Filter by result status"
            className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200"
          >
            {[
              { id: 'all' as const, label: 'All' },
              { id: 'passed' as const, label: 'Passed' },
              { id: 'referred' as const, label: 'Referred' },
              { id: 'pending' as const, label: 'Pending' },
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`h-8 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search roll, name, or code..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full h-9 pl-9 pr-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
          />
        </div>
      </div>

      {/* Main Master-Detail Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Batch Result Ledger Table */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {selectedClass?.name || 'Student Batch'} · {targetSemester} Semester Ledger
              </h2>
              <p className="text-xs text-slate-500">
                Showing {filteredStudents.length} of {batchStudents.length} student(s)
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="bg-slate-50 text-[11px] uppercase font-semibold text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Student</th>
                  <th className="py-3 px-3">{targetSemester} Sem Result</th>
                  <th className="py-3 px-3">Auto Referred Totals</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-12 text-center text-slate-500">
                      No students match your current batch or filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map(stu => {
                    const summary = studentSummaryMap.get(stu.id);
                    const semEntry = summary?.results.find(r => r.semester === targetSemester);
                    const isSelected = activeStudent?.id === stu.id;

                    return (
                      <tr
                        key={stu.id}
                        onClick={() => handleOpenStudentRow(stu.id, false)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-emerald-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar src={stu.avatar} name={stu.name} size="xs" />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate max-w-[160px] sm:max-w-[200px]">
                                {stu.name}
                              </p>
                              <p className="font-mono text-[11px] text-slate-500">
                                Roll {stu.rollNumber}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          {!semEntry ? (
                            <span className="text-slate-400 font-medium">Pending</span>
                          ) : semEntry.status === 'passed' ? (
                            <div>
                              <span className="inline-flex items-center gap-1 font-mono font-bold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                GPA {semEntry.gpa?.toFixed(2)}
                              </span>
                              <span className="block text-[10px] text-slate-500">
                                Passed all subjects
                              </span>
                            </div>
                          ) : (
                            <div>
                              {typeof semEntry.gpa === 'number' && Number.isFinite(semEntry.gpa) ? (
                                <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-800">
                                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                  GPA {semEntry.gpa.toFixed(2)} + Ref
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  No GPA (Referred)
                                </span>
                              )}
                              <p className="font-mono text-[11px] text-slate-600 mt-0.5 break-words max-w-[165px]">
                                {semEntry.referredSubjectCodes.join(', ')}
                              </p>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          <div className="font-mono">
                            <span
                              className={`font-bold ${
                                (summary?.totalReferredSubjectsCount || 0) > 0
                                  ? 'text-rose-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {summary?.totalReferredSubjectsCount || 0} Subj
                            </span>
                            <span className="text-slate-400 mx-1">·</span>
                            <span
                              className={`font-bold ${
                                (summary?.referredSemestersCount || 0) > 0
                                  ? 'text-amber-700'
                                  : 'text-slate-600'
                              }`}
                            >
                              {summary?.referredSemestersCount || 0} Sem
                            </span>
                          </div>
                          <span className="block text-[10px] text-slate-500">
                            {summary && summary.referredSemesterLabels.length > 0
                              ? summary.referredSemesterLabels.join(', ')
                              : summary?.hasClearedPreviousReferred
                                ? 'Cleared backlog'
                                : `${summary?.totalRecordedSemesters || 0} recorded sem.`}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              const isMobileViewport =
                                typeof window !== 'undefined' && window.innerWidth < 1024;
                              handleOpenStudentRow(stu.id, isMobileViewport);
                            }}
                            className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                              isSelected
                                ? 'bg-slate-900 border-slate-900 text-white'
                                : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            {canWrite
                              ? semEntry
                                ? 'Edit Result'
                                : 'Enter Result'
                              : 'Inspect'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right (Desktop lg+): Sticky Official Semester Result Entry Card */}
        <aside className="hidden lg:block lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 sticky top-20">
          {renderEditorBody(false)}
        </aside>
      </div>

      {/* Mobile (< lg): Slide/Dialog Editor */}
      {isMobileModalOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          onClick={() => setIsMobileModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Semester Result Entry Form"
            onClick={e => e.stopPropagation()}
            className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl border border-slate-200 p-5 max-h-[92vh] overflow-y-auto shadow-2xl"
          >
            {renderEditorBody(true)}
          </div>
        </div>
      )}
      {selectedClass && (
        <ImportBtebNoticeModal
          isOpen={isBtebNoticeModalOpen}
          onClose={() => setIsBtebNoticeModalOpen(false)}
          classGroup={selectedClass}
          defaultSemester={
            (SEMESTER_ORDER_MAP[targetSemester] ?? 99) <= maxCompletedExamRank
              ? targetSemester
              : latestCompletedExamSemester
          }
          students={batchStudents}
          subjects={subjects}
          onImportAndSave={async inputs => {
            const saved = await saveSemesterResultsBatch(inputs);
            const studentCount = new Set(saved.map(r => r.studentId)).size;
            const sems = Array.from(new Set(saved.map(r => r.semester))).sort(
              compareSemesterLabels
            );
            const semLabel =
              sems.length > 1
                ? `${sems[0]}–${sems[sems.length - 1]}`
                : sems[0] || targetSemester;
            setFormNotice(
              `Imported and authenticated ${saved.length} BTEB semester result(s) (${semLabel}) across ${studentCount} student(s) to database.`
            );
          }}
        />
      )}
    </div>
  );
};
