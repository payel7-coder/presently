import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AssessmentType,
  ClassGroup,
  ContinuousAssessmentConfig,
  Student,
  Subject,
  User,
} from '../types/attendance';
import {
  calculateContinuousAssessmentScore,
  COMPONENT_KEYS,
  COMPONENT_METADATA,
  getComponentConfig,
  StudentComponentScoresInput,
} from './continuousAssessmentLogic';
import { drawInstitutionalPdfHeader } from './pdfHeader';

export interface ContinuousAssessmentPDFOptions {
  subject: Subject;
  classGroup: ClassGroup;
  assessmentType: AssessmentType;
  config: ContinuousAssessmentConfig;
  students: Student[];
  getStudentScores: (studentId: string) => StudentComponentScoresInput;
  generatedBy?: User | null;
}

export function generateContinuousAssessmentPDF(
  options: ContinuousAssessmentPDFOptions
): jsPDF {
  const {
    subject,
    classGroup,
    assessmentType,
    config,
    students,
    getStudentScores,
    generatedBy,
  } = options;

  const sortedStudents = [...students].sort((a, b) =>
    a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true })
  );

  const enabledKeys = COMPONENT_KEYS.filter(k => getComponentConfig(config.components, k).enabled);
  const assessmentTitle =
    assessmentType === 'TC'
      ? 'Theory Continuous (T.C)'
      : 'Practical Continuous (P.C)';

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();

  const bannerHeight = drawInstitutionalPdfHeader(doc, {
    reportTitle: `${subject.code} — ${subject.name.toUpperCase()} (${assessmentTitle.toUpperCase()})`,
    boardSubtitle: `BANGLADESH TECHNICAL EDUCATION BOARD (BTEB) • DIPLOMA IN CST (85) • ${classGroup.semester.toUpperCase()} SEMESTER CONTINUOUS ASSESSMENT SHEET`,
  });

  const metaY = bannerHeight + 4;
  doc.setDrawColor(140, 140, 140);
  doc.setLineWidth(0.2);
  doc.roundedRect(10, metaY, pageWidth - 20, 18, 1.5, 1.5, 'D');

  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);

  doc.setFont('helvetica', 'bold');
  doc.text('Course & Batch:', 14, metaY + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `${subject.code} (${subject.name}) · ${classGroup.name} (${classGroup.section})`,
    40,
    metaY + 6.5
  );

  doc.setFont('helvetica', 'bold');
  doc.text('Weight Distribution:', 14, metaY + 13);
  doc.setFont('helvetica', 'normal');
  const weightsSummary = enabledKeys
    .map(k => `${COMPONENT_METADATA[k].label}: ${getComponentConfig(config.components, k).weight}%`)
    .join('  |  ');
  doc.text(weightsSummary, 44, metaY + 13);

  doc.setFont('helvetica', 'bold');
  doc.text('Assessment Scale:', pageWidth - 82, metaY + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `${assessmentType} Max: ${config.maxContinuousMarks} Marks`,
    pageWidth - 52,
    metaY + 6.5
  );

  doc.setFont('helvetica', 'bold');
  doc.text('Generated:', pageWidth - 82, metaY + 13);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `${new Date().toISOString().split('T')[0]}${generatedBy ? ` · ${generatedBy.name}` : ''}`,
    pageWidth - 52,
    metaY + 13
  );

  const headRow = [
    'Roll No',
    'Student Name',
    ...enabledKeys.map(
      k => `${COMPONENT_METADATA[k].shortLabel} (${getComponentConfig(config.components, k).weight}%)`
    ),
    'Weighted %',
    `${assessmentType} Marks (/${config.maxContinuousMarks})`,
  ];

  const bodyRows = sortedStudents.map(stu => {
    const scores = getStudentScores(stu.id);
    const calc = calculateContinuousAssessmentScore({ scores, config });
    return [
      stu.rollNumber,
      stu.name,
      ...enabledKeys.map(k => {
        const b = calc.breakdown[k];
        return `${b.obtained}/${b.max} (${b.normalizedPct.toFixed(1)}%)`;
      }),
      `${calc.totalPercentage.toFixed(2)}%`,
      calc.finalMarks.toFixed(2),
    ];
  });

  autoTable(doc, {
    startY: metaY + 22,
    head: [headRow],
    body: bodyRows,
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 2.2,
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
      0: { cellWidth: 24, fontStyle: 'bold' },
      [headRow.length - 2]: { halign: 'right' },
      [headRow.length - 1]: { halign: 'right', fontStyle: 'bold' },
    },
    margin: { left: 10, right: 10 },
  });

  return doc;
}
