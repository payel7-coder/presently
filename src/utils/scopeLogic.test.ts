import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessmentTypeToPart,
  buildContinuousConfigScopeKey,
  buildContinuousMarkScopeKey,
  buildPartScopeKey,
  buildSubjectPartScopeKey,
  buildTeacherScopeDocument,
  chunkScopeValues,
  haveTeacherScopeArraysChanged,
  normalizeSubjectPart,
} from './scopeLogic';
import { FormFillupResponsibility, SubjectAssignment } from '../types/attendance';

test('scope key helpers deterministically separate theory/TC and practical/PC parts', () => {
  assert.equal(normalizeSubjectPart('practical'), 'practical');
  assert.equal(normalizeSubjectPart('theory'), 'theory');
  assert.equal(normalizeSubjectPart(undefined), 'theory');

  assert.equal(assessmentTypeToPart('PC'), 'practical');
  assert.equal(assessmentTypeToPart('TC'), 'theory');

  assert.equal(buildPartScopeKey('sub-28542', 'class-cst-4', 'theory'), 'sub-28542__class-cst-4__theory');
  assert.equal(buildPartScopeKey('sub-28542', 'class-cst-4', 'practical'), 'sub-28542__class-cst-4__practical');
  assert.equal(buildSubjectPartScopeKey('sub-28542', 'practical'), 'sub-28542__practical');
  assert.equal(buildContinuousConfigScopeKey('sub-28542', 'TC'), 'sub-28542__theory');
  assert.equal(buildContinuousConfigScopeKey('sub-28542', 'PC'), 'sub-28542__practical');
  assert.equal(buildContinuousMarkScopeKey('sub-28542', 'class-cst-4', 'TC'), 'sub-28542__class-cst-4__theory');
  assert.equal(buildContinuousMarkScopeKey('sub-28542', 'class-cst-4', 'PC'), 'sub-28542__class-cst-4__practical');
});

test('chunkScopeValues deduplicates, sorts, and chunks up to Firestore 30-item limit', () => {
  assert.deepEqual(chunkScopeValues([]), []);
  assert.deepEqual(chunkScopeValues(['', null, undefined]), []);
  assert.deepEqual(chunkScopeValues(['b', 'a', 'b', 'c'], 2), [['a', 'b'], ['c']]);

  const many = Array.from({ length: 65 }, (_, idx) => `key-${String(idx).padStart(2, '0')}`);
  const chunks = chunkScopeValues(many);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 30);
  assert.equal(chunks[1].length, 30);
  assert.equal(chunks[2].length, 5);
});

test('buildTeacherScopeDocument isolates teacher classes, subject parts, and form-fillup coordination duties', () => {
  const assignments: SubjectAssignment[] = [
    {
      id: 'a1',
      subjectId: 'sub-28542',
      classId: 'class-cst-4',
      teacherId: 'tch-1',
      part: 'theory',
      academicYear: '2026-2027',
      assignedAt: '2026-09-01',
    },
    {
      id: 'a2',
      subjectId: 'sub-28542',
      classId: 'class-cst-4',
      teacherId: 'tch-2',
      part: 'practical',
      academicYear: '2026-2027',
      assignedAt: '2026-09-01',
    },
    {
      id: 'a3',
      subjectId: 'sub-28561',
      classId: 'class-cst-6',
      teacherId: 'tch-2',
      part: 'theory',
      academicYear: '2026-2027',
      assignedAt: '2026-09-01',
    },
  ];
  const formFillupResps: FormFillupResponsibility[] = [
    {
      id: 'ff-resp-class-cst-5',
      semester: '5th',
      classId: 'class-cst-5',
      teacherId: 'tch-1',
      academicYear: '2026-2027',
      assignedAt: '2026-09-01',
    },
  ];

  const scope1 = buildTeacherScopeDocument({
    teacherId: 'tch-1',
    assignments,
    formFillupResponsibilities: formFillupResps,
    updatedAt: '2026-12-07T00:00:00.000Z',
    updatedBy: 'payelahmed70@gmail.com',
  });

  assert.deepEqual(scope1.partKeys, ['sub-28542__class-cst-4__theory']);
  assert.deepEqual(scope1.subjectPartKeys, ['sub-28542__theory']);
  assert.deepEqual(scope1.coordinatedClassIds, ['class-cst-5']);
  assert.deepEqual(scope1.studentClassIds, ['class-cst-4', 'class-cst-5']);

  // Practical teacher does not receive Theory scope or class-cst-5 student access
  const scope2 = buildTeacherScopeDocument({
    teacherId: 'tch-2',
    assignments,
    formFillupResponsibilities: formFillupResps,
    updatedAt: '2026-12-07T00:00:00.000Z',
  });

  assert.deepEqual(scope2.partKeys, [
    'sub-28542__class-cst-4__practical',
    'sub-28561__class-cst-6__theory',
  ]);
  assert.deepEqual(scope2.subjectPartKeys, [
    'sub-28542__practical',
    'sub-28561__theory',
  ]);
  assert.deepEqual(scope2.coordinatedClassIds, []);
  assert.deepEqual(scope2.studentClassIds, ['class-cst-4', 'class-cst-6']);

  // Unassigned teacher gets empty scope arrays
  const scopeUnassigned = buildTeacherScopeDocument({
    teacherId: 'tch-3',
    assignments,
    formFillupResponsibilities: formFillupResps,
  });
  assert.deepEqual(scopeUnassigned.partKeys, []);
  assert.deepEqual(scopeUnassigned.subjectPartKeys, []);
  assert.deepEqual(scopeUnassigned.coordinatedClassIds, []);
  assert.deepEqual(scopeUnassigned.studentClassIds, []);

  // Change detection skips no-op updates regardless of timestamp changes
  const sameScopeDifferentTimestamp = { ...scope1, updatedAt: '2026-12-08T00:00:00.000Z' };
  assert.equal(haveTeacherScopeArraysChanged(scope1, sameScopeDifferentTimestamp), false);
  assert.equal(haveTeacherScopeArraysChanged(null, scope1), true);
  assert.equal(
    haveTeacherScopeArraysChanged(scope1, {
      ...scope1,
      partKeys: ['sub-28542__class-cst-4__theory', 'sub-28542__class-cst-4__practical'],
    }),
    true
  );
});
