export type NavIconKey =
  | 'book-open'
  | 'user-check'
  | 'clipboard-list'
  | 'clipboard-check'
  | 'file-check'
  | 'award'
  | 'receipt'
  | 'trending-up'
  | 'bar-chart-3'
  | 'users'
  | 'school'
  | 'scroll-text'
  | 'graduation-cap';

export interface NavMenuItem {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  icon: NavIconKey;
}

export const TEACHER_NAV_ITEMS: NavMenuItem[] = [
  {
    id: 'my-subjects',
    label: 'My Subjects',
    shortLabel: 'Subjects',
    description: 'Assigned theory & practical courses',
    icon: 'book-open',
  },
  {
    id: 'take-attendance',
    label: 'Attendance',
    shortLabel: 'Roll Call',
    description: 'Record & edit daily class roll call',
    icon: 'user-check',
  },
  {
    id: 'assignments',
    label: 'Assignments',
    shortLabel: 'Tasks',
    description: 'Coursework tracker & grading',
    icon: 'clipboard-list',
  },
  {
    id: 'class-tests',
    label: 'Class Tests',
    shortLabel: 'CTs',
    description: 'Record Class Test marks & cumulative sums',
    icon: 'clipboard-check',
  },
  {
    id: 'mid-exam',
    label: 'Mid Exam',
    shortLabel: 'Mid Exam',
    description: 'Record & grade midterm exam marks',
    icon: 'file-check',
  },
  {
    id: 'continuous-assessment',
    label: 'Assessment',
    shortLabel: 'Marks',
    description: 'T.C & P.C continuous marks',
    icon: 'award',
  },
  {
    id: 'form-fillup',
    label: 'Form Fill-up',
    shortLabel: 'Fill-up',
    description: 'Semester exam eligibility & fee ledger',
    icon: 'receipt',
  },
  {
    id: 'semester-results',
    label: 'Results',
    shortLabel: 'Results',
    description: 'Official semester GPA & referred subject results',
    icon: 'graduation-cap',
  },
  {
    id: 'performance',
    label: 'Performance',
    shortLabel: 'Perf.',
    description: 'Unified student academic & attendance performance dashboard',
    icon: 'trending-up',
  },
  {
    id: 'reports',
    label: 'Reports',
    shortLabel: 'Reports',
    description: 'Attendance ledgers & PDF exports',
    icon: 'bar-chart-3',
  },
  {
    id: 'roster',
    label: 'Students',
    shortLabel: 'Students',
    description: 'Class rosters & student profiles',
    icon: 'users',
  },
  {
    id: 'audit-log',
    label: 'Audit Log',
    shortLabel: 'Audit',
    description: 'Role-scoped activity history',
    icon: 'scroll-text',
  },
];

export const ADMIN_NAV_ITEMS: NavMenuItem[] = [
  {
    id: 'admin-assignments',
    label: 'Allocations',
    shortLabel: 'Allocate',
    description: 'Faculty assignments & user approvals',
    icon: 'school',
  },
  {
    id: 'admin-classes',
    label: 'Batches',
    shortLabel: 'Students',
    description: 'Semester batches & student directory',
    icon: 'users',
  },
  {
    id: 'assignments',
    label: 'Assignments',
    shortLabel: 'Tasks',
    description: 'Coursework tracker & grading',
    icon: 'clipboard-list',
  },
  {
    id: 'class-tests',
    label: 'Class Tests',
    shortLabel: 'CTs',
    description: 'Record Class Test marks & cumulative sums',
    icon: 'clipboard-check',
  },
  {
    id: 'mid-exam',
    label: 'Mid Exam',
    shortLabel: 'Mid Exam',
    description: 'Record & grade midterm exam marks',
    icon: 'file-check',
  },
  {
    id: 'continuous-assessment',
    label: 'Assessment',
    shortLabel: 'Marks',
    description: 'T.C & P.C weights & marks',
    icon: 'award',
  },
  {
    id: 'form-fillup',
    label: 'Form Fill-up',
    shortLabel: 'Fill-up',
    description: 'Exam fees, invoices & BTEB sheets',
    icon: 'receipt',
  },
  {
    id: 'semester-results',
    label: 'Results',
    shortLabel: 'Results',
    description: 'Official semester GPA & referred subject ledger',
    icon: 'graduation-cap',
  },
  {
    id: 'performance',
    label: 'Performance',
    shortLabel: 'Perf.',
    description: 'Unified student academic & attendance performance dashboard',
    icon: 'trending-up',
  },
  {
    id: 'reports',
    label: 'Reports',
    shortLabel: 'Reports',
    description: 'Attendance ledgers & PDF exports',
    icon: 'bar-chart-3',
  },
  {
    id: 'audit-log',
    label: 'Audit Log',
    shortLabel: 'Audit',
    description: 'Institutional role & activity audit trail',
    icon: 'scroll-text',
  },
];

export function getNavItemsForRole(role: 'admin' | 'teacher'): NavMenuItem[] {
  return role === 'teacher' ? TEACHER_NAV_ITEMS : ADMIN_NAV_ITEMS;
}

export function getActiveNavLabel(role: 'admin' | 'teacher', activeTab: string): string {
  const match = getNavItemsForRole(role).find(item => item.id === activeTab);
  if (match) return match.shortLabel;
  if (activeTab === 'user-profile') return 'Profile';
  if (activeTab === 'student-profile') return 'Student';
  return '';
}

export function formatAttendanceTopbarContext(
  subjectCode?: string | null,
  date?: string | null
): string {
  const parts = [subjectCode?.trim(), date?.trim()].filter((v): v is string => Boolean(v));
  return parts.join(' · ');
}
