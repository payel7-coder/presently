import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClassGroup,
  Student,
  Subject,
} from '../types/attendance';
import {
  BTEB_SEMESTERS,
  compareSemesterLabels,
  SEMESTER_ORDER_MAP,
  SemesterResultDraftInput,
} from '../utils/semesterResultLogic';
import {
  expandBtebEntryToSemesterDrafts,
  formatSemesterGpaSummaryStrip,
  getLatestCompletedExamSemester,
  matchBtebNoticeToBatchStudents,
} from '../utils/btebNoticeParser';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  FileText,
  Upload,
  X,
} from 'lucide-react';

interface ImportBtebNoticeModalProps {
  isOpen: boolean;
  onClose: () => void;
  classGroup: ClassGroup;
  defaultSemester: string;
  students: Student[];
  subjects: Subject[];
  onImportAndSave: (inputs: SemesterResultDraftInput[]) => Promise<void>;
}

export const ImportBtebNoticeModal: React.FC<ImportBtebNoticeModalProps> = ({
  isOpen,
  onClose,
  classGroup,
  defaultSemester,
  students,
  subjects,
  onImportAndSave,
}) => {
  const maxAllowedSemester = useMemo(
    () => getLatestCompletedExamSemester(classGroup.semester),
    [classGroup.semester]
  );
  const maxAllowedRank = SEMESTER_ORDER_MAP[maxAllowedSemester] ?? 1;
  const batchSemRank = SEMESTER_ORDER_MAP[classGroup.semester] ?? 1;

  const clampSemesterToCompleted = (candidate: string): string => {
    const rank = SEMESTER_ORDER_MAP[candidate] ?? 99;
    return rank <= maxAllowedRank ? candidate : maxAllowedSemester;
  };

  const [noticeText, setNoticeText] = useState('');
  const [selectedSemester, setSelectedSemester] = useState(() =>
    clampSemesterToCompleted(defaultSemester)
  );
  const [examSessionOverride, setExamSessionOverride] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedSemester(clampSemesterToCompleted(defaultSemester));
      setErrorMessage(null);
    }
  }, [isOpen, defaultSemester, maxAllowedSemester]);

  const matchReport = useMemo(() => {
    if (!noticeText.trim()) return null;
    return matchBtebNoticeToBatchStudents({
      noticeText,
      students,
      classId: classGroup.id,
      targetSemester: selectedSemester,
      maxSemester: selectedSemester,
      subjects,
    });
  }, [noticeText, students, classGroup.id, selectedSemester, subjects]);

  const expandedDrafts = useMemo(() => {
    if (!matchReport || matchReport.matched.length === 0) return [];
    const finalExamSession =
      examSessionOverride.trim() || matchReport.parsedNotice.detectedExamSession || '';
    return matchReport.matched.flatMap(({ student, entry }) =>
      expandBtebEntryToSemesterDrafts({
        studentId: student.id,
        classId: student.classId,
        entry,
        academicYear: classGroup.academicYear,
        ...(finalExamSession ? { examSession: finalExamSession } : {}),
        maxSemester: selectedSemester,
        subjects,
      })
    );
  }, [matchReport, examSessionOverride, classGroup.academicYear, selectedSemester, subjects]);

  const filledSemestersSummary = useMemo(() => {
    if (expandedDrafts.length === 0) return '';
    const uniqueSems = Array.from(new Set(expandedDrafts.map(d => d.semester))).sort(
      compareSemesterLabels
    );
    if (uniqueSems.length === 1) return uniqueSems[0];
    return `${uniqueSems[0]}–${uniqueSems[uniqueSems.length - 1]}`;
  }, [expandedDrafts]);

  // Sync detected semester/session from pasted BTEB header automatically, capped to last completed exam
  useEffect(() => {
    const detectedSem = matchReport?.parsedNotice.detectedSemester;
    if (detectedSem && BTEB_SEMESTERS.includes(detectedSem as any)) {
      const clamped =
        (SEMESTER_ORDER_MAP[detectedSem] ?? 99) <= maxAllowedRank
          ? detectedSem
          : maxAllowedSemester;
      setSelectedSemester(clamped);
    }
    const detectedSess = matchReport?.parsedNotice.detectedExamSession;
    if (detectedSess && !examSessionOverride) {
      setExamSessionOverride(detectedSess);
    }
  }, [
    matchReport?.parsedNotice.detectedSemester,
    matchReport?.parsedNotice.detectedExamSession,
    maxAllowedRank,
    maxAllowedSemester,
  ]);

  if (!isOpen) return null;

  const handleUploadTextFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setErrorMessage('Uploaded notice text file exceeds 4 MB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = ev => {
      const txt = typeof ev.target?.result === 'string' ? ev.target.result : '';
      setNoticeText(txt);
      setErrorMessage(null);
    };
    reader.onerror = () => {
      setErrorMessage('Failed to read the uploaded text file.');
    };
    reader.readAsText(file);
  };

  const handleLoadSampleNotice = () => {
    const activeBatch = [...students]
      .filter(s => s.classId === classGroup.id && s.status === 'active')
      .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));

    if (activeBatch.length === 0) {
      setErrorMessage('Enroll active students in this batch before loading a sample BTEB notice.');
      return;
    }

    const r1 = activeBatch[0]?.rollNumber || '862564';
    const r2 = activeBatch[1]?.rollNumber || '666843';
    const r3 = activeBatch[2]?.rollNumber || '766756';
    const semDigit = Number(selectedSemester[0]) || 5;

    const buildPassedChain = () => {
      const parts: string[] = [];
      for (let k = semDigit; k >= 1; k--) {
        parts.push(`gpa${k}: ${(3.5 + ((k * 7) % 4) * 0.11).toFixed(2)}`);
      }
      return parts.join(', ');
    };

    const buildAllRefChain = () => {
      const parts: string[] = [];
      for (let k = semDigit; k >= 1; k--) {
        parts.push(k >= Math.max(1, semDigit - 2) ? `gpa${k}: ref` : `gpa${k}: 3.02`);
      }
      return parts.join(', ');
    };

    const buildPartialBacklogChain = () => {
      const parts: string[] = [];
      for (let k = semDigit; k >= 1; k--) {
        if (k === semDigit) parts.push(`gpa${k}: 2.28`);
        else if (k === Math.max(1, semDigit - 1) || k === Math.max(1, semDigit - 2)) {
          parts.push(`gpa${k}: ref`);
        } else {
          parts.push(`gpa${k}: 2.85`);
        }
      }
      return parts.join(', ');
    };

    const lines = [
      `Bangladesh Technical Education Board`,
      `53033 - ${classGroup.name}`,
      `1 It is to be notified all concerned that roll numbers who have passed in all subjects in the ${selectedSemester} Semester (2022 Regulation) Examination of DIPLOMA IN ENGINEERING, 2025 held in August-September, 2026 are listed below.`,
      `${r1} (${buildPassedChain()})`,
    ];

    if (activeBatch.length >= 2) {
      lines.push(
        `2 It is to be notified all concerned that the following roll numbers of ${selectedSemester} Semester (2022 Regulation) Examination have been promoted to the next semester in accordance with the regulation of the board.`,
        `${r2} { ${buildAllRefChain()}, ref_sub: 25911(T), 26442(T), 26853(T) }`
      );
    }
    if (activeBatch.length >= 3 && semDigit >= 2) {
      lines.push(
        `${r3} { ${buildPartialBacklogChain()}, ref_sub: 26431(T), 26445(T) }`
      );
    }

    setNoticeText(lines.join('\n'));
    setExamSessionOverride('August-September, 2026');
    setErrorMessage(null);
  };

  const handleConfirmImport = async () => {
    if (!matchReport || matchReport.matched.length === 0) return;
    if (expandedDrafts.length === 0) {
      setErrorMessage(
        'Matched entries could not be expanded into valid semester results (missing GPA or ref_sub subject codes).'
      );
      return;
    }
    setIsSaving(true);
    setErrorMessage(null);

    try {
      await onImportAndSave(expandedDrafts);
      setNoticeText('');
      setExamSessionOverride('');
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to save imported BTEB board results.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetAndClose = () => {
    setErrorMessage(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-bteb-notice-title"
        className="bg-white rounded-xl max-w-5xl w-full p-4 sm:p-6 shadow-xl border border-slate-200 my-auto max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <ClipboardPaste className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="import-bteb-notice-title"
                className="text-lg font-bold text-slate-900 tracking-tight"
              >
                Import Official BTEB Result Publication Sheet
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Paste BTEB PDF notice text covering Section 1 Passed (<code className="font-mono">ROLL (gpa5: ...)</code>) &amp; Section 2 Promoted (<code className="font-mono">ROLL &#123; gpa5: ..., ref_sub: ... &#125;</code>).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            aria-label="Close BTEB notice import modal"
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Controls Bar */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
          <div>
            <label
              htmlFor="bteb-import-semester"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Published Target Semester
            </label>
            <select
              id="bteb-import-semester"
              value={selectedSemester}
              onChange={e => setSelectedSemester(clampSemesterToCompleted(e.target.value))}
              className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            >
              {BTEB_SEMESTERS.map(sem => {
                const rank = SEMESTER_ORDER_MAP[sem] ?? 99;
                const isUpcoming = rank > maxAllowedRank;
                const isLastCompleted = sem === maxAllowedSemester && batchSemRank > 1;
                const suffix = isLastCompleted
                  ? ' (Last Completed Exam)'
                  : sem === classGroup.semester && isUpcoming
                    ? ' (Current batch — no exam yet)'
                    : isUpcoming
                      ? ' (Upcoming)'
                      : '';
                return (
                  <option key={sem} value={sem} disabled={isUpcoming}>
                    {sem} Semester{suffix}
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label
              htmlFor="bteb-import-session"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Exam Session (Auto-Detected / Optional)
            </label>
            <input
              id="bteb-import-session"
              type="text"
              maxLength={64}
              placeholder="e.g. August-September, 2026"
              value={examSessionOverride}
              onChange={e => setExamSessionOverride(e.target.value)}
              className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            />
          </div>

          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.text,text/plain"
              onChange={handleUploadTextFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 h-9 px-3 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-slate-500" />
              <span>Upload .txt</span>
            </button>
            <button
              type="button"
              onClick={handleLoadSampleNotice}
              className="flex-1 h-9 px-3 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg text-xs font-semibold text-emerald-700 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Load Sample</span>
            </button>
          </div>
          <p className="sm:col-span-3 text-[11px] text-slate-600 pt-1 border-t border-slate-200/80">
            Batch <strong className="text-slate-800">{classGroup.name}</strong>: results can be imported till{' '}
            <strong className="text-emerald-700">{maxAllowedSemester} Semester</strong>
            {batchSemRank > 1
              ? ` (last completed board exam before ${classGroup.semester} Semester).`
              : ' (current 1st semester batch).'}
          </p>
        </div>

        {/* Paste Textarea */}
        <div className="mt-3">
          <label
            htmlFor="bteb-notice-textarea"
            className="block text-xs font-semibold text-slate-700 mb-1.5"
          >
            Official BTEB Notice Text
          </label>
          <textarea
            id="bteb-notice-textarea"
            rows={6}
            value={noticeText}
            onChange={e => setNoticeText(e.target.value)}
            placeholder={`Paste copied text from BTEB PDF here, e.g.:\n862564 (gpa5: 3.64, gpa4: 3.77, gpa3: 4.00, gpa2: 3.98, gpa1: 3.69)\n766756 { gpa5: 2.28, gpa4: ref, gpa3: ref, gpa2: 2.75, gpa1: 2.97, ref_sub: 26431(T), 26442(T), 26445(T) }\n666843 { gpa5: ref, gpa4: ref, gpa3: ref, gpa2: 2.25, gpa1: 3.02, ref_sub: 25841(T), 25931(T), 26731(T) }`}
            className="w-full p-3 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl font-mono text-[11px] text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
          />
        </div>

        {/* Live Match Preview */}
        {matchReport && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-700">Batch Match Preview:</span>
                <span className="px-2.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {matchReport.matched.length} Matched in {classGroup.name}
                </span>
                {expandedDrafts.length > 0 && (
                  <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-semibold">
                    Fills {expandedDrafts.length} Semester Record{expandedDrafts.length === 1 ? '' : 's'} ({filledSemestersSummary})
                  </span>
                )}
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                  {matchReport.parsedNotice.passedCount} Passed · {matchReport.parsedNotice.referredCount} Referred
                </span>
                {matchReport.parsedNotice.partialPassBacklogCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-medium">
                    {matchReport.parsedNotice.partialPassBacklogCount} Earned Sem GPA + Prior Ref
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                {matchReport.unmatchedBatchStudents.length > 0 && (
                  <span>{matchReport.unmatchedBatchStudents.length} batch student(s) absent from notice</span>
                )}
                {matchReport.unmatchedBatchStudents.length > 0 && matchReport.otherNoticeRollsCount > 0 && (
                  <span aria-hidden="true">·</span>
                )}
                {matchReport.otherNoticeRollsCount > 0 && (
                  <span>{matchReport.otherNoticeRollsCount} other roll(s) in notice ignored</span>
                )}
              </div>
            </div>

            {matchReport.parsedNotice.detectedInstitute && (
              <p className="text-[11px] text-slate-500">
                Detected Header: <span className="font-semibold text-slate-700">{matchReport.parsedNotice.detectedInstitute}</span>
                {matchReport.parsedNotice.detectedRegulation ? ` · ${matchReport.parsedNotice.detectedRegulation}` : ''}
              </p>
            )}

            {matchReport.parsedNotice.skippedFutureSemesters.length > 0 && (
              <div
                role="status"
                className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Skipped future semester data ({matchReport.parsedNotice.skippedFutureSemesters.join(', ')}) — for{' '}
                  <strong className="font-semibold">{classGroup.name}</strong>, results are imported till{' '}
                  <strong className="font-semibold">{selectedSemester} Semester</strong>.
                </span>
              </div>
            )}

            {matchReport.matched.length > 0 ? (
              <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="bg-slate-50 sticky top-0 text-[11px] uppercase font-semibold text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">Roll</th>
                      <th className="py-2 px-3">Student</th>
                      <th className="py-2 px-3">Outcome</th>
                      <th className="py-2 px-3">Board gpa1..gpaN Strip</th>
                      <th className="py-2 px-3">Referred Codes (ref_sub)</th>
                      <th className="py-2 px-2 text-center">Ref Sem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {matchReport.matched.map(({ student, entry }) => (
                      <tr key={student.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {student.rollNumber}
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-800 whitespace-nowrap">
                          {student.name}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {entry.status === 'passed' ? (
                            <span className="inline-flex items-center gap-1 font-mono font-bold text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              GPA {entry.gpa?.toFixed(2)}
                            </span>
                          ) : entry.hasCurrentSemesterGpaWithPriorRef && typeof entry.gpa === 'number' ? (
                            <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-800">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                              GPA {entry.gpa.toFixed(2)} + Ref
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Referred
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-600">
                          {formatSemesterGpaSummaryStrip(entry.semesterGpas) || '—'}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-700 max-w-[230px] break-words">
                          {entry.referredSubjectCodes.length > 0
                            ? entry.referredSubjectCodes.join(', ')
                            : '—'}
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-[11px]">
                          {entry.referredSemestersCount > 0 ? (
                            <span className="font-semibold text-amber-800">
                              {entry.referredSemestersCount} ({entry.referredSemesters.join(', ')})
                            </span>
                          ) : (
                            '0'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                No active roll numbers from <strong className="font-semibold">{classGroup.name}</strong> matched the pasted BTEB sheet ({matchReport.parsedNotice.entries.length} total roll entry/entries detected in pasted text). Check that you selected the right batch or roll numbers match.
              </div>
            )}
          </div>
        )}

        <div className="mt-6 pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Target batch: <strong className="text-slate-800">{classGroup.name}</strong> ·{' '}
            {expandedDrafts.length > (matchReport?.matched.length || 0)
              ? `Auto-fills ${filledSemestersSummary} available semesters`
              : `${selectedSemester} Semester Result`}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetAndClose}
              className="h-9 px-4 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!matchReport || matchReport.matched.length === 0 || expandedDrafts.length === 0 || isSaving}
              onClick={handleConfirmImport}
              className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Check className="w-4 h-4" />
              <span>
                {isSaving
                  ? 'Saving Matched Results...'
                  : expandedDrafts.length > (matchReport?.matched.length || 0)
                    ? `Save ${matchReport?.matched.length || 0} Students (${expandedDrafts.length} Semesters)`
                    : `Save ${matchReport?.matched.length || 0} Matched Results`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
