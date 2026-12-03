import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileCheck2,
  RotateCcw,
  Search,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAttendance } from '../context/AttendanceContext';
import { AssessmentType, SubjectPart } from '../types/attendance';
import { Avatar } from './Avatar';
import {
  buildStudentPerformanceDashboard,
  exportStudentPerformanceToCSV,
  makeSubjectPartKey,
  PerformanceSegment,
  PerformanceSortKey,
  StudentPerformanceRow,
} from '../utils/studentPerformanceLogic';
import { GradeBucket } from '../utils/gradingUtils';

interface StudentPerformanceDashboardProps {
  initialSubjectId?: string;
  initialPart?: SubjectPart;
  onStartAttendance?: (subjectId: string, part?: SubjectPart) => void;
  onOpenClassTests?: (subjectId: string, part?: SubjectPart) => void;
  onOpenMidExam?: (subjectId: string, part?: SubjectPart) => void;
  onOpenContinuousAssessment?: (subjectId: string, assessmentType?: AssessmentType) => void;
  onViewStudentProfile?: (studentId: string) => void;
}

const GRADE_BAR_COLORS: Record<GradeBucket, string> = {
  'A+': '#059669',
  A: '#10b981',
  'A-': '#34d399',
  'B+': '#0284c7',
  B: '#0ea5e9',
  'B-': '#38bdf8',
  'C+': '#d97706',
  C: '#f59e0b',
  D: '#ea580c',
  F: '#e11d48',
};

function getGradeTextColor(grade: GradeBucket | null): string {
  if (!grade) return 'text-slate-400';
  if (grade === 'A+' || grade === 'A' || grade === 'A-') return 'text-emerald-700';
  if (grade === 'B+' || grade === 'B' || grade === 'B-') return 'text-sky-700';
  if (grade === 'C+' || grade === 'C' || grade === 'D') return 'text-amber-700';
  return 'text-rose-700';
}

function getStandingLabel(segment: StudentPerformanceRow['segment']): string {
  switch (segment) {
    case 'top_performers':
      return 'Top Performer';
    case 'on_track':
      return 'On Track';
    case 'at_risk':
      return 'Needs Attention';
    default:
      return 'Pending Data';
  }
}

function getStandingClass(segment: StudentPerformanceRow['segment']): string {
  switch (segment) {
    case 'top_performers':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'on_track':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'at_risk':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    default:
      return 'bg-slate-50 text-slate-600 border-slate-200';
  }
}

export const StudentPerformanceDashboard: React.FC<StudentPerformanceDashboardProps> = ({
  initialSubjectId,
  initialPart,
  onStartAttendance,
  onOpenClassTests,
  onOpenMidExam,
  onOpenContinuousAssessment,
  onViewStudentProfile,
}) => {
  const {
    currentUser,
    isAdmin,
    subjects,
    classes,
    assignments,
    students,
    sessions,
    records,
    courseworkAssignments,
    studentEvaluations,
    classTests,
    classTestMarks,
    midExamConfigs,
    midExamMarks,
    continuousAssessmentMarks,
  } = useAttendance();

  const initialKey =
    initialSubjectId && initialPart
      ? makeSubjectPartKey(initialSubjectId, initialPart)
      : 'all';

  const [selectedSubjectPartKey, setSelectedSubjectPartKey] = useState<string>(initialKey);
  const [selectedClassId, setSelectedClassId] = useState<string>('all');
  const [segment, setSegment] = useState<PerformanceSegment>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<PerformanceSortKey>('roll');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [detailStudentId, setDetailStudentId] = useState<string | null>(null);

  const dashboard = useMemo(
    () =>
      buildStudentPerformanceDashboard({
        currentUser,
        subjects,
        classes,
        assignments,
        students,
        sessions,
        records,
        courseworkAssignments,
        studentEvaluations,
        classTests,
        classTestMarks,
        midExamConfigs,
        midExamMarks,
        continuousAssessmentMarks,
        selectedSubjectPartKey,
        selectedClassId,
        segment,
        searchQuery,
        sortBy,
        sortDir,
      }),
    [
      currentUser,
      subjects,
      classes,
      assignments,
      students,
      sessions,
      records,
      courseworkAssignments,
      studentEvaluations,
      classTests,
      classTestMarks,
      midExamConfigs,
      midExamMarks,
      continuousAssessmentMarks,
      selectedSubjectPartKey,
      selectedClassId,
      segment,
      searchQuery,
      sortBy,
      sortDir,
    ]
  );

  // Sync if selectedSubjectPartKey is no longer in user's scoped list
  React.useEffect(() => {
    if (
      selectedSubjectPartKey !== 'all' &&
      !dashboard.scopedSubjectParts.some(sp => sp.key === selectedSubjectPartKey)
    ) {
      setSelectedSubjectPartKey('all');
    }
  }, [dashboard.scopedSubjectParts, selectedSubjectPartKey]);

  const activeSubjectOption = useMemo(
    () => dashboard.scopedSubjectParts.find(sp => sp.key === selectedSubjectPartKey) || null,
    [dashboard.scopedSubjectParts, selectedSubjectPartKey]
  );

  const detailRow = useMemo(
    () => dashboard.allStudentRows.find(r => r.student.id === detailStudentId) || null,
    [dashboard.allStudentRows, detailStudentId]
  );

  const handleSort = (nextKey: PerformanceSortKey) => {
    if (sortBy === nextKey) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(nextKey);
      setSortDir(nextKey === 'roll' ? 'asc' : 'desc');
    }
  };

  const handleResetFilters = () => {
    setSelectedSubjectPartKey('all');
    setSelectedClassId('all');
    setSegment('all');
    setSearchQuery('');
    setSortBy('roll');
    setSortDir('asc');
  };

  const handleExportCSV = () => {
    const scopeLabel = activeSubjectOption
      ? activeSubjectOption.label
      : isAdmin
        ? 'All Curriculum Subjects'
        : 'All Assigned Subjects';
    const csv = exportStudentPerformanceToCSV({
      rows: dashboard.filteredStudentRows,
      scopeLabel,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `student-performance-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const hasActiveFilters =
    selectedSubjectPartKey !== 'all' ||
    selectedClassId !== 'all' ||
    segment !== 'all' ||
    searchQuery.trim() !== '';

  if (!currentUser) return null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header Zone */}
      <div className="pb-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-emerald-700">
              {isAdmin ? 'Academic Overview' : 'Faculty Analytics'}
            </span>
            <span aria-hidden="true">·</span>
            <span>BTEB Probidhan 2022</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {dashboard.scopedSubjectParts.length} Subject Part{dashboard.scopedSubjectParts.length === 1 ? '' : 's'}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mt-1">
            Student Performance Dashboard
          </h1>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl">
            Unified view of student attendance, coursework assignments, cumulative class test marks, midterm exams, and T.C/P.C continuous assessments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
              <span>Reset Filters</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCSV}
            disabled={dashboard.filteredStudentRows.length === 0}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Export Performance CSV</span>
          </button>
        </div>
      </div>

      {/* Empty Assignment Guard */}
      {dashboard.scopedSubjectParts.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h2 className="text-sm font-bold text-slate-900">No Assigned Subjects Found</h2>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto leading-relaxed">
            Student performance analytics populate automatically once Theory or Practical subjects are allocated to your account.
          </p>
        </div>
      ) : (
        <>
          {/* Filter Toolbar */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              {/* Subject & Part Filter */}
              <div className="lg:col-span-5">
                <label
                  htmlFor="perf-subject-select"
                  className="block text-[11px] font-semibold text-slate-600 mb-1"
                >
                  Subject &amp; Part Scope
                </label>
                <select
                  id="perf-subject-select"
                  value={selectedSubjectPartKey}
                  onChange={e => setSelectedSubjectPartKey(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                >
                  <option value="all">
                    All {isAdmin ? 'Curriculum' : 'Assigned'} Subjects ({dashboard.scopedSubjectParts.length})
                  </option>
                  {dashboard.scopedSubjectParts.map(sp => (
                    <option key={sp.key} value={sp.key}>
                      {sp.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Batch / Class Filter */}
              <div className="lg:col-span-3">
                <label
                  htmlFor="perf-class-select"
                  className="block text-[11px] font-semibold text-slate-600 mb-1"
                >
                  Batch / Semester
                </label>
                <select
                  id="perf-class-select"
                  value={selectedClassId}
                  onChange={e => setSelectedClassId(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                >
                  <option value="all">
                    All Batches ({dashboard.scopedClasses.length})
                  </option>
                  {dashboard.scopedClasses.map(cls => (
                    <option key={cls.id} value={cls.id}>
                      {cls.semester} Sem · {cls.name} ({cls.section})
                    </option>
                  ))}
                </select>
              </div>

              {/* Search Student */}
              <div className="sm:col-span-2 lg:col-span-4">
                <label
                  htmlFor="perf-search-input"
                  className="block text-[11px] font-semibold text-slate-600 mb-1"
                >
                  Search Student
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="perf-search-input"
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Search by name, board roll, or reg no..."
                    className="w-full h-9 pl-8 pr-8 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear student search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Segment Control Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div
                role="group"
                aria-label="Filter students by performance segment"
                className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/80"
              >
                {(
                  [
                    {
                      id: 'all',
                      label: 'All Students',
                      count: dashboard.kpis.totalStudents,
                    },
                    {
                      id: 'top_performers',
                      label: 'Top Performers',
                      count: dashboard.kpis.topPerformersCount,
                    },
                    {
                      id: 'on_track',
                      label: 'On Track',
                      count: dashboard.kpis.onTrackCount,
                    },
                    {
                      id: 'at_risk',
                      label: 'Needs Attention',
                      count: dashboard.kpis.atRiskCount,
                    },
                  ] as const
                ).map(item => {
                  const isActive = segment === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSegment(item.id)}
                      aria-pressed={isActive}
                      className={`h-8 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 tabular-nums ${
                        isActive
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>{item.label}</span>
                      <span
                        className={`text-[11px] font-mono ${
                          item.id === 'at_risk' && item.count > 0
                            ? 'text-rose-600 font-bold'
                            : isActive
                              ? 'text-emerald-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-slate-500 tabular-nums">
                Showing{' '}
                <span className="font-semibold text-slate-900">
                  {dashboard.filteredStudentRows.length}
                </span>{' '}
                of{' '}
                <span className="font-semibold text-slate-900">
                  {dashboard.allStudentRows.length}
                </span>{' '}
                student{dashboard.allStudentRows.length === 1 ? '' : 's'}
              </p>
            </div>
          </div>

          {/* 4-Column KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
            <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-500">
                  Class Composite Avg
                </span>
                <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
              </div>
              <div className="flex items-baseline gap-2 mt-2">
                <p
                  data-testid="perf-kpi-composite"
                  className="text-2xl font-bold text-slate-900 font-mono"
                >
                  {dashboard.kpis.classCompositeAvgPct !== null
                    ? `${dashboard.kpis.classCompositeAvgPct}%`
                    : '—'}
                </p>
                {dashboard.kpis.classCompositeGrade && (
                  <span
                    className={`text-sm font-bold font-mono ${getGradeTextColor(
                      dashboard.kpis.classCompositeGrade
                    )}`}
                  >
                    Grade {dashboard.kpis.classCompositeGrade}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {dashboard.kpis.evaluatedStudentsCount} / {dashboard.kpis.totalStudents} students evaluated
              </p>
            </div>

            <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-500">
                  Attendance (&ge;75%)
                </span>
                <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              </div>
              <p
                data-testid="perf-kpi-attendance"
                className="text-2xl font-bold text-slate-900 font-mono mt-2"
              >
                {dashboard.kpis.attendanceAvgPct !== null
                  ? `${dashboard.kpis.attendanceAvgPct}%`
                  : '—'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {dashboard.kpis.attendanceEvaluatedCount > 0
                  ? `${dashboard.kpis.attendanceCompliantCount} of ${dashboard.kpis.attendanceEvaluatedCount} meeting 75%`
                  : 'No sessions recorded in scope'}
              </p>
            </div>

            <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-500">
                  Tasks &amp; Class Tests Avg
                </span>
                <ClipboardCheck className="w-4 h-4 text-slate-500 shrink-0" />
              </div>
              <p
                data-testid="perf-kpi-cw-ct"
                className="text-2xl font-bold text-slate-900 font-mono mt-2"
              >
                {dashboard.kpis.courseworkAndCtAvgPct !== null
                  ? `${dashboard.kpis.courseworkAndCtAvgPct}%`
                  : '—'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Assignments + cumulative CTs
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                setSegment(prev => (prev === 'at_risk' ? 'all' : 'at_risk'))
              }
              className={`bg-white rounded-xl p-4 sm:p-5 border text-left flex flex-col justify-between transition-colors ${
                segment === 'at_risk'
                  ? 'border-rose-400 bg-rose-50/30'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-[11px] font-semibold text-slate-500">
                  Needs Attention
                </span>
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 ${
                    dashboard.kpis.atRiskCount > 0 ? 'text-rose-600' : 'text-emerald-600'
                  }`}
                />
              </div>
              <p
                data-testid="perf-kpi-at-risk"
                className={`text-2xl font-bold font-mono mt-2 ${
                  dashboard.kpis.atRiskCount > 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {dashboard.kpis.atRiskCount}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {dashboard.kpis.atRiskCount > 0
                  ? 'Click to filter flagged students'
                  : 'All evaluated students on track'}
              </p>
            </button>
          </div>

          {/* Charts Row: 10-Band BTEB Grade Distribution & 5-Pillar Component Averages */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Grade Distribution Chart */}
            <section
              aria-labelledby="perf-grade-chart-heading"
              className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h2
                    id="perf-grade-chart-heading"
                    className="text-sm font-bold text-slate-900"
                  >
                    BTEB Grade Distribution (A+ through F)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Student spread across the 10 BTEB grade bands based on composite academic score.
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500 tabular-nums shrink-0">
                  {dashboard.kpis.evaluatedStudentsCount} graded
                </span>
              </div>

              {dashboard.kpis.evaluatedStudentsCount === 0 ? (
                <div className="h-56 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50 p-4">
                  <BarChart3 className="w-6 h-6 text-slate-400 mb-2" />
                  <p className="text-xs font-semibold text-slate-700">
                    No evaluated scores available for this scope yet
                  </p>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm">
                    Record attendance, grade assignments, enter Class Test marks, or log Mid Exam marks to view the distribution.
                  </p>
                </div>
              ) : (
                <div className="h-60 w-full" data-testid="perf-grade-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={dashboard.gradeDistribution}
                      margin={{ top: 20, right: 12, left: -16, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis
                        dataKey="grade"
                        tick={{ fontSize: 11, fill: '#334155', fontWeight: 600 }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                        content={({ active, payload }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const item = payload[0].payload as {
                            grade: GradeBucket;
                            rangeLabel: string;
                            count: number;
                            percentage: number;
                          };
                          return (
                            <div className="bg-slate-900 text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-slate-800 tabular-nums">
                              <p className="font-bold">
                                Grade {item.grade} ({item.rangeLabel})
                              </p>
                              <p className="text-slate-300 mt-0.5">
                                {item.count} student{item.count === 1 ? '' : 's'} · {item.percentage}%
                              </p>
                            </div>
                          );
                        }}
                      />
                      <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={36}>
                        <LabelList
                          dataKey="count"
                          position="top"
                          formatter={(val: unknown) => (Number(val) > 0 ? String(val) : '')}
                          style={{
                            fill: '#334155',
                            fontSize: 11,
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        />
                        {dashboard.gradeDistribution.map(entry => (
                          <Cell
                            key={entry.grade}
                            fill={entry.count > 0 ? GRADE_BAR_COLORS[entry.grade] : '#e2e8f0'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            {/* 5-Pillar Component Averages */}
            <section
              aria-labelledby="perf-component-chart-heading"
              className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4"
            >
              <div className="pb-3 border-b border-slate-100">
                <h2
                  id="perf-component-chart-heading"
                  className="text-sm font-bold text-slate-900"
                >
                  Component Mastery Breakdown
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Class average percentage across Attendance, Tasks, Class Tests, Mid Exam, and T.C/P.C.
                </p>
              </div>

              <div className="h-60 w-full" data-testid="perf-component-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={dashboard.componentAverages.map(c => ({
                      ...c,
                      plotValue: c.averagePct ?? 0,
                    }))}
                    margin={{ top: 20, right: 12, left: -14, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis
                      dataKey="shortLabel"
                      tick={{ fontSize: 10, fill: '#334155', fontWeight: 600 }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                      interval={0}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tickFormatter={v => `${v}%`}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <ReferenceLine
                      y={75}
                      stroke="#059669"
                      strokeDasharray="4 4"
                      strokeWidth={1.2}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const item = payload[0].payload as {
                          label: string;
                          averagePct: number | null;
                          evaluatedCount: number;
                        };
                        return (
                          <div className="bg-slate-900 text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-slate-800 tabular-nums">
                            <p className="font-bold">{item.label}</p>
                            <p className="text-slate-300 mt-0.5">
                              {item.averagePct !== null
                                ? `${item.averagePct}% avg (${item.evaluatedCount} student${item.evaluatedCount === 1 ? '' : 's'})`
                                : 'No records entered yet'}
                            </p>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="plotValue" radius={[4, 4, 0, 0]} maxBarSize={40}>
                      <LabelList
                        dataKey="averagePct"
                        position="top"
                        formatter={(val: unknown) =>
                          typeof val === 'number' ? `${val}%` : '—'
                        }
                        style={{
                          fill: '#334155',
                          fontSize: 11,
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      />
                      {dashboard.componentAverages.map(entry => {
                        const pct = entry.averagePct;
                        const color =
                          pct === null
                            ? '#e2e8f0'
                            : pct >= 75
                              ? '#059669'
                              : pct >= 50
                                ? '#d97706'
                                : '#e11d48';
                        return <Cell key={entry.key} fill={color} />;
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Subject Comparison Strip (Shown when multiple subjects exist in scope) */}
          {dashboard.scopedSubjectParts.length > 1 && (
            <section
              aria-labelledby="perf-subjects-heading"
              className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 id="perf-subjects-heading" className="text-sm font-bold text-slate-900">
                    Subject Comparison Snapshot
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Click any subject card to isolate performance metrics for that course part.
                  </p>
                </div>
                {selectedSubjectPartKey !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedSubjectPartKey('all')}
                    className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
                  >
                    Show All Subjects
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
                {dashboard.subjectSummaries.map(sub => {
                  const isSelected = selectedSubjectPartKey === sub.key;
                  return (
                    <button
                      key={sub.key}
                      type="button"
                      onClick={() =>
                        setSelectedSubjectPartKey(prev => (prev === sub.key ? 'all' : sub.key))
                      }
                      aria-pressed={isSelected}
                      className={`text-left rounded-lg border p-3.5 transition-colors ${
                        isSelected
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-slate-50/40 hover:bg-slate-50 text-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span
                          className={`font-mono font-bold ${
                            isSelected ? 'text-emerald-400' : 'text-slate-700'
                          }`}
                        >
                          {sub.subjectCode} · {sub.part === 'practical' ? 'Practical' : 'Theory'}
                        </span>
                        {sub.atRiskCount > 0 && (
                          <span
                            className={`text-[11px] font-semibold ${
                              isSelected ? 'text-rose-300' : 'text-rose-600'
                            }`}
                          >
                            {sub.atRiskCount} at-risk
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-semibold truncate mt-1">
                        {sub.subjectName}
                      </p>
                      <div
                        className={`mt-2.5 pt-2 border-t flex items-center justify-between text-xs font-mono ${
                          isSelected ? 'border-slate-700 text-slate-200' : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        <span>
                          Avg: {sub.compositeAvgPct !== null ? `${sub.compositeAvgPct}%` : '—'}
                        </span>
                        <span>
                          Att: {sub.attendanceAvgPct !== null ? `${sub.attendanceAvgPct}%` : '—'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Top Performers & Needs Attention Split */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* At-Risk Watchlist */}
            <section
              aria-labelledby="perf-at-risk-heading"
              className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <h2 id="perf-at-risk-heading" className="text-sm font-bold text-slate-900">
                    Students Needing Attention
                  </h2>
                </div>
                <span className="text-xs font-mono font-semibold text-rose-700 tabular-nums">
                  {dashboard.atRiskStudents.length} flagged
                </span>
              </div>

              {dashboard.atRiskStudents.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 flex flex-col items-center gap-1.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  <span>No students flagged with attendance or assessment alerts in this scope.</span>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {dashboard.atRiskStudents.slice(0, 5).map(row => (
                    <div
                      key={row.student.id}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-slate-700">
                            {row.student.rollNumber}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-semibold text-slate-900 truncate">
                            {row.student.name}
                          </span>
                        </div>
                        <p className="text-[11px] text-rose-700 mt-0.5">
                          {row.riskReasons.join(' · ')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDetailStudentId(row.student.id)}
                        className="h-8 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
                      >
                        Inspect
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Top Performers */}
            <section
              aria-labelledby="perf-top-heading"
              className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Award className="w-4 h-4 text-emerald-600 shrink-0" />
                  <h2 id="perf-top-heading" className="text-sm font-bold text-slate-900">
                    Top Academic Performers
                  </h2>
                </div>
                <span className="text-xs font-mono font-semibold text-emerald-700 tabular-nums">
                  Top {dashboard.topPerformers.length}
                </span>
              </div>

              {dashboard.topPerformers.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 flex flex-col items-center gap-1.5">
                  <Users className="w-5 h-5 text-slate-400" />
                  <span>Evaluated scores will appear here once marks or sessions are saved.</span>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 tabular-nums">
                  {dashboard.topPerformers.map((row, idx) => (
                    <div
                      key={row.student.id}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 h-6 rounded-md bg-slate-100 text-slate-700 text-xs font-mono font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="font-mono font-semibold text-slate-600">
                              {row.student.rollNumber}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="font-semibold text-slate-900 truncate">
                              {row.student.name}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {row.evaluatedPillarsCount}/4 pillars ·{' '}
                            {row.attendancePct !== null ? `Att ${row.attendancePct}%` : 'No Att'}
                            {row.classTestsPct !== null ? ` · CTs ${row.classTestsPct}%` : ''}
                            {row.midExamPct !== null ? ` · Mid ${row.midExamPct}%` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-right font-mono">
                          <span className="text-xs font-bold text-slate-900 block">
                            {row.compositePct}%
                          </span>
                          <span className={`text-[11px] font-bold ${getGradeTextColor(row.grade)}`}>
                            {row.grade || '—'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDetailStudentId(row.student.id)}
                          className="h-8 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
                        >
                          Details
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Complete Student Performance Ledger */}
          <section
            aria-labelledby="perf-ledger-heading"
            className="bg-white rounded-xl border border-slate-200 overflow-hidden"
          >
            <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 id="perf-ledger-heading" className="text-sm font-bold text-slate-900">
                  Student Performance Matrix
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click any column header to sort or select &ldquo;Details&rdquo; to inspect subject-wise CT sums, mid exam, and coursework breakdown.
                </p>
              </div>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {activeSubjectOption ? activeSubjectOption.label : 'All Scoped Subjects'}
              </span>
            </div>

            {dashboard.filteredStudentRows.length === 0 ? (
              <div className="p-10 text-center">
                <Users className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />
                <h3 className="text-sm font-semibold text-slate-900">
                  No Students Match Current Filters
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                  Adjust the subject, batch, segment filter, or search query to view student records.
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="mt-4 h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
                  >
                    Reset All Filters
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Desktop High-Density Table */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-left border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                        <th className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => handleSort('roll')}
                            className="inline-flex items-center gap-1 hover:text-slate-900"
                          >
                            <span>Student</span>
                            <ArrowDownUp className="w-3 h-3 text-slate-400" />
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleSort('attendance')}
                            className="inline-flex items-center gap-1 hover:text-slate-900"
                          >
                            <span>Attendance</span>
                            <ArrowDownUp className="w-3 h-3 text-slate-400" />
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleSort('assignments')}
                            className="inline-flex items-center gap-1 hover:text-slate-900"
                          >
                            <span>Assignments</span>
                            <ArrowDownUp className="w-3 h-3 text-slate-400" />
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleSort('classTest')}
                            className="inline-flex items-center gap-1 hover:text-slate-900"
                          >
                            <span>Class Tests</span>
                            <ArrowDownUp className="w-3 h-3 text-slate-400" />
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleSort('midExam')}
                            className="inline-flex items-center gap-1 hover:text-slate-900"
                          >
                            <span>Mid Exam</span>
                            <ArrowDownUp className="w-3 h-3 text-slate-400" />
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleSort('continuous')}
                            className="inline-flex items-center gap-1 hover:text-slate-900"
                          >
                            <span>T.C / P.C</span>
                            <ArrowDownUp className="w-3 h-3 text-slate-400" />
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleSort('composite')}
                            className="inline-flex items-center gap-1 hover:text-slate-900"
                          >
                            <span>Composite</span>
                            <ArrowDownUp className="w-3 h-3 text-slate-400" />
                          </button>
                        </th>
                        <th className="py-2.5 px-3">Standing</th>
                        <th className="py-2.5 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {dashboard.filteredStudentRows.map(row => (
                        <tr
                          key={row.student.id}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar
                                src={row.student.avatar}
                                name={row.student.name}
                                size="xs"
                              />
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 truncate">
                                  {row.student.name}
                                </p>
                                <p className="text-[11px] font-mono text-slate-500">
                                  {row.student.rollNumber}
                                  {row.classGroup ? ` · ${row.classGroup.semester} Sem` : ''}
                                </p>
                              </div>
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono">
                            {row.attendancePct !== null ? (
                              <div>
                                <span
                                  className={`font-semibold ${
                                    row.attendancePct < 75 ? 'text-rose-700' : 'text-slate-900'
                                  }`}
                                >
                                  {row.attendancePct}%
                                </span>
                                <span className="block text-[10px] text-slate-400">
                                  {row.attendedEffective}/{row.totalSessions}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono">
                            {row.assignmentsMax > 0 && row.assignmentsPct !== null ? (
                              <div>
                                <span className="font-semibold text-slate-900">
                                  {row.assignmentsPct}%
                                </span>
                                <span className="block text-[10px] text-slate-400">
                                  {row.assignmentsObtained}/{row.assignmentsMax}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono">
                            {row.classTestsObtained !== null && row.classTestsMax > 0 ? (
                              <div>
                                <span
                                  className={`font-semibold ${
                                    (row.classTestsPct ?? 0) < 40
                                      ? 'text-rose-700'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  {row.classTestsObtained}/{row.classTestsMax}
                                </span>
                                <span className="block text-[10px] text-slate-400">
                                  {row.classTestsPct}%
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono">
                            {row.midExamObtained !== null && row.midExamMax > 0 ? (
                              <div>
                                <span
                                  className={`font-semibold ${
                                    row.midExamFailedCount > 0
                                      ? 'text-rose-700'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  {row.midExamObtained}/{row.midExamMax}
                                </span>
                                <span className="block text-[10px] text-slate-400">
                                  {row.midExamPct}%
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono">
                            {row.continuousObtained !== null && row.continuousMax > 0 ? (
                              <div>
                                <span className="font-semibold text-slate-900">
                                  {row.continuousObtained}/{row.continuousMax}
                                </span>
                                <span className="block text-[10px] text-slate-400">
                                  {row.continuousTypeLabel} · {row.continuousPct}%
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono">
                            {row.compositePct !== null ? (
                              <div>
                                <span className="font-bold text-slate-900">
                                  {row.compositePct}%
                                </span>
                                <span
                                  className={`block text-[11px] font-bold ${getGradeTextColor(
                                    row.grade
                                  )}`}
                                >
                                  {row.grade}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${getStandingClass(
                                row.segment
                              )}`}
                            >
                              {getStandingLabel(row.segment)}
                            </span>
                          </td>

                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setDetailStudentId(row.student.id)}
                              aria-label={`View performance details for ${row.student.name}`}
                              className="h-8 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
                            >
                              Details
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile & Tablet Cards */}
                <div className="lg:hidden divide-y divide-slate-200">
                  {dashboard.filteredStudentRows.map(row => (
                    <div key={row.student.id} className="p-4 space-y-3 tabular-nums">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar src={row.student.avatar} name={row.student.name} size="sm" />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 truncate">
                              {row.student.name}
                            </p>
                            <p className="text-xs font-mono text-slate-500">
                              Roll {row.student.rollNumber}
                              {row.classGroup ? ` · ${row.classGroup.semester} Sem` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0 font-mono">
                          <span className="text-sm font-bold text-slate-900 block">
                            {row.compositePct !== null ? `${row.compositePct}%` : '—'}
                          </span>
                          <span className={`text-xs font-bold ${getGradeTextColor(row.grade)}`}>
                            {row.grade || 'Pending'}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-slate-50 rounded-lg p-2.5 border border-slate-200/80 font-mono">
                        <div>
                          <span className="text-[10px] font-sans text-slate-500 block">
                            Attendance
                          </span>
                          <span className="font-semibold text-slate-900">
                            {row.attendancePct !== null ? `${row.attendancePct}%` : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-sans text-slate-500 block">
                            Class Tests
                          </span>
                          <span className="font-semibold text-slate-900">
                            {row.classTestsObtained !== null
                              ? `${row.classTestsObtained}/${row.classTestsMax}`
                              : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-sans text-slate-500 block">
                            Mid Exam
                          </span>
                          <span className="font-semibold text-slate-900">
                            {row.midExamObtained !== null
                              ? `${row.midExamObtained}/${row.midExamMax}`
                              : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-sans text-slate-500 block">
                            T.C / P.C
                          </span>
                          <span className="font-semibold text-slate-900">
                            {row.continuousObtained !== null
                              ? `${row.continuousObtained}/${row.continuousMax}`
                              : '—'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getStandingClass(
                            row.segment
                          )}`}
                        >
                          {getStandingLabel(row.segment)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setDetailStudentId(row.student.id)}
                          className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5"
                        >
                          <span>Inspect Breakdown</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </>
      )}

      {/* Student Subject-Wise Breakdown Modal */}
      {detailRow && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={() => setDetailStudentId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="perf-detail-modal-title"
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-xl border border-slate-200 shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar src={detailRow.student.avatar} name={detailRow.student.name} size="md" />
                <div className="min-w-0">
                  <h2
                    id="perf-detail-modal-title"
                    className="text-base font-bold text-slate-900 truncate"
                  >
                    {detailRow.student.name}
                  </h2>
                  <p className="text-xs font-mono text-slate-500 mt-0.5">
                    Roll {detailRow.student.rollNumber}
                    {detailRow.student.registrationNumber
                      ? ` · Reg ${detailRow.student.registrationNumber}`
                      : ''}
                    {detailRow.classGroup ? ` · ${detailRow.classGroup.name}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onViewStudentProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = detailRow.student.id;
                      setDetailStudentId(null);
                      onViewStudentProfile(id);
                    }}
                    className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <span>Full Profile</span>
                    <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailStudentId(null)}
                  aria-label="Close student performance details"
                  className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-500 hover:text-slate-900"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-5 tabular-nums">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/50 font-mono">
                <div className="p-3">
                  <span className="text-[11px] font-sans text-slate-500 block">Composite</span>
                  <span className="text-base font-bold text-slate-900 mt-0.5 block">
                    {detailRow.compositePct !== null ? `${detailRow.compositePct}%` : '—'}
                    {detailRow.grade ? ` (${detailRow.grade})` : ''}
                  </span>
                </div>
                <div className="p-3">
                  <span className="text-[11px] font-sans text-slate-500 block">Attendance</span>
                  <span className="text-base font-bold text-slate-900 mt-0.5 block">
                    {detailRow.attendancePct !== null ? `${detailRow.attendancePct}%` : '—'}
                  </span>
                </div>
                <div className="p-3">
                  <span className="text-[11px] font-sans text-slate-500 block">Assignments</span>
                  <span className="text-base font-bold text-slate-900 mt-0.5 block">
                    {detailRow.assignmentsMax > 0
                      ? `${detailRow.assignmentsObtained}/${detailRow.assignmentsMax}`
                      : '—'}
                  </span>
                </div>
                <div className="p-3">
                  <span className="text-[11px] font-sans text-slate-500 block">Class Tests Sum</span>
                  <span className="text-base font-bold text-slate-900 mt-0.5 block">
                    {detailRow.classTestsObtained !== null
                      ? `${detailRow.classTestsObtained}/${detailRow.classTestsMax}`
                      : '—'}
                  </span>
                </div>
                <div className="p-3 col-span-2 sm:col-span-1">
                  <span className="text-[11px] font-sans text-slate-500 block">Mid Exam</span>
                  <span className="text-base font-bold text-slate-900 mt-0.5 block">
                    {detailRow.midExamObtained !== null
                      ? `${detailRow.midExamObtained}/${detailRow.midExamMax}`
                      : '—'}
                  </span>
                </div>
              </div>

              {detailRow.riskReasons.length > 0 && (
                <div className="rounded-lg border border-rose-200 bg-rose-50/60 px-3.5 py-2.5 flex items-start gap-2 text-xs text-rose-900">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Alerts: </span>
                    <span>{detailRow.riskReasons.join(' · ')}</span>
                  </div>
                </div>
              )}

              {/* Subject-by-Subject Breakdown */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Subject &amp; Part Breakdown ({detailRow.subjectBreakdowns.length})
                </h3>

                {detailRow.subjectBreakdowns.map(sub => (
                  <div
                    key={sub.key}
                    className="rounded-xl border border-slate-200 p-4 space-y-3 bg-white"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                      <div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-slate-800">
                            {sub.subjectCode}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-semibold text-emerald-700">
                            {sub.part === 'practical' ? 'Practical' : 'Theory'}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-slate-900 mt-0.5">
                          {sub.subjectName}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 font-mono text-xs shrink-0">
                        <span className="text-slate-500">
                          Composite:{' '}
                          <strong className="text-slate-900">
                            {sub.compositePct !== null ? `${sub.compositePct}%` : '—'}
                          </strong>
                        </span>
                        {sub.grade && (
                          <span className={`font-bold ${getGradeTextColor(sub.grade)}`}>
                            Grade {sub.grade}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono">
                      <div>
                        <span className="text-[11px] font-sans text-slate-500 block">
                          Attendance
                        </span>
                        <span className="font-semibold text-slate-900">
                          {sub.attendancePct !== null
                            ? `${sub.attendancePct}% (${sub.attendedEffective}/${sub.sessionsCount})`
                            : 'No sessions'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-sans text-slate-500 block">
                          Assignments
                        </span>
                        <span className="font-semibold text-slate-900">
                          {sub.assignmentsMax > 0
                            ? `${sub.assignmentsObtained}/${sub.assignmentsMax} (${sub.assignmentsPct}%)`
                            : 'Not graded'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-sans text-slate-500 block">
                          Class Tests Sum
                        </span>
                        <span className="font-semibold text-slate-900">
                          {sub.classTestsObtained !== null
                            ? `${sub.classTestsObtained}/${sub.classTestsMax} (${sub.classTestsPct}%)`
                            : 'Not entered'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-sans text-slate-500 block">
                          Mid Exam
                        </span>
                        <span
                          className={`font-semibold ${
                            sub.midExamPassed === false ? 'text-rose-700' : 'text-slate-900'
                          }`}
                        >
                          {sub.midExamObtained !== null
                            ? `${sub.midExamObtained}/${sub.midExamFullMarks} (${sub.midExamPassed ? 'Pass' : 'Fail'})`
                            : 'Not entered'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-sans text-slate-500 block">
                          Continuous ({sub.continuousType === 'PC' ? 'P.C' : 'T.C'})
                        </span>
                        <span className="font-semibold text-slate-900">
                          {sub.continuousFinalMarks !== null
                            ? `${sub.continuousFinalMarks}/${sub.continuousMaxMarks} (${sub.continuousPct}%)`
                            : 'Not saved'}
                        </span>
                      </div>
                    </div>

                    {sub.classTestsBreakdown.length > 0 && (
                      <div className="pt-2 border-t border-slate-100">
                        <span className="text-[11px] font-semibold text-slate-500 block mb-1.5">
                          Individual Class Tests
                        </span>
                        <div className="flex flex-wrap gap-3 text-xs font-mono text-slate-700">
                          {sub.classTestsBreakdown.map(ct => (
                            <span key={ct.classTestId}>
                              {ct.title}:{' '}
                              <strong className="text-slate-900">
                                {ct.obtained !== null ? `${ct.obtained}/${ct.fullMarks}` : 'Pending'}
                              </strong>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Quick Edit Links */}
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                      {onStartAttendance && (
                        <button
                          type="button"
                          onClick={() => {
                            setDetailStudentId(null);
                            onStartAttendance(sub.subjectId, sub.part);
                          }}
                          className="h-7 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1"
                        >
                          <UserCheck className="w-3 h-3 text-emerald-600" />
                          <span>Roll Call</span>
                        </button>
                      )}
                      {onOpenClassTests && (
                        <button
                          type="button"
                          onClick={() => {
                            setDetailStudentId(null);
                            onOpenClassTests(sub.subjectId, sub.part);
                          }}
                          className="h-7 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1"
                        >
                          <ClipboardCheck className="w-3 h-3 text-emerald-600" />
                          <span>Class Tests</span>
                        </button>
                      )}
                      {onOpenMidExam && (
                        <button
                          type="button"
                          onClick={() => {
                            setDetailStudentId(null);
                            onOpenMidExam(sub.subjectId, sub.part);
                          }}
                          className="h-7 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1"
                        >
                          <FileCheck2 className="w-3 h-3 text-emerald-600" />
                          <span>Mid Exam</span>
                        </button>
                      )}
                      {onOpenContinuousAssessment && (
                        <button
                          type="button"
                          onClick={() => {
                            setDetailStudentId(null);
                            onOpenContinuousAssessment(sub.subjectId, sub.continuousType);
                          }}
                          className="h-7 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1"
                        >
                          <Award className="w-3 h-3 text-emerald-600" />
                          <span>T.C / P.C Ledger</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
