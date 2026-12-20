import React, { useMemo, useState } from 'react';
import { ProjectGroup, Student } from '../types/attendance';
import {
  MAX_GROUP_MEMBERS,
  MAX_GROUP_NAME_LENGTH,
  MAX_PROJECT_GROUPS,
  MAX_PROJECT_TITLE_LENGTH,
  autoAssignStudentsToGroups,
  findDuplicateGroupProjectTitles,
  getUnassignedGroupStudents,
} from '../utils/courseworkLogic';
import { Plus, Trash2, Users, X, Shuffle, AlertCircle } from 'lucide-react';

interface ProjectGroupEditorProps {
  students: Student[];
  groups: ProjectGroup[];
  onChange: (groups: ProjectGroup[]) => void;
}

export const ProjectGroupEditor: React.FC<ProjectGroupEditorProps> = ({
  students,
  groups,
  onChange,
}) => {
  const [groupSize, setGroupSize] = useState<number>(3);

  const activeStudents = useMemo(
    () =>
      [...students]
        .filter(s => s.status === 'active')
        .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true })),
    [students]
  );

  const studentMap = useMemo(() => {
    const map = new Map<string, Student>();
    activeStudents.forEach(s => map.set(s.id, s));
    return map;
  }, [activeStudents]);

  const unassignedStudents = useMemo(
    () => getUnassignedGroupStudents(activeStudents, groups),
    [activeStudents, groups]
  );

  const assignedCount = activeStudents.length - unassignedStudents.length;
  const duplicateProjectTitles = useMemo(
    () => findDuplicateGroupProjectTitles(groups),
    [groups]
  );

  const handleAutoSplit = () => {
    const next = autoAssignStudentsToGroups({
      students: activeStudents,
      groupSize,
      existingGroups: groups,
    });
    onChange(next);
  };

  const handleAddGroup = () => {
    if (groups.length >= MAX_PROJECT_GROUPS) return;
    const nextIdx = groups.length + 1;
    let candidateId = `grp-${nextIdx}`;
    const existingIds = new Set(groups.map(g => g.id));
    while (existingIds.has(candidateId)) {
      candidateId = `grp-${Date.now()}-${Math.floor(10 + Math.random() * 89)}`;
    }
    onChange([
      ...groups,
      {
        id: candidateId,
        name: `Group ${nextIdx}`,
        memberStudentIds: [],
      },
    ]);
  };

  const handleRenameGroup = (groupId: string, name: string) => {
    onChange(
      groups.map(g =>
        g.id === groupId ? { ...g, name: name.slice(0, MAX_GROUP_NAME_LENGTH) } : g
      )
    );
  };

  const handleChangeProjectTitle = (groupId: string, projectTitle: string) => {
    onChange(
      groups.map(g =>
        g.id === groupId
          ? { ...g, projectTitle: projectTitle.slice(0, MAX_PROJECT_TITLE_LENGTH) }
          : g
      )
    );
  };

  const handleDeleteGroup = (groupId: string) => {
    onChange(groups.filter(g => g.id !== groupId));
  };

  const handleAddMember = (groupId: string, studentId: string) => {
    if (!studentId) return;
    onChange(
      groups.map(g => {
        if (g.id === groupId) {
          if (g.memberStudentIds.includes(studentId) || g.memberStudentIds.length >= MAX_GROUP_MEMBERS) {
            return g;
          }
          return { ...g, memberStudentIds: [...g.memberStudentIds, studentId] };
        }
        if (g.memberStudentIds.includes(studentId)) {
          return { ...g, memberStudentIds: g.memberStudentIds.filter(id => id !== studentId) };
        }
        return g;
      })
    );
  };

  const handleRemoveMember = (groupId: string, studentId: string) => {
    onChange(
      groups.map(g =>
        g.id === groupId
          ? { ...g, memberStudentIds: g.memberStudentIds.filter(id => id !== studentId) }
          : g
      )
    );
  };

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200">
        <div className="flex items-center gap-2 text-xs text-slate-700 tabular-nums">
          <Users className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span className="font-semibold">
            {groups.length} group{groups.length === 1 ? '' : 's'}
          </span>
          <span className="text-slate-400">·</span>
          <span>
            {assignedCount}/{activeStudents.length} assigned
          </span>
          {unassignedStudents.length > 0 && (
            <>
              <span className="text-slate-400">·</span>
              <span className="font-medium text-amber-700">
                {unassignedStudents.length} unassigned
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
            <label htmlFor="group-auto-split-size" className="sr-only">
              Students per group
            </label>
            <select
              id="group-auto-split-size"
              value={groupSize}
              onChange={e => setGroupSize(Number(e.target.value))}
              className="h-8 px-2 text-xs font-medium bg-white text-slate-700 focus:outline-none border-r border-slate-200"
            >
              {[2, 3, 4, 5, 6].map(size => (
                <option key={size} value={size}>
                  Size {size}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleAutoSplit}
              disabled={activeStudents.length === 0}
              className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <Shuffle className="w-3 h-3 text-emerald-600" />
              <span>Auto-Split</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleAddGroup}
            disabled={groups.length >= MAX_PROJECT_GROUPS}
            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Group</span>
          </button>
        </div>
      </div>

      {/* Empty State */}
      {activeStudents.length === 0 ? (
        <div className="p-5 rounded-lg border border-dashed border-slate-300 text-center text-xs text-slate-500">
          No active students are enrolled in this class yet. You can still save the project and assign groups later.
        </div>
      ) : groups.length === 0 ? (
        <div className="p-5 rounded-lg border border-dashed border-slate-300 text-center text-xs text-slate-500">
          Click <span className="font-semibold text-slate-700">Auto-Split</span> to divide {activeStudents.length} student{activeStudents.length === 1 ? '' : 's'} evenly, or <span className="font-semibold text-slate-700">Add Group</span> to build teams manually.
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-0.5">
          {groups.map(group => {
            const members = group.memberStudentIds
              .map(id => studentMap.get(id))
              .filter((s): s is Student => Boolean(s));
            const normalizedProjectTitle = (group.projectTitle || '').trim().toLowerCase();
            const isDuplicateTitle =
              Boolean(normalizedProjectTitle) && duplicateProjectTitles.has(normalizedProjectTitle);

            return (
              <div
                key={group.id}
                className={`p-3 rounded-lg border bg-white space-y-2.5 ${
                  isDuplicateTitle ? 'border-rose-300' : 'border-slate-200'
                }`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={group.name}
                    onChange={e => handleRenameGroup(group.id, e.target.value)}
                    aria-label={`Group name for ${group.name}`}
                    placeholder="Group name"
                    maxLength={MAX_GROUP_NAME_LENGTH}
                    className="flex-1 h-8 px-2.5 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                  <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                    {members.length} member{members.length === 1 ? '' : 's'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteGroup(group.id)}
                    aria-label={`Remove ${group.name}`}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1">
                  <input
                    type="text"
                    value={group.projectTitle || ''}
                    onChange={e => handleChangeProjectTitle(group.id, e.target.value)}
                    aria-label={`Project name for ${group.name}`}
                    placeholder="Unique project name (e.g., Smart Attendance Portal)"
                    maxLength={MAX_PROJECT_TITLE_LENGTH}
                    className={`w-full h-8 px-2.5 text-xs text-slate-800 rounded-md border focus:outline-none focus:ring-2 ${
                      isDuplicateTitle
                        ? 'bg-rose-50/60 border-rose-400 focus:ring-rose-500/20 focus:border-rose-500'
                        : 'bg-white border-slate-200 focus:ring-emerald-600/20 focus:border-emerald-600'
                    }`}
                  />
                  {isDuplicateTitle && (
                    <p className="text-[11px] text-rose-700 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>Each group must have a different project name.</span>
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {members.map(stu => (
                    <span
                      key={stu.id}
                      className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] text-slate-800"
                    >
                      <span className="font-mono font-semibold text-slate-600">
                        {stu.rollNumber}
                      </span>
                      <span className="truncate max-w-[140px]">{stu.name}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(group.id, stu.id)}
                        aria-label={`Remove ${stu.name} from ${group.name}`}
                        className="p-0.5 text-slate-400 hover:text-rose-600 rounded"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}

                  {unassignedStudents.length > 0 && members.length < MAX_GROUP_MEMBERS && (
                    <select
                      aria-label={`Add student to ${group.name}`}
                      value=""
                      onChange={e => handleAddMember(group.id, e.target.value)}
                      className="h-6 px-2 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md focus:outline-none"
                    >
                      <option value="">+ Add student...</option>
                      {unassignedStudents.map(stu => (
                        <option key={stu.id} value={stu.id}>
                          {stu.rollNumber} · {stu.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Unassigned Students Notice */}
      {activeStudents.length > 0 && unassignedStudents.length > 0 && groups.length > 0 && (
        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
          <span className="font-semibold">Unassigned ({unassignedStudents.length}): </span>
          <span>
            {unassignedStudents
              .slice(0, 8)
              .map(s => `${s.rollNumber} ${s.name}`)
              .join(', ')}
            {unassignedStudents.length > 8 ? ` +${unassignedStudents.length - 8} more` : ''}
          </span>
        </div>
      )}
    </div>
  );
};
