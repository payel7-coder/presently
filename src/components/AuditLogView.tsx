import React, { useMemo, useState } from 'react';
import { useAttendance } from '../context/AttendanceContext';
import {
  AUDIT_CATEGORY_META,
  exportAuditLogsToCSV,
  filterAuditLogsForUser,
  getAvailableCategoriesForRole,
  summarizeAuditLogs,
} from '../utils/auditLogLogic';
import {
  AuditLogCategory,
  AuditLogEntry,
  AuditLogSeverity,
  UserRole,
} from '../types/attendance';
import {
  Download,
  Eye,
  RotateCcw,
  ScrollText,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';

function formatAuditTimestamp(iso: string): { dateLabel: string; timeLabel: string } {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return { dateLabel: iso.slice(0, 10), timeLabel: iso.slice(11, 19) || '' };
  }
  const dateLabel = parsed.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeLabel = parsed.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  return { dateLabel, timeLabel };
}

function getSeverityDotClass(severity: AuditLogSeverity): string {
  switch (severity) {
    case 'critical':
      return 'bg-rose-600';
    case 'warning':
      return 'bg-amber-500';
    default:
      return 'bg-emerald-600';
  }
}

function getSeverityTextClass(severity: AuditLogSeverity): string {
  switch (severity) {
    case 'critical':
      return 'text-rose-700';
    case 'warning':
      return 'text-amber-700';
    default:
      return 'text-slate-700';
  }
}

function getSeverityLabel(severity: AuditLogSeverity): string {
  switch (severity) {
    case 'critical':
      return 'Critical';
    case 'warning':
      return 'Warning';
    default:
      return 'Info';
  }
}

function formatScopeText(log: AuditLogEntry): string {
  const parts: string[] = [];
  if (log.semester) parts.push(`${log.semester} Sem`);
  if (log.subjectCode) {
    parts.push(log.part ? `${log.subjectCode} (${log.part === 'practical' ? 'P' : 'T'})` : log.subjectCode);
  } else if (log.part) {
    parts.push(log.part === 'practical' ? 'Practical' : 'Theory');
  }
  if (parts.length === 0) {
    return log.targetType === 'user' ? 'Account / User' : 'Institutional';
  }
  return parts.join(' · ');
}

export const AuditLogView: React.FC = () => {
  const {
    auditLogs,
    currentUser,
    isAdmin,
    assignments,
    formFillupResponsibilities,
  } = useAttendance();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | AuditLogCategory>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | AuditLogSeverity>('all');
  const [actorRoleFilter, setActorRoleFilter] = useState<'all' | UserRole>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);

  const availableCategories = useMemo(
    () => getAvailableCategoriesForRole(currentUser?.role || 'teacher'),
    [currentUser?.role]
  );

  const roleScopedAllLogs = useMemo(
    () =>
      filterAuditLogsForUser({
        logs: auditLogs,
        currentUser,
        assignments,
        formFillupResponsibilities,
      }),
    [auditLogs, currentUser, assignments, formFillupResponsibilities]
  );

  const filteredLogs = useMemo(
    () =>
      filterAuditLogsForUser({
        logs: auditLogs,
        currentUser,
        assignments,
        formFillupResponsibilities,
        filters: {
          actorRole: isAdmin ? actorRoleFilter : 'all',
          category: categoryFilter,
          severity: severityFilter,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          search,
        },
      }),
    [
      auditLogs,
      currentUser,
      assignments,
      formFillupResponsibilities,
      isAdmin,
      actorRoleFilter,
      categoryFilter,
      severityFilter,
      dateFrom,
      dateTo,
      search,
    ]
  );

  const summary = useMemo(
    () => summarizeAuditLogs(filteredLogs, currentUser?.id),
    [filteredLogs, currentUser?.id]
  );

  const hasActiveFilters =
    search.trim().length > 0 ||
    categoryFilter !== 'all' ||
    severityFilter !== 'all' ||
    (isAdmin && actorRoleFilter !== 'all') ||
    dateFrom.length > 0 ||
    dateTo.length > 0;

  const handleResetFilters = () => {
    setSearch('');
    setCategoryFilter('all');
    setSeverityFilter('all');
    setActorRoleFilter('all');
    setDateFrom('');
    setDateTo('');
  };

  const handleExportCSV = () => {
    const csvContent = exportAuditLogsToCSV(filteredLogs);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const roleTag = isAdmin ? 'admin-full' : 'teacher-scoped';
    const todayStr = new Date().toISOString().split('T')[0];
    a.href = url;
    a.download = `presently-audit-log-${roleTag}-${todayStr}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!currentUser) return null;

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 pt-6 pb-10 space-y-5">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{isAdmin ? 'Administrator Full Trail' : 'Faculty Scoped Trail'}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-1">
            Audit Log
          </h1>
          <p className="text-sm text-slate-500 mt-0.5 max-w-2xl">
            {isAdmin
              ? 'Chronological institutional record of faculty roll calls, assessment marks, roster changes, and role governance actions.'
              : 'Role-scoped activity log of your recorded sessions, coursework, class tests, mid exams, and assigned course updates.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
              <span>Reset</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCSV}
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-white transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">
            {hasActiveFilters ? 'Filtered Events' : 'Visible Events'}
          </p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {summary.total}
          </p>
          <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
            {roleScopedAllLogs.length} total in role scope
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Logged Today</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {summary.todayCount}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            UTC date {new Date().toISOString().split('T')[0]}
          </p>
        </div>

        {isAdmin ? (
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Role Breakdown</p>
            <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {summary.adminCount}
              <span className="text-sm font-semibold text-slate-400 mx-1">/</span>
              {summary.teacherCount}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Admin actions / Teacher actions
            </p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Your Actions</p>
            <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {summary.ownActionCount}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Actions recorded under your account
            </p>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Edits &amp; Warnings</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {summary.warningOrCriticalCount}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Modifications, deletions &amp; critical updates
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          {/* Search Input */}
          <div className={isAdmin ? 'lg:col-span-3' : 'lg:col-span-4'}>
            <label htmlFor="audit-search" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Search Activity
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="audit-search"
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Actor, subject code, summary, or action…"
                className="w-full h-9 pl-8 pr-3 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Actor Role Filter (Admin Only) */}
          {isAdmin && (
            <div className="lg:col-span-2">
              <label htmlFor="audit-role-filter" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Actor Role
              </label>
              <select
                id="audit-role-filter"
                value={actorRoleFilter}
                onChange={e => setActorRoleFilter(e.target.value as 'all' | UserRole)}
                className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              >
                <option value="all">All Roles</option>
                <option value="admin">Admin Only</option>
                <option value="teacher">Teacher Only</option>
              </select>
            </div>
          )}

          {/* Category Filter (Strictly role-partitioned options) */}
          <div className={isAdmin ? 'lg:col-span-2' : 'lg:col-span-3'}>
            <label htmlFor="audit-category-filter" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Category
            </label>
            <select
              id="audit-category-filter"
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value as 'all' | AuditLogCategory)}
              className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            >
              <option value="all">All Categories</option>
              {availableCategories.map(cat => (
                <option key={cat} value={cat}>
                  {AUDIT_CATEGORY_META[cat].label}
                </option>
              ))}
            </select>
          </div>

          {/* Severity Filter */}
          <div className="lg:col-span-2">
            <label htmlFor="audit-severity-filter" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Level
            </label>
            <select
              id="audit-severity-filter"
              value={severityFilter}
              onChange={e => setSeverityFilter(e.target.value as 'all' | AuditLogSeverity)}
              className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            >
              <option value="all">All Levels</option>
              <option value="info">Info</option>
              <option value="warning">Warning / Edit</option>
              <option value="critical">Critical</option>
            </select>
          </div>

          {/* Date Range */}
          <div className="lg:col-span-3 grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="audit-date-from" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                From
              </label>
              <input
                id="audit-date-from"
                type="date"
                value={dateFrom}
                onChange={e => setDateFrom(e.target.value)}
                className="w-full h-9 px-2 text-xs tabular-nums rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
            </div>
            <div>
              <label htmlFor="audit-date-to" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                To
              </label>
              <input
                id="audit-date-to"
                type="date"
                value={dateTo}
                onChange={e => setDateTo(e.target.value)}
                className="w-full h-9 px-2 text-xs tabular-nums rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Empty State vs Ledger */}
      {filteredLogs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl px-6 py-12 text-center">
          <div className="w-11 h-11 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
            <ScrollText className="w-5 h-5" />
          </div>
          <h2 className="text-sm font-bold text-slate-900">
            {hasActiveFilters ? 'No matching audit events' : 'No audit events recorded yet'}
          </h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 leading-relaxed">
            {hasActiveFilters
              ? 'Try widening your date range, clearing the search query, or switching filters.'
              : 'Actions performed in attendance roll call, coursework, class tests, mid exams, and system administration will appear here automatically.'}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-4 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear Filters</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Dense Ledger Table */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 pl-4 pr-3 whitespace-nowrap">Timestamp</th>
                    <th className="py-3 px-3 whitespace-nowrap">Actor</th>
                    <th className="py-3 px-3 whitespace-nowrap">Category</th>
                    <th className="py-3 px-3 whitespace-nowrap">Scope</th>
                    <th className="py-3 px-3">Event Summary</th>
                    <th className="py-3 px-3 whitespace-nowrap">Level</th>
                    <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredLogs.map(log => {
                    const { dateLabel, timeLabel } = formatAuditTimestamp(log.timestamp);
                    const categoryMeta = AUDIT_CATEGORY_META[log.category];
                    return (
                      <tr
                        key={log.id}
                        data-testid={`audit-row-${log.id}`}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-3 pl-4 pr-3 align-top whitespace-nowrap">
                          <div className="font-medium text-slate-900 tabular-nums">
                            {dateLabel}
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                            {timeLabel}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <div className="font-semibold text-slate-900">
                            {log.actorName}
                          </div>
                          <div className="text-[11px] text-slate-500 capitalize mt-0.5">
                            {log.actorRole}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <div className="font-semibold text-slate-800">
                            {categoryMeta?.label || log.category}
                          </div>
                          <div className="font-mono text-[10.5px] text-slate-400 mt-0.5">
                            {log.action}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap text-slate-600 tabular-nums">
                          {formatScopeText(log)}
                        </td>
                        <td className="py-3 px-3 align-top max-w-md">
                          <p className="text-slate-800 leading-snug">{log.summary}</p>
                          {log.targetLabel && (
                            <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                              Target: {log.targetLabel}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1.5 font-semibold ${getSeverityTextClass(log.severity)}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${getSeverityDotClass(log.severity)}`} />
                            <span>{getSeverityLabel(log.severity)}</span>
                          </span>
                        </td>
                        <td className="py-3 pl-3 pr-4 align-top text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedLog(log)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 transition-colors"
                          >
                            <Eye className="w-3 h-3 text-slate-500" />
                            <span>Inspect</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden space-y-2.5">
            {filteredLogs.map(log => {
              const { dateLabel, timeLabel } = formatAuditTimestamp(log.timestamp);
              const categoryMeta = AUDIT_CATEGORY_META[log.category];
              return (
                <div
                  key={log.id}
                  data-testid={`audit-card-${log.id}`}
                  className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {log.actorName}{' '}
                        <span className="font-medium text-slate-500 capitalize">
                          · {log.actorRole}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                        {dateLabel} · {timeLabel}
                      </p>
                    </div>
                    <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0 ${getSeverityTextClass(log.severity)}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${getSeverityDotClass(log.severity)}`} />
                      <span>{getSeverityLabel(log.severity)}</span>
                    </span>
                  </div>

                  <p className="text-xs text-slate-800 leading-relaxed">{log.summary}</p>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="text-[11px] text-slate-500 truncate">
                      <span className="font-semibold text-slate-700">
                        {categoryMeta?.label || log.category}
                      </span>
                      {' · '}
                      <span className="tabular-nums">{formatScopeText(log)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedLog(log)}
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5 text-slate-500" />
                      <span>Inspect</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Event Detail Modal */}
      {selectedLog && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedLog(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="audit-detail-title"
            onClick={e => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-lg w-full overflow-hidden"
          >
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {AUDIT_CATEGORY_META[selectedLog.category]?.label || selectedLog.category}
                </p>
                <h2
                  id="audit-detail-title"
                  className="text-sm font-bold text-slate-900 mt-0.5 truncate"
                >
                  {selectedLog.targetLabel || selectedLog.action}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                aria-label="Close audit inspection"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Event Summary
                </p>
                <p className="text-slate-900 font-medium mt-1 leading-relaxed">
                  {selectedLog.summary}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                <div>
                  <p className="text-[11px] font-semibold text-slate-400">Actor</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{selectedLog.actorName}</p>
                  {selectedLog.actorEmail && (
                    <p className="text-[11px] text-slate-500 truncate">{selectedLog.actorEmail}</p>
                  )}
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-slate-400">Role &amp; Level</p>
                  <p className="font-semibold text-slate-900 capitalize mt-0.5">
                    {selectedLog.actorRole} · {getSeverityLabel(selectedLog.severity)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-slate-400">Timestamp</p>
                  <p className="font-mono text-[11px] text-slate-700 tabular-nums mt-0.5">
                    {selectedLog.timestamp}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-slate-400">Action Key</p>
                  <p className="font-mono text-[11px] text-slate-700 mt-0.5">
                    {selectedLog.action}
                  </p>
                </div>
                {(selectedLog.semester || selectedLog.subjectCode || selectedLog.part) && (
                  <div className="col-span-2">
                    <p className="text-[11px] font-semibold text-slate-400">Academic Scope</p>
                    <p className="text-slate-800 font-medium mt-0.5 tabular-nums">
                      {formatScopeText(selectedLog)}
                    </p>
                  </div>
                )}
              </div>

              {selectedLog.metadata && Object.keys(selectedLog.metadata).length > 0 && (
                <div className="pt-3 border-t border-slate-100">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Recorded Details
                  </p>
                  <div className="bg-slate-50 border border-slate-200/80 rounded-lg divide-y divide-slate-200/60">
                    {Object.entries(selectedLog.metadata).map(([key, val]) => (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-3 px-3 py-2"
                      >
                        <span className="font-mono text-[11px] text-slate-500">{key}</span>
                        <span className="font-medium text-slate-900 tabular-nums text-right break-all">
                          {val === null ? '—' : String(val)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/60 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="h-8 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white transition-colors"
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
