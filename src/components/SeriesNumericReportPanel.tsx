import React, { useState, useMemo } from 'react';
import { ClassRecord, ReportHeaderConfig, StudentRecord, TeacherRecord } from '../types';
import {
  buildSeriesNumericSummary,
  SeriesNumericRow,
  resolveContextSchoolHeader
} from '../utils/stageModalitiesSummaryUtils';
import {
  BarChart3,
  Columns3,
  Rows3,
  FileText,
  FileSpreadsheet,
  Copy,
  Check,
  Filter,
  AlertTriangle,
  Users,
  Building2
} from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface SeriesNumericReportPanelProps {
  classes: ClassRecord[];
  students: StudentRecord[];
  teachers?: TeacherRecord[];
  schoolName: string;
  year: string;
  headerConfig?: ReportHeaderConfig;
  onOpenStudentsDrilldown?: (title: string, subtitle: string, list: StudentRecord[]) => void;
}

export const SeriesNumericReportPanel: React.FC<SeriesNumericReportPanelProps> = ({
  classes,
  students,
  teachers = [],
  schoolName,
  year,
  headerConfig,
  onOpenStudentsDrilldown
}) => {
  const [layoutMode, setLayoutMode] = useState<'vertical' | 'horizontal'>('vertical');
  const [selectedSeriesKey, setSelectedSeriesKey] = useState<string>('TODAS');
  const [detailBySchool, setDetailBySchool] = useState<boolean>(false);
  const [copied, setCopied] = useState(false);

  const summary = useMemo(
    () => buildSeriesNumericSummary(students, classes, teachers),
    [students, classes, teachers]
  );

  const hasMultipleSchools = summary.schoolMatrixRows.length > 1;

  const effectiveSelectedSeriesKey = useMemo(() => {
    if (selectedSeriesKey === 'TODAS') return 'TODAS';
    const exists = summary.verticalWithSubtotals.some(r => r.seriesKey === selectedSeriesKey);
    return exists ? selectedSeriesKey : 'TODAS';
  }, [summary.verticalWithSubtotals, selectedSeriesKey]);

  const selectedRow = useMemo(() => {
    if (effectiveSelectedSeriesKey === 'TODAS') return null;
    return summary.verticalWithSubtotals.find(r => r.seriesKey === effectiveSelectedSeriesKey) || null;
  }, [summary.verticalWithSubtotals, effectiveSelectedSeriesKey]);

  const displayedVerticalRows = useMemo(() => {
    if (effectiveSelectedSeriesKey === 'TODAS') return summary.verticalWithSubtotals;
    return summary.verticalWithSubtotals.filter(r => r.seriesKey === effectiveSelectedSeriesKey);
  }, [summary.verticalWithSubtotals, effectiveSelectedSeriesKey]);

  const hasMultiSemSerie = summary.horizontalTotals.multiSemSerie > 0;
  const hasOutras = summary.horizontalTotals.outras > 0;
  const hasExclAee = summary.horizontalTotals.exclusiveAee > 0;

  const headerCtx = useMemo(
    () => resolveContextSchoolHeader(students, schoolName),
    [students, schoolName]
  );

  const renderOfficialPdfHeader = (
    doc: jsPDF,
    title: string,
    orientation: 'portrait' | 'landscape',
    totalCount: number
  ): number => {
    const pageWidth = orientation === 'landscape' ? 297 : 210;
    const centerX = pageWidth / 2;
    const rightMargin = pageWidth - 14;
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';

    const line1 = headerConfig?.line1 || 'ESTADO DE ALAGOAS';
    const line2 = headerConfig?.line2 || 'PREFEITURA MUNICIPAL DE PORTO DE PEDRAS';
    const line3 = headerConfig?.line3 || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO';
    const line4 = headerConfig?.line4 || `CENSO ESCOLAR - ${year}`;
    const line5 = (headerConfig?.line5 || '').trim() || headerCtx.displayHeaderLine;

    const startY = 12;
    if (headerConfig?.leftLogoUrl) {
      try {
        doc.addImage(headerConfig.leftLogoUrl, 'PNG', 14, startY, 15, 15);
      } catch (e) {}
    }
    if (headerConfig?.rightLogoUrl) {
      try {
        doc.addImage(headerConfig.rightLogoUrl, 'PNG', rightMargin - 15, startY, 15, 15);
      } catch (e) {}
    }

    doc.setFont(fontName, 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(line1, centerX, startY, { align: 'center' });
    doc.text(line2, centerX, startY + 4.5, { align: 'center' });
    doc.setFontSize(9);
    doc.text(line3, centerX, startY + 9, { align: 'center' });
    doc.setTextColor(30, 58, 138);
    doc.text(line4, centerX, startY + 13.5, { align: 'center' });
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.5);
    doc.text(line5, centerX, startY + 18, { align: 'center' });

    doc.setDrawColor(30, 58, 138);
    doc.setLineWidth(0.5);
    doc.line(14, startY + 20.5, rightMargin, startY + 20.5);

    doc.setFillColor(30, 58, 138);
    doc.rect(14, startY + 23, pageWidth - 28, 8.5, 'F');
    doc.setFont(fontName, 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(255, 255, 255);
    doc.text(title.toUpperCase(), centerX, startY + 28.7, { align: 'center' });

    doc.setTextColor(71, 85, 105);
    doc.setFont(fontName, 'normal');
    doc.setFontSize(7.5);
    doc.text(
      `Emissão: ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit'
      })}  |  Total Geral Considerado: ${totalCount} alunos (inclui alunos de turmas Multi em suas séries reais)`,
      14,
      startY + 35.5
    );

    return startY + 38.5;
  };

  const renderSignaturesBlock = (doc: jsPDF) => {
    if (headerConfig?.showSignaturesInPdf === false) return;
    const sigs = headerConfig?.signatures?.length ? headerConfig.signatures : [];
    if (sigs.length === 0) return;

    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    let sigY = ((doc as any).lastAutoTable?.finalY || 60) + 18;

    if (sigY + 24 > pageHeight - 16) {
      doc.addPage();
      sigY = 30;
    }

    const usableWidth = pageWidth - 28;
    const colsPerRow = Math.min(sigs.length, 3);
    const colWidth = usableWidth / colsPerRow;

    sigs.forEach((sig, sIdx) => {
      const posX = 14 + (sIdx % 3) * colWidth + colWidth / 2;
      const posY = sigY + Math.floor(sIdx / 3) * 24;

      doc.setLineWidth(0.4);
      doc.setDrawColor(100, 116, 139);
      doc.line(posX - colWidth / 2.6, posY, posX + colWidth / 2.6, posY);

      doc.setFont(fontName, 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      doc.text((sig.role || 'RESPONSÁVEL').toUpperCase(), posX, posY + 4, { align: 'center' });

      if (sig.name) {
        doc.setFont(fontName, 'normal');
        doc.setFontSize(7);
        doc.text(sig.name, posX, posY + 7.8, { align: 'center' });
      }
      if (sig.document) {
        doc.setFont(fontName, 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(71, 85, 105);
        doc.text(sig.document, posX, posY + 11.2, { align: 'center' });
      }
    });
  };

  const addPdfFooter = (doc: jsPDF) => {
    const totalPages = (doc as any).internal.getNumberOfPages();
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';
    const customFooter = (headerConfig?.footerText || '').trim();
    const footerSchoolLabel = (headerConfig?.line5 || '').trim() || headerCtx.displayHeaderLine;
    const footerLabel = customFooter || `Censo Escolar ${year} — ${footerSchoolLabel}`;

    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      const pw = doc.internal.pageSize.getWidth();
      const ph = doc.internal.pageSize.getHeight();
      doc.setFont(fontName, 'normal');
      doc.setFontSize(7);
      doc.setTextColor(148, 163, 184);
      doc.line(14, ph - 10, pw - 14, ph - 10);
      doc.text(footerLabel, 14, ph - 6);
      doc.text(`Página ${i} de ${totalPages}`, pw - 14, ph - 6, { align: 'right' });
    }
  };

  const handleExportVerticalPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';

    const startY = renderOfficialPdfHeader(
      doc,
      detailBySchool && hasMultipleSchools
        ? 'QUANTITATIVO NUMÉRICO POR SÉRIE / ANO — DETALHADO POR ESCOLA (VERTICAL)'
        : 'QUANTITATIVO NUMÉRICO POR SÉRIE / ANO (VERTICAL)',
      'portrait',
      summary.totalGeralCount
    );

    const pdfRowsMeta: Array<{ isSubtotal: boolean; isTotal: boolean; isExclusiveAee: boolean; isSchoolSub: boolean }> = [];
    const bodyRows: string[][] = [];

    displayedVerticalRows.forEach(r => {
      const isTotal = r.seriesKey === 'total_geral' || r.seriesKey === 'total_curricular';
      pdfRowsMeta.push({
        isSubtotal: !!r.isSubtotal,
        isTotal,
        isExclusiveAee: !!r.isExclusiveAee,
        isSchoolSub: false
      });
      bodyRows.push([
        r.seriesLabel,
        String(r.parcialCount),
        String(r.integralCount),
        String(r.fromMultiCount),
        String(r.pcdCount),
        String(r.totalCount)
      ]);

      if (detailBySchool && hasMultipleSchools && !r.isSubtotal && !isTotal && r.schoolBreakdowns.length > 0) {
        r.schoolBreakdowns.forEach(sb => {
          pdfRowsMeta.push({
            isSubtotal: false,
            isTotal: false,
            isExclusiveAee: false,
            isSchoolSub: true
          });
          bodyRows.push([
            `    • ${sb.schoolName}`,
            String(sb.parcialCount),
            String(sb.integralCount),
            String(sb.fromMultiCount),
            String(sb.pcdCount),
            String(sb.totalCount)
          ]);
        });
      }
    });

    autoTable(doc, {
      startY,
      head: [['Etapa / Série (Ano)', 'Parcial (<35h)', 'Integral (35h+)', 'De Multi', 'Inclusão/PCD', 'Total Alunos']],
      body: bodyRows,
      theme: 'grid',
      styles: { fontSize: 8, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 82 },
        1: { halign: 'right', cellWidth: 20 },
        2: { halign: 'right', cellWidth: 22 },
        3: { halign: 'right', cellWidth: 18 },
        4: { halign: 'right', cellWidth: 20 },
        5: { halign: 'right', cellWidth: 20, fontStyle: 'bold' }
      },
      didParseCell: data => {
        if (data.section === 'body') {
          const meta = pdfRowsMeta[data.row.index];
          if (meta?.isTotal) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [219, 234, 254];
          } else if (meta?.isSubtotal) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [241, 245, 249];
          } else if (meta?.isExclusiveAee) {
            data.cell.styles.fillColor = [243, 232, 255];
          } else if (meta?.isSchoolSub) {
            data.cell.styles.fontSize = 7;
            data.cell.styles.textColor = [71, 85, 105];
            data.cell.styles.fillColor = [248, 250, 252];
          }
        }
      },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPdfFooter(doc);
    doc.save(`quantitativo_series_vertical_${year}.pdf`);
  };

  const handleExportHorizontalPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';

    let currentY = renderOfficialPdfHeader(
      doc,
      'QUANTITATIVO NUMÉRICO POR SÉRIE / ANO (HORIZONTAL — CONSOLIDADO + POR ESCOLA)',
      'landscape',
      summary.totalGeralCount
    );

    // Part 1: Consolidated Horizontal Strip
    const ht = summary.horizontalTotals;
    const consHead = [
      'Consolidado',
      'Creche',
      'Pré',
      '1º',
      '2º',
      '3º',
      '4º',
      '5º',
      '6º',
      '7º',
      '8º',
      '9º',
      'EJA 1º',
      'EJA 2º',
      ...(hasMultiSemSerie ? ['Multi*'] : []),
      ...(hasOutras ? ['Outras'] : []),
      ...(hasExclAee ? ['Excl. AEE'] : []),
      'Total Geral'
    ];
    const consRow = [
      'TOTAL DA REDE / SELEÇÃO',
      String(ht.creche),
      String(ht.preEscola),
      String(ht.ano1),
      String(ht.ano2),
      String(ht.ano3),
      String(ht.ano4),
      String(ht.ano5),
      String(ht.ano6),
      String(ht.ano7),
      String(ht.ano8),
      String(ht.ano9),
      String(ht.eja1),
      String(ht.eja2),
      ...(hasMultiSemSerie ? [String(ht.multiSemSerie)] : []),
      ...(hasOutras ? [String(ht.outras)] : []),
      ...(hasExclAee ? [String(ht.exclusiveAee)] : []),
      String(ht.totalGeral)
    ];

    doc.setFont(fontName, 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 58, 138);
    doc.text('1. QUADRO CONSOLIDADO HORIZONTAL (SÓ NÚMEROS)', 14, currentY + 2);
    currentY += 4;

    autoTable(doc, {
      startY: currentY,
      head: [consHead],
      body: [consRow],
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 2, halign: 'center' },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      columnStyles: {
        0: { halign: 'left', fontStyle: 'bold', cellWidth: 44 },
        [consHead.length - 1]: { fontStyle: 'bold', fillColor: [219, 234, 254] }
      },
      margin: { left: 14, right: 14 }
    });

    currentY = (doc as any).lastAutoTable.finalY + 7;

    // Part 2: Matrix by School x Series
    doc.setFont(fontName, 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('2. MATRIZ POR ESCOLA × SÉRIE / ANO (INCLUINDO MULTI EXTRAÍDOS)', 14, currentY);
    currentY += 2.5;

    const matrixHead = [
      'Unidade Escolar',
      'Creche',
      'Pré',
      '1º',
      '2º',
      '3º',
      '4º',
      '5º',
      '6º',
      '7º',
      '8º',
      '9º',
      'EJA',
      ...(hasMultiSemSerie ? ['Multi*'] : []),
      ...(hasOutras ? ['Outras'] : []),
      ...(hasExclAee ? ['AEE'] : []),
      'Total'
    ];

    const buildMatrixRowArr = (r: typeof ht) => [
      r.schoolName,
      String(r.creche),
      String(r.preEscola),
      String(r.ano1),
      String(r.ano2),
      String(r.ano3),
      String(r.ano4),
      String(r.ano5),
      String(r.ano6),
      String(r.ano7),
      String(r.ano8),
      String(r.ano9),
      String(r.eja1 + r.eja2),
      ...(hasMultiSemSerie ? [String(r.multiSemSerie)] : []),
      ...(hasOutras ? [String(r.outras)] : []),
      ...(hasExclAee ? [String(r.exclusiveAee)] : []),
      String(r.totalGeral)
    ];

    const matrixBody = [
      ...summary.schoolMatrixRows.map(buildMatrixRowArr),
      buildMatrixRowArr({ ...ht, schoolName: 'TOTAL GERAL CONSOLIDADO' })
    ];

    autoTable(doc, {
      startY: currentY,
      head: [matrixHead],
      body: matrixBody,
      theme: 'grid',
      styles: { fontSize: 7, font: fontName, cellPadding: 1.6, halign: 'center' },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
      columnStyles: {
        0: { halign: 'left', cellWidth: 62 },
        [matrixHead.length - 1]: { fontStyle: 'bold' }
      },
      didParseCell: data => {
        if (data.section === 'body' && data.row.index === matrixBody.length - 1) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [219, 234, 254];
        }
      },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPdfFooter(doc);
    doc.save(`quantitativo_series_horizontal_${year}.pdf`);
  };

  const handleExportExcel = () => {
    const verticalData = summary.verticalWithSubtotals.map(r => ({
      'Etapa / Série (Ano)': r.seriesLabel,
      'Parcial (<35h)': r.parcialCount,
      'Integral (35h+)': r.integralCount,
      'Vindos de Turma Multi': r.fromMultiCount,
      'Inclusão / PCD': r.pcdCount,
      'Total Alunos': r.totalCount
    }));

    const ht = summary.horizontalTotals;
    const mapMatrixObj = (r: typeof ht) => ({
      INEP: r.codigoInep || '-',
      Escola: r.schoolName,
      Creche: r.creche,
      'Pré-escola': r.preEscola,
      '1º Ano': r.ano1,
      '2º Ano': r.ano2,
      '3º Ano': r.ano3,
      '4º Ano': r.ano4,
      '5º Ano': r.ano5,
      '6º Ano': r.ano6,
      '7º Ano': r.ano7,
      '8º Ano': r.ano8,
      '9º Ano': r.ano9,
      'EJA 1º Seg.': r.eja1,
      'EJA 2º Seg.': r.eja2,
      ...(hasMultiSemSerie ? { 'Multi Sem Série*': r.multiSemSerie } : {}),
      ...(hasOutras ? { Outras: r.outras } : {}),
      ...(hasExclAee ? { 'Exclusivos AEE': r.exclusiveAee } : {}),
      'Total Curricular': r.totalCurricular,
      'Total Geral': r.totalGeral
    });

    const horizontalConsData = [mapMatrixObj(ht)];
    const schoolMatrixData = [
      ...summary.schoolMatrixRows.map(mapMatrixObj),
      mapMatrixObj(ht)
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(verticalData), 'Resumo Vertical');
    if (hasMultipleSchools) {
      const verticalBySchoolData: Array<Record<string, string | number>> = [];
      summary.verticalWithSubtotals.forEach(r => {
        verticalBySchoolData.push({
          'Etapa / Série (Ano)': r.seriesLabel,
          Escola: 'CONSOLIDADO',
          'Parcial (<35h)': r.parcialCount,
          'Integral (35h+)': r.integralCount,
          'Vindos de Turma Multi': r.fromMultiCount,
          'Inclusão / PCD': r.pcdCount,
          'Total Alunos': r.totalCount
        });
        if (!r.isSubtotal && r.seriesKey !== 'total_geral' && r.seriesKey !== 'total_curricular') {
          r.schoolBreakdowns.forEach(sb => {
            verticalBySchoolData.push({
              'Etapa / Série (Ano)': `  ↳ ${r.shortLabel}`,
              Escola: sb.schoolName,
              'Parcial (<35h)': sb.parcialCount,
              'Integral (35h+)': sb.integralCount,
              'Vindos de Turma Multi': sb.fromMultiCount,
              'Inclusão / PCD': sb.pcdCount,
              'Total Alunos': sb.totalCount
            });
          });
        }
      });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(verticalBySchoolData), 'Vertical Por Escola');
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(horizontalConsData), 'Horizontal Consolidado');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(schoolMatrixData), 'Matriz Por Escola');
    XLSX.writeFile(wb, `quantitativo_por_serie_ano_${year}.xlsx`);
  };

  const handleCopySummaryText = () => {
    const lines = [
      `QUANTITATIVO NUMÉRICO POR SÉRIE / ANO — ${schoolName} (${year})`,
      `(Inclui alunos de turmas Multi classificados em suas séries reais)`,
      `=============================================================`,
      ...summary.verticalWithSubtotals.map(r => {
        const prefix = r.isSubtotal ? '>> ' : '• ';
        const multiTxt = r.fromMultiCount > 0 && !r.isSubtotal ? ` [inclui ${r.fromMultiCount} de Multi]` : '';
        return `${prefix}${r.seriesLabel}: ${r.totalCount}${multiTxt}`;
      })
    ];
    navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const openRowStudents = (row: SeriesNumericRow) => {
    if (!onOpenStudentsDrilldown) return;
    onOpenStudentsDrilldown(
      `${row.seriesLabel} (${row.totalCount} alunos)`,
      `${schoolName} • Censo ${year} • Parcial: ${row.parcialCount} | Integral 35h+: ${row.integralCount}${row.fromMultiCount > 0 ? ` | Vindos de Multi: ${row.fromMultiCount}` : ''}`,
      row.students
    );
  };

  const ht = summary.horizontalTotals;

  const horizontalBlocks = [
    { key: 'creche', label: 'Creche', count: ht.creche, color: 'bg-sky-50 border-sky-200 text-sky-900' },
    { key: 'pre_escola', label: 'Pré-escola', count: ht.preEscola, color: 'bg-sky-50 border-sky-200 text-sky-900' },
    { key: 'ano_1', label: '1º Ano', count: ht.ano1, color: 'bg-indigo-50 border-indigo-200 text-indigo-900' },
    { key: 'ano_2', label: '2º Ano', count: ht.ano2, color: 'bg-indigo-50 border-indigo-200 text-indigo-900' },
    { key: 'ano_3', label: '3º Ano', count: ht.ano3, color: 'bg-indigo-50 border-indigo-200 text-indigo-900' },
    { key: 'ano_4', label: '4º Ano', count: ht.ano4, color: 'bg-indigo-50 border-indigo-200 text-indigo-900' },
    { key: 'ano_5', label: '5º Ano', count: ht.ano5, color: 'bg-indigo-50 border-indigo-200 text-indigo-900' },
    { key: 'ano_6', label: '6º Ano', count: ht.ano6, color: 'bg-blue-50 border-blue-200 text-blue-900' },
    { key: 'ano_7', label: '7º Ano', count: ht.ano7, color: 'bg-blue-50 border-blue-200 text-blue-900' },
    { key: 'ano_8', label: '8º Ano', count: ht.ano8, color: 'bg-blue-50 border-blue-200 text-blue-900' },
    { key: 'ano_9', label: '9º Ano', count: ht.ano9, color: 'bg-blue-50 border-blue-200 text-blue-900' },
    { key: 'eja_1', label: 'EJA 1º Seg.', count: ht.eja1, color: 'bg-amber-50 border-amber-200 text-amber-900' },
    { key: 'eja_2', label: 'EJA 2º Seg.', count: ht.eja2, color: 'bg-amber-50 border-amber-200 text-amber-900' },
    ...(hasMultiSemSerie ? [{ key: 'multi_sem_serie', label: 'Multi*', count: ht.multiSemSerie, color: 'bg-amber-50 border-amber-300 text-amber-950' }] : []),
    ...(hasOutras ? [{ key: 'outras', label: 'Outras', count: ht.outras, color: 'bg-slate-50 border-slate-300 text-slate-800' }] : []),
    ...(hasExclAee ? [{ key: 'exclusivos_aee', label: 'Excl. AEE', count: ht.exclusiveAee, color: 'bg-purple-50 border-purple-200 text-purple-900' }] : [])
  ];

  const getBucketStudentsForHorizontalCell = (key: string): StudentRecord[] => {
    if (key === 'pre_escola') {
      return summary.verticalRows
        .filter(r => r.seriesKey === 'pre_1' || r.seriesKey === 'pre_2' || r.seriesKey === 'pre_geral')
        .flatMap(r => r.students);
    }
    if (key === 'multi_sem_serie') {
      return summary.verticalRows
        .filter(r => r.seriesKey === 'fund_multi_sem_serie' || r.seriesKey === 'fund_finais_multi_sem_serie')
        .flatMap(r => r.students);
    }
    if (key === 'outras') {
      return summary.verticalRows
        .filter(r => r.seriesKey === 'outras' || r.seriesKey === 'fund_iniciais_sem_serie' || r.seriesKey === 'fund_finais_sem_serie')
        .flatMap(r => r.students);
    }
    if (key === 'exclusivos_aee') {
      return summary.verticalWithSubtotals.find(r => r.seriesKey === 'exclusivos_aee')?.students || [];
    }
    return summary.verticalRows.find(r => r.seriesKey === key)?.students || [];
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl border border-indigo-200 shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
              Quantitativo Numérico por Série / Ano (Só Números)
            </h3>
            <p className="text-xs text-slate-500">
              Totais exatos por série (Creche, Pré, 1º ao 9º Ano, EJA), <strong className="text-indigo-700">extraindo alunos de turmas Multi para sua série real</strong> sem usar a idade.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Vertical / Horizontal Switcher */}
          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => setLayoutMode('vertical')}
              className={`px-2.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                layoutMode === 'vertical'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Rows3 className="w-3.5 h-3.5 text-indigo-600" />
              <span>Vertical</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('horizontal')}
              className={`px-2.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                layoutMode === 'horizontal'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>Horizontal</span>
            </button>
          </div>

          {/* Detalhar por Escola Toggle (visível quando há 2+ escolas selecionadas) */}
          {hasMultipleSchools && (
            <button
              type="button"
              onClick={() => setDetailBySchool(prev => !prev)}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-all cursor-pointer flex items-center gap-2 ${
                detailBySchool
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                  : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
              title="Quando ativo, detalha cada série escola por escola na visão Vertical e exibe a Matriz Por Escola na visão Horizontal"
            >
              <Building2 className={`w-3.5 h-3.5 ${detailBySchool ? 'text-white' : 'text-indigo-600'}`} />
              <span>Detalhar por Escola ({summary.schoolMatrixRows.length})</span>
              <span
                className={`px-1.5 py-0.2 rounded text-[10px] font-black ${
                  detailBySchool ? 'bg-indigo-400 text-white' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {detailBySchool ? 'ON' : 'OFF'}
              </span>
            </button>
          )}

          {/* Export Buttons */}
          <button
            type="button"
            onClick={handleExportVerticalPDF}
            className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1 cursor-pointer shadow-2xs transition"
            title="Baixar Relatório Numérico Vertical em PDF (Retrato)"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>PDF Vertical</span>
          </button>

          <button
            type="button"
            onClick={handleExportHorizontalPDF}
            className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1 cursor-pointer shadow-2xs transition"
            title="Baixar Relatório Numérico Horizontal (Consolidado + Matriz por Escola) em PDF (Paisagem)"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>PDF Horizontal</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1 cursor-pointer shadow-2xs transition"
            title="Baixar Excel com abas Vertical, Horizontal Consolidado e Matriz por Escola"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={handleCopySummaryText}
            className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-extrabold flex items-center gap-1 cursor-pointer shadow-2xs transition"
            title="Copiar resumo numérico por série"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-slate-300" />}
            <span>{copied ? 'Copiado!' : 'Copiar'}</span>
          </button>
        </div>
      </div>

      {/* Warning if older saved Multi students lack Etapa de Vínculo */}
      {summary.multiWithoutGradeCount > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950">
          <div className="flex items-start sm:items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <span className="font-extrabold">
                {summary.multiWithoutGradeCount} alunos de turmas Multi ainda estão sem a série individual salva:
              </span>{' '}
              como eles foram importados antes desta atualização, basta reimportar os arquivos CSV/Excel dessas escolas para separá-los automaticamente no 1º ao 5º Ano pela coluna{' '}
              <em>"Etapa de vínculo do(a) aluno(a)"</em>. (Eles não são mais jogados para séries erradas pela idade.)
            </div>
          </div>
          {onOpenStudentsDrilldown && (
            <button
              type="button"
              onClick={() =>
                onOpenStudentsDrilldown(
                  `Alunos Multi sem Série Individual Salva (${summary.multiWithoutGradeCount})`,
                  'Reimporte a planilha dessas escolas para preencher a coluna "Etapa de vínculo do(a) aluno(a)"',
                  summary.multiWithoutGradeStudents
                )
              }
              className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-extrabold shrink-0 cursor-pointer transition"
            >
              Ver {summary.multiWithoutGradeCount} alunos
            </button>
          )}
        </div>
      )}

      {/* Quick Series Filter Bar */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1">
          <label className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5 shrink-0">
            <Filter className="w-3.5 h-3.5 text-indigo-600" />
            <span>Filtrar Série / Ano Específico:</span>
          </label>
          <select
            value={effectiveSelectedSeriesKey}
            onChange={e => setSelectedSeriesKey(e.target.value)}
            className="w-full sm:max-w-md px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="TODAS">Todas as Séries e Etapas ({summary.totalGeralCount} alunos)</option>
            {summary.verticalRows.map(r => (
              <option key={r.seriesKey} value={r.seriesKey}>
                {r.seriesLabel} — {r.totalCount} alunos{r.fromMultiCount > 0 ? ` (${r.fromMultiCount} de Multi)` : ''}
              </option>
            ))}
          </select>
        </div>

        {selectedRow ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 bg-indigo-100 text-indigo-900 rounded-lg text-xs font-black">
              Total: {selectedRow.totalCount} alunos
            </span>
            {selectedRow.fromMultiCount > 0 && (
              <span className="px-2 py-1 bg-violet-100 text-violet-900 rounded-lg text-[11px] font-bold">
                {selectedRow.fromMultiCount} vindos de Multi
              </span>
            )}
            {onOpenStudentsDrilldown && (
              <button
                type="button"
                onClick={() => openRowStudents(selectedRow)}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Ver Lista Nominal ({selectedRow.totalCount})</span>
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-600">
            <span>
              Curricular: <strong className="text-slate-900">{summary.totalCurricularCount}</strong>
            </span>
            {summary.exclusiveAeeCount > 0 && (
              <span>
                • Exclusivos AEE: <strong className="text-purple-700">{summary.exclusiveAeeCount}</strong>
              </span>
            )}
            {summary.totalFromMultiWithGradeCount > 0 && (
              <span>
                • Em Turmas Multi classificados por série:{' '}
                <strong className="text-indigo-700">{summary.totalFromMultiWithGradeCount}</strong>
              </span>
            )}
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* VIEW A: VERTICAL (LISTA POR SÉRIE / ANO)                              */}
      {/* ===================================================================== */}
      {layoutMode === 'vertical' && (
        <div className="overflow-x-auto border border-slate-200 rounded-2xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-900 text-white uppercase text-[11px] font-extrabold">
                <th className="py-3 px-4">Etapa / Série (Ano Escolar)</th>
                <th className="py-3 px-3 text-right">Parcial (&lt;35h)</th>
                <th className="py-3 px-3 text-right">Integral (35h+)</th>
                <th className="py-3 px-3 text-right">Vindos de Multi</th>
                <th className="py-3 px-3 text-right">Inclusão / PCD</th>
                <th className="py-3 px-4 text-right">Total Alunos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {displayedVerticalRows.map(row => {
                const isTotalRow = row.seriesKey === 'total_geral' || row.seriesKey === 'total_curricular';
                const showSchoolSubRows =
                  detailBySchool &&
                  hasMultipleSchools &&
                  !row.isSubtotal &&
                  !isTotalRow &&
                  row.schoolBreakdowns.length > 0;

                return (
                  <React.Fragment key={row.seriesKey}>
                    <tr
                      className={
                        isTotalRow
                          ? 'bg-blue-50/90 font-black text-slate-950'
                          : row.isSubtotal
                          ? 'bg-slate-100 font-extrabold text-slate-900'
                          : row.isExclusiveAee
                          ? 'bg-purple-50/60 hover:bg-purple-50 text-purple-950 font-bold'
                          : row.isMultiWithoutGrade
                          ? 'bg-amber-50/60 hover:bg-amber-50 text-amber-950'
                          : 'hover:bg-blue-50/40 transition-colors'
                      }
                    >
                      <td className="py-2.5 px-4">
                        <span className={row.isSubtotal || isTotalRow ? 'font-black' : 'font-bold text-slate-900'}>
                          {row.seriesLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 font-semibold">
                        {row.parcialCount}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-emerald-700 font-bold">
                        {row.integralCount}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold">
                        {row.fromMultiCount > 0 ? (
                          <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-900">
                            {row.fromMultiCount}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-purple-700 font-bold">
                        {row.pcdCount}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openRowStudents(row)}
                          className={`px-3 py-1 rounded-lg font-black tabular-nums cursor-pointer transition shadow-2xs ${
                            isTotalRow
                              ? 'bg-slate-900 hover:bg-slate-800 text-white'
                              : row.isSubtotal
                              ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                              : 'bg-blue-600 hover:bg-blue-700 text-white'
                          }`}
                          title={`Clique para listar os ${row.totalCount} alunos de ${row.seriesLabel}`}
                        >
                          {row.totalCount}
                        </button>
                      </td>
                    </tr>

                    {showSchoolSubRows &&
                      row.schoolBreakdowns.map(sb => (
                        <tr
                          key={`${row.seriesKey}::${sb.schoolName}`}
                          className="bg-slate-50/75 hover:bg-indigo-50/50 text-[11px] text-slate-700 transition-colors"
                        >
                          <td className="py-1.5 pl-8 pr-4">
                            <span className="text-indigo-500 font-bold mr-1.5">↳</span>
                            <span className="font-semibold text-slate-800">{sb.schoolName}</span>
                            {sb.codigoInep && (
                              <span className="ml-2 text-[9.5px] text-slate-400 font-medium">
                                INEP: {sb.codigoInep}
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-3 text-right tabular-nums text-slate-600">
                            {sb.parcialCount}
                          </td>
                          <td className="py-1.5 px-3 text-right tabular-nums text-emerald-700/90 font-semibold">
                            {sb.integralCount}
                          </td>
                          <td className="py-1.5 px-3 text-right tabular-nums">
                            {sb.fromMultiCount > 0 ? (
                              <span className="px-1.5 py-0.2 rounded bg-violet-100/80 text-violet-800 font-bold">
                                {sb.fromMultiCount}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                          <td className="py-1.5 px-3 text-right tabular-nums text-purple-700/90">
                            {sb.pcdCount}
                          </td>
                          <td className="py-1.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                onOpenStudentsDrilldown &&
                                onOpenStudentsDrilldown(
                                  `${row.seriesLabel} — ${sb.schoolName} (${sb.totalCount} alunos)`,
                                  `Censo ${year} • Parcial: ${sb.parcialCount} | Integral 35h+: ${sb.integralCount}${sb.fromMultiCount > 0 ? ` | De Multi: ${sb.fromMultiCount}` : ''}`,
                                  sb.students
                                )
                              }
                              className="px-2.5 py-0.5 rounded-md bg-slate-200 hover:bg-indigo-600 text-slate-900 hover:text-white font-extrabold tabular-nums cursor-pointer transition"
                              title={`Clique para listar os ${sb.totalCount} alunos de ${row.shortLabel} em ${sb.schoolName}`}
                            >
                              {sb.totalCount}
                            </button>
                          </td>
                        </tr>
                      ))}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW B: HORIZONTAL (1. CONSOLIDADO EM CIMA + 2. MATRIZ POR ESCOLA)   */}
      {/* ===================================================================== */}
      {layoutMode === 'horizontal' && (
        <div className="space-y-5">
          {/* 1. Consolidado Horizontal */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                1. Consolidado Horizontal (Todas as Séries Lado a Lado)
              </h4>
              <span className="text-[11px] font-bold text-slate-500">
                Clique em qualquer número para abrir a relação nominal
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-14 gap-2">
              {horizontalBlocks.map(b => {
                const list = getBucketStudentsForHorizontalCell(b.key);
                return (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() =>
                      onOpenStudentsDrilldown &&
                      onOpenStudentsDrilldown(
                        `${b.label} — Consolidado (${b.count} alunos)`,
                        `${schoolName} • Censo ${year}`,
                        list
                      )
                    }
                    className={`p-2.5 rounded-xl border text-center transition-all hover:shadow-xs cursor-pointer ${b.color}`}
                  >
                    <span className="block text-[10px] font-extrabold uppercase tracking-tight opacity-80">
                      {b.label}
                    </span>
                    <span className="block text-xl font-black tabular-nums mt-0.5">{b.count}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() =>
                  onOpenStudentsDrilldown &&
                  onOpenStudentsDrilldown(
                    `Total Geral Consolidado (${ht.totalGeral} alunos)`,
                    `${schoolName} • Censo ${year}`,
                    ht.students
                  )
                }
                className="p-2.5 rounded-xl border border-slate-900 bg-slate-900 hover:bg-slate-800 text-white text-center transition-all cursor-pointer shadow-xs"
              >
                <span className="block text-[10px] font-extrabold uppercase tracking-tight text-slate-300">
                  Total Geral
                </span>
                <span className="block text-xl font-black tabular-nums mt-0.5">{ht.totalGeral}</span>
              </button>
            </div>
          </div>

          {/* 2. Matriz Horizontal Por Escola x Série */}
          {(!hasMultipleSchools || detailBySchool) ? (
          <div className="space-y-2">
            <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">
              2. Matriz Por Escola × Série / Ano (Inclui Alunos de Turmas Multi)
            </h4>

            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-center border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-900 text-white uppercase font-extrabold">
                    <th className="py-2.5 px-3 text-left min-w-[200px] sticky left-0 bg-slate-900 z-10">
                      Unidade Escolar
                    </th>
                    <th className="py-2.5 px-2">Creche</th>
                    <th className="py-2.5 px-2">Pré</th>
                    <th className="py-2.5 px-2 bg-indigo-950/60">1º</th>
                    <th className="py-2.5 px-2 bg-indigo-950/60">2º</th>
                    <th className="py-2.5 px-2 bg-indigo-950/60">3º</th>
                    <th className="py-2.5 px-2 bg-indigo-950/60">4º</th>
                    <th className="py-2.5 px-2 bg-indigo-950/60">5º</th>
                    <th className="py-2.5 px-2 bg-blue-950/60">6º</th>
                    <th className="py-2.5 px-2 bg-blue-950/60">7º</th>
                    <th className="py-2.5 px-2 bg-blue-950/60">8º</th>
                    <th className="py-2.5 px-2 bg-blue-950/60">9º</th>
                    <th className="py-2.5 px-2">EJA</th>
                    {hasMultiSemSerie && <th className="py-2.5 px-2 bg-amber-900/70">Multi*</th>}
                    {hasOutras && <th className="py-2.5 px-2">Outras</th>}
                    {hasExclAee && <th className="py-2.5 px-2 bg-purple-900/70">AEE</th>}
                    <th className="py-2.5 px-3 bg-slate-800">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {summary.schoolMatrixRows.map(sch => (
                    <tr key={sch.schoolName} className="hover:bg-blue-50/40 transition-colors">
                      <td className="py-2 px-3 text-left font-bold text-slate-900 sticky left-0 bg-white z-10 border-r border-slate-100">
                        <div>{sch.schoolName}</div>
                        {sch.codigoInep && (
                          <span className="text-[9.5px] text-slate-400 font-semibold">INEP: {sch.codigoInep}</span>
                        )}
                      </td>
                      <td className="py-2 px-2 tabular-nums">{sch.creche || <span className="text-slate-300">0</span>}</td>
                      <td className="py-2 px-2 tabular-nums">{sch.preEscola || <span className="text-slate-300">0</span>}</td>
                      <td className="py-2 px-2 tabular-nums">{sch.ano1 || <span className="text-slate-300">0</span>}</td>
                      <td className="py-2 px-2 tabular-nums">{sch.ano2 || <span className="text-slate-300">0</span>}</td>
                      <td className="py-2 px-2 tabular-nums">{sch.ano3 || <span className="text-slate-300">0</span>}</td>
                      <td className="py-2 px-2 tabular-nums">{sch.ano4 || <span className="text-slate-300">0</span>}</td>
                      <td className="py-2 px-2 tabular-nums">{sch.ano5 || <span className="text-slate-300">0</span>}</td>
                      <td className="py-2 px-2 tabular-nums">{sch.ano6 || <span className="text-slate-300">0</span>}</td>
                      <td className="py-2 px-2 tabular-nums">{sch.ano7 || <span className="text-slate-300">0</span>}</td>
                      <td className="py-2 px-2 tabular-nums">{sch.ano8 || <span className="text-slate-300">0</span>}</td>
                      <td className="py-2 px-2 tabular-nums">{sch.ano9 || <span className="text-slate-300">0</span>}</td>
                      <td className="py-2 px-2 tabular-nums">
                        {sch.eja1 + sch.eja2 || <span className="text-slate-300">0</span>}
                      </td>
                      {hasMultiSemSerie && (
                        <td className="py-2 px-2 tabular-nums font-bold text-amber-700">
                          {sch.multiSemSerie || <span className="text-slate-300">0</span>}
                        </td>
                      )}
                      {hasOutras && (
                        <td className="py-2 px-2 tabular-nums">{sch.outras || <span className="text-slate-300">0</span>}</td>
                      )}
                      {hasExclAee && (
                        <td className="py-2 px-2 tabular-nums font-bold text-purple-700">
                          {sch.exclusiveAee || <span className="text-slate-300">0</span>}
                        </td>
                      )}
                      <td className="py-2 px-3 bg-slate-50 font-black">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenStudentsDrilldown &&
                            onOpenStudentsDrilldown(
                              `${sch.schoolName} (${sch.totalGeral} alunos)`,
                              `Detalhamento completo por série/ano — Censo ${year}`,
                              sch.students
                            )
                          }
                          className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-black tabular-nums cursor-pointer"
                        >
                          {sch.totalGeral}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-blue-50 font-black text-slate-950 border-t-2 border-blue-200">
                    <td className="py-2.5 px-3 text-left sticky left-0 bg-blue-50 z-10">
                      TOTAL GERAL CONSOLIDADO
                    </td>
                    <td className="py-2.5 px-2 tabular-nums">{ht.creche}</td>
                    <td className="py-2.5 px-2 tabular-nums">{ht.preEscola}</td>
                    <td className="py-2.5 px-2 tabular-nums">{ht.ano1}</td>
                    <td className="py-2.5 px-2 tabular-nums">{ht.ano2}</td>
                    <td className="py-2.5 px-2 tabular-nums">{ht.ano3}</td>
                    <td className="py-2.5 px-2 tabular-nums">{ht.ano4}</td>
                    <td className="py-2.5 px-2 tabular-nums">{ht.ano5}</td>
                    <td className="py-2.5 px-2 tabular-nums">{ht.ano6}</td>
                    <td className="py-2.5 px-2 tabular-nums">{ht.ano7}</td>
                    <td className="py-2.5 px-2 tabular-nums">{ht.ano8}</td>
                    <td className="py-2.5 px-2 tabular-nums">{ht.ano9}</td>
                    <td className="py-2.5 px-2 tabular-nums">{ht.eja1 + ht.eja2}</td>
                    {hasMultiSemSerie && (
                      <td className="py-2.5 px-2 tabular-nums text-amber-800">{ht.multiSemSerie}</td>
                    )}
                    {hasOutras && <td className="py-2.5 px-2 tabular-nums">{ht.outras}</td>}
                    {hasExclAee && (
                      <td className="py-2.5 px-2 tabular-nums text-purple-800">{ht.exclusiveAee}</td>
                    )}
                    <td className="py-2.5 px-3 bg-slate-900 text-white tabular-nums">{ht.totalGeral}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
          ) : (
            <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Mostrando apenas o <strong>Consolidado Horizontal</strong>. Ative <strong>"Detalhar por Escola"</strong> para visualizar a matriz completa das {summary.schoolMatrixRows.length} escolas.
              </span>
              <button
                type="button"
                onClick={() => setDetailBySchool(true)}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-extrabold cursor-pointer shrink-0 transition"
              >
                Exibir Matriz das {summary.schoolMatrixRows.length} Escolas
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
