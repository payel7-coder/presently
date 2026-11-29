import React, { useMemo, useState } from 'react';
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
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  TrendingUp,
} from 'lucide-react';
import { AttendanceSession, Student, SubjectPart } from '../types/attendance';
import {
  buildSubjectEngagementSummary,
  SubjectEngagementPoint,
  SubjectEngagementSortMode,
  SubjectEngagementStatus,
  TeacherAssignedCourse,
} from '../utils/subjectEngagementLogic';

interface SubjectEngagementWidgetProps {
  assignments: TeacherAssignedCourse[];
  sessions: AttendanceSession[];
  students: Student[];
  onViewReports: (subjectId: string, part?: SubjectPart) => void;
  onStartAttendance: (subjectId: string, part?: SubjectPart, date?: string) => void;
}

const BAR_COLORS: Record<SubjectEngagementStatus, string> = {
  low: '#e11d48',
  moderate: '#d97706',
  strong: '#059669',
  no_data: '#cbd5e1',
};

const STATUS_LABELS: Record<SubjectEngagementStatus, string> = {
  low: 'Low Engagement (<75%)',
  moderate: 'Watch (75%–84.9%)',
  strong: 'Strong (>=85%)',
  no_data: 'No Sessions Recorded',
};

export const SubjectEngagementWidget: React.FC<SubjectEngagementWidgetProps> = ({
  assignments,
  sessions,
  students,
  onViewReports,
  onStartAttendance,
}) => {
  const [sortMode, setSortMode] = useState<SubjectEngagementSortMode>('lowest_first');

  const summary = useMemo(
    () =>
      buildSubjectEngagementSummary({
        assignments,
        sessions,
        students,
        sortMode,
      }),
    [assignments, sessions, students, sortMode]
  );

  const chartMinWidth =
    summary.points.length > 6
      ? `${Math.min(summary.points.length * 88, 1600)}px`
      : '100%';

  return (
    <section
      data-testid="subject-engagement-widget"
      aria-labelledby="subject-engagement-heading"
      className="bg-white rounded-xl p-4 sm:p-6 border border-slate-200 space-y-5"
    >
      {/* Widget Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Subject Engagement Analytics</span>
          </div>
          <h2
            id="subject-engagement-heading"
            className="text-base font-bold text-slate-900 tracking-tight mt-1"
          >
            Average Student Attendance by Subject
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Compare subject-level attendance rates against the 75% minimum threshold to spot low-engagement courses early.
          </p>
        </div>

        {/* Sort Toggle */}
        {summary.points.length > 1 && (
          <div
            role="group"
            aria-label="Sort subjects in engagement chart"
            className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200/80 self-start md:self-auto shrink-0"
          >
            <button
              type="button"
              onClick={() => setSortMode('lowest_first')}
              aria-pressed={sortMode === 'lowest_first'}
              className={`h-8 sm:h-7 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                sortMode === 'lowest_first'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Lowest First
            </button>
            <button
              type="button"
              onClick={() => setSortMode('subject_code')}
              aria-pressed={sortMode === 'subject_code'}
              className={`h-8 sm:h-7 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                sortMode === 'subject_code'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              By Subject Code
            </button>
          </div>
        )}
      </div>

      {/* Empty States */}
      {summary.points.length === 0 ? (
        <div className="py-10 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
          <BarChart3 className="w-7 h-7 text-slate-400 mx-auto mb-2" />
          <p className="text-xs font-semibold text-slate-700">
            No assigned subjects available for engagement tracking.
          </p>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            Once Theory or Practical courses are assigned to your account, average student attendance by subject will appear here.
          </p>
        </div>
      ) : summary.recordedCount === 0 ? (
        <div className="py-10 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
          <BarChart3 className="w-7 h-7 text-slate-400 mx-auto mb-2" />
          <p className="text-xs font-semibold text-slate-700">
            No roll calls recorded across your {summary.points.length} assigned subject{summary.points.length === 1 ? '' : 's'} yet.
          </p>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            Conduct your first attendance session to visualize subject-wise average attendance percentages and low-engagement alerts.
          </p>
        </div>
      ) : (
        <>
          {/* Summary Strip + Legend */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="grid grid-cols-3 divide-x divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/50 tabular-nums">
              <div className="px-3 py-2.5 sm:px-4">
                <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 block">
                  Low (&lt;75%)
                </span>
                <span
                  data-testid="low-engagement-count"
                  className={`text-sm sm:text-base font-bold mt-0.5 block ${
                    summary.lowEngagementCount > 0 ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {summary.lowEngagementCount}{' '}
                  <span className="text-xs font-medium text-slate-500">
                    subject{summary.lowEngagementCount === 1 ? '' : 's'}
                  </span>
                </span>
              </div>
              <div className="px-3 py-2.5 sm:px-4">
                <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 block">
                  Evaluated
                </span>
                <span className="text-sm sm:text-base font-bold text-slate-900 mt-0.5 block">
                  {summary.recordedCount} / {summary.points.length}
                </span>
              </div>
              <div className="px-3 py-2.5 sm:px-4">
                <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 block">
                  Overall Avg
                </span>
                <span className="text-sm sm:text-base font-bold text-slate-900 mt-0.5 block">
                  {summary.overallAverageRate}%
                </span>
              </div>
            </div>

            {/* Color Legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-medium text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-600 shrink-0" />
                &lt; 75% Low Engagement
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 shrink-0" />
                75%–84% Watch
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 shrink-0" />
                &ge; 85% Strong
              </span>
              {summary.pendingCount > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 shrink-0" />
                  No Sessions
                </span>
              )}
            </div>
          </div>

          {/* Recharts Bar Visualization */}
          <div
            className="w-full overflow-x-auto no-scrollbar"
            data-testid="subject-engagement-chart"
          >
            <div
              className="h-64 sm:h-72 min-w-0"
              style={{ minWidth: chartMinWidth }}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={summary.points}
                  margin={{ top: 24, right: 56, left: 0, bottom: 12 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis
                    dataKey="chartLabel"
                    tick={{ fontSize: 11, fill: '#334155', fontWeight: 500 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                    interval={0}
                    height={36}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tickFormatter={val => `${val}%`}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    width={44}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const point = payload[0].payload as SubjectEngagementPoint;
                      return (
                        <div className="bg-slate-900 text-white rounded-lg px-3.5 py-2.5 text-xs shadow-lg border border-slate-800 space-y-1.5 max-w-xs">
                          <div>
                            <p className="font-semibold text-white leading-snug">
                              {point.subjectName}
                            </p>
                            <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                              {point.subjectCode} · {point.partLabel} · {point.className}
                            </p>
                          </div>
                          <div className="pt-1 border-t border-slate-800 flex items-center justify-between gap-4 tabular-nums">
                            <span
                              className={`font-bold ${
                                point.status === 'low'
                                  ? 'text-rose-400'
                                  : point.status === 'moderate'
                                  ? 'text-amber-400'
                                  : point.status === 'strong'
                                  ? 'text-emerald-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {point.sessionsCount > 0
                                ? `${point.averageAttendanceRate}% Avg`
                                : 'No sessions yet'}
                            </span>
                            <span className="text-[11px] text-slate-300">
                              {STATUS_LABELS[point.status]}
                            </span>
                          </div>
                          {point.sessionsCount > 0 && (
                            <p className="text-[11px] text-slate-300 tabular-nums">
                              {point.sessionsCount} session{point.sessionsCount === 1 ? '' : 's'} ·{' '}
                              {point.enrolledCount} enrolled ·{' '}
                              {point.totalPresent}P / {point.totalAbsent}A / {point.totalLate}L / {point.totalExcused}E
                            </p>
                          )}
                        </div>
                      );
                    }}
                  />
                  <ReferenceLine
                    y={summary.threshold}
                    stroke="#e11d48"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    label={{
                      value: `${summary.threshold}% Min`,
                      position: 'right',
                      fill: '#be123c',
                      fontSize: 10,
                      fontWeight: 600,
                    }}
                  />
                  <Bar
                    dataKey="averageAttendanceRate"
                    name="Average Attendance %"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={56}
                    onClick={barData => {
                      const point = barData?.payload as SubjectEngagementPoint | undefined;
                      if (point) {
                        onViewReports(point.subjectId, point.part);
                      }
                    }}
                    className="cursor-pointer"
                  >
                    <LabelList
                      dataKey="barValueLabel"
                      content={props => {
                        const { x, y, width, height, value, index } = props as {
                          x?: number | string;
                          y?: number | string;
                          width?: number | string;
                          height?: number | string;
                          value?: string | number;
                          index?: number;
                        };
                        const nx = Number(x ?? 0);
                        const ny = Number(y ?? 0);
                        const nw = Number(width ?? 0);
                        const nh = Number(height ?? 0);
                        const point =
                          typeof index === 'number' ? summary.points[index] : undefined;
                        if (!point || nw <= 0) return null;

                        const insideBar = point.sessionsCount > 0 && nh >= 28;
                        const labelY = insideBar ? ny + 17 : Math.max(12, ny - 6);
                        const fill = insideBar ? '#ffffff' : '#475569';

                        return (
                          <text
                            x={nx + nw / 2}
                            y={labelY}
                            textAnchor="middle"
                            fill={fill}
                            fontSize={11}
                            fontWeight={700}
                            style={{ pointerEvents: 'none', fontVariantNumeric: 'tabular-nums' }}
                          >
                            {value}
                          </text>
                        );
                      }}
                    />
                    {summary.points.map(entry => (
                      <Cell key={entry.key} fill={BAR_COLORS[entry.status]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Low Engagement Attention Strip */}
          {summary.lowEngagementPoints.length > 0 ? (
            <div
              data-testid="low-engagement-watchlist"
              className="rounded-lg border border-rose-200 bg-rose-50/50 p-3.5 sm:p-4 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-xs font-bold text-rose-950">
                    Low Engagement Alert ({summary.lowEngagementPoints.length} subject{summary.lowEngagementPoints.length === 1 ? '' : 's'} below {summary.threshold}%)
                  </h3>
                  <p className="text-xs text-rose-800 mt-0.5">
                    Review absent logs or follow up with students in these courses before exam form fill-up.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {summary.lowEngagementPoints.map(item => (
                  <div
                    key={item.key}
                    className="bg-white rounded-lg border border-rose-200/80 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
                        <span className="font-mono font-bold text-slate-900">
                          {item.subjectCode}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-semibold text-slate-900 truncate">
                          {item.subjectName}
                        </span>
                        <span className="text-[11px] font-semibold text-rose-700">
                          ({item.partLabel})
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {item.className} · {item.sessionsCount} session{item.sessionsCount === 1 ? '' : 's'} ·{' '}
                        <span className="font-bold text-rose-600">
                          {item.averageAttendanceRate}% average
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onStartAttendance(item.subjectId, item.part)}
                        className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Roll Call</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onViewReports(item.subjectId, item.part)}
                        className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <TrendingUp className="w-3.5 h-3.5" />
                        <span>View Report</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-3.5 py-2.5 flex items-center gap-2 text-xs font-medium text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                All evaluated subjects meet or exceed the {summary.threshold}% attendance engagement threshold.
              </span>
            </div>
          )}
        </>
      )}
    </section>
  );
};
