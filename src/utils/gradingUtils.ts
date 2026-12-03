export type GradeBucket =
  | 'A+'
  | 'A'
  | 'A-'
  | 'B+'
  | 'B'
  | 'B-'
  | 'C+'
  | 'C'
  | 'D'
  | 'F';

export interface GradeDistributionItem {
  grade: GradeBucket;
  rangeLabel: string;
  count: number;
  percentage: number;
}

export const GRADE_BANDS: ReadonlyArray<{
  grade: GradeBucket;
  rangeLabel: string;
  minPct: number;
}> = [
  { grade: 'A+', rangeLabel: '80–100%', minPct: 80 },
  { grade: 'A', rangeLabel: '75–79%', minPct: 75 },
  { grade: 'A-', rangeLabel: '70–74%', minPct: 70 },
  { grade: 'B+', rangeLabel: '65–69%', minPct: 65 },
  { grade: 'B', rangeLabel: '60–64%', minPct: 60 },
  { grade: 'B-', rangeLabel: '55–59%', minPct: 55 },
  { grade: 'C+', rangeLabel: '50–54%', minPct: 50 },
  { grade: 'C', rangeLabel: '45–49%', minPct: 45 },
  { grade: 'D', rangeLabel: '40–44%', minPct: 40 },
  { grade: 'F', rangeLabel: '<40%', minPct: 0 },
];

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function resolveLetterGrade(percentage: number): GradeBucket {
  const safePct = Number.isFinite(percentage) ? percentage : 0;
  if (safePct >= 80) return 'A+';
  if (safePct >= 75) return 'A';
  if (safePct >= 70) return 'A-';
  if (safePct >= 65) return 'B+';
  if (safePct >= 60) return 'B';
  if (safePct >= 55) return 'B-';
  if (safePct >= 50) return 'C+';
  if (safePct >= 45) return 'C';
  if (safePct >= 40) return 'D';
  return 'F';
}

export function createEmptyGradeCounts(): Record<GradeBucket, number> {
  return {
    'A+': 0,
    A: 0,
    'A-': 0,
    'B+': 0,
    B: 0,
    'B-': 0,
    'C+': 0,
    C: 0,
    D: 0,
    F: 0,
  };
}
