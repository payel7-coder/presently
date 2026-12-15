import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAttendanceTopbarContext,
  getActiveNavLabel,
  getNavItemsForRole,
} from './navigationConfig';

test('getNavItemsForRole returns full teacher navigation items in order', () => {
  const items = getNavItemsForRole('teacher');
  assert.deepEqual(
    items.map(i => i.id),
    ['my-subjects', 'take-attendance', 'assignments', 'class-tests', 'mid-exam', 'continuous-assessment', 'form-fillup', 'semester-results', 'performance', 'reports', 'roster', 'audit-log']
  );
  for (const item of items) {
    assert.ok(item.label.length > 0);
    assert.ok(item.shortLabel.length > 0);
    assert.ok(item.description.length > 0);
  }
});

test('getNavItemsForRole returns full admin navigation items in order', () => {
  const items = getNavItemsForRole('admin');
  assert.deepEqual(
    items.map(i => i.id),
    ['admin-assignments', 'admin-classes', 'assignments', 'class-tests', 'mid-exam', 'continuous-assessment', 'form-fillup', 'semester-results', 'performance', 'reports', 'audit-log']
  );
  for (const item of items) {
    assert.ok(item.label.length > 0);
    assert.ok(item.shortLabel.length > 0);
    assert.ok(item.description.length > 0);
  }
});

test('getActiveNavLabel resolves short labels for nav tabs and secondary profile routes', () => {
  assert.equal(getActiveNavLabel('admin', 'admin-assignments'), 'Allocate');
  assert.equal(getActiveNavLabel('admin', 'class-tests'), 'CTs');
  assert.equal(getActiveNavLabel('admin', 'mid-exam'), 'Mid Exam');
  assert.equal(getActiveNavLabel('admin', 'continuous-assessment'), 'Marks');
  assert.equal(getActiveNavLabel('admin', 'semester-results'), 'Results');
  assert.equal(getActiveNavLabel('admin', 'performance'), 'Perf.');
  assert.equal(getActiveNavLabel('admin', 'reports'), 'Reports');
  assert.equal(getActiveNavLabel('admin', 'audit-log'), 'Audit');
  assert.equal(getActiveNavLabel('teacher', 'take-attendance'), 'Roll Call');
  assert.equal(getActiveNavLabel('teacher', 'class-tests'), 'CTs');
  assert.equal(getActiveNavLabel('teacher', 'mid-exam'), 'Mid Exam');
  assert.equal(getActiveNavLabel('teacher', 'continuous-assessment'), 'Marks');
  assert.equal(getActiveNavLabel('teacher', 'semester-results'), 'Results');
  assert.equal(getActiveNavLabel('teacher', 'performance'), 'Perf.');
  assert.equal(getActiveNavLabel('teacher', 'audit-log'), 'Audit');
  assert.equal(getActiveNavLabel('teacher', 'user-profile'), 'Profile');
  assert.equal(getActiveNavLabel('admin', 'student-profile'), 'Student');
  assert.equal(getActiveNavLabel('admin', 'unknown-tab'), '');
});

test('formatAttendanceTopbarContext formats subject code and date cleanly', () => {
  assert.equal(formatAttendanceTopbarContext('21011', '2026-11-26'), '21011 · 2026-11-26');
  assert.equal(formatAttendanceTopbarContext(' 28561 ', ' 2026-11-25 '), '28561 · 2026-11-25');
  assert.equal(formatAttendanceTopbarContext('21011', ''), '21011');
  assert.equal(formatAttendanceTopbarContext('', '2026-11-26'), '2026-11-26');
  assert.equal(formatAttendanceTopbarContext(undefined, null), '');
});
