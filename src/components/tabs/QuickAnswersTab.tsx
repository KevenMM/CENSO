import React, { useState, useMemo, useEffect } from 'react';
import { StudentRecord, TeacherRecord, ClassRecord, ReportHeaderConfig } from '../../types';
import { fixMojibake, fixMojibakeDeep } from '../../utils/csvParser';
import { hasAEE, isInclusaoGeral } from '../../utils/pcdUtils';
import { getTeacherSituacaoCategory } from '../../utils/teacherUtils';
import { cleanTurmaNameForMatch, getDeduplicatedTeachers } from '../../utils/teacherSubjectUtils';
import {
  buildStageModalitiesSummary,
  buildSeriesNumericSummary,
  formatOfficialSummaryText,
  sortStudentsBySchoolTurmaName,
  resolveContextSchoolHeader
} from '../../utils/stageModalitiesSummaryUtils';
import { analyzeIntegralAndComplementar, isClassAEE } from '../../utils/integralComplementarUtils';
import { OfficialStageModalitiesPanel } from '../OfficialStageModalitiesPanel';
import { SeriesNumericReportPanel } from '../SeriesNumericReportPanel';
import { InteractiveDrilldownModal } from '../InteractiveDrilldownModal';
import { ReportHeaderConfigModal, DEFAULT_HEADER_CONFIG } from '../ReportHeaderConfigModal';
import { 
  FileText, 
  Copy, 
  Check, 
  HeartHandshake, 
  Bus, 
  GraduationCap, 
  FileSpreadsheet, 
  FileType, 
  Users,
  Compass,
  Clock,
  Sparkles,
  Layers,
  PenTool,
  Save,
  ChevronDown,
  ChevronUp,
  Printer
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';

export type BurocraciaReportKey =
  | 'quadro_oficial'
  | 'series_vertical'
  | 'series_horizontal'
  | 'aee'
  | 'transporte'
  | 'saeb'
  | 'docentes'
  | 'sexo'
  | 'zona'
  | 'integral'
  | 'dossie_completo';

interface QuickAnswersTabProps {
  students: StudentRecord[];
  teachers: TeacherRecord[];
  teachersBySchool?: TeacherRecord[];
  classes: ClassRecord[];
  schoolName: string;
  year: string;
  headerConfig?: ReportHeaderConfig;
  onUpdateHeaderConfig?: (newConfig: ReportHeaderConfig) => void;
}

function formatCPF(cpfRaw?: string): string {
  const trimmed = (cpfRaw || '').trim();
  if (!trimmed || trimmed === 'Não informado' || trimmed === 'ND' || trimmed === '-' || trimmed === '--') return '-';
  const clean = trimmed.replace(/\D/g, '');
  if (clean.length === 11) {
    return `${clean.slice(0, 3)}.${clean.slice(3, 6)}.${clean.slice(6, 9)}-${clean.slice(9, 11)}`;
  }
  return trimmed;
}

function normalizeSimple(text?: string): string {
  return (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function formatWeeklyHoursLabel(hours?: number): string {
  if (hours === undefined || hours === null || !Number.isFinite(hours)) return '35h';
  const wholeHours = Math.floor(hours);
  const mins = Math.round((hours - wholeHours) * 60);
  if (mins === 60) return `${wholeHours + 1}h`;
  if (mins > 0) return `${wholeHours}h${String(mins).padStart(2, '0')}`;
  return `${wholeHours}h`;
}

function isValidPosGrad(pos?: string): boolean {
  const norm = normalizeSimple(pos);
  if (!norm || norm === '-' || norm === '--' || norm === 'nd') return false;
  return !(
    norm === 'nao' ||
    norm.startsWith('nao possui') ||
    norm.startsWith('nao tem') ||
    norm.startsWith('nao informado') ||
    norm.startsWith('nenhum') ||
    norm.startsWith('sem pos')
  );
}

function getTeacherTurmasLabel(t: TeacherRecord): string {
  const set = new Set<string>();
  t.turmaCompPairs?.forEach(p => {
    if (p.turma && p.turma.trim() && p.turma.trim() !== '-') set.add(p.turma.trim());
  });
  t.allTurmas?.forEach((at: any) => {
    const nm = typeof at === 'string' ? at : at?.nomeTurma;
    if (nm && nm.trim() && nm.trim() !== '-') set.add(nm.trim());
  });
  if (set.size === 0 && t.nomeTurma && t.nomeTurma.trim() && t.nomeTurma.trim() !== '-') {
    set.add(t.nomeTurma.trim());
  }
  return Array.from(set).join(', ') || '-';
}

function studentMatchesClass(s: StudentRecord, c: ClassRecord): boolean {
  const cSchool = normalizeSimple(c.schoolName);
  const sSchool = normalizeSimple(s.schoolName);
  const sameSchool = !cSchool || !sSchool || cSchool === sSchool;
  const cCode = (c.codigoTurma || '').trim();
  const cName = cleanTurmaNameForMatch(c.nomeTurma);

  if (cCode && s.codigoTurma && s.codigoTurma.trim() === cCode) return true;
  if (sameSchool && cName && cleanTurmaNameForMatch(s.nomeTurma) === cName) return true;
  return Boolean(
    s.allTurmas?.some(t => {
      if (cCode && t.codigoTurma && t.codigoTurma.trim() === cCode) return true;
      return sameSchool && cName && cleanTurmaNameForMatch(t.nomeTurma) === cName;
    })
  );
}

export const QuickAnswersTab: React.FC<QuickAnswersTabProps> = ({
  students: rawStudents,
  teachers: rawTeachers,
  teachersBySchool: rawTeachersBySchool,
  classes: rawClasses,
  schoolName: rawSchoolName,
  year,
  headerConfig,
  onUpdateHeaderConfig
}) => {
  const schoolName = useMemo(() => fixMojibake(rawSchoolName), [rawSchoolName]);
  const cleanRawStudents = useMemo(() => fixMojibakeDeep(rawStudents), [rawStudents]);
  const cleanRawTeachers = useMemo(() => fixMojibakeDeep(rawTeachers), [rawTeachers]);
  const cleanRawTeachersBySchool = useMemo(
    () => (rawTeachersBySchool && rawTeachersBySchool.length > 0 ? fixMojibakeDeep(rawTeachersBySchool) : []),
    [rawTeachersBySchool]
  );
  const classes = useMemo(() => {
    const fixed = fixMojibakeDeep(rawClasses);
    const map = new Map<string, ClassRecord>();
    fixed.forEach(c => {
      const code = (c.codigoTurma || '').trim();
      const key = code
        ? `code:${code}`
        : `name:${normalizeSimple(c.schoolName)}|${cleanTurmaNameForMatch(c.nomeTurma)}`;
      if (!map.has(key)) map.set(key, c);
    });
    return Array.from(map.values()).sort((a, b) => {
      const sA = (a.schoolName || '').trim();
      const sB = (b.schoolName || '').trim();
      if (sA !== sB) return sA.localeCompare(sB, 'pt-BR');
      return (a.nomeTurma || '').trim().localeCompare((b.nomeTurma || '').trim(), 'pt-BR', { numeric: true });
    });
  }, [rawClasses]);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [teacherReportMode, setTeacherReportMode] = useState<'por_escola' | 'cpf_unico'>('por_escola');
  const [selectedReportKey, setSelectedReportKey] = useState<BurocraciaReportKey>('quadro_oficial');
  const [showHeaderFooterEditor, setShowHeaderFooterEditor] = useState<boolean>(false);
  const [isHeaderModalOpen, setIsHeaderModalOpen] = useState<boolean>(false);
  const [savedNotice, setSavedNotice] = useState<boolean>(false);
  const [draftHeader, setDraftHeader] = useState<ReportHeaderConfig>(() => ({
    ...DEFAULT_HEADER_CONFIG,
    ...headerConfig,
    signatures: headerConfig?.signatures?.length ? headerConfig.signatures : DEFAULT_HEADER_CONFIG.signatures
  }));

  useEffect(() => {
    setDraftHeader({
      ...DEFAULT_HEADER_CONFIG,
      ...headerConfig,
      signatures: headerConfig?.signatures?.length ? headerConfig.signatures : DEFAULT_HEADER_CONFIG.signatures
    });
  }, [headerConfig]);

  const effectiveHeaderConfig = draftHeader;
  const [drilldownModal, setDrilldownModal] = useState<{
    isOpen: boolean;
    title: string;
    subtitle?: string;
    type: 'alunos' | 'profissionais' | 'turmas';
    students?: StudentRecord[];
    classes?: ClassRecord[];
  }>({
    isOpen: false,
    title: '',
    type: 'alunos',
    students: []
  });

  // Sort students universally by Escola > Turma > Nome do Aluno
  const students = useMemo(
    () => sortStudentsBySchoolTurmaName(cleanRawStudents),
    [cleanRawStudents]
  );

  // Sort teachers (CPF Único) by Escola > Turma > Nome do Professor
  const teachersUnique = useMemo(
    () =>
      getDeduplicatedTeachers(cleanRawTeachers).sort((a, b) => {
        const sA = (a.schoolName || '').trim();
        const sB = (b.schoolName || '').trim();
        if (sA !== sB) return sA.localeCompare(sB, 'pt-BR');
        const tA = (a.nomeTurma || '').trim();
        const tB = (b.nomeTurma || '').trim();
        if (tA !== tB) return tA.localeCompare(tB, 'pt-BR', { numeric: true });
        return (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
      }),
    [cleanRawTeachers]
  );

  // Sort teachersBySchool (Por Escola - 1 por vínculo em cada escola) by Escola > Turma > Nome do Professor
  const teachersBySchoolSorted = useMemo(() => {
    const source = cleanRawTeachersBySchool.length > 0 ? cleanRawTeachersBySchool : cleanRawTeachers;
    const bySchoolMap = new Map<string, TeacherRecord[]>();
    source.forEach(t => {
      const sKey = normalizeSimple(t.schoolName || schoolName || 'UNIDADE ESCOLAR');
      const arr = bySchoolMap.get(sKey) || [];
      arr.push(t);
      bySchoolMap.set(sKey, arr);
    });
    const dedupedPerSchool = Array.from(bySchoolMap.values()).flatMap(group => getDeduplicatedTeachers(group));
    return dedupedPerSchool.sort((a, b) => {
      const sA = (a.schoolName || '').trim();
      const sB = (b.schoolName || '').trim();
      if (sA !== sB) return sA.localeCompare(sB, 'pt-BR');
      const tA = (a.nomeTurma || '').trim();
      const tB = (b.nomeTurma || '').trim();
      if (tA !== tB) return tA.localeCompare(tB, 'pt-BR', { numeric: true });
      return (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
    });
  }, [cleanRawTeachersBySchool, cleanRawTeachers, schoolName]);

  const teachers = teacherReportMode === 'por_escola' ? teachersBySchoolSorted : teachersUnique;

  const stageSummary = useMemo(
    () => buildStageModalitiesSummary(classes, students, teachersUnique),
    [classes, students, teachersUnique]
  );

  const stageSummaryText = useMemo(
    () => formatOfficialSummaryText(stageSummary, schoolName, year),
    [stageSummary, schoolName, year]
  );

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Helper for XLSX export
  const exportXLSX = (data: any[], fileName: string, sheetName: string = 'Relatorio') => {
    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
    XLSX.writeFile(workbook, `${fileName}.xlsx`);
  };

  // Helper for CSV export
  const exportCSV = (data: any[], fileName: string) => {
    const csv = Papa.unparse(data, { delimiter: ';', header: true });
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `${fileName}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const saveDraftHeaderConfig = () => {
    if (onUpdateHeaderConfig) {
      onUpdateHeaderConfig(draftHeader);
    }
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  // Helper to draw PDF header banner with smart school resolution & user customization
  const renderPdfHeader = (
    doc: jsPDF, 
    title: string, 
    itemCount: number,
    recordsForContext?: Array<{ schoolName?: string; codigoInep?: string }>,
    orientation: 'portrait' | 'landscape' = 'portrait'
  ): number => {
    const pageWidth = orientation === 'landscape' ? 297 : 210;
    const centerX = pageWidth / 2;
    const rightMargin = pageWidth - 14;
    const cfg = effectiveHeaderConfig;
    const fontName = cfg?.fontFamily === 'times' ? 'times' : cfg?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const baseSize = cfg?.fontSize === '12' ? 11 : cfg?.fontSize === '10' ? 9 : 10;

    const ctx = resolveContextSchoolHeader(recordsForContext || students, schoolName);
    const line1 = cfg?.line1 || 'ESTADO DE ALAGOAS';
    const line2 = cfg?.line2 || 'PREFEITURA MUNICIPAL DE PORTO DE PEDRAS';
    const line3 = cfg?.line3 || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO';
    const line4 = cfg?.line4 || `CENSO ESCOLAR - ${year}`;
    const line5 = (cfg?.line5 || '').trim()
      ? cfg.line5.trim()
      : ctx.displayHeaderLine;

    doc.setFont(fontName, 'bold');
    doc.setFontSize(baseSize);
    doc.setTextColor(15, 23, 42);

    const startY = 12;

    if (cfg?.leftLogoUrl) {
      try { doc.addImage(cfg.leftLogoUrl, 'PNG', 14, startY, 16, 16); } catch (e) {}
    }

    if (cfg?.rightLogoUrl) {
      try { doc.addImage(cfg.rightLogoUrl, 'PNG', rightMargin - 16, startY, 16, 16); } catch (e) {}
    }

    doc.text(line1, centerX, startY, { align: 'center' });
    doc.text(line2, centerX, startY + 4.5, { align: 'center' });
    doc.setFontSize(baseSize - 1);
    doc.text(line3, centerX, startY + 9, { align: 'center' });
    doc.setTextColor(30, 58, 138); // Blue 900
    doc.text(line4, centerX, startY + 13.5, { align: 'center' });
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(baseSize - 1.5);
    doc.text(line5, centerX, startY + 18, { align: 'center' });

    doc.setDrawColor(30, 58, 138);
    doc.setLineWidth(0.6);
    doc.line(14, startY + 21, rightMargin, startY + 21);

    doc.setFillColor(30, 58, 138);
    doc.rect(14, startY + 24, pageWidth - 28, 9, 'F');

    doc.setFont(fontName, 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text(title.toUpperCase(), centerX, startY + 30, { align: 'center' });

    doc.setTextColor(71, 85, 105);
    doc.setFont(fontName, 'normal');
    doc.setFontSize(7.5);
    const metaStr = `Emissão: ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}  |  Total de Registros: ${itemCount}`;
    doc.text(metaStr, 14, startY + 37);

    return startY + 40;
  };

  const renderSignaturesBlock = (doc: jsPDF) => {
    const cfg = effectiveHeaderConfig;
    if (cfg?.showSignaturesInPdf === false) return;
    const sigs = cfg?.signatures?.length ? cfg.signatures : [];
    if (sigs.length === 0) return;

    const fontName = cfg?.fontFamily === 'times' ? 'times' : cfg?.fontFamily === 'courier' ? 'courier' : 'helvetica';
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

  const addPageNumbers = (
    doc: jsPDF,
    recordsForContext?: Array<{ schoolName?: string; codigoInep?: string }>
  ) => {
    const total = (doc as any).internal.getNumberOfPages();
    const cfg = effectiveHeaderConfig;
    const fontName = cfg?.fontFamily === 'times' ? 'times' : cfg?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const ctx = resolveContextSchoolHeader(recordsForContext || students, schoolName);
    const customFooter = (cfg?.footerText || '').trim();
    const footerSchoolLabel = (cfg?.line5 || '').trim() || ctx.displayHeaderLine;
    const footerText = customFooter || `Censo Escolar ${year} - ${footerSchoolLabel}`;

    for (let i = 1; i <= total; i++) {
      doc.setPage(i);
      const pageSize = doc.internal.pageSize;
      const pageWidth = pageSize.width || pageSize.getWidth();
      const pageHeight = pageSize.height || pageSize.getHeight();

      doc.setFont(fontName, 'normal');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.setDrawColor(203, 213, 225);
      doc.line(14, pageHeight - 10, pageWidth - 14, pageHeight - 10);
      doc.text(footerText, 14, pageHeight - 6);
      doc.text(`Página ${i} de ${total}`, pageWidth - 14, pageHeight - 6, { align: 'right' });
    }
  };

  // ==========================================
  // DATA & GENERATORS FOR THE 7 CARDS
  // ==========================================

  // --- 1. AEE / Inclusão ---
  const aeeStudents = useMemo(() => students.filter(s => isInclusaoGeral(s)), [students]);
  const getStudentDiagLabel = (s: StudentRecord): string => {
    const items = [...(s.deficiencias || []), ...(s.transtornos || [])].filter(Boolean);
    if (items.length > 0) return items.join(', ');
    if (hasAEE(s)) return 'AEE Registrado';
    if (s.recursosSaeb && s.recursosSaeb.length > 0) return `SAEB: ${s.recursosSaeb.join(', ')}`;
    return 'Inclusão Registrada';
  };

  const aeeCtx = resolveContextSchoolHeader(aeeStudents, schoolName);
  const aeeTextSummary = `RELATÓRIO DE EDUCAÇÃO ESPECIAL & AEE - ${aeeCtx.displayHeaderLine} (${year})
Total de alunos em AEE / Inclusão: ${aeeStudents.length}
---------------------------------------------------
ALUNOS:
${aeeStudents.map((s, i) => `${i + 1}. ${aeeCtx.isMultiSchool ? `[${s.schoolName || '-'}] ` : ''}${s.nome} | Turma: ${s.nomeTurma} | Diagnóstico/Deficiência: ${getStudentDiagLabel(s)}`).join('\n')}
`;

  const generateAeePDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName = effectiveHeaderConfig?.fontFamily === 'times' ? 'times' : effectiveHeaderConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const currentY = renderPdfHeader(doc, 'QUADRO DE EDUCAÇÃO ESPECIAL & AEE', aeeStudents.length, aeeStudents);

    const headCols = aeeCtx.isMultiSchool
      ? ['#', 'Escola', 'Nome do Aluno', 'CPF', 'Turma', 'Diagnóstico / Deficiência', 'AEE']
      : ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Turma', 'Diagnóstico / Deficiência', 'AEE'];
    const bodyData = aeeStudents.map((s, idx) => [
      (idx + 1).toString(),
      aeeCtx.isMultiSchool
        ? (s.schoolName || '-')
        : ((s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-'),
      s.nome,
      formatCPF(s.cpf),
      s.nomeTurma || '-',
      getStudentDiagLabel(s),
      hasAEE(s) ? 'Ativo' : 'Não'
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [headCols],
      body: bodyData,
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [126, 34, 206], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [250, 245, 255] },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPageNumbers(doc, aeeStudents);
    doc.save(`relatorio_aee_inclusao_${year}.pdf`);
  };

  const generateAeeExcel = () => {
    const data = aeeStudents.map((s, idx) => ({
      'Nº': idx + 1,
      'Escola': s.schoolName || schoolName,
      'ID INEP': s.identificacaoUnica || '-',
      'Nome do Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Turma': s.nomeTurma || '-',
      'Diagnósticos / Deficiências': getStudentDiagLabel(s),
      'Atendimento AEE': hasAEE(s) ? 'Sim' : 'Não',
      'Recursos SAEB': s.recursosSaeb?.join(', ') || 'Nenhum'
    }));
    exportXLSX(data, `relatorio_aee_inclusao_${year}`, 'Educacao Especial');
  };

  const generateAeeCSV = () => {
    const data = aeeStudents.map((s, idx) => ({
      'Nº': idx + 1,
      'Escola': s.schoolName || schoolName,
      'ID INEP': s.identificacaoUnica || '-',
      'Nome do Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Turma': s.nomeTurma || '-',
      'Diagnósticos': getStudentDiagLabel(s),
      'AEE': hasAEE(s) ? 'Sim' : 'Não',
      'Recursos SAEB': s.recursosSaeb?.join(', ') || 'Nenhum'
    }));
    exportCSV(data, `relatorio_aee_inclusao_${year}`);
  };


  // --- 2. Transporte Escolar ---
  const transportStudents = students.filter(s => s.transporteEscolar);
  const transportCtx = resolveContextSchoolHeader(transportStudents, schoolName);
  const municipalTransport = transportStudents.filter(s => normalizeSimple(s.poderPublicoResponsavel).includes('municipal')).length;
  const estadualTransport = transportStudents.filter(s => normalizeSimple(s.poderPublicoResponsavel).includes('estadual')).length;
  const outrosTransport = transportStudents.length - municipalTransport - estadualTransport;

  const transportTextSummary = `RELATÓRIO DE TRANSPORTE ESCOLAR - ${transportCtx.displayHeaderLine} (${year})
Total de Alunos Utentes: ${transportStudents.length} (${students.length ? Math.round((transportStudents.length/students.length)*100) : 0}% dos alunos)
- Responsabilidade Municipal: ${municipalTransport}
- Responsabilidade Estadual: ${estadualTransport}${outrosTransport > 0 ? `\n- Não informado / Outro: ${outrosTransport}` : ''}
---------------------------------------------------
DETALHAMENTO POR TURMA:
${classes.map(c => {
  const count = transportStudents.filter(s => studentMatchesClass(s, c)).length;
  return `- ${transportCtx.isMultiSchool && c.schoolName ? `[${c.schoolName}] ` : ''}${c.nomeTurma}: ${count} alunos`;
}).join('\n')}
`;

  const generateTransportPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName = effectiveHeaderConfig?.fontFamily === 'times' ? 'times' : effectiveHeaderConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const currentY = renderPdfHeader(doc, 'DEMANDA DE TRANSPORTE ESCOLAR', transportStudents.length, transportStudents);

    const headCols = transportCtx.isMultiSchool
      ? ['#', 'Escola', 'Nome do Aluno', 'CPF', 'Turma', 'Zona', 'Responsável', 'Veículo']
      : ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Turma', 'Zona', 'Responsável', 'Veículo'];
    const bodyData = transportStudents.map((s, idx) => [
      (idx + 1).toString(),
      transportCtx.isMultiSchool
        ? (s.schoolName || '-')
        : ((s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-'),
      s.nome,
      formatCPF(s.cpf),
      s.nomeTurma || '-',
      s.zonaResidencia || '-',
      s.poderPublicoResponsavel || 'Não informado',
      s.tipoVeiculoTransporte || '-'
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [headCols],
      body: bodyData,
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [217, 119, 6], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [254, 252, 232] },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPageNumbers(doc, transportStudents);
    doc.save(`relatorio_transporte_escolar_${year}.pdf`);
  };

  const generateTransportExcel = () => {
    const data = transportStudents.map((s, idx) => ({
      'Nº': idx + 1,
      'Escola': s.schoolName || schoolName,
      'ID INEP': s.identificacaoUnica || '-',
      'Nome do Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Turma': s.nomeTurma || '-',
      'Zona Residência': s.zonaResidencia || 'Não informado',
      'Poder Público Responsável': s.poderPublicoResponsavel || 'Não informado',
      'Tipo de Veículo': s.tipoVeiculoTransporte || '-'
    }));
    exportXLSX(data, `relatorio_transporte_escolar_${year}`, 'Transporte Escolar');
  };

  const generateTransportCSV = () => {
    const data = transportStudents.map((s, idx) => ({
      'Nº': idx + 1,
      'Escola': s.schoolName || schoolName,
      'ID INEP': s.identificacaoUnica || '-',
      'Nome do Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Turma': s.nomeTurma || '-',
      'Zona Residência': s.zonaResidencia || 'Não informado',
      'Poder Público': s.poderPublicoResponsavel || 'Não informado',
      'Tipo Veículo': s.tipoVeiculoTransporte || '-'
    }));
    exportCSV(data, `relatorio_transporte_escolar_${year}`);
  };


  // --- 3. Acessibilidade SAEB / INEP ---
  const saebStudents = students.filter(s => s.recursosSaeb && s.recursosSaeb.length > 0);
  const saebCtx = resolveContextSchoolHeader(saebStudents, schoolName);
  const saebTextSummary = `RELATÓRIO DE RECURSOS SAEB (INEP) - ${saebCtx.displayHeaderLine} (${year})
Total de Alunos com Necessidade de Acessibilidade no SAEB: ${saebStudents.length}
---------------------------------------------------
DETALHAMENTO NOMINAL:
${saebStudents.map((s, i) => `${i + 1}. ${saebCtx.isMultiSchool ? `[${s.schoolName || '-'}] ` : ''}${s.nome} | Turma: ${s.nomeTurma} | Recursos Solic.: ${s.recursosSaeb?.join(', ')}`).join('\n')}
`;

  const generateSaebPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName = effectiveHeaderConfig?.fontFamily === 'times' ? 'times' : effectiveHeaderConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const currentY = renderPdfHeader(doc, 'SOLICITAÇÕES DE ACESSIBILIDADE SAEB / INEP', saebStudents.length, saebStudents);

    const headCols = saebCtx.isMultiSchool
      ? ['#', 'Escola', 'Nome do Aluno', 'CPF', 'Turma', 'Recursos de Acessibilidade Solicitados']
      : ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Turma', 'Recursos de Acessibilidade Solicitados'];
    const bodyData = saebStudents.map((s, idx) => [
      (idx + 1).toString(),
      saebCtx.isMultiSchool
        ? (s.schoolName || '-')
        : ((s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-'),
      s.nome,
      formatCPF(s.cpf),
      s.nomeTurma || '-',
      s.recursosSaeb?.join(', ') || 'Nenhum'
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [headCols],
      body: bodyData,
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [49, 46, 129], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [238, 242, 255] },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPageNumbers(doc, saebStudents);
    doc.save(`relatorio_acessibilidade_saeb_${year}.pdf`);
  };

  const generateSaebExcel = () => {
    const data = saebStudents.map((s, idx) => ({
      'Nº': idx + 1,
      'Escola': s.schoolName || schoolName,
      'ID INEP': s.identificacaoUnica || '-',
      'Nome do Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Turma': s.nomeTurma || '-',
      'Recursos Acessibilidade SAEB': s.recursosSaeb?.join(', ') || 'Nenhum'
    }));
    exportXLSX(data, `relatorio_acessibilidade_saeb_${year}`, 'Recursos SAEB');
  };

  const generateSaebCSV = () => {
    const data = saebStudents.map((s, idx) => ({
      'Nº': idx + 1,
      'Escola': s.schoolName || schoolName,
      'ID INEP': s.identificacaoUnica || '-',
      'Nome do Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Turma': s.nomeTurma || '-',
      'Recursos SAEB': s.recursosSaeb?.join(', ') || 'Nenhum'
    }));
    exportCSV(data, `relatorio_acessibilidade_saeb_${year}`);
  };


  // --- 4. Quadro Docente ---
  const teacherCtx = resolveContextSchoolHeader(teachers, schoolName);
  const efetivos = teachers.filter(t => getTeacherSituacaoCategory(t) === 'concursado');
  const temporarios = teachers.filter(t => getTeacherSituacaoCategory(t) === 'temporario');
  const naoInformadosDoc = teachers.length - efetivos.length - temporarios.length;
  const posGrad = teachers.filter(t => isValidPosGrad(t.posGraduacao));

  const teacherTextSummary = `RELATÓRIO DE QUADRO DOCENTE E REGIME - ${teacherCtx.displayHeaderLine} (${year})
Total de Professores/Docentes: ${teachers.length}
- Concursados / Efetivos: ${efetivos.length}
- Contratos Temporários: ${temporarios.length}${naoInformadosDoc > 0 ? `\n- Situação Não Informada: ${naoInformadosDoc}` : ''}
- Pós-Graduados (Especialização): ${posGrad.length}
---------------------------------------------------
LOTAÇÃO POR TURMA:
${teachers.map(t => `- ${teacherCtx.isMultiSchool ? `[${t.schoolName || '-'}] ` : ''}${t.nome} | Turma: ${getTeacherTurmasLabel(t)} | Regime: ${t.situacaoFuncional || 'Não informado'} | Escolaridade: ${t.escolaridadeMax || '-'}`).join('\n')}
`;

  const generateTeacherPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName = effectiveHeaderConfig?.fontFamily === 'times' ? 'times' : effectiveHeaderConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const currentY = renderPdfHeader(doc, 'QUADRO DE LOTAÇÃO DOCENTE E REGIME DE TRABALHO', teachers.length, teachers);

    const headCols = teacherCtx.isMultiSchool
      ? ['#', 'Escola', 'Nome do Professor', 'CPF', 'Situação Funcional', 'Escolaridade', 'Turma Lotação']
      : ['#', 'Nome do Professor', 'CPF', 'Situação Funcional', 'Escolaridade', 'Pós-Graduação', 'Turma Lotação'];
    const bodyData = teachers.map((t, idx) =>
      teacherCtx.isMultiSchool
        ? [
            (idx + 1).toString(),
            t.schoolName || '-',
            t.nome,
            formatCPF(t.cpf),
            t.situacaoFuncional || 'Não informado',
            t.escolaridadeMax || 'Não informado',
            getTeacherTurmasLabel(t)
          ]
        : [
            (idx + 1).toString(),
            t.nome,
            formatCPF(t.cpf),
            t.situacaoFuncional || 'Não informado',
            t.escolaridadeMax || 'Não informado',
            t.posGraduacao || '-',
            getTeacherTurmasLabel(t)
          ]
    );

    autoTable(doc, {
      startY: currentY,
      head: [headCols],
      body: bodyData,
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [5, 150, 105], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [240, 253, 244] },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPageNumbers(doc, teachers);
    doc.save(`relatorio_quadro_docente_${year}.pdf`);
  };

  const generateTeacherExcel = () => {
    const data = teachers.map((t, idx) => ({
      'Nº': idx + 1,
      'Escola': t.schoolName || schoolName,
      'Nome do Docente': t.nome,
      'CPF': formatCPF(t.cpf),
      'Situação Funcional': t.situacaoFuncional || 'Não informado',
      'Escolaridade': t.escolaridadeMax || 'Não informado',
      'Pós-Graduação': t.posGraduacao || '-',
      'Turma Lotação': getTeacherTurmasLabel(t)
    }));
    exportXLSX(data, `relatorio_quadro_docente_${year}`, 'Quadro Docente');
  };

  const generateTeacherCSV = () => {
    const data = teachers.map((t, idx) => ({
      'Nº': idx + 1,
      'Escola': t.schoolName || schoolName,
      'Nome do Docente': t.nome,
      'CPF': formatCPF(t.cpf),
      'Situação Funcional': t.situacaoFuncional || 'Não informado',
      'Escolaridade': t.escolaridadeMax || 'Não informado',
      'Pós-Graduação': t.posGraduacao || '-',
      'Turma': getTeacherTurmasLabel(t)
    }));
    exportCSV(data, `relatorio_quadro_docente_${year}`);
  };


  // --- 5. Sexo / Gênero ---
  const allCtx = resolveContextSchoolHeader(students, schoolName);
  const femaleCount = students.filter(s => normalizeSimple(s.sexo).startsWith('f')).length;
  const maleCount = students.filter(s => normalizeSimple(s.sexo).startsWith('m')).length;
  const outrosSexoCount = students.length - femaleCount - maleCount;

  const genderTextSummary = `RELATÓRIO DEMOGRÁFICO POR SEXO - ${allCtx.displayHeaderLine} (${year})
Total de Alunos Únicos: ${students.length}
- Alunos do Sexo Feminino: ${femaleCount} (${students.length ? Math.round((femaleCount/students.length)*100) : 0}%)
- Alunos do Sexo Masculino: ${maleCount} (${students.length ? Math.round((maleCount/students.length)*100) : 0}%)${outrosSexoCount > 0 ? `\n- Não informado / Outro: ${outrosSexoCount}` : ''}
---------------------------------------------------
DISTRIBUIÇÃO POR TURMA:
${classes.map(c => {
  const turmaStudents = students.filter(s => studentMatchesClass(s, c));
  const f = turmaStudents.filter(s => normalizeSimple(s.sexo).startsWith('f')).length;
  const m = turmaStudents.filter(s => normalizeSimple(s.sexo).startsWith('m')).length;
  return `- ${allCtx.isMultiSchool && c.schoolName ? `[${c.schoolName}] ` : ''}${c.nomeTurma}: Total ${turmaStudents.length} (Fem: ${f} | Masc: ${m})`;
}).join('\n')}
`;

  const generateGenderPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName = effectiveHeaderConfig?.fontFamily === 'times' ? 'times' : effectiveHeaderConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const currentY = renderPdfHeader(doc, 'RELATÓRIO DEMOGRÁFICO POR SEXO / GÊNERO', students.length, students);

    const headCols = allCtx.isMultiSchool
      ? ['#', 'Escola', 'Nome do Aluno', 'CPF', 'Turma', 'Sexo', 'Data Nasc.', 'Idade']
      : ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Turma', 'Sexo', 'Data Nasc.', 'Idade'];
    const bodyData = students.map((s, idx) => [
      (idx + 1).toString(),
      allCtx.isMultiSchool
        ? (s.schoolName || '-')
        : ((s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-'),
      s.nome,
      formatCPF(s.cpf),
      s.nomeTurma || '-',
      s.sexo || '-',
      s.dataNascimento || '-',
      s.idade !== undefined ? `${s.idade}a` : '-'
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [headCols],
      body: bodyData,
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [3, 105, 161], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [240, 249, 255] },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPageNumbers(doc, students);
    doc.save(`relatorio_genero_sexo_${year}.pdf`);
  };

  const generateGenderExcel = () => {
    const data = students.map((s, idx) => ({
      'Nº': idx + 1,
      'Escola': s.schoolName || schoolName,
      'ID INEP': s.identificacaoUnica || '-',
      'Nome do Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Turma': s.nomeTurma || '-',
      'Sexo': s.sexo || '-',
      'Data Nascimento': s.dataNascimento || '-',
      'Idade': s.idade !== undefined ? s.idade : '-'
    }));
    exportXLSX(data, `relatorio_genero_sexo_${year}`, 'Genero Sexo');
  };

  const generateGenderCSV = () => {
    const data = students.map((s, idx) => ({
      'Nº': idx + 1,
      'Escola': s.schoolName || schoolName,
      'ID INEP': s.identificacaoUnica || '-',
      'Nome do Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Turma': s.nomeTurma || '-',
      'Sexo': s.sexo || '-',
      'Data Nascimento': s.dataNascimento || '-',
      'Idade': s.idade !== undefined ? s.idade : '-'
    }));
    exportCSV(data, `relatorio_genero_sexo_${year}`);
  };


  // --- 6. Zona de Residência ---
  const ruralCount = students.filter(s => normalizeSimple(s.zonaResidencia).includes('rural')).length;
  const urbanaCount = students.filter(s => normalizeSimple(s.zonaResidencia).includes('urban')).length;
  const naoInformadaZonaCount = students.length - ruralCount - urbanaCount;

  const zoneTextSummary = `RELATÓRIO DE ZONA DE RESIDÊNCIA - ${allCtx.displayHeaderLine} (${year})
Total de Alunos: ${students.length}
- Zona Rural: ${ruralCount} (${students.length ? Math.round((ruralCount/students.length)*100) : 0}%)
- Zona Urbana: ${urbanaCount} (${students.length ? Math.round((urbanaCount/students.length)*100) : 0}%)${naoInformadaZonaCount > 0 ? `\n- Não informado: ${naoInformadaZonaCount}` : ''}
---------------------------------------------------
DETALHAMENTO POR TURMA:
${classes.map(c => {
  const turmaStudents = students.filter(s => studentMatchesClass(s, c));
  const r = turmaStudents.filter(s => normalizeSimple(s.zonaResidencia).includes('rural')).length;
  const u = turmaStudents.filter(s => normalizeSimple(s.zonaResidencia).includes('urban')).length;
  const ni = turmaStudents.length - r - u;
  return `- ${allCtx.isMultiSchool && c.schoolName ? `[${c.schoolName}] ` : ''}${c.nomeTurma}: Rural ${r} | Urbana ${u}${ni > 0 ? ` | N/I ${ni}` : ''}`;
}).join('\n')}
`;

  const generateZonePDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName = effectiveHeaderConfig?.fontFamily === 'times' ? 'times' : effectiveHeaderConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const currentY = renderPdfHeader(doc, 'RELATÓRIO DE ZONA DE RESIDÊNCIA (RURAL / URBANA)', students.length, students);

    const headCols = allCtx.isMultiSchool
      ? ['#', 'Escola', 'Nome do Aluno', 'CPF', 'Turma', 'Zona Residência', 'Transporte']
      : ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Turma', 'Zona Residência', 'Transporte'];
    const bodyData = students.map((s, idx) => [
      (idx + 1).toString(),
      allCtx.isMultiSchool
        ? (s.schoolName || '-')
        : ((s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-'),
      s.nome,
      formatCPF(s.cpf),
      s.nomeTurma || '-',
      s.zonaResidencia || 'Não informado',
      s.transporteEscolar ? 'Sim' : 'Não'
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [headCols],
      body: bodyData,
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [15, 118, 110], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [240, 253, 250] },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPageNumbers(doc, students);
    doc.save(`relatorio_zona_residencia_${year}.pdf`);
  };

  const generateZoneExcel = () => {
    const data = students.map((s, idx) => ({
      'Nº': idx + 1,
      'Escola': s.schoolName || schoolName,
      'ID INEP': s.identificacaoUnica || '-',
      'Nome do Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Turma': s.nomeTurma || '-',
      'Zona Residência': s.zonaResidencia || 'Não informado',
      'Transporte Escolar': s.transporteEscolar ? 'Sim' : 'Não'
    }));
    exportXLSX(data, `relatorio_zona_residencia_${year}`, 'Zona Residencia');
  };

  const generateZoneCSV = () => {
    const data = students.map((s, idx) => ({
      'Nº': idx + 1,
      'Escola': s.schoolName || schoolName,
      'ID INEP': s.identificacaoUnica || '-',
      'Nome do Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Turma': s.nomeTurma || '-',
      'Zona Residência': s.zonaResidencia || 'Não informado',
      'Transporte Escolar': s.transporteEscolar ? 'Sim' : 'Não'
    }));
    exportCSV(data, `relatorio_zona_residencia_${year}`);
  };


  // --- 7. Tempo Integral (Estrito 35h+ via Motor Central) ---
  const integralAnalysis = useMemo(
    () => analyzeIntegralAndComplementar(students, classes, teachersUnique),
    [students, classes, teachersUnique]
  );
  const integralStudents = integralAnalysis.totalIntegralStudents;
  const integralCtx = resolveContextSchoolHeader(integralStudents, schoolName);
  const getIntegralHoursLabel = (s: StudentRecord) =>
    formatWeeklyHoursLabel(integralAnalysis.studentWeeklyHoursMap.get(s) || s.totalHorasVinculo || 35);
  const getIntegralExtraTurmas = (s: StudentRecord) =>
    Array.from(
      new Set(
        (s.allTurmas || [])
          .filter(t => t.nomeTurma && t.nomeTurma !== s.nomeTurma && !isClassAEE(undefined, `${t.nomeTurma} ${t.etapaEnsino || ''}`))
          .map(t => t.nomeTurma)
      )
    ).join(', ') || 'Nenhuma';

  const integralTextSummary = `RELATÓRIO DE TEMPO INTEGRAL (35h+) - ${integralCtx.displayHeaderLine} (${year})
Total de Alunos em Tempo Integral (>=35h semanais): ${integralStudents.length}
---------------------------------------------------
DETALHAMENTO NOMINAL POR TURMA:
${integralStudents.map((s, i) => `${i + 1}. ${integralCtx.isMultiSchool ? `[${s.schoolName || '-'}] ` : ''}${s.nome} | Turma: ${s.nomeTurma} | Carga Horária: ${getIntegralHoursLabel(s)}/semana`).join('\n')}
`;

  const generateIntegralPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName = effectiveHeaderConfig?.fontFamily === 'times' ? 'times' : effectiveHeaderConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const currentY = renderPdfHeader(doc, 'RELATÓRIO DE ALUNOS EM TEMPO INTEGRAL (35H+)', integralStudents.length, integralStudents);

    const headCols = integralCtx.isMultiSchool
      ? ['#', 'Escola', 'Nome do Aluno', 'CPF', 'Turma Principal', 'Carga Horária', 'Outras Turmas / Oficinas']
      : ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Turma Principal', 'Carga Horária', 'Outras Turmas / Oficinas'];
    const bodyData = integralStudents.map((s, idx) => [
      (idx + 1).toString(),
      integralCtx.isMultiSchool
        ? (s.schoolName || '-')
        : ((s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-'),
      s.nome,
      formatCPF(s.cpf),
      s.nomeTurma || '-',
      `${getIntegralHoursLabel(s)} / sem`,
      getIntegralExtraTurmas(s)
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [headCols],
      body: bodyData,
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [5, 150, 105], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [240, 253, 244] },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPageNumbers(doc, integralStudents);
    doc.save(`relatorio_tempo_integral_${year}.pdf`);
  };

  const generateIntegralExcel = () => {
    const data = integralStudents.map((s, idx) => ({
      'Nº': idx + 1,
      'Escola': s.schoolName || schoolName,
      'ID INEP': s.identificacaoUnica || '-',
      'Nome do Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Turma Principal': s.nomeTurma || '-',
      'Carga Horária Semanal': getIntegralHoursLabel(s),
      'Outras Turmas / Oficinas': getIntegralExtraTurmas(s)
    }));
    exportXLSX(data, `relatorio_tempo_integral_${year}`, 'Tempo Integral');
  };

  const generateIntegralCSV = () => {
    const data = integralStudents.map((s, idx) => ({
      'Nº': idx + 1,
      'Escola': s.schoolName || schoolName,
      'ID INEP': s.identificacaoUnica || '-',
      'Nome do Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Turma Principal': s.nomeTurma || '-',
      'Carga Horária': getIntegralHoursLabel(s),
      'Outras Turmas / Oficinas': getIntegralExtraTurmas(s)
    }));
    exportCSV(data, `relatorio_tempo_integral_${year}`);
  };

  // --- 0. Quadro Resumo Oficial por Etapa e Modalidade ---
  const getStageSummaryTableRows = () => [
    { Categoria: '1. Educação Infantil', Etapa_Modalidade: 'Creche — Parcial (< 35h)', Qtd_Turmas: stageSummary.crecheParcial.classes.length, Qtd_Alunos: stageSummary.crecheParcial.students.length, Observacao: 'Turno parcial' },
    { Categoria: '1. Educação Infantil', Etapa_Modalidade: 'Creche — Integral (35h+)', Qtd_Turmas: stageSummary.crecheIntegral.classes.length, Qtd_Alunos: stageSummary.crecheIntegral.students.length, Observacao: 'Jornada integral' },
    { Categoria: '1. Educação Infantil', Etapa_Modalidade: 'Subtotal Creche', Qtd_Turmas: stageSummary.crecheTotal.classes.length, Qtd_Alunos: stageSummary.crecheTotal.students.length, Observacao: '0 a 3 anos' },
    { Categoria: '1. Educação Infantil', Etapa_Modalidade: 'Pré-escola — Parcial (< 35h)', Qtd_Turmas: stageSummary.preEscolaParcial.classes.length, Qtd_Alunos: stageSummary.preEscolaParcial.students.length, Observacao: 'Turno parcial' },
    { Categoria: '1. Educação Infantil', Etapa_Modalidade: 'Pré-escola — Integral (35h+)', Qtd_Turmas: stageSummary.preEscolaIntegral.classes.length, Qtd_Alunos: stageSummary.preEscolaIntegral.students.length, Observacao: 'Jornada integral' },
    { Categoria: '1. Educação Infantil', Etapa_Modalidade: 'Subtotal Pré-escola', Qtd_Turmas: stageSummary.preEscolaTotal.classes.length, Qtd_Alunos: stageSummary.preEscolaTotal.students.length, Observacao: '4 e 5 anos' },
    { Categoria: '1. Educação Infantil', Etapa_Modalidade: 'TOTAL EDUCAÇÃO INFANTIL', Qtd_Turmas: stageSummary.educacaoInfantilTotal.classes.length, Qtd_Alunos: stageSummary.educacaoInfantilTotal.students.length, Observacao: 'Creche + Pré-escola' },

    { Categoria: '2. Ensino Fundamental', Etapa_Modalidade: 'Anos Iniciais (1º ao 5º) — Regular (Parcial)', Qtd_Turmas: stageSummary.anosIniciaisRegular.classes.length, Qtd_Alunos: stageSummary.anosIniciaisRegular.students.length, Observacao: 'Turno parcial (< 35h)' },
    { Categoria: '2. Ensino Fundamental', Etapa_Modalidade: 'Anos Iniciais (1º ao 5º) — Tempo Integral (35h+)', Qtd_Turmas: stageSummary.anosIniciaisIntegral.classes.length, Qtd_Alunos: stageSummary.anosIniciaisIntegral.students.length, Observacao: `Turma 35h+: ${stageSummary.anosIniciaisIntegral.directIntegralStudentsCount || 0} | Regular + Complementar: ${stageSummary.anosIniciaisIntegral.composedIntegralStudentsCount || 0}` },
    { Categoria: '2. Ensino Fundamental', Etapa_Modalidade: 'Subtotal Anos Iniciais', Qtd_Turmas: stageSummary.anosIniciaisTotal.classes.length, Qtd_Alunos: stageSummary.anosIniciaisTotal.students.length, Observacao: '1º ao 5º ano' },
    { Categoria: '2. Ensino Fundamental', Etapa_Modalidade: 'Anos Finais (6º ao 9º) — Regular (Parcial)', Qtd_Turmas: stageSummary.anosFinaisRegular.classes.length, Qtd_Alunos: stageSummary.anosFinaisRegular.students.length, Observacao: 'Turno parcial (< 35h)' },
    { Categoria: '2. Ensino Fundamental', Etapa_Modalidade: 'Anos Finais (6º ao 9º) — Tempo Integral (35h+)', Qtd_Turmas: stageSummary.anosFinaisIntegral.classes.length, Qtd_Alunos: stageSummary.anosFinaisIntegral.students.length, Observacao: `Turma 35h+: ${stageSummary.anosFinaisIntegral.directIntegralStudentsCount || 0} | Regular + Complementar: ${stageSummary.anosFinaisIntegral.composedIntegralStudentsCount || 0}` },
    { Categoria: '2. Ensino Fundamental', Etapa_Modalidade: 'Subtotal Anos Finais', Qtd_Turmas: stageSummary.anosFinaisTotal.classes.length, Qtd_Alunos: stageSummary.anosFinaisTotal.students.length, Observacao: '6º ao 9º ano' },
    { Categoria: '2. Ensino Fundamental', Etapa_Modalidade: 'TOTAL ENSINO FUNDAMENTAL', Qtd_Turmas: stageSummary.ensinoFundamentalTotal.classes.length, Qtd_Alunos: stageSummary.ensinoFundamentalTotal.students.length, Observacao: 'Anos Iniciais + Anos Finais' },

    { Categoria: '3. EJA', Etapa_Modalidade: 'EJA — Anos Iniciais (1º ao 5º ano / 1º Seg.)', Qtd_Turmas: stageSummary.ejaAnosIniciais.classes.length, Qtd_Alunos: stageSummary.ejaAnosIniciais.students.length, Observacao: 'Regência polivalente' },
    { Categoria: '3. EJA', Etapa_Modalidade: 'EJA — Anos Finais (6º ao 9º/10º ano / 2º Seg.)', Qtd_Turmas: stageSummary.ejaAnosFinais.classes.length, Qtd_Alunos: stageSummary.ejaAnosFinais.students.length, Observacao: 'Por disciplina' },
    { Categoria: '3. EJA', Etapa_Modalidade: 'TOTAL EJA', Qtd_Turmas: stageSummary.ejaTotal.classes.length, Qtd_Alunos: stageSummary.ejaTotal.students.length, Observacao: 'Jovens e Adultos' },

    { Categoria: '4. Atividade Complementar', Etapa_Modalidade: 'Atividade Complementar (Total Contraturno)', Qtd_Turmas: stageSummary.atividadeComplementarTotal.classes.length, Qtd_Alunos: stageSummary.atividadeComplementarTotal.students.length, Observacao: `${stageSummary.atividadeComplementarTotal.extraEnrollmentsCount || 0} matrículas em oficinas` },
    { Categoria: '4. Atividade Complementar', Etapa_Modalidade: 'Ativ. Complementar que Soma 35h+ (Integral)', Qtd_Turmas: '-', Qtd_Alunos: stageSummary.atividadeComplementarIntegral35h.students.length, Observacao: 'Contabilizados no Tempo Integral' },
    { Categoria: '4. Atividade Complementar', Etapa_Modalidade: 'Ativ. Complementar com < 35h Semanais', Qtd_Turmas: '-', Qtd_Alunos: stageSummary.atividadeComplementarParcialUnder35h.students.length, Observacao: 'Permanecem em jornada parcial' },

    { Categoria: '5. Educação Especial & Inclusão', Etapa_Modalidade: 'Atendimento Educacional Especializado (AEE)', Qtd_Turmas: stageSummary.aeeAtendimento.classes.length, Qtd_Alunos: stageSummary.aeeAtendimento.students.length, Observacao: 'Salas de Recursos' },
    { Categoria: '5. Educação Especial & Inclusão', Etapa_Modalidade: 'Classes Inclusivas (Turmas Regulares c/ Inclusão)', Qtd_Turmas: stageSummary.classesInclusivas.classes.length, Qtd_Alunos: stageSummary.classesInclusivas.students.length, Observacao: 'Turmas regulares com alunos PCD/Transtorno' },
    { Categoria: '5. Educação Especial & Inclusão', Etapa_Modalidade: 'Alunos Educação Especial (Oficial MEC/INEP)', Qtd_Turmas: '-', Qtd_Alunos: stageSummary.alunosEducacaoEspecialMEC.students.length, Observacao: 'Deficiências, TEA e Altas Habilidades' },
    { Categoria: '5. Educação Especial & Inclusão', Etapa_Modalidade: 'Alunos Exclusivamente PCD / TEA (Sem TDAH)', Qtd_Turmas: '-', Qtd_Alunos: stageSummary.alunosSoPcdSemTranstorno.students.length, Observacao: 'Deficiências/TEA sem transtorno funcional' },
    { Categoria: '5. Educação Especial & Inclusão', Etapa_Modalidade: 'Alunos com Transtornos (TDAH / Dislexia / TOD)', Qtd_Turmas: '-', Qtd_Alunos: stageSummary.alunosTranstornos.students.length, Observacao: 'Transtornos funcionais/aprendizagem' },
    { Categoria: '5. Educação Especial & Inclusão', Etapa_Modalidade: 'TOTAL ALUNOS C/ DEFICIÊNCIA OU TRANSTORNO', Qtd_Turmas: '-', Qtd_Alunos: stageSummary.alunosInclusaoGeralTotal.students.length, Observacao: 'Total único sem duplicidade' },

    { Categoria: '6. Total Geral', Etapa_Modalidade: 'TOTAL ESCOLARIZAÇÃO CURRICULAR', Qtd_Turmas: stageSummary.totalRegularClasses.length, Qtd_Alunos: stageSummary.totalCurricularStudents.length, Observacao: 'Etapas regulares (Ed. Infantil, Fund. e EJA)' },
    { Categoria: '6. Total Geral', Etapa_Modalidade: 'TOTAL GERAL DA REDE / UNIDADE', Qtd_Turmas: stageSummary.totalAllActiveClasses.length, Qtd_Alunos: stageSummary.exclusiveAeeCount > 0 ? `${stageSummary.totalGeralCensoCount} (${stageSummary.totalCurricularStudents.length} + ${stageSummary.exclusiveAeeCount})` : stageSummary.totalUniqueStudents.length, Observacao: 'Todas as turmas e alunos únicos' }
  ];

  const generateStageSummaryPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName = effectiveHeaderConfig?.fontFamily === 'times' ? 'times' : effectiveHeaderConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const currentY = renderPdfHeader(doc, 'QUADRO RESUMO OFICIAL POR ETAPA E MODALIDADE', stageSummary.totalUniqueStudents.length, students);

    const rows = getStageSummaryTableRows();
    const headCols = ['Bloco / Modalidade', 'Etapa / Especificação', 'Turmas', 'Alunos', 'Detalhamento'];
    const bodyData = rows.map(r => [
      r.Categoria,
      r.Etapa_Modalidade,
      String(r.Qtd_Turmas),
      String(r.Qtd_Alunos),
      r.Observacao
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [headCols],
      body: bodyData,
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      didParseCell: (data) => {
        if (data.section === 'body') {
          const rawLabel = String((data.row.raw as any)?.[1] || '');
          if (rawLabel.startsWith('TOTAL') || rawLabel.startsWith('Subtotal')) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [241, 245, 249];
          }
        }
      },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPageNumbers(doc, students);
    doc.save(`quadro_resumo_etapas_modalidades_${year}.pdf`);
  };

  const seriesNumericSummary = useMemo(
    () => buildSeriesNumericSummary(students, classes, teachersUnique),
    [students, classes, teachersUnique]
  );

  const generateSeriesVerticalPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName = effectiveHeaderConfig?.fontFamily === 'times' ? 'times' : effectiveHeaderConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const currentY = renderPdfHeader(doc, 'QUANTITATIVO NUMÉRICO POR SÉRIE / ANO (VERTICAL)', seriesNumericSummary.totalGeralCount, students);

    const bodyData = seriesNumericSummary.verticalWithSubtotals.map(r => [
      r.seriesLabel,
      String(r.parcialCount),
      String(r.integralCount),
      String(r.fromMultiCount),
      String(r.pcdCount),
      String(r.totalCount)
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [['Série / Ano', 'Parcial (<35h)', 'Integral (35h+)', 'Oriundos Multi', 'PCD / Incl.', 'Total']],
      body: bodyData,
      theme: 'grid',
      styles: { fontSize: 8, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: (data) => {
        if (data.section === 'body') {
          const r = seriesNumericSummary.verticalWithSubtotals[data.row.index];
          if (r?.isSubtotal || r?.seriesKey === 'total_geral' || r?.seriesKey === 'total_curricular') {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = r?.seriesKey === 'total_geral' ? [219, 234, 254] : [241, 245, 249];
          }
        }
      },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPageNumbers(doc, students);
    doc.save(`quantitativo_series_vertical_${year}.pdf`);
  };

  const generateSeriesHorizontalPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const fontName = effectiveHeaderConfig?.fontFamily === 'times' ? 'times' : effectiveHeaderConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const currentY = renderPdfHeader(doc, 'QUANTITATIVO NUMÉRICO POR SÉRIE / ANO (HORIZONTAL)', seriesNumericSummary.totalGeralCount, students, 'landscape');

    const ht = seriesNumericSummary.horizontalTotals;
    const hasMultiSemSerie = ht.multiSemSerie > 0;
    const hasOutras = ht.outras > 0;
    const hasExclAee = ht.exclusiveAee > 0;

    const head = [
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
    const mapRow = (r: typeof ht) => [
      r.schoolName,
      String(r.creche), String(r.preEscola),
      String(r.ano1), String(r.ano2), String(r.ano3), String(r.ano4), String(r.ano5),
      String(r.ano6), String(r.ano7), String(r.ano8), String(r.ano9),
      String(r.eja1 + r.eja2),
      ...(hasMultiSemSerie ? [String(r.multiSemSerie)] : []),
      ...(hasOutras ? [String(r.outras)] : []),
      ...(hasExclAee ? [String(r.exclusiveAee)] : []),
      String(r.totalGeral)
    ];

    const bodyRows = [
      mapRow({ ...ht, schoolName: 'TOTAL CONSOLIDADO' }),
      ...(seriesNumericSummary.schoolMatrixRows.length > 1 ? seriesNumericSummary.schoolMatrixRows.map(mapRow) : [])
    ];

    autoTable(doc, {
      startY: currentY,
      head: [head],
      body: bodyRows,
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 1.8, halign: 'center' },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      columnStyles: {
        0: { halign: 'left', fontStyle: 'bold', cellWidth: 60 },
        [head.length - 1]: { fontStyle: 'bold', fillColor: [219, 234, 254] }
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === 0) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [239, 246, 255];
        }
      },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPageNumbers(doc, students);
    doc.save(`quantitativo_series_horizontal_${year}.pdf`);
  };

  const generateDossieCompletoPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName = effectiveHeaderConfig?.fontFamily === 'times' ? 'times' : effectiveHeaderConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    let currentY = renderPdfHeader(doc, 'DOSSIÊ BUROCRÁTICO OFICIAL CONSOLIDADO', students.length, students);

    // 1. Quadro Oficial
    const stageRows = getStageSummaryTableRows().map(r => [r.Categoria, r.Etapa_Modalidade, String(r.Qtd_Turmas), String(r.Qtd_Alunos), r.Observacao]);
    autoTable(doc, {
      startY: currentY,
      head: [['Bloco / Modalidade', 'Etapa / Especificação', 'Turmas', 'Alunos', 'Detalhamento']],
      body: stageRows,
      theme: 'grid',
      styles: { fontSize: 7.2, font: fontName, cellPadding: 1.8 },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      didParseCell: (data) => {
        if (data.section === 'body') {
          const rawLabel = String((data.row.raw as any)?.[1] || '');
          if (rawLabel.startsWith('TOTAL') || rawLabel.startsWith('Subtotal')) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [241, 245, 249];
          }
        }
      },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    // 2. Resumo Demográfico + Séries
    doc.addPage();
    currentY = renderPdfHeader(doc, 'SÉRIES/ANOS E INDICADORES COMPLEMENTARES', seriesNumericSummary.totalGeralCount, students);
    autoTable(doc, {
      startY: currentY,
      head: [['Indicador Oficial', 'Quantidade', 'Observação']],
      body: [
        ['1. Educação Especial & AEE', String(aeeStudents.length), `${aeeStudents.filter(s => hasAEE(s)).length} em AEE ativo`],
        ['2. Transporte Escolar', String(transportStudents.length), `Municipal: ${municipalTransport} | Estadual: ${estadualTransport}${outrosTransport > 0 ? ` | Outro: ${outrosTransport}` : ''}`],
        ['3. Acessibilidade SAEB / INEP', String(saebStudents.length), 'Alunos com recursos especiais solicitados'],
        ['4. Quadro de Lotação Docente', String(teachers.length), `Efetivos: ${efetivos.length} | Temporários: ${temporarios.length}${naoInformadosDoc > 0 ? ` | N/I: ${naoInformadosDoc}` : ''}`],
        ['5. Sexo / Gênero', `${students.length}`, `Feminino: ${femaleCount} | Masculino: ${maleCount}${outrosSexoCount > 0 ? ` | N/I: ${outrosSexoCount}` : ''}`],
        ['6. Zona de Residência', `${students.length}`, `Rural: ${ruralCount} | Urbana: ${urbanaCount}${naoInformadaZonaCount > 0 ? ` | N/I: ${naoInformadaZonaCount}` : ''}`],
        ['7. Tempo Integral (35h+)', String(integralStudents.length), 'Jornada >= 35h semanais']
      ],
      theme: 'grid',
      styles: { fontSize: 8, font: fontName, cellPadding: 2.2 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
      margin: { left: 14, right: 14 }
    });

    const afterKpiY = ((doc as any).lastAutoTable?.finalY || currentY) + 6;
    autoTable(doc, {
      startY: afterKpiY,
      head: [['Série / Ano', 'Parcial (<35h)', 'Integral (35h+)', 'Oriundos Multi', 'PCD / Incl.', 'Total']],
      body: seriesNumericSummary.verticalWithSubtotals.map(r => [
        r.seriesLabel, String(r.parcialCount), String(r.integralCount), String(r.fromMultiCount), String(r.pcdCount), String(r.totalCount)
      ]),
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 1.8 },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      didParseCell: (data) => {
        if (data.section === 'body') {
          const r = seriesNumericSummary.verticalWithSubtotals[data.row.index];
          if (r?.isSubtotal || r?.seriesKey === 'total_geral' || r?.seriesKey === 'total_curricular') {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = r?.seriesKey === 'total_geral' ? [219, 234, 254] : [241, 245, 249];
          }
        }
      },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    renderSignaturesBlock(doc);
    addPageNumbers(doc, students);
    doc.save(`dossie_burocratico_completo_${year}.pdf`);
  };

  const handleExportCurrentReportPDF = () => {
    switch (selectedReportKey) {
      case 'quadro_oficial': return generateStageSummaryPDF();
      case 'series_vertical': return generateSeriesVerticalPDF();
      case 'series_horizontal': return generateSeriesHorizontalPDF();
      case 'aee': return generateAeePDF();
      case 'transporte': return generateTransportPDF();
      case 'saeb': return generateSaebPDF();
      case 'docentes': return generateTeacherPDF();
      case 'sexo': return generateGenderPDF();
      case 'zona': return generateZonePDF();
      case 'integral': return generateIntegralPDF();
      case 'dossie_completo': return generateDossieCompletoPDF();
    }
  };

  const generateStageSummaryExcel = () => {
    exportXLSX(getStageSummaryTableRows(), `quadro_resumo_etapas_modalidades_${year}`, 'Quadro Oficial');
  };

  const generatePerSchoolInepExcel = () => {
    const curricularRows = stageSummary.schoolSpreadsheetRows.filter(
      r => r.isCurricular
    );
    const totalTurmas = curricularRows.reduce((acc, r) => acc + r.classesCount, 0);
    const totalAlunos = curricularRows.reduce((acc, r) => acc + r.studentsCount, 0);

    const data = [
      ...curricularRows.map(r => ({
        INEP: r.codigoInep,
        'NOME ESCOLA': r.schoolName,
        PERÍODO: r.periodo,
        ETAPA: r.etapa,
        TURMAS: r.classesCount,
        [year]: r.studentsCount
      })),
      {
        INEP: '',
        'NOME ESCOLA': 'TOTAL ESCOLARIZAÇÃO CURRICULAR',
        PERÍODO: '',
        ETAPA: '',
        TURMAS: totalTurmas,
        [year]: totalAlunos
      }
    ];
    exportXLSX(data, `quadro_por_escola_inep_${year}`, 'Por Escola INEP');
  };

  const generateStageSummaryCSV = () => {
    exportCSV(getStageSummaryTableRows(), `quadro_resumo_etapas_modalidades_${year}`);
  };


  return (
    <div className="space-y-6">
      
      {/* Banner Top Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <Sparkles className="w-5 h-5 text-blue-600" />
            <h2 className="text-base font-extrabold text-slate-900">Relatórios Burocráticos Oficiais</h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Gere relatórios completos com 1 clique nos formatos <strong className="text-slate-800">PDF Oficial</strong>, <strong className="text-emerald-700">Excel (.xlsx)</strong>, <strong className="text-sky-700">CSV</strong> e <strong className="text-slate-700">Texto Copiável</strong>.
          </p>
        </div>

        {/* Direct Export Buttons for the Official Stage & Modality Summary */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={generateStageSummaryPDF}
            className="flex items-center space-x-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold transition-all cursor-pointer shadow-xs"
            title="Baixar Quadro Resumo Oficial em PDF Timbrado"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>PDF Quadro Oficial</span>
          </button>

          <button
            onClick={generateStageSummaryExcel}
            className="flex items-center space-x-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold transition-all cursor-pointer shadow-xs"
            title="Baixar Quadro Resumo Oficial em Excel (.xlsx)"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel Consolidado</span>
          </button>

          <button
            onClick={generatePerSchoolInepExcel}
            className="flex items-center space-x-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-extrabold transition-all cursor-pointer shadow-xs"
            title="Baixar Planilha por Escola (INEP | Escola | Período | Etapa | Alunos)"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Planilha por Escola (INEP)</span>
          </button>

          <button
            onClick={generateStageSummaryCSV}
            className="flex items-center space-x-1.5 px-3 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-extrabold transition-all cursor-pointer shadow-xs"
            title="Baixar Quadro Resumo Oficial em CSV"
          >
            <FileType className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>

          <button
            onClick={() => copyToClipboard(stageSummaryText, 'stage-summary')}
            className="flex items-center space-x-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-extrabold transition-all cursor-pointer shadow-xs"
            title="Copiar Texto do Quadro Oficial"
          >
            {copiedId === 'stage-summary' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedId === 'stage-summary' ? 'Copiado!' : 'Copiar Quadro'}</span>
          </button>
        </div>
      </div>

      {/* Exportar Relatório Atual em PDF + Personalização de Cabeçalho e Rodapé da Escola */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950 border border-slate-700/80 rounded-2xl p-5 text-white shadow-lg space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center space-x-2">
              <Printer className="w-4 h-4 text-blue-400" />
              <h3 className="text-sm font-extrabold text-white">Exportar Relatório Atual em PDF (Cabeçalho e Rodapé Personalizados)</h3>
            </div>
            <p className="text-xs text-slate-300">
              Escolha o relatório desejado abaixo, personalize o cabeçalho e rodapé da escola e gere o PDF oficial via <strong>jsPDF + AutoTable</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHeaderFooterEditor(prev => !prev)}
              className="flex items-center space-x-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 rounded-xl text-xs font-bold transition cursor-pointer"
            >
              <PenTool className="w-3.5 h-3.5 text-amber-400" />
              <span>Personalizar Cabeçalho e Rodapé</span>
              {showHeaderFooterEditor ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setIsHeaderModalOpen(true)}
              className="flex items-center space-x-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-blue-300 border border-blue-500/40 rounded-xl text-xs font-bold transition cursor-pointer"
              title="Abrir configurador completo com brasões/logos e assinaturas"
            >
              <span>Brasões e Assinaturas</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 bg-slate-950/60 p-3 rounded-xl border border-slate-800">
          <div className="flex-1">
            <label htmlFor="selectCurrentBurocraciaReport" className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Relatório Atual para Exportação
            </label>
            <select
              id="selectCurrentBurocraciaReport"
              value={selectedReportKey}
              onChange={(e) => setSelectedReportKey(e.target.value as BurocraciaReportKey)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="quadro_oficial">Quadro Resumo Oficial por Etapa e Modalidade</option>
              <option value="series_vertical">Quantitativo Numérico por Série/Ano (Vertical)</option>
              <option value="series_horizontal">Quantitativo Numérico por Série/Ano (Horizontal)</option>
              <option value="aee">1. Quadro de Educação Especial e AEE ({aeeStudents.length} alunos)</option>
              <option value="transporte">2. Demanda de Transporte Escolar ({transportStudents.length} alunos)</option>
              <option value="saeb">3. Acessibilidade SAEB / INEP ({saebStudents.length} solicitações)</option>
              <option value="docentes">4. Quadro de Lotação Docente ({teachers.length} profissionais)</option>
              <option value="sexo">5. Alunos por Sexo / Gênero ({students.length} alunos)</option>
              <option value="zona">6. Alunos por Zona de Residência ({students.length} alunos)</option>
              <option value="integral">7. Alunos em Tempo Integral 35h+ ({integralStudents.length} alunos)</option>
              <option value="dossie_completo">Dossiê Burocrático Completo (Todos os Quadros Consolidados)</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleExportCurrentReportPDF}
            className="sm:self-end flex items-center justify-center space-x-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-extrabold transition shadow-md cursor-pointer shrink-0"
          >
            <FileText className="w-4 h-4" />
            <span>Exportar Relatório Atual em PDF</span>
          </button>
        </div>

        {/* Inline School Header & Footer Quick Customizer */}
        {showHeaderFooterEditor && (
          <div className="bg-white text-slate-800 rounded-2xl p-4 sm:p-5 border border-slate-200 space-y-4 shadow-inner">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                Personalização Rápida do Cabeçalho e Rodapé da Escola
              </h4>
              <span className="text-[11px] text-slate-500">Aplicado automaticamente em todos os PDFs</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Cabeçalho Linha 1 (Estado / Órgão)</label>
                <input
                  type="text"
                  value={draftHeader.line1}
                  onChange={(e) => setDraftHeader(prev => ({ ...prev, line1: e.target.value }))}
                  placeholder="ESTADO DE ALAGOAS"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-600 mb-1">Cabeçalho Linha 2 (Prefeitura / Ente)</label>
                <input
                  type="text"
                  value={draftHeader.line2}
                  onChange={(e) => setDraftHeader(prev => ({ ...prev, line2: e.target.value }))}
                  placeholder="PREFEITURA MUNICIPAL DE PORTO DE PEDRAS"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-600 mb-1">Cabeçalho Linha 3 (Secretaria)</label>
                <input
                  type="text"
                  value={draftHeader.line3}
                  onChange={(e) => setDraftHeader(prev => ({ ...prev, line3: e.target.value }))}
                  placeholder="SECRETARIA MUNICIPAL DE EDUCAÇÃO"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-600 mb-1">Cabeçalho Linha 4 (Programa / Ano)</label>
                <input
                  type="text"
                  value={draftHeader.line4}
                  onChange={(e) => setDraftHeader(prev => ({ ...prev, line4: e.target.value }))}
                  placeholder={`CENSO ESCOLAR - ${year}`}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs text-blue-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Cabeçalho Linha 5 (Nome Personalizado da Escola / INEP)</label>
                <input
                  type="text"
                  value={draftHeader.line5}
                  onChange={(e) => setDraftHeader(prev => ({ ...prev, line5: e.target.value }))}
                  placeholder={`Automático: ${schoolName}`}
                  className="w-full px-3 py-1.5 border border-blue-300 bg-blue-50/30 rounded-xl font-bold uppercase text-xs"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Rodapé Personalizado da Escola</label>
                <input
                  type="text"
                  value={draftHeader.footerText || ''}
                  onChange={(e) => setDraftHeader(prev => ({ ...prev, footerText: e.target.value }))}
                  placeholder={`Automático: Censo Escolar ${year} - ${schoolName}`}
                  className="w-full px-3 py-1.5 border border-blue-300 bg-blue-50/30 rounded-xl font-medium text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-600">Fonte:</span>
                  <select
                    value={draftHeader.fontFamily}
                    onChange={(e) => setDraftHeader(prev => ({ ...prev, fontFamily: e.target.value as any }))}
                    className="px-2.5 py-1 border border-slate-300 rounded-lg text-xs font-semibold"
                  >
                    <option value="times">Times New Roman</option>
                    <option value="helvetica">Helvetica / Arial</option>
                    <option value="courier">Courier</option>
                  </select>
                </div>

                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftHeader.showSignaturesInPdf !== false}
                    onChange={(e) => setDraftHeader(prev => ({ ...prev, showSignaturesInPdf: e.target.checked }))}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Incluir linhas de assinatura no PDF</span>
                </label>
              </div>

              <button
                type="button"
                onClick={saveDraftHeaderConfig}
                className="flex items-center space-x-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
              >
                {savedNotice ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                <span>{savedNotice ? 'Cabeçalho e Rodapé Salvos!' : 'Salvar Cabeçalho e Rodapé'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Quadro Resumo Oficial */}
      <OfficialStageModalitiesPanel
        classes={classes}
        students={students}
        teachers={teachersUnique}
        schoolName={schoolName}
        year={year}
        headerConfig={effectiveHeaderConfig}
        onOpenStudentsDrilldown={(title, subtitle, list) =>
          setDrilldownModal({ isOpen: true, title, subtitle, type: 'alunos', students: list })
        }
        onOpenClassesDrilldown={(title, subtitle, list) =>
          setDrilldownModal({ isOpen: true, title, subtitle, type: 'turmas', classes: list })
        }
      />

      {/* Interactive Quantitativo Numérico por Série/Ano */}
      <SeriesNumericReportPanel
        classes={classes}
        students={students}
        teachers={teachersUnique}
        schoolName={schoolName}
        year={year}
        headerConfig={effectiveHeaderConfig}
        onOpenStudentsDrilldown={(title, subtitle, list) =>
          setDrilldownModal({ isOpen: true, title, subtitle, type: 'alunos', students: list })
        }
      />

      {/* Grid of 7 Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        
        {/* Card 1: AEE / Inclusão */}
        <div className="bg-white border border-purple-200 rounded-2xl p-5 text-slate-800 shadow-xs flex flex-col justify-between space-y-4 hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between border-b border-purple-100 pb-3">
              <div className="flex items-center space-x-2">
                <HeartHandshake className="w-5 h-5 text-purple-600" />
                <h3 className="text-sm font-extrabold text-slate-900">1. Quadro de Educação Especial e AEE</h3>
              </div>
              <span className="text-xs font-bold text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-md border border-purple-200">
                {aeeStudents.length} alunos
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-3 leading-relaxed">
              Consolida todos os alunos diagnosticados com Autismo (TEA), Deficiências, Transtornos ou matriculados em salas de recursos AEE.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-2 border-t border-purple-50">
            <button
              onClick={generateAeePDF}
              className="flex items-center justify-center space-x-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em PDF Oficial"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              onClick={generateAeeExcel}
              className="flex items-center justify-center space-x-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              onClick={generateAeeCSV}
              className="flex items-center justify-center space-x-1 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em CSV"
            >
              <FileType className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              onClick={() => copyToClipboard(aeeTextSummary, 'aee')}
              className="flex items-center justify-center space-x-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-bold border border-slate-200 transition-all cursor-pointer"
              title="Copiar texto simples"
            >
              {copiedId === 'aee' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'aee' ? 'OK!' : 'Copiar'}</span>
            </button>
          </div>
        </div>

        {/* Card 2: Transporte Escolar */}
        <div className="bg-white border border-amber-200 rounded-2xl p-5 text-slate-800 shadow-xs flex flex-col justify-between space-y-4 hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between border-b border-amber-100 pb-3">
              <div className="flex items-center space-x-2">
                <Bus className="w-5 h-5 text-amber-600" />
                <h3 className="text-sm font-extrabold text-slate-900">2. Demanda de Transporte Escolar</h3>
              </div>
              <span className="text-xs font-bold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-md border border-amber-200">
                {transportStudents.length} alunos
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-3 leading-relaxed">
              Quantitativo de alunos utentes de transporte escolar divididos por turma, tipo de veículo (rodoviário) e responsabilidade pública.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-2 border-t border-amber-50">
            <button
              onClick={generateTransportPDF}
              className="flex items-center justify-center space-x-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em PDF Oficial"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              onClick={generateTransportExcel}
              className="flex items-center justify-center space-x-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              onClick={generateTransportCSV}
              className="flex items-center justify-center space-x-1 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em CSV"
            >
              <FileType className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              onClick={() => copyToClipboard(transportTextSummary, 'transport')}
              className="flex items-center justify-center space-x-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-bold border border-slate-200 transition-all cursor-pointer"
              title="Copiar texto simples"
            >
              {copiedId === 'transport' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'transport' ? 'OK!' : 'Copiar'}</span>
            </button>
          </div>
        </div>

        {/* Card 3: SAEB Accessibility */}
        <div className="bg-white border border-indigo-200 rounded-2xl p-5 text-slate-800 shadow-xs flex flex-col justify-between space-y-4 hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between border-b border-indigo-100 pb-3">
              <div className="flex items-center space-x-2">
                <FileText className="w-5 h-5 text-indigo-600" />
                <h3 className="text-sm font-extrabold text-slate-900">3. Acessibilidade SAEB / INEP</h3>
              </div>
              <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-md border border-indigo-200">
                {saebStudents.length} solicitações
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-3 leading-relaxed">
              Lista nominal de alunos que exigem Auxílio Ledor, Tempo Adicional ou Prova Ampliada no exame do SAEB.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-2 border-t border-indigo-50">
            <button
              onClick={generateSaebPDF}
              className="flex items-center justify-center space-x-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em PDF Oficial"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              onClick={generateSaebExcel}
              className="flex items-center justify-center space-x-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              onClick={generateSaebCSV}
              className="flex items-center justify-center space-x-1 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em CSV"
            >
              <FileType className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              onClick={() => copyToClipboard(saebTextSummary, 'saeb')}
              className="flex items-center justify-center space-x-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-bold border border-slate-200 transition-all cursor-pointer"
              title="Copiar texto simples"
            >
              {copiedId === 'saeb' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'saeb' ? 'OK!' : 'Copiar'}</span>
            </button>
          </div>
        </div>

        {/* Card 4: Teacher Staff Roster */}
        <div className="bg-white border border-emerald-200 rounded-2xl p-5 text-slate-800 shadow-xs flex flex-col justify-between space-y-4 hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between border-b border-emerald-100 pb-3">
              <div className="flex items-center space-x-2">
                <GraduationCap className="w-5 h-5 text-emerald-600" />
                <h3 className="text-sm font-extrabold text-slate-900">4. Quadro de Lotação Docente</h3>
              </div>
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200">
                {teachers.length} {teacherReportMode === 'por_escola' ? 'em sala' : 'únicos'}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-3 leading-relaxed">
              Resumo da situação funcional (Efetivos x Temporários) e titulação de pós-graduação dos profissionais por turma.
            </p>
            {teachersBySchoolSorted.length !== teachersUnique.length && (
              <div className="mt-2.5 flex items-center gap-1.5 bg-slate-50 p-1.5 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setTeacherReportMode('por_escola')}
                  className={`flex-1 py-1 px-2 rounded-lg text-[10px] font-black transition cursor-pointer ${
                    teacherReportMode === 'por_escola'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  Por Escola ({teachersBySchoolSorted.length} em sala)
                </button>
                <button
                  type="button"
                  onClick={() => setTeacherReportMode('cpf_unico')}
                  className={`flex-1 py-1 px-2 rounded-lg text-[10px] font-black transition cursor-pointer ${
                    teacherReportMode === 'cpf_unico'
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  CPF Único ({teachersUnique.length})
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-2 border-t border-emerald-50">
            <button
              onClick={generateTeacherPDF}
              className="flex items-center justify-center space-x-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em PDF Oficial"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF ({teachers.length})</span>
            </button>

            <button
              onClick={generateTeacherExcel}
              className="flex items-center justify-center space-x-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              onClick={generateTeacherCSV}
              className="flex items-center justify-center space-x-1 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em CSV"
            >
              <FileType className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              onClick={() => copyToClipboard(teacherTextSummary, 'teacher')}
              className="flex items-center justify-center space-x-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-bold border border-slate-200 transition-all cursor-pointer"
              title="Copiar texto simples"
            >
              {copiedId === 'teacher' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'teacher' ? 'OK!' : 'Copiar'}</span>
            </button>
          </div>
        </div>

        {/* Card 5: Gender Demographics */}
        <div className="bg-white border border-sky-200 rounded-2xl p-5 text-slate-800 shadow-xs flex flex-col justify-between space-y-4 hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between border-b border-sky-100 pb-3">
              <div className="flex items-center space-x-2">
                <Users className="w-5 h-5 text-sky-600" />
                <h3 className="text-sm font-extrabold text-slate-900">5. Alunos por Sexo / Gênero</h3>
              </div>
              <span className="text-xs font-bold text-sky-700 bg-sky-50 px-2.5 py-0.5 rounded-md border border-sky-200">
                {femaleCount}F / {maleCount}M
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-3 leading-relaxed">
              Detalhamento de gênero biológico (Feminino e Masculino) por turma para preenchimento de formulários e estatísticas.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-2 border-t border-sky-50">
            <button
              onClick={generateGenderPDF}
              className="flex items-center justify-center space-x-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em PDF Oficial"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              onClick={generateGenderExcel}
              className="flex items-center justify-center space-x-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              onClick={generateGenderCSV}
              className="flex items-center justify-center space-x-1 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em CSV"
            >
              <FileType className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              onClick={() => copyToClipboard(genderTextSummary, 'gender')}
              className="flex items-center justify-center space-x-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-bold border border-slate-200 transition-all cursor-pointer"
              title="Copiar texto simples"
            >
              {copiedId === 'gender' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'gender' ? 'OK!' : 'Copiar'}</span>
            </button>
          </div>
        </div>

        {/* Card 6: Residence Zone */}
        <div className="bg-white border border-teal-200 rounded-2xl p-5 text-slate-800 shadow-xs flex flex-col justify-between space-y-4 hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between border-b border-teal-100 pb-3">
              <div className="flex items-center space-x-2">
                <Compass className="w-5 h-5 text-teal-600" />
                <h3 className="text-sm font-extrabold text-slate-900">6. Alunos por Zona de Residência</h3>
              </div>
              <span className="text-xs font-bold text-teal-700 bg-teal-50 px-2.5 py-0.5 rounded-md border border-teal-200">
                {ruralCount} Rural / {urbanaCount} Urbana{naoInformadaZonaCount > 0 ? ` / ${naoInformadaZonaCount} N/I` : ''}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-3 leading-relaxed">
              Mapeamento de residência dos discentes (Zona Rural x Zona Urbana) para planejamento de repasses de transporte e alimentação escolar.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-2 border-t border-teal-50">
            <button
              onClick={generateZonePDF}
              className="flex items-center justify-center space-x-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em PDF Oficial"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              onClick={generateZoneExcel}
              className="flex items-center justify-center space-x-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              onClick={generateZoneCSV}
              className="flex items-center justify-center space-x-1 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em CSV"
            >
              <FileType className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              onClick={() => copyToClipboard(zoneTextSummary, 'zone')}
              className="flex items-center justify-center space-x-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-bold border border-slate-200 transition-all cursor-pointer"
              title="Copiar texto simples"
            >
              {copiedId === 'zone' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'zone' ? 'OK!' : 'Copiar'}</span>
            </button>
          </div>
        </div>

        {/* Card 7: Full-Time / Tempo Integral (35h+) */}
        <div className="bg-white border border-emerald-200 rounded-2xl p-5 text-slate-800 shadow-xs flex flex-col justify-between space-y-4 hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between border-b border-emerald-100 pb-3">
              <div className="flex items-center space-x-2">
                <Clock className="w-5 h-5 text-emerald-600" />
                <h3 className="text-sm font-extrabold text-slate-900">7. Alunos em Tempo Integral (35h+)</h3>
              </div>
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200">
                {integralStudents.length} alunos
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-3 leading-relaxed">
              Lista de alunos com carga horária igual ou superior a 35 horas semanais (Tempo Integral / Programa Escola em Tempo Integral).
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-2 border-t border-emerald-50">
            <button
              onClick={generateIntegralPDF}
              className="flex items-center justify-center space-x-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em PDF Oficial"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              onClick={generateIntegralExcel}
              className="flex items-center justify-center space-x-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              onClick={generateIntegralCSV}
              className="flex items-center justify-center space-x-1 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-[11px] font-bold transition-all cursor-pointer shadow-xs"
              title="Baixar em CSV"
            >
              <FileType className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              onClick={() => copyToClipboard(integralTextSummary, 'integral')}
              className="flex items-center justify-center space-x-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-bold border border-slate-200 transition-all cursor-pointer"
              title="Copiar texto simples"
            >
              {copiedId === 'integral' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'integral' ? 'OK!' : 'Copiar'}</span>
            </button>
          </div>
        </div>

      </div>

      <InteractiveDrilldownModal
        isOpen={drilldownModal.isOpen}
        onClose={() => setDrilldownModal(prev => ({ ...prev, isOpen: false }))}
        title={drilldownModal.title}
        subtitle={drilldownModal.subtitle}
        type={drilldownModal.type}
        students={drilldownModal.students}
        classes={drilldownModal.classes}
        schoolName={schoolName}
        year={year}
        headerConfig={effectiveHeaderConfig}
      />

      <ReportHeaderConfigModal
        isOpen={isHeaderModalOpen}
        onClose={() => setIsHeaderModalOpen(false)}
        config={effectiveHeaderConfig}
        onSave={(newCfg) => {
          setDraftHeader(newCfg);
          if (onUpdateHeaderConfig) onUpdateHeaderConfig(newCfg);
          setSavedNotice(true);
          setTimeout(() => setSavedNotice(false), 2000);
        }}
        schoolName={schoolName}
      />

    </div>
  );
};
