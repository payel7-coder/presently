import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ClassGroup,
  MidExamConfig,
  Student,
  Subject,
  User,
} from '../types/attendance';
import {
  calculateMidExamSummaryStats,
  MidExamDraftEntry,
} from './midExamLogic';
import { resolveLetterGrade } from './continuousAssessmentLogic';
import { drawInstitutionalPdfHeader } from './pdfHeader';

export interface MidExamPDFOptions {
  subject: Subject;
  classGroup: ClassGroup;
  config: MidExamConfig;
  students: Student[];
  drafts: Record<string, MidExamDraftEntry>;
  generatedBy?: User | null;
}

export function generateMidExamMarksPDF(options: MidExamPDFOptions): jsPDF {
  const { subject, classGroup, config, students, drafts, generatedBy } = options;

  const sortedStudents = [...students].sort((a, b) =>
    a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true })
  );

  const stats = calculateMidExamSummaryStats({
    students: sortedStudents,
    drafts,
    fullMarks: config.fullMarks,
    passMarks: config.passMarks,
  });

  const partLabel = config.part === 'practical' ? 'Practical' : 'Theory';
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();

  const bannerHeight = drawInstitutionalPdfHeader(doc, {
    reportTitle: `${subject.code} — ${subject.name.toUpperCase()} (MID EXAM · ${partLabel.toUpperCase()})`,
    boardSubtitle: `BANGLADESH TECHNICAL EDUCATION BOARD (BTEB) • DIPLOMA IN CST (85) • ${classGroup.semester.toUpperCase()} SEMESTER MID EXAMINATION MARKSHEET`,
  });

  const metaY = bannerHeight + 4;
  doc.setDrawColor(140, 140, 140);
  doc.setLineWidth(0.2);
  doc.roundedRect(10, metaY, pageWidth - 20, 20, 1.5, 1.5, 'D');

  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);

  doc.setFont('helvetica', 'bold');
  doc.text('Exam Title:', 14, metaY + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`${config.examTitle} (${partLabel})`, 36, metaY + 6.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Class & Batch:', 14, metaY + 12.5);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `${classGroup.name} (${classGroup.section}) · ${subject.code} ${subject.name}`,
    36,
    metaY + 12.5
  );

  doc.setFont('helvetica', 'bold');
  doc.text('Exam Summary:', 14, metaY + 18);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Entered: ${stats.enteredCount}/${stats.totalStudents} · Avg: ${
      stats.averageMarks !== null ? `${stats.averageMarks}/${config.fullMarks}` : '-'
    } · Pass Rate: ${stats.passRate}% (${stats.passedCount} Pass / ${stats.failedCount} Fail)`,
    39,
    metaY + 18
  );

  doc.setFont('helvetica', 'bold');
  doc.text('Exam Date:', pageWidth - 62, metaY + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.text(config.examDate, pageWidth - 41, metaY + 6.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Marks Scale:', pageWidth - 62, metaY + 12.5);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Full: ${config.fullMarks} | Pass: ${config.passMarks}`,
    pageWidth - 41,
    metaY + 12.5
  );

  doc.setFont('helvetica', 'bold');
  doc.text('Recorded By:', pageWidth - 62, metaY + 18);
  doc.setFont('helvetica', 'normal');
  doc.text(
    generatedBy ? generatedBy.name : 'Faculty',
    pageWidth - 41,
    metaY + 18
  );

  const headRow = [
    'Roll No',
    'Student Name',
    'Status',
    `Marks (/${config.fullMarks})`,
    'Percentage',
    'Grade',
    'Result',
    'Remarks',
  ];

  const bodyRows = sortedStudents.map(stu => {
    const draft = drafts[stu.id] || { status: 'present', marksInput: '', remarks: '' };
    const status = draft.status;
    const trimmed = draft.marksInput.trim();
    const numeric =
      status === 'absent'
        ? 0
        : trimmed !== '' && Number.isFinite(Number(trimmed))
          ? Number(trimmed)
          : null;
    const pct =
      numeric !== null && config.fullMarks > 0
        ? Math.min(100, Math.max(0, (numeric / config.fullMarks) * 100))
        : null;
    const grade = pct !== null ? resolveLetterGrade(pct) : '-';
    const resultLabel =
      status === 'absent'
        ? 'ABSENT'
        : numeric === null
          ? 'PENDING'
          : numeric >= config.passMarks
            ? 'PASS'
            : 'FAIL';

    return [
      stu.rollNumber,
      stu.name,
      status.toUpperCase(),
      numeric === null ? '-' : String(numeric),
      pct === null ? '-' : `${pct.toFixed(1)}%`,
      grade,
      resultLabel,
      draft.remarks || '-',
    ];
  });

  autoTable(doc, {
    startY: metaY + 24,
    head: [headRow],
    body: bodyRows,
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 2,
      textColor: [0, 0, 0],
      lineColor: [180, 180, 180],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      lineWidth: 0.35,
      lineColor: [0, 0, 0],
    },
    alternateRowStyles: {
      fillColor: [249, 250, 251],
    },
    columnStyles: {
      0: { cellWidth: 20, fontStyle: 'bold' },
      2: { cellWidth: 18 },
      3: { cellWidth: 20, halign: 'right', fontStyle: 'bold' },
      4: { cellWidth: 20, halign: 'right' },
      5: { cellWidth: 14, halign: 'center' },
      6: { cellWidth: 18, halign: 'center' },
    },
    margin: { left: 10, right: 10 },
  });

  return doc;
}
