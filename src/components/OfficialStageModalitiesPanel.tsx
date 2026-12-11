import React, { useState, useMemo } from 'react';
import { ClassRecord, ReportHeaderConfig, StudentRecord } from '../types';
import {
  buildStageModalitiesSummary,
  formatOfficialSummaryText,
  ModalityLineItem,
  SchoolStageSpreadsheetRow,
  resolveContextSchoolHeader
} from '../utils/stageModalitiesSummaryUtils';
import {
  BookOpen,
  School,
  Users,
  HeartHandshake,
  Puzzle,
  GraduationCap,
  Copy,
  Check,
  Sparkles,
  Layers,
  Table2,
  Building2,
  FileSpreadsheet,
  FileText
} from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface OfficialStageModalitiesPanelProps {
  classes: ClassRecord[];
  students: StudentRecord[];
  teachers?: any[];
  schoolName: string;
  year: string;
  headerConfig?: ReportHeaderConfig;
  onOpenStudentsDrilldown?: (title: string, subtitle: string, list: StudentRecord[]) => void;
  onOpenClassesDrilldown?: (title: string, subtitle: string, list: ClassRecord[]) => void;
}

export const OfficialStageModalitiesPanel: React.FC<OfficialStageModalitiesPanelProps> = ({
  classes,
  students,
  teachers = [],
  schoolName,
  year,
  headerConfig,
  onOpenStudentsDrilldown,
  onOpenClassesDrilldown
}) => {
  const [panelTab, setPanelTab] = useState<'cards' | 'clean_table' | 'school_spreadsheet'>('cards');
  const [viewMode, setViewMode] = useState<'both' | 'students' | 'classes'>('both');
  const [includeExtraRowsInSpreadsheet, setIncludeExtraRowsInSpreadsheet] = useState<boolean>(false);
  const [copied, setCopied] = useState(false);

  const summary = useMemo(
    () => buildStageModalitiesSummary(classes, students, teachers),
    [classes, students, teachers]
  );

  const filteredSpreadsheetRows = useMemo(() => {
    if (includeExtraRowsInSpreadsheet) return summary.schoolSpreadsheetRows;
    return summary.schoolSpreadsheetRows.filter(r => r.isCurricular);
  }, [summary.schoolSpreadsheetRows, includeExtraRowsInSpreadsheet]);

  const totalSpreadsheetTurmas = useMemo(
    () => filteredSpreadsheetRows.reduce((acc, r) => acc + r.classesCount, 0),
    [filteredSpreadsheetRows]
  );

  const totalSpreadsheetStudents = useMemo(
    () => filteredSpreadsheetRows.reduce((acc, r) => acc + r.studentsCount, 0),
    [filteredSpreadsheetRows]
  );

  const handleCopyText = () => {
    const text = formatOfficialSummaryText(summary, schoolName, year);
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleExportSchoolSpreadsheetExcel = () => {
    const rows: any[] = filteredSpreadsheetRows.map(r => ({
      INEP: r.codigoInep || '-',
      'NOME ESCOLA': r.schoolName,
      PERÍODO: r.periodo,
      ETAPA: r.etapa,
      TURMAS: r.classesCount,
      [year]: r.studentsCount
    }));
    rows.push({
      INEP: '',
      'NOME ESCOLA': 'TOTAL',
      PERÍODO: '',
      ETAPA: '',
      TURMAS: totalSpreadsheetTurmas,
      [year]: totalSpreadsheetStudents
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Censo_${year}`);
    XLSX.writeFile(wb, `planilha_etapas_por_escola_${year}.xlsx`);
  };

  const handleExportSchoolSpreadsheetPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';
    const ctx = resolveContextSchoolHeader(filteredSpreadsheetRows, schoolName);

    let startY = 12;
    if (headerConfig) {
      if (headerConfig.leftLogoUrl) {
        try { doc.addImage(headerConfig.leftLogoUrl, 'PNG', 12, startY, 14, 14); } catch (e) {}
      }
      if (headerConfig.rightLogoUrl) {
        try { doc.addImage(headerConfig.rightLogoUrl, 'PNG', 184, startY, 14, 14); } catch (e) {}
      }
      doc.setFont(fontName, 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(headerConfig.line1 || 'ESTADO DE ALAGOAS', 105, startY, { align: 'center' });
      doc.text(headerConfig.line2 || 'PREFEITURA MUNICIPAL', 105, startY + 4.2, { align: 'center' });
      doc.setFontSize(8.5);
      doc.text(headerConfig.line3 || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO', 105, startY + 8.4, { align: 'center' });
      doc.setTextColor(30, 58, 138);
      doc.text(headerConfig.line4 || `CENSO ESCOLAR - ${year}`, 105, startY + 12.6, { align: 'center' });
      doc.setTextColor(15, 23, 42);
      doc.text((headerConfig.line5 || '').trim() || ctx.displayHeaderLine, 105, startY + 16.8, { align: 'center' });
      startY += 22;
    }

    doc.setFont(fontName, 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`QUADRO POR ESCOLA, PERÍODO E ETAPA — CENSO ESCOLAR ${year}`, 105, startY, { align: 'center' });
    doc.setFontSize(8);
    doc.setFont(fontName, 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(`${ctx.displayHeaderLine} • Emissão: ${new Date().toLocaleDateString('pt-BR')}`, 105, startY + 4.5, { align: 'center' });

    const bodyRows = filteredSpreadsheetRows.map(r => [
      r.codigoInep || '-',
      r.schoolName,
      r.periodo,
      r.etapa,
      String(r.classesCount),
      String(r.studentsCount)
    ]);

    bodyRows.push([
      '',
      'TOTAL',
      '',
      '',
      String(totalSpreadsheetTurmas),
      String(totalSpreadsheetStudents)
    ]);

    autoTable(doc, {
      startY: startY + 8,
      head: [['INEP', 'NOME ESCOLA', 'PERÍODO', 'ETAPA', 'TURMAS', year]],
      body: bodyRows,
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 1.8 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', halign: 'center' },
      columnStyles: {
        0: { halign: 'center', cellWidth: 22 },
        1: { cellWidth: 74 },
        2: { halign: 'center', cellWidth: 22 },
        3: { halign: 'center', cellWidth: 38 },
        4: { halign: 'right', cellWidth: 15 },
        5: { halign: 'right', cellWidth: 15, fontStyle: 'bold' }
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === bodyRows.length - 1) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [241, 245, 249];
        }
      },
      margin: { left: 12, right: 12, bottom: 16 }
    });

    if (headerConfig?.showSignaturesInPdf !== false && headerConfig?.signatures?.length) {
      const sigs = headerConfig.signatures;
      const pw = doc.internal.pageSize.getWidth();
      const ph = doc.internal.pageSize.getHeight();
      let sigY = ((doc as any).lastAutoTable?.finalY || 60) + 18;
      if (sigY + 24 > ph - 16) {
        doc.addPage();
        sigY = 30;
      }
      const usableWidth = pw - 24;
      const colsPerRow = Math.min(sigs.length, 3);
      const colWidth = usableWidth / colsPerRow;
      sigs.forEach((sig, sIdx) => {
        const posX = 12 + (sIdx % 3) * colWidth + colWidth / 2;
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
    }

    const totalPages = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    const footerSchoolLabel = (headerConfig?.line5 || '').trim() || ctx.displayHeaderLine;
    const footerLabel = customFooter || `Censo Escolar ${year} — ${footerSchoolLabel}`;
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      const pw = doc.internal.pageSize.getWidth();
      const ph = doc.internal.pageSize.getHeight();
      doc.setFont(fontName, 'normal');
      doc.setFontSize(7);
      doc.setTextColor(148, 163, 184);
      doc.line(12, ph - 10, pw - 12, ph - 10);
      doc.text(footerLabel, 12, ph - 6);
      doc.text(`Página ${i} de ${totalPages}`, pw - 12, ph - 6, { align: 'right' });
    }

    doc.save(`planilha_etapas_por_escola_${year}.pdf`);
  };

  const renderMetricBadges = (
    item: ModalityLineItem,
    accentColor: 'blue' | 'emerald' | 'indigo' | 'violet' | 'purple' | 'amber' | 'slate',
    hideClassesBadge = false
  ) => {
    const colorMap = {
      blue: {
        cls: 'bg-blue-50 hover:bg-blue-100 text-blue-800 border-blue-200',
        stu: 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600'
      },
      emerald: {
        cls: 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200',
        stu: 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
      },
      indigo: {
        cls: 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-200',
        stu: 'bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-600'
      },
      violet: {
        cls: 'bg-violet-50 hover:bg-violet-100 text-violet-800 border-violet-200',
        stu: 'bg-violet-600 hover:bg-violet-700 text-white border-violet-600'
      },
      purple: {
        cls: 'bg-purple-50 hover:bg-purple-100 text-purple-800 border-purple-200',
        stu: 'bg-purple-600 hover:bg-purple-700 text-white border-purple-600'
      },
      amber: {
        cls: 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-200',
        stu: 'bg-amber-600 hover:bg-amber-700 text-white border-amber-600'
      },
      slate: {
        cls: 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300',
        stu: 'bg-slate-800 hover:bg-slate-900 text-white border-slate-800'
      }
    }[accentColor];

    const showClasses = !hideClassesBadge && (viewMode === 'both' || viewMode === 'classes');
    const showStudents = viewMode === 'both' || viewMode === 'students' || hideClassesBadge;

    const hasOriginClassesOnly =
      item.classes.length === 0 &&
      item.originClassesWithIntegralStudents &&
      item.originClassesWithIntegralStudents.length > 0;

    return (
      <div className="flex items-center gap-1.5 shrink-0">
        {showClasses && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (onOpenClassesDrilldown) {
                const targetClasses = hasOriginClassesOnly
                  ? item.originClassesWithIntegralStudents!
                  : item.classes;
                onOpenClassesDrilldown(
                  hasOriginClassesOnly
                    ? `Turmas Regulares c/ Alunos no Integral via Contraturno — ${item.label} (${targetClasses.length})`
                    : `Turmas — ${item.label} (${item.classes.length})`,
                  item.sublabel || `${schoolName} • Censo ${year}`,
                  targetClasses
                );
              }
            }}
            className={`px-2 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 ${colorMap.cls}`}
            title={
              hasOriginClassesOnly
                ? `0 turmas diretas 35h+, mas ${item.originClassesWithIntegralStudents!.length} turmas regulares possuem alunos que atingem 35h+ via Atividade Complementar`
                : 'Clique para ver a relação dessas turmas'
            }
          >
            <School className="w-3 h-3 opacity-75" />
            <span>
              {item.classes.length} {item.classes.length === 1 ? 'turma' : 'turmas'}
            </span>
          </button>
        )}

        {showStudents && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (onOpenStudentsDrilldown) {
                onOpenStudentsDrilldown(
                  `Alunos — ${item.label} (${item.students.length})`,
                  item.sublabel || `${schoolName} • Censo ${year}`,
                  item.students
                );
              }
            }}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-black transition-all cursor-pointer flex items-center gap-1 shadow-2xs ${colorMap.stu}`}
            title="Clique para ver a relação nominal desses alunos"
          >
            <Users className="w-3 h-3 opacity-90" />
            <span>
              {item.students.length} {item.students.length === 1 ? 'aluno' : 'alunos'}
            </span>
          </button>
        )}
      </div>
    );
  };

  // Consolidated Clean Table Rows
  const consolidatedCleanRows: Array<{
    group: string;
    label: string;
    periodo: string;
    item: ModalityLineItem;
    detail: string;
    isSubtotal?: boolean;
    hideClasses?: boolean;
  }> = [
    {
      group: '1. Educação Infantil',
      label: 'Creche (0 a 3 anos)',
      periodo: 'PARCIAL',
      item: summary.crecheParcial,
      detail: 'Turno parcial (< 35h semanais)'
    },
    {
      group: '1. Educação Infantil',
      label: 'Creche (0 a 3 anos)',
      periodo: 'INTEGRAL',
      item: summary.crecheIntegral,
      detail: 'Jornada integral (35h+ semanais)'
    },
    {
      group: '1. Educação Infantil',
      label: 'Pré-escola (4 e 5 anos)',
      periodo: 'PARCIAL',
      item: summary.preEscolaParcial,
      detail: 'Turno parcial (< 35h semanais)'
    },
    {
      group: '1. Educação Infantil',
      label: 'Pré-escola (4 e 5 anos)',
      periodo: 'INTEGRAL',
      item: summary.preEscolaIntegral,
      detail: 'Jornada integral (35h+ semanais)'
    },
    {
      group: '1. Educação Infantil',
      label: 'Subtotal Educação Infantil',
      periodo: 'TOTAL',
      item: summary.educacaoInfantilTotal,
      detail: 'Creche + Pré-escola',
      isSubtotal: true
    },
    {
      group: '2. Ensino Fundamental',
      label: 'Fundamental — Anos Iniciais (1º ao 5º)',
      periodo: 'PARCIAL',
      item: summary.anosIniciaisRegular,
      detail: 'Turno regular parcial (< 35h)'
    },
    {
      group: '2. Ensino Fundamental',
      label: 'Fundamental — Anos Iniciais (1º ao 5º)',
      periodo: 'INTEGRAL',
      item: summary.anosIniciaisIntegral,
      detail: `Turma 35h+: ${summary.anosIniciaisIntegral.directIntegralStudentsCount || 0} | Regular + Complementar: ${summary.anosIniciaisIntegral.composedIntegralStudentsCount || 0}`
    },
    {
      group: '2. Ensino Fundamental',
      label: 'Fundamental — Anos Finais (6º ao 9º)',
      periodo: 'PARCIAL',
      item: summary.anosFinaisRegular,
      detail: 'Turno regular parcial (< 35h)'
    },
    {
      group: '2. Ensino Fundamental',
      label: 'Fundamental — Anos Finais (6º ao 9º)',
      periodo: 'INTEGRAL',
      item: summary.anosFinaisIntegral,
      detail: `Turma 35h+: ${summary.anosFinaisIntegral.directIntegralStudentsCount || 0} | Regular + Complementar: ${summary.anosFinaisIntegral.composedIntegralStudentsCount || 0}`
    },
    {
      group: '2. Ensino Fundamental',
      label: 'Subtotal Ensino Fundamental',
      periodo: 'TOTAL',
      item: summary.ensinoFundamentalTotal,
      detail: 'Anos Iniciais + Anos Finais',
      isSubtotal: true
    },
    {
      group: '3. EJA (Jovens e Adultos)',
      label: 'EJA — Anos Iniciais (1º Segmento)',
      periodo: 'PARCIAL',
      item: summary.ejaAnosIniciais,
      detail: '1º ao 5º ano (Professor Regente)'
    },
    {
      group: '3. EJA (Jovens e Adultos)',
      label: 'EJA — Anos Finais (2º Segmento)',
      periodo: 'PARCIAL',
      item: summary.ejaAnosFinais,
      detail: '6º ao 9º/10º ano (Por Disciplina)'
    },
    {
      group: '3. EJA (Jovens e Adultos)',
      label: 'Subtotal EJA',
      periodo: 'TOTAL',
      item: summary.ejaTotal,
      detail: '1º Segmento + 2º Segmento',
      isSubtotal: true
    },
    {
      group: '4. Atividade Complementar',
      label: 'Atividade Complementar (Oficinas / Contraturno)',
      periodo: 'CONTRATURNO',
      item: summary.atividadeComplementarTotal,
      detail: `${summary.atividadeComplementarIntegral35h.students.length} somam 35h+ (Integral) • ${summary.atividadeComplementarParcialUnder35h.students.length} permanecem < 35h`
    },
    {
      group: '5. Educação Especial & Inclusão',
      label: 'Atendimento Educacional Especializado (AEE)',
      periodo: 'CONTRATURNO',
      item: summary.aeeAtendimento,
      detail: 'Salas de Recursos Multifuncionais'
    },
    {
      group: '5. Educação Especial & Inclusão',
      label: 'Classes Inclusivas (Escolarização Regular)',
      periodo: 'REGULAR',
      item: summary.classesInclusivas,
      detail: 'Turmas regulares com alunos PCD/TEA ou Transtorno'
    },
    {
      group: '5. Educação Especial & Inclusão',
      label: 'Alunos Educação Especial (Critério MEC)',
      periodo: 'GERAL',
      item: summary.alunosEducacaoEspecialMEC,
      detail: `${summary.alunosSoPcdSemTranstorno.students.length} Só PCD/TEA • ${summary.alunosTranstornos.students.length} Transtornos (TDAH/TOD) • ${summary.alunosInclusaoGeralTotal.students.length} Inclusão Geral`,
      hideClasses: true
    }
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl border border-blue-200 shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
              Quadro Resumo Oficial: Etapas, Modalidades, Turmas e Alunos
            </h3>
            <p className="text-xs text-slate-500">
              Alterne entre os Blocos Visuais, a Tabela Consolidada Limpa e a Planilha Oficial por Escola (INEP | Escola | Período | Etapa).
            </p>
          </div>
        </div>

        {/* Controls: Tab Selector + View Mode + Copy Button */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Primary View Switcher */}
          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => setPanelTab('cards')}
              className={`px-2.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                panelTab === 'cards'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-blue-600" />
              <span>Quadro em Blocos</span>
            </button>

            <button
              type="button"
              onClick={() => setPanelTab('clean_table')}
              className={`px-2.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                panelTab === 'clean_table'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table2 className="w-3.5 h-3.5 text-indigo-600" />
              <span>Tabela Consolidada</span>
            </button>

            <button
              type="button"
              onClick={() => setPanelTab('school_spreadsheet')}
              className={`px-2.5 py-1.5 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                panelTab === 'school_spreadsheet'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Por Escola (Planilha INEP)</span>
            </button>
          </div>

          {panelTab === 'cards' && (
            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('both')}
                className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  viewMode === 'both'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Turmas + Alunos
              </button>
              <button
                type="button"
                onClick={() => setViewMode('students')}
                className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  viewMode === 'students'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Só Alunos
              </button>
              <button
                type="button"
                onClick={() => setViewMode('classes')}
                className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  viewMode === 'classes'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Só Turmas
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleCopyText}
            className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs"
            title="Copiar resumo formatado para colar no WhatsApp ou Ofício"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Resumo Copiado!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-slate-300" />
                <span>Copiar Resumo</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* VIEW 1: INTERACTIVE EXECUTIVE CARDS                                   */}
      {/* ===================================================================== */}
      {panelTab === 'cards' && (
        <>
          {/* Main Grid: Block 1 (Ed. Infantil) + Block 2 (Ensino Fundamental) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* BLOCK 1: EDUCAÇÃO INFANTIL */}
            <div className="bg-sky-50/50 border border-sky-200/90 rounded-2xl p-4 space-y-3 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-sky-200/80 pb-2.5">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-sky-100 text-sky-700 rounded-lg">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                        1. Educação Infantil
                      </h4>
                      <p className="text-[10px] text-slate-500">Creche (0 a 3 anos) e Pré-escola (4 e 5 anos)</p>
                    </div>
                  </div>
                  {renderMetricBadges(summary.educacaoInfantilTotal, 'blue')}
                </div>

                {/* Sub-group: Creche */}
                <div className="bg-white border border-sky-100 rounded-xl p-3 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                    <span className="text-xs font-extrabold text-slate-900">
                      Creche (Berçário / Maternal)
                    </span>
                    {renderMetricBadges(summary.crecheTotal, 'slate')}
                  </div>

                  <div className="space-y-1.5 pt-0.5">
                    <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-slate-300">
                      <div>
                        <span className="font-bold text-slate-700">Creche — Parcial</span>
                        <span className="block text-[10px] text-slate-400">Turno parcial (&lt; 35h)</span>
                      </div>
                      {renderMetricBadges(summary.crecheParcial, 'blue')}
                    </div>

                    <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-emerald-500">
                      <div>
                        <span className="font-bold text-emerald-900">Creche — Integral (35h+)</span>
                        <span className="block text-[10px] text-emerald-700">
                          Jornada integral
                          {(summary.crecheIntegral.composedIntegralStudentsCount || 0) > 0
                            ? ` (Turma 35h+: ${summary.crecheIntegral.directIntegralStudentsCount} | Regular + Complementar: ${summary.crecheIntegral.composedIntegralStudentsCount})`
                            : ''}
                        </span>
                      </div>
                      {renderMetricBadges(summary.crecheIntegral, 'emerald')}
                    </div>
                  </div>
                </div>

                {/* Sub-group: Pré-escola */}
                <div className="bg-white border border-sky-100 rounded-xl p-3 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                    <span className="text-xs font-extrabold text-slate-900">
                      Pré-escola (Pré I e Pré II / 4 e 5 anos)
                    </span>
                    {renderMetricBadges(summary.preEscolaTotal, 'slate')}
                  </div>

                  <div className="space-y-1.5 pt-0.5">
                    <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-slate-300">
                      <div>
                        <span className="font-bold text-slate-700">Pré-escola — Parcial</span>
                        <span className="block text-[10px] text-slate-400">Turno parcial (&lt; 35h)</span>
                      </div>
                      {renderMetricBadges(summary.preEscolaParcial, 'blue')}
                    </div>

                    <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-emerald-500">
                      <div>
                        <span className="font-bold text-emerald-900">Pré-escola — Integral (35h+)</span>
                        <span className="block text-[10px] text-emerald-700">
                          Jornada integral
                          {(summary.preEscolaIntegral.composedIntegralStudentsCount || 0) > 0
                            ? ` (Turma 35h+: ${summary.preEscolaIntegral.directIntegralStudentsCount} | Regular + Complementar: ${summary.preEscolaIntegral.composedIntegralStudentsCount})`
                            : ''}
                        </span>
                      </div>
                      {renderMetricBadges(summary.preEscolaIntegral, 'emerald')}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* BLOCK 2: ENSINO FUNDAMENTAL */}
            <div className="bg-indigo-50/50 border border-indigo-200/90 rounded-2xl p-4 space-y-3 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-indigo-200/80 pb-2.5">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-indigo-100 text-indigo-700 rounded-lg">
                      <BookOpen className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                        2. Ensino Fundamental
                      </h4>
                      <p className="text-[10px] text-slate-500">Anos Iniciais (1º ao 5º) e Anos Finais (6º ao 9º)</p>
                    </div>
                  </div>
                  {renderMetricBadges(summary.ensinoFundamentalTotal, 'indigo')}
                </div>

                {/* Sub-group: Anos Iniciais */}
                <div className="bg-white border border-indigo-100 rounded-xl p-3 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                    <span className="text-xs font-extrabold text-slate-900">
                      Anos Iniciais (1º ao 5º ano)
                    </span>
                    {renderMetricBadges(summary.anosIniciaisTotal, 'slate')}
                  </div>

                  <div className="space-y-1.5 pt-0.5">
                    <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-slate-300">
                      <div>
                        <span className="font-bold text-slate-700">Anos Iniciais — Regular (Parcial)</span>
                        <span className="block text-[10px] text-slate-400">Turno parcial (&lt; 35h)</span>
                      </div>
                      {renderMetricBadges(summary.anosIniciaisRegular, 'indigo')}
                    </div>

                    <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-emerald-500">
                      <div>
                        <span className="font-bold text-emerald-900">Anos Iniciais — Tempo Integral (35h+)</span>
                        <span className="block text-[10px] text-emerald-700 font-semibold">
                          Turma 35h+: {summary.anosIniciaisIntegral.directIntegralStudentsCount || 0} | Regular + Complementar: {summary.anosIniciaisIntegral.composedIntegralStudentsCount || 0}
                        </span>
                      </div>
                      {renderMetricBadges(summary.anosIniciaisIntegral, 'emerald')}
                    </div>
                  </div>
                </div>

                {/* Sub-group: Anos Finais */}
                <div className="bg-white border border-indigo-100 rounded-xl p-3 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                    <span className="text-xs font-extrabold text-slate-900">
                      Anos Finais (6º ao 9º ano)
                    </span>
                    {renderMetricBadges(summary.anosFinaisTotal, 'slate')}
                  </div>

                  <div className="space-y-1.5 pt-0.5">
                    <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-slate-300">
                      <div>
                        <span className="font-bold text-slate-700">Anos Finais — Regular (Parcial)</span>
                        <span className="block text-[10px] text-slate-400">Turno parcial (&lt; 35h)</span>
                      </div>
                      {renderMetricBadges(summary.anosFinaisRegular, 'indigo')}
                    </div>

                    <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-emerald-500">
                      <div>
                        <span className="font-bold text-emerald-900">Anos Finais — Tempo Integral (35h+)</span>
                        <span className="block text-[10px] text-emerald-700 font-semibold">
                          Turma 35h+: {summary.anosFinaisIntegral.directIntegralStudentsCount || 0} | Regular + Complementar: {summary.anosFinaisIntegral.composedIntegralStudentsCount || 0}
                        </span>
                      </div>
                      {renderMetricBadges(summary.anosFinaisIntegral, 'emerald')}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Grid: Block 3 (EJA + Atividade Complementar) + Block 4 (Educação Especial & Inclusão) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Left Column: EJA + Atividade Complementar */}
            <div className="space-y-4 flex flex-col justify-between">
              {/* BLOCK 3: EJA */}
              <div className="bg-amber-50/50 border border-amber-200/90 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-amber-200/80 pb-2.5">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-amber-100 text-amber-800 rounded-lg">
                      <GraduationCap className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                        3. EJA (Jovens e Adultos)
                      </h4>
                      <p className="text-[10px] text-slate-500">Anos Iniciais (1º Seg.) e Anos Finais (2º Seg.)</p>
                    </div>
                  </div>
                  {renderMetricBadges(summary.ejaTotal, 'amber')}
                </div>

                <div className="bg-white border border-amber-100 rounded-xl p-3 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-amber-400">
                    <div>
                      <span className="font-bold text-slate-800">EJA — Anos Iniciais (1º ao 5º ano)</span>
                      <span className="block text-[10px] text-slate-500">1º Segmento • Professor Regente Único</span>
                    </div>
                    {renderMetricBadges(summary.ejaAnosIniciais, 'amber')}
                  </div>

                  <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-amber-600 pt-1.5 border-t border-slate-100">
                    <div>
                      <span className="font-bold text-slate-800">EJA — Anos Finais (6º ao 9º/10º ano)</span>
                      <span className="block text-[10px] text-slate-500">2º Segmento • Professores por Disciplina</span>
                    </div>
                    {renderMetricBadges(summary.ejaAnosFinais, 'amber')}
                  </div>
                </div>
              </div>

              {/* BLOCK 4: ATIVIDADE COMPLEMENTAR */}
              <div className="bg-violet-50/50 border border-violet-200/90 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-violet-200/80 pb-2.5">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-violet-100 text-violet-700 rounded-lg">
                      <Puzzle className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                        4. Atividade Complementar
                      </h4>
                      <p className="text-[10px] text-slate-500">
                        Contraturno e Oficinas ({summary.atividadeComplementarTotal.extraEnrollmentsCount || 0} matrículas em oficinas)
                      </p>
                    </div>
                  </div>
                  {renderMetricBadges(summary.atividadeComplementarTotal, 'violet')}
                </div>

                <div className="bg-white border border-violet-100 rounded-xl p-3 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-emerald-500">
                    <div>
                      <span className="font-bold text-emerald-900">Regular + Complementar (35h+ semanais)</span>
                      <span className="block text-[10px] text-emerald-700">Contabilizados no Tempo Integral da Rede</span>
                    </div>
                    {renderMetricBadges(summary.atividadeComplementarIntegral35h, 'emerald', true)}
                  </div>

                  <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-violet-400 pt-1.5 border-t border-slate-100">
                    <div>
                      <span className="font-bold text-slate-700">Permanecem em Jornada Parcial (&lt; 35h)</span>
                      <span className="block text-[10px] text-slate-500">Fazem complementar mas somam &lt; 35h</span>
                    </div>
                    {renderMetricBadges(summary.atividadeComplementarParcialUnder35h, 'violet', true)}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: BLOCK 5: EDUCAÇÃO ESPECIAL & INCLUSÃO */}
            <div className="bg-purple-50/50 border border-purple-200/90 rounded-2xl p-4 space-y-3 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-purple-200/80 pb-2.5">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-purple-100 text-purple-700 rounded-lg">
                      <HeartHandshake className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                        5. Educação Especial & Inclusão
                      </h4>
                      <p className="text-[10px] text-slate-500">
                        AEE, Classes Inclusivas, Educ. Especial ({summary.alunosEducacaoEspecialMEC.students.length}) e Inclusão Geral ({summary.alunosInclusaoGeralTotal.students.length})
                      </p>
                    </div>
                  </div>
                  {renderMetricBadges(summary.alunosInclusaoGeralTotal, 'purple', true)}
                </div>

                {/* Sub-box A: AEE & Classes Inclusivas */}
                <div className="bg-white border border-purple-100 rounded-xl p-3 space-y-2.5 shadow-2xs">
                  <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-purple-500">
                    <div>
                      <span className="font-bold text-slate-900">AEE (Atendimento Educacional Especializado)</span>
                      <span className="block text-[10px] text-slate-500">
                        Salas de Recursos Multifuncionais
                        {summary.exclusiveAeeCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenStudentsDrilldown &&
                              onOpenStudentsDrilldown(
                                `Alunos Apenas no AEE (${summary.exclusiveAeeCount})`,
                                `Estudantes matriculados exclusivamente em turma de AEE (sem turma regular na rede)`,
                                summary.exclusiveAeeStudents
                              )
                            }
                            className="ml-1.5 text-purple-700 font-extrabold underline hover:text-purple-900 cursor-pointer"
                          >
                            ({summary.exclusiveAeeCount} apenas no AEE)
                          </button>
                        )}
                      </span>
                    </div>
                    {renderMetricBadges(summary.aeeAtendimento, 'purple')}
                  </div>

                  <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-indigo-500 pt-2 border-t border-slate-100">
                    <div>
                      <span className="font-bold text-slate-900">Classes Inclusivas (Escolarização Regular)</span>
                      <span className="block text-[10px] text-slate-500">Turmas regulares que possuem alunos PCD/Transtorno</span>
                    </div>
                    {renderMetricBadges(summary.classesInclusivas, 'indigo')}
                  </div>
                </div>

                {/* Sub-box B: Alunos Educação Especial vs Só PCD vs Transtornos vs Total Inclusão */}
                <div className="bg-white border border-purple-200 rounded-xl p-3 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-blue-600">
                    <div>
                      <span className="font-extrabold text-blue-950">Alunos Educação Especial (Critério Censo)</span>
                      <span className="block text-[10px] text-blue-700">Deficiências, TEA e Altas Habilidades</span>
                    </div>
                    {renderMetricBadges(summary.alunosEducacaoEspecialMEC, 'blue', true)}
                  </div>

                  <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-teal-500 pt-1.5 border-t border-slate-100">
                    <div>
                      <span className="font-bold text-slate-800">Alunos Só PCD/TEA (Sem TDAH/Transtornos)</span>
                      <span className="block text-[10px] text-slate-500">Inclusão Geral exceto os {summary.alunosTranstornos.students.length} com transtornos</span>
                    </div>
                    {renderMetricBadges(summary.alunosSoPcdSemTranstorno, 'emerald', true)}
                  </div>

                  <div className="flex items-center justify-between text-xs pl-2 border-l-2 border-indigo-400 pt-1.5 border-t border-slate-100">
                    <div>
                      <span className="font-bold text-slate-800">Alunos com Transtornos (TDAH / Dislexia / TOD)</span>
                      <span className="block text-[10px] text-slate-500">Transtornos funcionais e de aprendizagem</span>
                    </div>
                    {renderMetricBadges(summary.alunosTranstornos, 'indigo', true)}
                  </div>

                  <div className="flex items-center justify-between text-xs bg-purple-50/90 p-2.5 rounded-lg border border-purple-200 mt-1">
                    <div>
                      <span className="font-black text-purple-950 uppercase text-[11px]">
                        Inclusão Geral (Total Único)
                      </span>
                      <span className="block text-[10px] text-purple-700 font-semibold">
                        {summary.alunosSoPcdSemTranstorno.students.length} Só PCD + {summary.alunosTranstornos.students.length} Transtornos = {summary.alunosInclusaoGeralTotal.students.length} Geral
                      </span>
                    </div>
                    {renderMetricBadges(summary.alunosInclusaoGeralTotal, 'purple', true)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* VIEW 2: CLEAN CONSOLIDATED TABLE (NO SLASHES, SEPARATE COLUMNS)       */}
      {/* ===================================================================== */}
      {panelTab === 'clean_table' && (
        <div className="space-y-3">
          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-900 text-white uppercase text-[11px] font-extrabold">
                  <th className="py-3 px-4">Bloco / Modalidade</th>
                  <th className="py-3 px-4">Etapa / Especificação</th>
                  <th className="py-3 px-3 text-center">Período</th>
                  <th className="py-3 px-3 text-center">Turmas</th>
                  <th className="py-3 px-3 text-center">Alunos</th>
                  <th className="py-3 px-4">Detalhamento</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {consolidatedCleanRows.map((row, idx) => (
                  <tr
                    key={idx}
                    className={
                      row.isSubtotal
                        ? 'bg-slate-100/90 font-extrabold text-slate-900'
                        : 'hover:bg-blue-50/40 transition-colors'
                    }
                  >
                    <td className="py-2.5 px-4 text-slate-600 font-bold">{row.group}</td>
                    <td className="py-2.5 px-4 font-bold text-slate-900">{row.label}</td>
                    <td className="py-2.5 px-3 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                          row.periodo === 'INTEGRAL'
                            ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                            : row.periodo === 'PARCIAL'
                            ? 'bg-blue-50 text-blue-800 border border-blue-200'
                            : row.periodo === 'TOTAL'
                            ? 'bg-slate-800 text-white'
                            : 'bg-purple-50 text-purple-800 border border-purple-200'
                        }`}
                      >
                        {row.periodo}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      {row.hideClasses ? (
                        <span className="text-slate-400">-</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (onOpenClassesDrilldown) {
                              const targetCls =
                                row.item.classes.length === 0 && row.item.originClassesWithIntegralStudents?.length
                                  ? row.item.originClassesWithIntegralStudents
                                  : row.item.classes;
                              onOpenClassesDrilldown(
                                `Turmas — ${row.label} (${targetCls.length})`,
                                row.detail,
                                targetCls
                              );
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-800 hover:text-indigo-900 font-black transition cursor-pointer"
                        >
                          {row.item.classes.length}
                        </button>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenStudentsDrilldown) {
                            onOpenStudentsDrilldown(
                              `Alunos — ${row.label} (${row.item.students.length})`,
                              row.detail,
                              row.item.students
                            );
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-600 text-blue-900 hover:text-white font-black transition cursor-pointer"
                      >
                        {row.item.students.length}
                      </button>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-800 text-white font-bold text-xs border-b border-slate-700">
                  <td colSpan={3} className="py-2.5 px-4 uppercase">
                    6. TOTAL ESCOLARIZAÇÃO CURRICULAR (CRECHE + PRÉ + FUNDAMENTAL + EJA)
                  </td>
                  <td className="py-2.5 px-3 text-center">{summary.totalRegularClasses.length}</td>
                  <td className="py-2.5 px-3 text-center text-sky-300 font-black">{summary.totalCurricularStudents.length}</td>
                  <td className="py-2.5 px-4 text-slate-300 font-medium">
                    Etapas regulares de escolarização
                  </td>
                </tr>
                <tr className="bg-slate-900 text-white font-black text-xs">
                  <td colSpan={3} className="py-3 px-4 uppercase">
                    TOTAL GERAL DA REDE / UNIDADE
                  </td>
                  <td className="py-3 px-3 text-center">{summary.totalAllActiveClasses.length}</td>
                  <td className="py-3 px-3 text-center text-emerald-300">
                    {summary.exclusiveAeeCount > 0
                      ? `${summary.totalGeralCensoCount} (${summary.totalCurricularStudents.length} + ${summary.exclusiveAeeCount})`
                      : summary.totalUniqueStudents.length}
                  </td>
                  <td className="py-3 px-4 text-slate-300 font-medium">
                    {summary.exclusiveAeeCount > 0
                      ? `${summary.totalGeralCensoCount} únicos (${summary.totalCurricularStudents.length} curricular + ${summary.exclusiveAeeCount} exclusivos AEE)`
                      : 'Todas as turmas e alunos únicos'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 3: SCHOOL-BY-SCHOOL SPREADSHEET TABLE (MODELO PLANILHA INEP)     */}
      {/* ===================================================================== */}
      {panelTab === 'school_spreadsheet' && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-xs font-extrabold text-slate-800 uppercase">
                Modelo Oficial por Escola (INEP | Escola | Período | Etapa):
              </span>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer bg-white px-3 py-1.5 rounded-lg border border-slate-200">
                <input
                  type="checkbox"
                  checked={includeExtraRowsInSpreadsheet}
                  onChange={(e) => setIncludeExtraRowsInSpreadsheet(e.target.checked)}
                  className="rounded text-blue-600"
                />
                <span>Incluir linhas de Contraturno (Ativ. Complementar e AEE)</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportSchoolSpreadsheetExcel}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Baixar Planilha Excel (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={handleExportSchoolSpreadsheetPDF}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Baixar PDF</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-300 rounded-xl shadow-2xs">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-900 text-white font-black uppercase text-[11px] border-b border-slate-400">
                  <th className="py-2.5 px-3 border-r border-slate-700 text-center w-28">INEP</th>
                  <th className="py-2.5 px-3 border-r border-slate-700">NOME ESCOLA</th>
                  <th className="py-2.5 px-3 border-r border-slate-700 text-center w-32">PERÍODO</th>
                  <th className="py-2.5 px-3 border-r border-slate-700 text-center">ETAPA</th>
                  <th className="py-2.5 px-3 border-r border-slate-700 text-right w-24">TURMAS</th>
                  <th className="py-2.5 px-3 text-right w-24">{year}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-medium text-slate-900">
                {filteredSpreadsheetRows.map((row: SchoolStageSpreadsheetRow, idx: number) => (
                  <tr
                    key={`${row.codigoInep}-${row.schoolName}-${row.periodo}-${row.etapa}-${idx}`}
                    className="hover:bg-blue-50/60 transition-colors"
                  >
                    <td className="py-2 px-3 border-r border-slate-200 text-center font-mono text-[11px] text-slate-700">
                      {row.codigoInep || '-'}
                    </td>
                    <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-900">
                      {row.schoolName}
                    </td>
                    <td className="py-2 px-3 border-r border-slate-200 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                          row.periodo === 'INTEGRAL'
                            ? 'bg-emerald-100 text-emerald-900'
                            : row.periodo === 'PARCIAL'
                            ? 'bg-slate-100 text-slate-800'
                            : 'bg-purple-100 text-purple-900'
                        }`}
                      >
                        {row.periodo}
                      </span>
                    </td>
                    <td className="py-2 px-3 border-r border-slate-200 text-center font-bold text-slate-800">
                      {row.etapa}
                    </td>
                    <td className="py-2 px-3 border-r border-slate-200 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenClassesDrilldown) {
                            onOpenClassesDrilldown(
                              `Turmas — ${row.schoolName} (${row.etapa} • ${row.periodo})`,
                              `INEP: ${row.codigoInep || 'N/I'} • ${row.classesCount} turma(s)`,
                              row.classes
                            );
                          }
                        }}
                        className="font-bold text-indigo-700 hover:underline cursor-pointer"
                      >
                        {row.classesCount}
                      </button>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenStudentsDrilldown) {
                            onOpenStudentsDrilldown(
                              `Alunos — ${row.schoolName} (${row.etapa} • ${row.periodo})`,
                              `INEP: ${row.codigoInep || 'N/I'} • ${row.studentsCount} aluno(s)`,
                              row.students
                            );
                          }
                        }}
                        className="font-black text-slate-900 hover:text-blue-700 hover:underline cursor-pointer"
                      >
                        {row.studentsCount}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 border-t-2 border-slate-900 font-black text-slate-950 text-xs">
                  <td colSpan={4} className="py-2.5 px-3 text-right border-r border-slate-300 uppercase">
                    TOTAL
                  </td>
                  <td className="py-2.5 px-3 text-right border-r border-slate-300 text-indigo-900">
                    {totalSpreadsheetTurmas.toLocaleString('pt-BR')}
                  </td>
                  <td className="py-2.5 px-3 text-right text-blue-900">
                    {totalSpreadsheetStudents.toLocaleString('pt-BR')}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
