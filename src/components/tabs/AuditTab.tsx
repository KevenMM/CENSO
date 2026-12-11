import React, { useState, useMemo } from 'react';
import { SchoolDataset, StudentRecord, AgeCutoffCriterion, ReportHeaderConfig } from '../../types';
import { fixMojibake, fixMojibakeDeep } from '../../utils/csvParser';
import { runDatasetAudit, AuditAlertItem } from '../../utils/auditChecker';
import { getLastWednesdayOfMay } from '../../utils/ageUtils';
import { QuickEditModal } from '../QuickEditModal';
import {
  ShieldAlert,
  ShieldCheck,
  Clock,
  Eye,
  Filter,
  Search,
  CheckCircle2,
  Edit3,
  Trash2,
  AlertTriangle,
  Info,
  Sliders,
  FileText,
  FileSpreadsheet
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

const AGE_CRITERION_STORAGE_KEY = 'census_age_criterion_v1';

export interface AuditDatasetChangeMeta {
  action: 'save' | 'confirm' | 'delete';
  type: 'student' | 'teacher' | 'class';
  itemId: string;
  patch?: any;
  schoolName?: string;
}

interface AuditTabProps {
  dataset: SchoolDataset;
  schoolName: string;
  year: string;
  headerConfig?: ReportHeaderConfig;
  onUpdateDataset: (updatedDataset: SchoolDataset, meta?: AuditDatasetChangeMeta) => void;
  onSelectStudentDetail: (student: StudentRecord) => void;
  onOpenAuditReportsModal?: () => void;
}

function normSearch(val?: string): string {
  return (val || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export const AuditTab: React.FC<AuditTabProps> = ({
  dataset: rawDataset,
  schoolName: rawSchoolName,
  year,
  headerConfig,
  onUpdateDataset,
  onSelectStudentDetail,
  onOpenAuditReportsModal
}) => {
  const dataset = useMemo(() => fixMojibakeDeep(rawDataset), [rawDataset]);
  const schoolName = useMemo(() => fixMojibake(rawSchoolName), [rawSchoolName]);

  const [criterion, setCriterion] = useState<AgeCutoffCriterion>(() => {
    try {
      const saved = localStorage.getItem(AGE_CRITERION_STORAGE_KEY);
      if (saved === 'inep_birth_year' || saved === 'march_31' || saved === 'may_last_wednesday') {
        return saved;
      }
    } catch (e) {
      console.warn('Erro ao carregar criterio de idade:', e);
    }
    return 'inep_birth_year';
  });

  // Filter States for Age Status Pills
  const [showIdeal, setShowIdeal] = useState<boolean>(true);
  const [showAbove1, setShowAbove1] = useState<boolean>(true);
  const [showDistortion, setShowDistortion] = useState<boolean>(true);
  const [showBelow, setShowBelow] = useState<boolean>(true);
  const [showUnknown, setShowUnknown] = useState<boolean>(true);

  // General Filter & Search States
  const [selectedGroupKey, setSelectedGroupKey] = useState<string>('all');
  const [selectedSeverity, setSelectedSeverity] = useState<'all' | 'critico' | 'atencao' | 'info'>('all');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<'all' | 'student' | 'teacher' | 'class'>('all');
  const [auditStatusFilter, setAuditStatusFilter] = useState<'all' | 'pendente' | 'confirmado'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Quick Edit Modal & Delete Confirm Modal states
  const [quickEditItem, setQuickEditItem] = useState<{
    type: 'student' | 'teacher' | 'class';
    item: any;
  } | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    type: 'student' | 'teacher' | 'class';
    title: string;
    schoolName?: string;
  } | null>(null);

  const handleCriterionChange = (newCriterion: AgeCutoffCriterion) => {
    setCriterion(newCriterion);
    try {
      localStorage.setItem(AGE_CRITERION_STORAGE_KEY, newCriterion);
    } catch (e) {
      console.error('Erro ao salvar criterio no localStorage:', e);
    }
  };

  // Memoized full Audit
  const auditResult = useMemo(() => runDatasetAudit(dataset, criterion), [dataset, criterion]);

  // Last Wednesday of May display
  const lastWedMay = getLastWednesdayOfMay(parseInt(year, 10) || 2026);
  const formattedLastWedMay = `${lastWedMay.getDate().toString().padStart(2, '0')}/05/${lastWedMay.getFullYear()}`;

  const allAlertItems: AuditAlertItem[] = useMemo(
    () => auditResult.groups.flatMap(g => g.items),
    [auditResult]
  );

  // Map groupKey -> Set<itemId> for O(1) filtering
  const groupItemIdSets = useMemo(() => {
    const map = new Map<string, Set<string>>();
    auditResult.groups.forEach(g => {
      map.set(g.key, new Set(g.items.map(i => i.id)));
    });
    return map;
  }, [auditResult]);

  const typeCounts = useMemo(() => {
    let student = 0;
    let teacher = 0;
    let classCount = 0;
    allAlertItems.forEach(i => {
      if (i.type === 'student') student++;
      else if (i.type === 'teacher') teacher++;
      else if (i.type === 'class') classCount++;
    });
    return { student, teacher, classCount };
  }, [allAlertItems]);

  const filteredItems = useMemo(() => {
    const q = normSearch(searchQuery);
    const activeGroupSet = selectedGroupKey !== 'all' ? groupItemIdSets.get(selectedGroupKey) : undefined;

    return allAlertItems.filter(item => {
      if (q !== '') {
        const searchable = normSearch(
          [
            item.title,
            item.categoryTitle,
            item.description,
            item.recommendation,
            item.student?.cpf,
            item.student?.identificacaoUnica,
            item.student?.codigoMatricula,
            item.student?.nomeTurma,
            item.student?.schoolName,
            item.teacher?.cpf,
            item.teacher?.identificacaoUnica,
            item.teacher?.nomeTurma,
            item.teacher?.schoolName,
            item.classItem?.codigoTurma,
            item.classItem?.nomeTurma,
            item.classItem?.schoolName
          ]
            .filter(Boolean)
            .join(' ')
        );
        if (!searchable.includes(q)) return false;
      }

      if (activeGroupSet && !activeGroupSet.has(item.id)) {
        return false;
      }

      if (selectedSeverity !== 'all' && item.severity !== selectedSeverity) return false;
      if (selectedTypeFilter !== 'all' && item.type !== selectedTypeFilter) return false;

      if (auditStatusFilter === 'pendente' && item.auditStatus === 'confirmado') return false;
      if (auditStatusFilter === 'confirmado' && item.auditStatus !== 'confirmado') return false;

      if (item.ageAnalysis) {
        const st = item.ageAnalysis.status;
        if (st === 'distortion' && !showDistortion) return false;
        if (st === 'above_1' && !showAbove1) return false;
        if (st === 'below' && !showBelow) return false;
        if (st === 'unknown' && !showUnknown) return false;
        if (st === 'ideal' && !showIdeal) return false;
      }

      return true;
    });
  }, [
    allAlertItems,
    searchQuery,
    selectedGroupKey,
    groupItemIdSets,
    selectedSeverity,
    selectedTypeFilter,
    auditStatusFilter,
    showDistortion,
    showAbove1,
    showBelow,
    showUnknown,
    showIdeal
  ]);

  // Action: Save edited item
  const handleSaveItem = (updated: any) => {
    if (!quickEditItem) return;
    const { type, item } = quickEditItem;
    const patch = { ...updated, auditStatus: 'confirmado' as const };

    if (type === 'student') {
      const updatedStudents = dataset.students.map(s => (s.id === item.id ? { ...s, ...patch } : s));
      onUpdateDataset(
        { ...dataset, students: updatedStudents },
        { action: 'save', type: 'student', itemId: item.id, patch, schoolName: item.schoolName }
      );
    } else if (type === 'teacher') {
      const updatedTeachers = dataset.teachers.map(t => (t.id === item.id ? { ...t, ...patch } : t));
      onUpdateDataset(
        { ...dataset, teachers: updatedTeachers },
        { action: 'save', type: 'teacher', itemId: item.id, patch, schoolName: item.schoolName }
      );
    } else if (type === 'class') {
      const updatedClasses = dataset.classes.map(c => (c.id === item.id ? { ...c, ...patch } : c));
      onUpdateDataset(
        { ...dataset, classes: updatedClasses },
        { action: 'save', type: 'class', itemId: item.id, patch, schoolName: item.schoolName }
      );
    }
  };

  // Action: Delete item
  const handleDeleteItem = (id: string, type: 'student' | 'teacher' | 'class', targetSchoolName?: string) => {
    if (type === 'student') {
      const updatedStudents = dataset.students.filter(s => s.id !== id);
      onUpdateDataset(
        { ...dataset, students: updatedStudents },
        { action: 'delete', type: 'student', itemId: id, schoolName: targetSchoolName }
      );
    } else if (type === 'teacher') {
      const updatedTeachers = dataset.teachers.filter(t => t.id !== id);
      onUpdateDataset(
        { ...dataset, teachers: updatedTeachers },
        { action: 'delete', type: 'teacher', itemId: id, schoolName: targetSchoolName }
      );
    } else if (type === 'class') {
      const updatedClasses = dataset.classes.filter(c => c.id !== id);
      onUpdateDataset(
        { ...dataset, classes: updatedClasses },
        { action: 'delete', type: 'class', itemId: id, schoolName: targetSchoolName }
      );
    }
  };

  // Action: Mark as confirmed
  const handleConfirmItem = (id: string, type: 'student' | 'teacher' | 'class', targetSchoolName?: string) => {
    if (type === 'student') {
      const updatedStudents = dataset.students.map(s => (s.id === id ? { ...s, auditStatus: 'confirmado' as const } : s));
      onUpdateDataset(
        { ...dataset, students: updatedStudents },
        { action: 'confirm', type: 'student', itemId: id, schoolName: targetSchoolName }
      );
    } else if (type === 'teacher') {
      const updatedTeachers = dataset.teachers.map(t => (t.id === id ? { ...t, auditStatus: 'confirmado' as const } : t));
      onUpdateDataset(
        { ...dataset, teachers: updatedTeachers },
        { action: 'confirm', type: 'teacher', itemId: id, schoolName: targetSchoolName }
      );
    } else if (type === 'class') {
      const updatedClasses = dataset.classes.map(c => (c.id === id ? { ...c, auditStatus: 'confirmado' as const } : c));
      onUpdateDataset(
        { ...dataset, classes: updatedClasses },
        { action: 'confirm', type: 'class', itemId: id, schoolName: targetSchoolName }
      );
    }
  };

  const getItemInepId = (item: AuditAlertItem): string => {
    if (item.student) return item.student.identificacaoUnica || item.student.codigoMatricula || item.student.id || 'N/I';
    if (item.teacher) return item.teacher.identificacaoUnica || item.teacher.id || 'N/I';
    if (item.classItem) return item.classItem.codigoTurma || item.classItem.id || 'N/I';
    return 'N/I';
  };

  // Export Official Audit PDF (replaces forbidden window.open)
  const handleExportAuditPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const centerX = pageWidth / 2;
    let startY = 12;

    if (headerConfig?.leftLogoUrl) {
      try { doc.addImage(headerConfig.leftLogoUrl, 'PNG', 14, startY, 14, 14); } catch (e) {}
    }
    if (headerConfig?.rightLogoUrl) {
      try { doc.addImage(headerConfig.rightLogoUrl, 'PNG', pageWidth - 28, startY, 14, 14); } catch (e) {}
    }

    doc.setFont(fontName, 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(headerConfig?.line1 || 'ESTADO DE ALAGOAS', centerX, startY, { align: 'center' });
    doc.text(headerConfig?.line2 || 'PREFEITURA MUNICIPAL DE PORTO DE PEDRAS', centerX, startY + 4.3, { align: 'center' });
    doc.setFontSize(8.5);
    doc.text(headerConfig?.line3 || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO', centerX, startY + 8.6, { align: 'center' });
    doc.setTextColor(30, 58, 138);
    doc.text(headerConfig?.line4 || `AUDITORIA & VALIDAÇÃO DO CENSO ESCOLAR ${year}`, centerX, startY + 12.9, { align: 'center' });
    doc.setTextColor(15, 23, 42);
    doc.text((headerConfig?.line5 || '').trim() || schoolName, centerX, startY + 17.2, { align: 'center' });
    startY += 21;

    doc.setFillColor(15, 23, 42);
    doc.rect(14, startY, pageWidth - 28, 8.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9);
    doc.text(
      `RELATÓRIO SINTÉTICO DE INCONSISTÊNCIAS E ALERTAS — ${filteredItems.length} REGISTRO(S)`,
      centerX,
      startY + 5.7,
      { align: 'center' }
    );

    const sevLabelMap: Record<'critico' | 'atencao' | 'info', string> = {
      critico: 'CRÍTICO',
      atencao: 'ATENÇÃO',
      info: 'AVISO'
    };
    const typeLabelMap: Record<'student' | 'teacher' | 'class', string> = {
      student: 'Aluno',
      teacher: 'Docente',
      class: 'Turma'
    };

    const bodyRows =
      filteredItems.length > 0
        ? filteredItems.map(item => [
            sevLabelMap[item.severity],
            typeLabelMap[item.type],
            item.title,
            getItemInepId(item),
            item.student?.schoolName || item.teacher?.schoolName || item.classItem?.schoolName || schoolName,
            item.categoryTitle,
            item.description,
            item.recommendation
          ])
        : [['—', '—', 'Nenhuma inconsistência encontrada para os filtros selecionados', '—', schoolName, '—', '—', '—']];

    autoTable(doc, {
      startY: startY + 12,
      head: [['Gravidade', 'Tipo', 'Registro / Nome', 'ID INEP', 'Unidade Escolar', 'Categoria', 'Inconsistência', 'Ação Recomendada']],
      body: bodyRows,
      theme: 'grid',
      styles: { fontSize: 6.8, font: fontName, cellPadding: 1.8, overflow: 'linebreak' },
      headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 16, fontStyle: 'bold', halign: 'center' },
        1: { cellWidth: 16, halign: 'center' },
        2: { cellWidth: 38, fontStyle: 'bold' },
        3: { cellWidth: 24 },
        4: { cellWidth: 34 },
        5: { cellWidth: 36 },
        6: { cellWidth: 52 },
        7: { cellWidth: 53 }
      },
      didParseCell: data => {
        if (data.section === 'body' && data.column.index === 0) {
          const val = String(data.cell.raw || '');
          if (val === 'CRÍTICO') data.cell.styles.textColor = [185, 28, 28];
          else if (val === 'ATENÇÃO') data.cell.styles.textColor = [180, 83, 9];
          else data.cell.styles.textColor = [3, 105, 161];
        }
      },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    if (headerConfig?.showSignaturesInPdf !== false && headerConfig?.signatures?.length) {
      const sigs = headerConfig.signatures;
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
          doc.text(sig.name, posX, posY + 8, { align: 'center' });
        }
      });
    }

    const totalPages = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(7.5);
      doc.setFont(fontName, 'normal');
      doc.setTextColor(100, 116, 139);
      doc.text(customFooter || `${schoolName} · Auditoria do Censo ${year}`, 14, pageHeight - 8);
      doc.text(`Página ${i} de ${totalPages}`, pageWidth - 14, pageHeight - 8, { align: 'right' });
    }

    doc.save(`auditoria_censo_${year}.pdf`);
  };

  const handleExportAuditExcel = () => {
    const rows = filteredItems.map(item => ({
      Gravidade: item.severity === 'critico' ? 'Crítico' : item.severity === 'atencao' ? 'Atenção' : 'Aviso',
      Tipo: item.type === 'student' ? 'Aluno' : item.type === 'teacher' ? 'Profissional' : 'Turma',
      Registro: item.title,
      ID_INEP: getItemInepId(item),
      CPF: item.student?.cpf || item.teacher?.cpf || '',
      Turma: item.student?.nomeTurma || item.teacher?.nomeTurma || item.classItem?.nomeTurma || '',
      Escola: item.student?.schoolName || item.teacher?.schoolName || item.classItem?.schoolName || schoolName,
      Categoria: item.categoryTitle,
      Inconsistência: item.description,
      Recomendação: item.recommendation,
      Status: item.auditStatus === 'confirmado' ? 'Confirmado' : 'Pendente'
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Auditoria_Censo');
    XLSX.writeFile(wb, `auditoria_censo_${year}.xlsx`);
  };

  return (
    <div className="space-y-6">

      {/* Banner Superior da Aba de Auditoria */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-slate-950 border border-slate-800 rounded-2xl p-5 shadow-lg text-slate-100 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div className="flex items-center space-x-3.5">
          <div className="p-3 bg-blue-500/10 text-blue-400 rounded-2xl border border-blue-500/20 shrink-0">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-lg font-black text-white tracking-tight">
                Auditoria & Validação do Censo Escolar ({year})
              </h2>
              <span className="px-2 py-0.5 rounded-md bg-blue-500/20 text-blue-300 text-[10px] font-bold border border-blue-500/30">
                Central de Controle
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Verificação inteligente de inconsistências em <strong className="text-white font-semibold">{dataset.students.length} alunos</strong>, <strong className="text-white font-semibold">{dataset.teachers.length} docentes</strong> e <strong className="text-white font-semibold">{dataset.classes.length} turmas</strong> de <strong className="text-blue-300 font-semibold">{schoolName}</strong>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenAuditReportsModal && (
            <button
              onClick={onOpenAuditReportsModal}
              className="px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white border border-purple-500 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 shrink-0 cursor-pointer shadow-md"
            >
              <ShieldCheck className="w-4 h-4 text-purple-200" />
              <span>Gerar Relatório de Erros & Auditoria Cruzada</span>
            </button>
          )}

          <button
            onClick={handleExportAuditPDF}
            className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white border border-rose-500 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 shrink-0 cursor-pointer shadow-xs"
          >
            <FileText className="w-4 h-4" />
            <span>Exportar PDF</span>
          </button>

          <button
            onClick={handleExportAuditExcel}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-500 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 shrink-0 cursor-pointer shadow-xs"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      {/* Cards de Métricas Gerais de Inconsistência */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div
          onClick={() => setSelectedSeverity('all')}
          className={`bg-slate-900 border rounded-2xl p-4 cursor-pointer transition-all ${
            selectedSeverity === 'all' ? 'border-blue-500 ring-2 ring-blue-500/20 bg-slate-850' : 'border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total de Inconsistências</span>
            <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center font-bold">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-white mt-2">{auditResult.totalAlerts}</p>
          <p className="text-[11px] text-slate-400 mt-1">Registros requerendo atenção</p>
        </div>

        <div
          onClick={() => setSelectedSeverity('critico')}
          className={`bg-slate-900 border rounded-2xl p-4 cursor-pointer transition-all ${
            selectedSeverity === 'critico' ? 'border-red-500 ring-2 ring-red-500/20 bg-slate-850' : 'border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-red-400 uppercase tracking-wider">Alertas Críticos</span>
            <div className="w-8 h-8 rounded-xl bg-red-500/10 text-red-400 flex items-center justify-center font-bold">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-red-400 mt-2">{auditResult.criticoTotal}</p>
          <p className="text-[11px] text-slate-400 mt-1">Distorção 2+ anos, CPF e 0h</p>
        </div>

        <div
          onClick={() => setSelectedSeverity('atencao')}
          className={`bg-slate-900 border rounded-2xl p-4 cursor-pointer transition-all ${
            selectedSeverity === 'atencao' ? 'border-amber-500 ring-2 ring-amber-500/20 bg-slate-850' : 'border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wider">Atenção Preventiva</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center font-bold">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-amber-400 mt-2">{auditResult.atencaoTotal}</p>
          <p className="text-[11px] text-slate-400 mt-1">1 Ano acima da faixa e SAEB</p>
        </div>

        <div
          onClick={() => setSelectedSeverity('info')}
          className={`bg-slate-900 border rounded-2xl p-4 cursor-pointer transition-all ${
            selectedSeverity === 'info' ? 'border-sky-500 ring-2 ring-sky-500/20 bg-slate-850' : 'border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-sky-400 uppercase tracking-wider">Avisos & Sugestões</span>
            <div className="w-8 h-8 rounded-xl bg-sky-500/10 text-sky-400 flex items-center justify-center font-bold">
              <Info className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-sky-400 mt-2">{auditResult.infoTotal}</p>
          <p className="text-[11px] text-slate-400 mt-1">Campos secundários / Raça</p>
        </div>
      </div>

      {/* SEÇÃO 1: CONFIGURAÇÃO DE REGRA/CRITÉRIO DE IDADE */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-indigo-500/10 text-indigo-400 rounded-xl border border-indigo-500/20">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100 flex items-center space-x-2">
                <span>Critério Oficial de Cálculo de Idade / Data de Corte</span>
                <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-[10px] font-extrabold">Salvo Automaticamente</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Escolha a regra utilizada para determinar a idade do aluno e calcular a distorção idade-série.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div
            onClick={() => handleCriterionChange('inep_birth_year')}
            className={`p-4 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
              criterion === 'inep_birth_year'
                ? 'bg-blue-600/10 border-blue-500 text-white ring-2 ring-blue-500/20'
                : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-blue-400 uppercase tracking-wider">Regra Padrão INEP / MEC</span>
                {criterion === 'inep_birth_year' && <CheckCircle2 className="w-4 h-4 text-blue-400" />}
              </div>
              <h4 className="text-sm font-bold mt-1 text-slate-100">Ano de Nascimento (Inep)</h4>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Calcula a idade completada no ano do Censo (<strong className="text-slate-200">{year} - AnoNasc</strong>). O Inep considera distorção oficial quando o atraso é de <strong className="text-blue-300">2 ou mais anos</strong>.
              </p>
            </div>
            <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] text-blue-300/80 font-mono">
              Idade = {year} - AnoNascimento
            </div>
          </div>

          <div
            onClick={() => handleCriterionChange('march_31')}
            className={`p-4 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
              criterion === 'march_31'
                ? 'bg-blue-600/10 border-blue-500 text-white ring-2 ring-blue-500/20'
                : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Data de Corte Escolar</span>
                {criterion === 'march_31' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              </div>
              <h4 className="text-sm font-bold mt-1 text-slate-100">31 de Março (CNE / CEB)</h4>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Calcula a idade exata do aluno no dia <strong className="text-slate-200">31/03/{year}</strong> conforme as diretrizes do Conselho Nacional de Educação para ingresso na Educação Infantil e 1º Ano.
              </p>
            </div>
            <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] text-emerald-300/80 font-mono">
              Corte Exato em 31/03/{year}
            </div>
          </div>

          <div
            onClick={() => handleCriterionChange('may_last_wednesday')}
            className={`p-4 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
              criterion === 'may_last_wednesday'
                ? 'bg-blue-600/10 border-blue-500 text-white ring-2 ring-blue-500/20'
                : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-purple-400 uppercase tracking-wider">Data do Censo Escolar</span>
                {criterion === 'may_last_wednesday' && <CheckCircle2 className="w-4 h-4 text-purple-400" />}
              </div>
              <h4 className="text-sm font-bold mt-1 text-slate-100">Última Quarta de Maio</h4>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Calcula a idade do aluno exatamente na data de referência da coleta do Censo (<strong className="text-purple-300">{formattedLastWedMay}</strong>).
              </p>
            </div>
            <div className="mt-3 pt-2 border-t border-slate-800/60 text-[10px] text-purple-300/80 font-mono">
              Corte Exato em {formattedLastWedMay}
            </div>
          </div>
        </div>
      </div>

      {/* SEÇÃO 2: FILTROS INTERATIVOS POR FAIXA ETÁRIA */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center space-x-2">
            <Filter className="w-4 h-4 text-blue-400" />
            <span>Filtro Dinâmico por Classificação Etária ({criterion === 'inep_birth_year' ? 'Regra INEP' : criterion === 'march_31' ? 'Corte 31/03' : 'Corte Maio'})</span>
          </h3>
          <button
            onClick={() => {
              setShowIdeal(true);
              setShowAbove1(true);
              setShowDistortion(true);
              setShowBelow(true);
              setShowUnknown(true);
            }}
            className="text-[11px] text-blue-400 hover:underline font-semibold cursor-pointer"
          >
            Marcar Todos
          </button>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            onClick={() => setShowIdeal(!showIdeal)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center space-x-2 cursor-pointer ${
              showIdeal
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-xs'
                : 'bg-slate-950 text-slate-500 border-slate-800 hover:text-slate-300'
            }`}
          >
            <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${showIdeal ? 'bg-emerald-500 border-emerald-400 text-slate-950' : 'border-slate-700'}`}>
              {showIdeal && <CheckCircle2 className="w-3 h-3 stroke-[3]" />}
            </div>
            <span>Faixa Etária Ideal ({auditResult.ageDistribution.idealCount})</span>
          </button>

          <button
            onClick={() => setShowAbove1(!showAbove1)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center space-x-2 cursor-pointer ${
              showAbove1
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 shadow-xs'
                : 'bg-slate-950 text-slate-500 border-slate-800 hover:text-slate-300'
            }`}
          >
            <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${showAbove1 ? 'bg-amber-500 border-amber-400 text-slate-950' : 'border-slate-700'}`}>
              {showAbove1 && <CheckCircle2 className="w-3 h-3 stroke-[3]" />}
            </div>
            <span>1 Ano Acima da Faixa ({auditResult.ageDistribution.above1Count})</span>
          </button>

          <button
            onClick={() => setShowDistortion(!showDistortion)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center space-x-2 cursor-pointer ${
              showDistortion
                ? 'bg-red-500/20 text-red-300 border-red-500/40 shadow-xs'
                : 'bg-slate-950 text-slate-500 border-slate-800 hover:text-slate-300'
            }`}
          >
            <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${showDistortion ? 'bg-red-500 border-red-400 text-slate-950' : 'border-slate-700'}`}>
              {showDistortion && <CheckCircle2 className="w-3 h-3 stroke-[3]" />}
            </div>
            <span>Distorção INEP (2+ Anos) ({auditResult.ageDistribution.distortionCount})</span>
          </button>

          <button
            onClick={() => setShowBelow(!showBelow)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center space-x-2 cursor-pointer ${
              showBelow
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40 shadow-xs'
                : 'bg-slate-950 text-slate-500 border-slate-800 hover:text-slate-300'
            }`}
          >
            <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${showBelow ? 'bg-sky-500 border-sky-400 text-slate-950' : 'border-slate-700'}`}>
              {showBelow && <CheckCircle2 className="w-3 h-3 stroke-[3]" />}
            </div>
            <span>Abaixo da Faixa ({auditResult.ageDistribution.belowCount})</span>
          </button>

          <button
            onClick={() => setShowUnknown(!showUnknown)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center space-x-2 cursor-pointer ${
              showUnknown
                ? 'bg-purple-500/20 text-purple-300 border-purple-500/40 shadow-xs'
                : 'bg-slate-950 text-slate-500 border-slate-800 hover:text-slate-300'
            }`}
          >
            <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${showUnknown ? 'bg-purple-500 border-purple-400 text-slate-950' : 'border-slate-700'}`}>
              {showUnknown && <CheckCircle2 className="w-3 h-3 stroke-[3]" />}
            </div>
            <span>Sem Data Nasc. ({auditResult.ageDistribution.unknownCount})</span>
          </button>
        </div>
      </div>

      {/* SEÇÃO 3: NAVEGAÇÃO POR GRUPOS DE AUDITORIA (CARDS) */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Módulos de Auditoria do Censo</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div
            onClick={() => setSelectedGroupKey('all')}
            className={`p-3.5 rounded-2xl border cursor-pointer transition-all ${
              selectedGroupKey === 'all'
                ? 'bg-blue-600/10 border-blue-500 ring-2 ring-blue-500/20'
                : 'bg-slate-900 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-200">Todos Os Alertas</span>
              <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 text-[10px] font-bold">
                {auditResult.totalAlerts}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Visão unificada das inconsistências</p>
          </div>

          {auditResult.groups.map((group) => {
            const isSelected = selectedGroupKey === group.key;
            return (
              <div
                key={group.key}
                onClick={() => setSelectedGroupKey(isSelected ? 'all' : group.key)}
                className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex flex-col justify-between ${
                  isSelected
                    ? 'bg-blue-600/10 border-blue-500 ring-2 ring-blue-500/20'
                    : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-bold text-slate-200 leading-snug break-words">{group.title}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                    group.criticoCount > 0 ? 'bg-red-500/20 text-red-300' : 'bg-slate-800 text-slate-300'
                  }`}>
                    {group.totalCount}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-2 leading-normal break-words">{group.description}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* SEÇÃO 4: BARRA DE PESQUISA, FILTROS DE AUDITORIA E TABELA DE ALERTAS */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-lg space-y-4 p-5">

        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por aluno, professor, CPF, ID Inep, turma ou palavra-chave..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-hidden focus:border-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
            <button
              onClick={() => setSelectedTypeFilter('all')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                selectedTypeFilter === 'all' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Todos ({allAlertItems.length})
            </button>
            <button
              onClick={() => setSelectedTypeFilter('student')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                selectedTypeFilter === 'student' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Alunos ({typeCounts.student})
            </button>
            <button
              onClick={() => setSelectedTypeFilter('teacher')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                selectedTypeFilter === 'teacher' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Profissionais ({typeCounts.teacher})
            </button>
            <button
              onClick={() => setSelectedTypeFilter('class')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                selectedTypeFilter === 'class' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Turmas ({typeCounts.classCount})
            </button>
          </div>

          <div className="flex items-center space-x-2">
            <span className="text-xs text-slate-400 font-semibold shrink-0">Status:</span>
            <select
              value={auditStatusFilter}
              onChange={(e) => setAuditStatusFilter(e.target.value as any)}
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-hidden focus:border-blue-500 cursor-pointer"
            >
              <option value="all">Ver Todos os Registros</option>
              <option value="pendente">Apenas Pendentes de Revisão</option>
              <option value="confirmado">Apenas Auditados & Confirmados</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>
            Exibindo <strong className="text-white font-bold">{filteredItems.length}</strong> de <strong className="text-white font-bold">{allAlertItems.length}</strong> inconsistências encontradas
          </span>
          {(selectedGroupKey !== 'all' || selectedSeverity !== 'all' || selectedTypeFilter !== 'all' || auditStatusFilter !== 'all' || searchQuery !== '') && (
            <button
              onClick={() => {
                setSelectedGroupKey('all');
                setSelectedSeverity('all');
                setSelectedTypeFilter('all');
                setAuditStatusFilter('all');
                setSearchQuery('');
              }}
              className="text-blue-400 hover:underline text-[11px] font-semibold cursor-pointer"
            >
              Limpar Filtros
            </button>
          )}
        </div>

        {filteredItems.length > 0 ? (
          <div className="space-y-6">
            {(['critico', 'atencao', 'info'] as const).map((sevKey) => {
              const itemsInSev = filteredItems.filter(i => i.severity === sevKey);
              if (itemsInSev.length === 0) return null;

              const sevTitle =
                sevKey === 'critico'
                  ? 'ERROS CRÍTICOS (Ação Obrigatória)'
                  : sevKey === 'atencao'
                  ? 'ALERTAS E ATENÇÃO (Revisão Necessária)'
                  : 'INFORMATIVOS E AVISOS (Conferência)';

              const sevBadgeClass =
                sevKey === 'critico'
                  ? 'bg-red-500/20 text-red-300 border-red-500/30'
                  : sevKey === 'atencao'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                  : 'bg-sky-500/20 text-sky-300 border-sky-500/30';

              return (
                <div key={sevKey} className="border border-slate-800 rounded-xl overflow-hidden">
                  <div className={`px-4 py-2.5 font-bold text-xs uppercase border-b border-slate-800 flex items-center justify-between ${sevBadgeClass}`}>
                    <span className="flex items-center space-x-2">
                      <ShieldAlert className="w-4 h-4" />
                      <span>{sevTitle}</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-900/60 text-[10px] font-extrabold">
                      {itemsInSev.length} registro(s)
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-slate-300">
                      <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-800">
                        <tr>
                          <th className="py-3 px-4">Registro / Aluno</th>
                          <th className="py-3 px-4">ID INEP</th>
                          <th className="py-3 px-4">Categoria do Alerta</th>
                          <th className="py-3 px-4">Inconsistência Detectada</th>
                          <th className="py-3 px-4">Ação Recomendada</th>
                          <th className="py-3 px-4 text-right">Ações Rápidas</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 font-medium">
                        {itemsInSev.map((item) => {
                          const isConfirmed = item.auditStatus === 'confirmado';
                          const inepId = getItemInepId(item);
                          const itemSchool =
                            item.student?.schoolName || item.teacher?.schoolName || item.classItem?.schoolName;

                          return (
                            <tr key={item.id} className={`hover:bg-slate-800/40 transition-colors ${isConfirmed ? 'opacity-75 bg-slate-950/40' : ''}`}>
                              <td className="py-3.5 px-4 font-bold text-slate-100">
                                <div className="flex flex-col">
                                  <div className="flex items-center space-x-2">
                                    <span className="text-sm font-extrabold text-white">{item.title}</span>
                                    {isConfirmed && (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold border border-emerald-500/30">
                                        Confirmado
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[11px] text-slate-400 font-normal">
                                    {item.student
                                      ? `${item.student.nomeTurma || 'Turma N/I'} • ${item.student.etapaEnsino || ''}`
                                      : item.teacher
                                      ? `Docente • ${item.teacher.nomeTurma || ''}`
                                      : 'Turma do Censo'}
                                    {itemSchool ? ` • ${itemSchool}` : ''}
                                  </span>
                                </div>
                              </td>

                              <td className="py-3.5 px-4 font-mono font-bold text-blue-300 text-xs">
                                {inepId}
                              </td>

                              <td className="py-3.5 px-4 text-xs font-semibold text-slate-200 leading-normal">
                                {item.categoryTitle}
                              </td>

                              <td className="py-3.5 px-4 max-w-xs text-slate-300 text-xs">
                                {item.description}
                              </td>

                              <td className="py-3.5 px-4 max-w-xs text-slate-400 text-[11px] italic">
                                {item.recommendation}
                              </td>

                              <td className="py-3.5 px-4 text-right">
                                <div className="flex items-center justify-end space-x-1.5">
                                  {item.student && (
                                    <button
                                      onClick={() => onSelectStudentDetail(item.student!)}
                                      className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                                      title="Ver Ficha do Aluno"
                                    >
                                      <Eye className="w-4 h-4 text-slate-300" />
                                    </button>
                                  )}

                                  <button
                                    onClick={() => {
                                      const targetItem = item.student || item.teacher || item.classItem;
                                      if (targetItem) {
                                        setQuickEditItem({ type: item.type, item: targetItem });
                                      }
                                    }}
                                    className="p-1.5 bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/20 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                                    title="Editar Dados e Corrigir Inconsistência"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>

                                  {!isConfirmed && (
                                    <button
                                      onClick={() => {
                                        const targetItem = item.student || item.teacher || item.classItem;
                                        if (targetItem) {
                                          handleConfirmItem(targetItem.id, item.type, (targetItem as any).schoolName);
                                        }
                                      }}
                                      className="p-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                                      title="Marcar como Auditado / Confirmado"
                                    >
                                      <CheckCircle2 className="w-4 h-4" />
                                    </button>
                                  )}

                                  <button
                                    onClick={() => {
                                      const targetItem = item.student || item.teacher || item.classItem;
                                      if (targetItem) {
                                        setDeleteTarget({
                                          id: targetItem.id,
                                          type: item.type,
                                          title: item.title,
                                          schoolName: (targetItem as any).schoolName
                                        });
                                      }
                                    }}
                                    className="p-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                                    title="Excluir Registro Inconsistente"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-10 text-center space-y-3 bg-slate-950/50 rounded-xl border border-slate-800">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
            <h4 className="text-sm font-bold text-slate-200">Nenhum Alerta Encontrado com os Filtros Atuais</h4>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              Todos os registros correspondem aos critérios selecionados ou não possuem inconsistências registradas neste módulo.
            </p>
          </div>
        )}
      </div>

      {/* Inline Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center space-x-3 text-red-400">
              <div className="p-2 bg-red-500/10 rounded-xl border border-red-500/20">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-100">Confirmar Remoção de Registro</h4>
                <p className="text-xs text-slate-400">Esta ação atualizará a base local da escola selecionada.</p>
              </div>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Deseja realmente remover o registro de <strong className="text-white">{deleteTarget.title}</strong>?
            </p>
            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  handleDeleteItem(deleteTarget.id, deleteTarget.type, deleteTarget.schoolName);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Sim, Excluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Edit Modal */}
      {quickEditItem && (
        <QuickEditModal
          type={quickEditItem.type}
          item={quickEditItem.item}
          onClose={() => setQuickEditItem(null)}
          onSave={handleSaveItem}
          onDelete={(id, type) => handleDeleteItem(id, type, quickEditItem.item?.schoolName)}
          onConfirmAudit={(id, type) => handleConfirmItem(id, type, quickEditItem.item?.schoolName)}
        />
      )}
    </div>
  );
};
