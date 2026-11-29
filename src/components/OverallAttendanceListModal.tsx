import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Percent,
  Printer,
  X,
} from 'lucide-react';
import {
  AttendanceRecord,
  AttendanceSession,
  ClassGroup,
  Student,
  Subject,
  SubjectPart,
  User,
} from '../types/attendance';
import {
  buildOverallAttendanceList,
  exportOverallAttendanceListToCSV,
  OverallAttendanceSortMode,
  OverallAttendanceStandingFilter,
} from '../utils/overallAttendanceListLogic';
import {
  downloadOverallAttendanceListPDF,
  generateOverallAttendanceListPDF,
} from '../utils/pdfOverallAttendanceList';

interface OverallAttendanceListModalProps {
  isOpen: boolean;
  onClose: () => void;
  subjects: Subject[];
  classes: ClassGroup[];
  students: Student[];
  sessions: AttendanceSession[];
  records: AttendanceRecord[];
  requestedBy?: User | null;
  defaultClassId?: string;
  defaultSubjectId?: string;
  defaultPart?: 'all' | SubjectPart;
  isAdmin?: boolean;
}

export const OverallAttendanceListModal: React.FC<OverallAttendanceListModalProps> = ({
  isOpen,
  onClose,
  subjects,
  classes,
  students,
  sessions,
  records,
  requestedBy,
  defaultClassId = 'all',
  defaultSubjectId = 'all',
  defaultPart = 'all',
  isAdmin = false,
}) => {
  const today = useMemo(() => new Date().toISOString().split('T')[0], []);

  const [selectedClassId, setSelectedClassId] = useState<string>(defaultClassId || 'all');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(defaultSubjectId || 'all');
  const [selectedPart, setSelectedPart] = useState<'all' | SubjectPart>(defaultPart || 'all');
  const [standingFilter, setStandingFilter] = useState<OverallAttendanceStandingFilter>('all');
  const [sortBy, setSortBy] = useState<OverallAttendanceSortMode>('roll');
  const [dateMode, setDateMode] = useState<'all' | 'range'>('all');
  const [startDate, setStartDate] = useState<string>(today);
  const [endDate, setEndDate] = useState<string>(today);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewBlobUrl) {
        URL.revokeObjectURL(previewBlobUrl);
      }
    };
  }, [previewBlobUrl]);

  useEffect(() => {
    if (!isOpen) {
      setPreviewBlobUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }

    setSelectedClassId(defaultClassId || 'all');
    setSelectedSubjectId(defaultSubjectId || 'all');
    setSelectedPart(defaultPart || 'all');
    setStandingFilter('all');
    setSortBy('roll');
    setDateMode('all');

    const sortedDates = sessions.map(s => s.date).sort();
    setStartDate(sortedDates[0] || today);
    setEndDate(sortedDates[sortedDates.length - 1] || today);
    setFeedbackMessage(null);
    setPreviewBlobUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [isOpen, defaultClassId, defaultSubjectId, defaultPart, today, sessions]);

  const availableSubjects = useMemo(() => {
    if (selectedClassId === 'all') return subjects;
    return subjects.filter(s => s.classId === selectedClassId);
  }, [subjects, selectedClassId]);

  const handleClassChange = (nextClassId: string) => {
    setSelectedClassId(nextClassId);
    if (nextClassId !== 'all' && selectedSubjectId !== 'all') {
      const sub = subjects.find(s => s.id === selectedSubjectId);
      if (sub && sub.classId !== nextClassId) {
        setSelectedSubjectId('all');
      }
    }
  };

  const handleSubjectChange = (nextSubjectId: string) => {
    setSelectedSubjectId(nextSubjectId);
    if (nextSubjectId !== 'all' && selectedClassId !== 'all') {
      const sub = subjects.find(s => s.id === nextSubjectId);
      if (sub && sub.classId !== selectedClassId) {
        setSelectedClassId(sub.classId);
      }
    }
  };

  const activeFilters = useMemo(
    () => ({
      classId: selectedClassId,
      subjectId: selectedSubjectId,
      part: selectedPart,
      standing: standingFilter,
      sortBy,
      startDate: dateMode === 'range' ? startDate : undefined,
      endDate: dateMode === 'range' ? endDate : undefined,
    }),
    [selectedClassId, selectedSubjectId, selectedPart, standingFilter, sortBy, dateMode, startDate, endDate]
  );

  const listResult = useMemo(
    () =>
      buildOverallAttendanceList({
        subjects,
        classes,
        students,
        sessions,
        records,
        filters: activeFilters,
      }),
    [subjects, classes, students, sessions, records, activeFilters]
  );

  if (!isOpen) return null;

  const subjectLabel =
    selectedSubjectId === 'all'
      ? isAdmin
        ? `All Subjects (${subjects.length})`
        : `All Assigned Subjects (${subjects.length})`
      : (() => {
          const s = subjects.find(sub => sub.id === selectedSubjectId);
          return s ? `${s.code} — ${s.name}` : 'Subject';
        })();

  const classLabel =
    selectedClassId === 'all'
      ? `All Classes (${classes.length})`
      : classes.find(c => c.id === selectedClassId)?.name || 'Class';

  const partLabel =
    selectedPart === 'theory'
      ? 'Theory Only'
      : selectedPart === 'practical'
      ? 'Practical Only'
      : 'Theory & Practical';

  const handleDownloadPdf = () => {
    setIsGenerating(true);
    setTimeout(() => {
      try {
        downloadOverallAttendanceListPDF({
          subjects,
          classes,
          students,
          sessions,
          records,
          requestedBy,
          filters: activeFilters,
        });
        setFeedbackMessage('Overall attendance percentage PDF downloaded.');
        setTimeout(() => setFeedbackMessage(null), 3500);
      } catch (err) {
        console.error('Overall attendance PDF error:', err);
      } finally {
        setIsGenerating(false);
      }
    }, 100);
  };

  const handleExportCsv = () => {
    const csv = exportOverallAttendanceListToCSV(listResult, {
      subjectLabel,
      partLabel,
      classLabel,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Overall_Attendance_List_${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setFeedbackMessage('Overall attendance percentage CSV exported.');
    setTimeout(() => setFeedbackMessage(null), 3500);
  };

  const handleTogglePreview = () => {
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
      setPreviewBlobUrl(null);
      return;
    }
    try {
      const doc = generateOverallAttendanceListPDF({
        subjects,
        classes,
        students,
        sessions,
        records,
        requestedBy,
        filters: activeFilters,
      });
      const blob = doc.output('blob');
      const url = URL.createObjectURL(blob);
      setPreviewBlobUrl(url);
    } catch (err) {
      console.error('Overall attendance PDF preview error:', err);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="overall-attendance-modal-title"
    >
      <div
        data-testid="overall-attendance-modal"
        className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-3xl overflow-hidden flex flex-col my-auto max-h-[92vh]"
      >
        {/* Header */}
        <div className="bg-slate-900 text-white p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Percent className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-400">
                  <span className="font-semibold text-emerald-400 whitespace-nowrap">BTEB 2022</span>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap">B&amp;W PDF &amp; CSV</span>
                </div>
                <h2
                  id="overall-attendance-modal-title"
                  className="text-base sm:text-lg font-bold tracking-tight text-white mt-0.5"
                >
                  Generate Overall Student Attendance List
                </h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  Compile each student&apos;s overall attendance percentage across classes, subjects, or date ranges.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close overall attendance list modal"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
          {/* Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-lg overflow-hidden text-center tabular-nums">
            <div className="p-2.5 sm:p-3 bg-slate-50">
              <span className="text-[11px] font-medium text-slate-500 block">
                Students Listed
              </span>
              <span
                data-testid="overall-list-student-count"
                className="text-base font-bold text-slate-900"
              >
                {listResult.rows.length}
              </span>
            </div>
            <div className="p-2.5 sm:p-3 bg-slate-50">
              <span className="text-[11px] font-medium text-slate-500 block">
                Eligible (&ge;{listResult.threshold}%)
              </span>
              <span className="text-base font-bold text-emerald-700">
                {listResult.eligibleCount}
              </span>
            </div>
            <div className="p-2.5 sm:p-3 bg-slate-50">
              <span className="text-[11px] font-medium text-slate-500 block">
                Below {listResult.threshold}%
              </span>
              <span className="text-base font-bold text-rose-600">
                {listResult.belowThresholdCount}
              </span>
            </div>
            <div className="p-2.5 sm:p-3 bg-slate-50">
              <span className="text-[11px] font-medium text-slate-500 block">
                Class Avg %
              </span>
              <span className="text-base font-bold text-slate-900">
                {listResult.evaluatedStudentsCount > 0 ? `${listResult.averageOverallPercentage}%` : '—'}
              </span>
            </div>
          </div>

          {feedbackMessage && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg p-3 flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="text-xs font-semibold">{feedbackMessage}</span>
            </div>
          )}

          {previewBlobUrl ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  PDF Document Preview ({listResult.dateScopeLabel})
                </span>
                <button
                  type="button"
                  onClick={handleTogglePreview}
                  className="text-xs font-semibold text-emerald-700 hover:underline"
                >
                  Back to Filters &amp; List
                </button>
              </div>
              <iframe
                title="Overall Attendance List PDF Preview"
                src={previewBlobUrl}
                className="w-full h-96 rounded-lg border border-slate-200 bg-slate-100"
              />
            </div>
          ) : (
            <>
              {/* Filter Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="min-w-0">
                  <label
                    htmlFor="overall-class-select"
                    className="block text-xs font-semibold text-slate-800 mb-1"
                  >
                    1. Class / Semester
                  </label>
                  <select
                    id="overall-class-select"
                    value={selectedClassId}
                    onChange={e => handleClassChange(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 truncate"
                  >
                    <option value="all">
                      {isAdmin ? `All Classes (${classes.length})` : `All Assigned Classes (${classes.length})`}
                    </option>
                    {classes.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.section}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="overall-subject-select"
                    className="block text-xs font-semibold text-slate-800 mb-1"
                  >
                    2. Subject Scope
                  </label>
                  <select
                    id="overall-subject-select"
                    value={selectedSubjectId}
                    onChange={e => handleSubjectChange(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 truncate"
                  >
                    <option value="all">
                      {isAdmin
                        ? `All Subjects Combined (${availableSubjects.length})`
                        : `All Assigned Subjects (${availableSubjects.length})`}
                    </option>
                    {availableSubjects.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.code}: {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="overall-part-select"
                    className="block text-xs font-semibold text-slate-800 mb-1"
                  >
                    3. Course Part
                  </label>
                  <select
                    id="overall-part-select"
                    value={selectedPart}
                    onChange={e => setSelectedPart(e.target.value as 'all' | SubjectPart)}
                    className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  >
                    <option value="all">All Parts (Theory &amp; Practical)</option>
                    <option value="theory">Theory Part Only</option>
                    <option value="practical">Practical Part Only</option>
                  </select>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="overall-standing-select"
                    className="block text-xs font-semibold text-slate-800 mb-1"
                  >
                    4. Standing Filter
                  </label>
                  <select
                    id="overall-standing-select"
                    value={standingFilter}
                    onChange={e =>
                      setStandingFilter(e.target.value as OverallAttendanceStandingFilter)
                    }
                    className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  >
                    <option value="all">All Students ({listResult.totalStudents})</option>
                    <option value="below_threshold">
                      Below {listResult.threshold}% Only ({listResult.belowThresholdCount})
                    </option>
                    <option value="eligible">
                      Eligible (&ge;{listResult.threshold}%) ({listResult.eligibleCount})
                    </option>
                  </select>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="overall-sort-select"
                    className="block text-xs font-semibold text-slate-800 mb-1"
                  >
                    5. Sort Order
                  </label>
                  <select
                    id="overall-sort-select"
                    value={sortBy}
                    onChange={e => setSortBy(e.target.value as OverallAttendanceSortMode)}
                    className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  >
                    <option value="roll">Roll Number (Ascending)</option>
                    <option value="percentage_asc">Lowest % First (At-Risk)</option>
                    <option value="percentage_desc">Highest % First</option>
                    <option value="name">Student Name (A–Z)</option>
                  </select>
                </div>

                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    6. Date Scope
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDateMode('all')}
                      aria-pressed={dateMode === 'all'}
                      className={`h-9 px-2.5 rounded-lg text-xs font-semibold transition-colors ${
                        dateMode === 'all'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      All Dates
                    </button>
                    <button
                      type="button"
                      onClick={() => setDateMode('range')}
                      aria-pressed={dateMode === 'range'}
                      className={`h-9 px-2.5 rounded-lg text-xs font-semibold transition-colors ${
                        dateMode === 'range'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Date Range
                    </button>
                  </div>
                </div>
              </div>

              {dateMode === 'range' && (
                <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      From Date
                    </label>
                    <input
                      type="date"
                      aria-label="Overall list start date"
                      value={startDate}
                      onChange={e => setStartDate(e.target.value)}
                      className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      To Date
                    </label>
                    <input
                      type="date"
                      aria-label="Overall list end date"
                      value={endDate}
                      onChange={e => setEndDate(e.target.value)}
                      className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>
                </div>
              )}

              {/* Live Student Overall Percentage Preview Table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    Overall Attendance Percentage Preview ({listResult.rows.length})
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    {listResult.totalMatchingSessions} session{listResult.totalMatchingSessions === 1 ? '' : 's'} · {listResult.dateScopeLabel}
                  </span>
                </div>

                {listResult.rows.length === 0 ? (
                  <div className="p-6 rounded-lg border border-dashed border-slate-200 bg-slate-50/50 text-center">
                    <p className="text-xs font-semibold text-slate-700">
                      No students match the selected filters.
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Try switching Standing Filter to &quot;All Students&quot; or expanding the Date Scope.
                    </p>
                  </div>
                ) : (
                  <div
                    data-testid="overall-attendance-preview-table"
                    className="max-h-60 overflow-y-auto overflow-x-auto rounded-lg border border-slate-200 tabular-nums"
                  >
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] uppercase font-semibold text-slate-500 sticky top-0 border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3">#</th>
                          <th className="py-2 px-3">Roll</th>
                          <th className="py-2 px-3">Student Name</th>
                          <th className="py-2 px-3 hidden sm:table-cell">Held</th>
                          <th className="py-2 px-3 hidden sm:table-cell text-center">P / A / L / E</th>
                          <th className="py-2 px-3 text-right">Overall %</th>
                          <th className="py-2 px-3 text-right">Standing</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {listResult.rows.map((row, idx) => (
                          <tr key={row.studentId} className="hover:bg-slate-50">
                            <td className="py-2 px-3 text-slate-400 font-mono">
                              {idx + 1}
                            </td>
                            <td className="py-2 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                              {row.rollNumber}
                            </td>
                            <td className="py-2 px-3 min-w-0">
                              <div className="font-semibold text-slate-900 truncate max-w-[160px] sm:max-w-none">
                                {row.studentName}
                              </div>
                              <div className="text-[10px] text-slate-500 sm:hidden">
                                {row.totalSessions} sess · {row.present}P/{row.absent}A/{row.late}L/{row.excused}E
                              </div>
                            </td>
                            <td className="py-2 px-3 hidden sm:table-cell text-slate-600">
                              {row.totalSessions}
                            </td>
                            <td className="py-2 px-3 hidden sm:table-cell text-center text-slate-600 whitespace-nowrap">
                              <span className="text-emerald-700 font-semibold">{row.present}</span>/
                              <span className="text-rose-600 font-semibold">{row.absent}</span>/
                              <span className="text-amber-600 font-semibold">{row.late}</span>/
                              <span className="text-sky-700 font-semibold">{row.excused}</span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold whitespace-nowrap">
                              <span
                                className={
                                  row.standing === 'below_threshold'
                                    ? 'text-rose-600'
                                    : row.standing === 'eligible'
                                    ? 'text-emerald-700'
                                    : 'text-slate-400'
                                }
                              >
                                {row.attendancePercentage !== null
                                  ? `${row.attendancePercentage}%`
                                  : '—'}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right whitespace-nowrap">
                              {row.standing === 'eligible' ? (
                                <span className="text-[11px] font-semibold text-emerald-700">
                                  Eligible
                                </span>
                              ) : row.standing === 'below_threshold' ? (
                                <span className="text-[11px] font-semibold text-rose-600">
                                  Below {listResult.threshold}%
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-400">
                                  No Data
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            Format: <strong className="text-slate-800">Minimalist B&amp;W A4 PDF / CSV</strong>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleTogglePreview}
              className="h-9 px-3 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{previewBlobUrl ? 'Hide Preview' : 'Preview PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isGenerating}
              className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isGenerating ? 'Generating...' : 'Download PDF'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
