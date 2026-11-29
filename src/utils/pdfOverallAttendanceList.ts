import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AttendanceRecord,
  AttendanceSession,
  ClassGroup,
  Student,
  Subject,
  User,
} from '../types/attendance';
import {
  buildOverallAttendanceList,
  OverallAttendanceListFilters,
} from './overallAttendanceListLogic';
import { drawInstitutionalPdfHeader } from './pdfHeader';

export interface OverallAttendanceListPDFOptions {
  subjects: Subject[];
  classes: ClassGroup[];
  students: Student[];
  sessions: AttendanceSession[];
  records: AttendanceRecord[];
  requestedBy?: User | null;
  filters?: OverallAttendanceListFilters;
}

export function generateOverallAttendanceListPDF(
  options: OverallAttendanceListPDFOptions
): jsPDF {
  const {
    subjects,
    classes,
    students,
    sessions,
    records,
    requestedBy,
    filters = {},
  } = options;

  const result = buildOverallAttendanceList({
    subjects,
    classes,
    students,
    sessions,
    records,
    filters,
  });

  const selectedSubject =
    filters.subjectId && filters.subjectId !== 'all'
      ? subjects.find(s => s.id === filters.subjectId)
      : undefined;

  const selectedClass =
    filters.classId && filters.classId !== 'all'
      ? classes.find(c => c.id === filters.classId)
      : selectedSubject
      ? classes.find(c => c.id === selectedSubject.classId)
      : undefined;

  const partLabel =
    filters.part === 'theory'
      ? 'Theory Only'
      : filters.part === 'practical'
      ? 'Practical Only'
      : 'Theory & Practical (All Parts)';

  const standingLabel =
    filters.standing === 'below_threshold'
      ? `Below ${result.threshold}% Only`
      : filters.standing === 'eligible'
      ? `Eligible (>=${result.threshold}%) Only`
      : 'All Students';

  // A4 Portrait (210mm x 297mm)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // 1. Minimalist B&W Institutional Header
  const bannerHeight = drawInstitutionalPdfHeader(doc, {
    reportTitle: 'OVERALL STUDENT ATTENDANCE PERCENTAGE LIST',
    boardSubtitle:
      'BANGLADESH TECHNICAL EDUCATION BOARD (BTEB) • PROBIDHAN 2022 • CST (TECH CODE: 85)',
  });

  // 2. Clean Monochrome Metadata Box
  const metaY = bannerHeight + 4;
  doc.setDrawColor(140, 140, 140);
  doc.setLineWidth(0.2);
  doc.roundedRect(10, metaY, pageWidth - 20, 28, 1.5, 1.5, 'D');

  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);

  // Left Column
  doc.setFont('helvetica', 'bold');
  doc.text('Subject:', 14, metaY + 6.5);
  doc.setFont('helvetica', 'normal');
  const subjectText = selectedSubject
    ? `${selectedSubject.code} — ${selectedSubject.name}`
    : `All Assigned Subjects (${subjects.length})`;
  doc.text(subjectText.slice(0, 50), 34, metaY + 6.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Course Part:', 14, metaY + 12.5);
  doc.setFont('helvetica', 'normal');
  doc.text(partLabel, 34, metaY + 12.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Class / Batch:', 14, metaY + 18.5);
  doc.setFont('helvetica', 'normal');
  const classText = selectedClass
    ? `${selectedClass.name} (${selectedClass.section})`
    : `All Applicable Classes (${classes.length})`;
  doc.text(classText.slice(0, 50), 34, metaY + 18.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Date Scope:', 14, metaY + 24.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`${result.dateScopeLabel} • ${standingLabel}`.slice(0, 50), 34, metaY + 24.5);

  // Right Column
  const col2X = pageWidth / 2 + 8;
  doc.setFont('helvetica', 'bold');
  doc.text('Prepared By:', col2X, metaY + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.text(
    requestedBy
      ? `${requestedBy.name} (${requestedBy.employeeId || 'Faculty'})`.slice(0, 34)
      : 'Faculty Member',
    col2X + 26,
    metaY + 6.5
  );

  doc.setFont('helvetica', 'bold');
  doc.text('Sessions Held:', col2X, metaY + 12.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`${result.totalMatchingSessions} session(s)`, col2X + 26, metaY + 12.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Class Avg %:', col2X, metaY + 18.5);
  doc.text(
    result.evaluatedStudentsCount > 0 ? `${result.averageOverallPercentage}%` : '—',
    col2X + 26,
    metaY + 18.5
  );

  doc.setFont('helvetica', 'bold');
  doc.text('Standing:', col2X, metaY + 24.5);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `${result.eligibleCount} Eligible · ${result.belowThresholdCount} Below ${result.threshold}%`,
    col2X + 26,
    metaY + 24.5
  );

  const currentY = metaY + 33;

  if (result.rows.length === 0) {
    doc.setDrawColor(140, 140, 140);
    doc.setLineWidth(0.2);
    doc.roundedRect(10, currentY, pageWidth - 20, 22, 1.5, 1.5, 'D');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text('No Matching Students Found', pageWidth / 2, currentY + 9, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(70, 70, 70);
    doc.text(
      'Adjust the class, subject, date range, or standing filter and regenerate.',
      pageWidth / 2,
      currentY + 15.5,
      { align: 'center' }
    );
  } else {
    const headRows = [
      ['#', 'Roll No', 'Student Full Name', 'Class / Batch', 'Held', 'P', 'A', 'L', 'E', 'Overall %', 'Standing'],
    ];

    const bodyRows = result.rows.map((row, idx) => {
      const pctText = row.attendancePercentage !== null ? `${row.attendancePercentage}%` : '—';
      const standingText =
        row.standing === 'eligible'
          ? 'Eligible'
          : row.standing === 'below_threshold'
          ? `Below ${result.threshold}%`
          : 'No Data';

      return [
        `${idx + 1}`,
        row.rollNumber,
        row.registrationNumber ? `${row.studentName}\nReg: ${row.registrationNumber}` : row.studentName,
        row.className,
        `${row.totalSessions}`,
        `${row.present}`,
        `${row.absent}`,
        `${row.late}`,
        `${row.excused}`,
        pctText,
        standingText,
      ];
    });

    autoTable(doc, {
      head: headRows,
      body: bodyRows,
      startY: currentY,
      margin: { left: 10, right: 10, bottom: 34 },
      theme: 'grid',
      styles: {
        fontSize: 7.5,
        cellPadding: 1.8,
        valign: 'middle',
        textColor: [0, 0, 0],
        fillColor: [255, 255, 255],
        lineColor: [170, 170, 170],
        lineWidth: 0.15,
      },
      headStyles: {
        fillColor: [255, 255, 255],
        textColor: [0, 0, 0],
        fontStyle: 'bold',
        fontSize: 7.5,
        halign: 'left',
        lineColor: [0, 0, 0],
        lineWidth: 0.25,
      },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 19, halign: 'center', fontStyle: 'bold' },
        2: { cellWidth: 48, halign: 'left', fontStyle: 'bold' },
        3: { cellWidth: 31, halign: 'left' },
        4: { cellWidth: 11, halign: 'center' },
        5: { cellWidth: 9, halign: 'center' },
        6: { cellWidth: 9, halign: 'center' },
        7: { cellWidth: 9, halign: 'center' },
        8: { cellWidth: 9, halign: 'center' },
        9: { cellWidth: 17, halign: 'right', fontStyle: 'bold' },
        10: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
      },
    });
  }

  // 3. Footer & Signatures
  const totalPages = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);

    if (i === totalPages) {
      const sigY = pageHeight - 19;
      const sigWidth = 60;

      doc.setDrawColor(60, 60, 60);
      doc.line(14, sigY, 14 + sigWidth, sigY);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text('Course Teacher Signature', 14 + sigWidth / 2, sigY + 4, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(80, 80, 80);
      doc.text(`${requestedBy?.name || 'Instructor'} • Date: ________`, 14 + sigWidth / 2, sigY + 8, {
        align: 'center',
      });

      const rightX = pageWidth - 14 - sigWidth;
      doc.setDrawColor(60, 60, 60);
      doc.line(rightX, sigY, rightX + sigWidth, sigY);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text('Head of Department (CST)', rightX + sigWidth / 2, sigY + 4, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(80, 80, 80);
      doc.text('Verification & Approval • Date: ________', rightX + sigWidth / 2, sigY + 8, {
        align: 'center',
      });
    }

    doc.setFontSize(6.5);
    doc.setTextColor(100, 100, 100);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `Generated via Presently • Overall Student Attendance % List • BTEB Probidhan 2022 • ${new Date().toLocaleDateString('en-GB')}`,
      10,
      pageHeight - 4
    );
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - 10, pageHeight - 4, { align: 'right' });
  }

  return doc;
}

export function getOverallAttendancePdfFileName(
  options: Pick<OverallAttendanceListPDFOptions, 'subjects' | 'classes' | 'filters'>
): string {
  const { subjects, classes, filters = {} } = options;
  const sub =
    filters.subjectId && filters.subjectId !== 'all'
      ? subjects.find(s => s.id === filters.subjectId)
      : undefined;
  const cls =
    filters.classId && filters.classId !== 'all'
      ? classes.find(c => c.id === filters.classId)
      : undefined;

  const scopeTag = sub
    ? `${sub.code}_${sub.name.replace(/[^a-zA-Z0-9]+/g, '_')}`
    : cls
    ? cls.name.replace(/[^a-zA-Z0-9]+/g, '_')
    : 'All_Subjects';
  const partTag =
    filters.part && filters.part !== 'all'
      ? `_${filters.part === 'practical' ? 'Practical' : 'Theory'}`
      : '';
  const standingTag =
    filters.standing === 'below_threshold'
      ? '_Below75'
      : filters.standing === 'eligible'
      ? '_Eligible'
      : '';

  return `BTEB_Overall_Attendance_${scopeTag}${partTag}${standingTag}_${new Date().toISOString().split('T')[0]}.pdf`;
}

export function downloadOverallAttendanceListPDF(
  options: OverallAttendanceListPDFOptions
): void {
  const doc = generateOverallAttendanceListPDF(options);
  const fileName = getOverallAttendancePdfFileName(options);
  doc.save(fileName);
}
