import React, { useState, useMemo } from 'react';
import { SchoolDataset, StudentRecord, TeacherRecord, ClassRecord, ReportHeaderConfig } from '../../types';
import { fixMojibake, fixMojibakeDeep } from '../../utils/csvParser';
import { analyzeIntegralAndComplementar } from '../../utils/integralComplementarUtils';
import { sortStudentsBySchoolTurmaName } from '../../utils/stageModalitiesSummaryUtils';
import { InteractiveDrilldownModal } from '../InteractiveDrilldownModal';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import {
  Clock,
  School,
  GraduationCap,
  Bus,
  HeartHandshake,
  AlertTriangle,
  ArrowUpRight,
  Search,
  Layers,
  Building2,
  BookOpen,
  Sparkles,
  FileText,
  FileSpreadsheet,
  X
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  PieChart,
  Pie,
  Cell
} from 'recharts';

interface IntegralTabProps {
  dataset: SchoolDataset;
  schoolName: string;
  headerConfig?: ReportHeaderConfig;
  onSelectStudentDetail?: (student: StudentRecord) => void;
}

const isSentinelText = (val?: string): boolean => {
  if (!val) return true;
  const v = val.trim().toLowerCase();
  return !v || v === '-' || v === '--' || v === '---' || v === 'não informado' || v === 'nao informado';
};

const normSearch = (val?: string): string =>
  (val || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

const formatWeeklyHoursLabel = (hours?: number): string => {
  if (!hours || hours <= 0) return '35h';
  const totalMins = Math.round(hours * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return m > 0 ? `${h}h${m < 10 ? '0' : ''}${m}` : `${h}h`;
};

export const IntegralTab: React.FC<IntegralTabProps> = ({
  dataset: rawDataset,
  schoolName: rawSchoolName,
  headerConfig,
  onSelectStudentDetail
}) => {
  const dataset = useMemo(() => fixMojibakeDeep(rawDataset), [rawDataset]);
  const schoolName = useMemo(() => fixMojibake(rawSchoolName), [rawSchoolName]);

  const [searchTerm, setSearchTerm] = useState('');
  const [originFilter, setOriginFilter] = useState<'all' | 'direct_x' | 'composed_y'>('all');
  const [showZeroSchools, setShowZeroSchools] = useState(false);
  const [showAllRows, setShowAllRows] = useState(false);

  const [drilldownModal, setDrilldownModal] = useState<{
    isOpen: boolean;
    title: string;
    subtitle?: string;
    type: 'alunos' | 'profissionais' | 'turmas';
    students?: StudentRecord[];
    teachers?: TeacherRecord[];
    classes?: ClassRecord[];
  }>({
    isOpen: false,
    title: '',
    type: 'alunos',
    students: []
  });

  const analysis = useMemo(
    () => analyzeIntegralAndComplementar(dataset.students, dataset.classes, dataset.teachers),
    [dataset.students, dataset.classes, dataset.teachers]
  );

  const openStudentsDrilldown = (title: string, subtitle: string, list: StudentRecord[]) => {
    setDrilldownModal({
      isOpen: true,
      title,
      subtitle,
      type: 'alunos',
      students: list
    });
  };

  const openTeachersDrilldown = (title: string, subtitle: string, list: TeacherRecord[]) => {
    setDrilldownModal({
      isOpen: true,
      title,
      subtitle,
      type: 'profissionais',
      teachers: list
    });
  };

  // Use object reference Set so schools with matching synthetic IDs never collide
  const directStudentsSet = useMemo(
    () => new Set<StudentRecord>(analysis.directIntegralStudentsX),
    [analysis.directIntegralStudentsX]
  );

  const allSchoolsTableRows = useMemo(() => {
    if (!showZeroSchools) return analysis.integralBySchool;
    const byName = new Map(analysis.integralBySchool.map(s => [s.schoolName, s]));
    const studentTotalsBySchool = new Map<string, number>();
    dataset.students.forEach(st => {
      const sName = st.schoolName || 'Rede / Escola Selecionada';
      studentTotalsBySchool.set(sName, (studentTotalsBySchool.get(sName) || 0) + 1);
    });
    const combined = [...analysis.integralBySchool];
    studentTotalsBySchool.forEach((totalSt, sName) => {
      if (!byName.has(sName)) {
        combined.push({
          schoolName: sName,
          totalSchoolStudents: totalSt,
          totalIntegral: 0,
          directIntegralX: 0,
          composedIntegralY: 0,
          integralPct: 0,
          integralClassesCount: 0,
          studentsList: [],
          directList: [],
          composedList: []
        });
      }
    });
    return combined;
  }, [analysis.integralBySchool, dataset.students, showZeroSchools]);

  const schoolTableTotals = useMemo(() => {
    const totalStudents = allSchoolsTableRows.reduce((s, r) => s + r.totalSchoolStudents, 0);
    const totalIntegral = allSchoolsTableRows.reduce((s, r) => s + r.totalIntegral, 0);
    const directX = allSchoolsTableRows.reduce((s, r) => s + r.directIntegralX, 0);
    const composedY = allSchoolsTableRows.reduce((s, r) => s + r.composedIntegralY, 0);
    const pct = totalStudents > 0 ? Math.round((totalIntegral / totalStudents) * 100) : 0;
    return { totalStudents, totalIntegral, directX, composedY, pct };
  }, [allSchoolsTableRows]);

  const filteredIntegralStudents = useMemo(() => {
    let base = analysis.totalIntegralStudents;
    if (originFilter === 'direct_x') base = analysis.directIntegralStudentsX;
    if (originFilter === 'composed_y') base = analysis.composedIntegralStudentsY;

    const sortedBase = sortStudentsBySchoolTurmaName(base);
    if (!searchTerm.trim()) return sortedBase;
    const q = normSearch(searchTerm);
    const qDigits = searchTerm.replace(/\D/g, '');
    return sortedBase.filter(s => {
      const turmasText = (s.allTurmas || []).map(t => normSearch(t.nomeTurma)).join(' ');
      const cpfDigits = (s.cpf || '').replace(/\D/g, '');
      return (
        normSearch(s.nome).includes(q) ||
        (s.identificacaoUnica && !isSentinelText(s.identificacaoUnica) && normSearch(s.identificacaoUnica).includes(q)) ||
        (s.cpf && !isSentinelText(s.cpf) && (normSearch(s.cpf).includes(q) || (qDigits.length >= 3 && cpfDigits.includes(qDigits)))) ||
        normSearch(s.nomeTurma).includes(q) ||
        turmasText.includes(q) ||
        normSearch(s.schoolName).includes(q)
      );
    });
  }, [analysis, originFilter, searchTerm]);

  const handleExportPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const fontName = headerConfig?.fontFamily === 'times' ? 'times' : headerConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const orgLine = [headerConfig?.line2, headerConfig?.line3].filter(Boolean).join(' · ').trim();
    const displaySchool = (headerConfig?.line5 || '').trim() || schoolName;
    const yr = dataset.year || new Date().getFullYear().toString();

    doc.setFillColor(6, 78, 59);
    doc.rect(0, 0, 297, 25, 'F');

    if (orgLine) {
      doc.setFontSize(7.5);
      doc.setTextColor(167, 243, 208);
      doc.setFont(fontName, 'bold');
      doc.text(orgLine.toUpperCase(), 14, 7.5);
    }

    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.setFont(fontName, 'bold');
    doc.text('RELATÓRIO DE TEMPO INTEGRAL (JORNADA >= 35H SEMANAIS)', 14, orgLine ? 14 : 12);

    doc.setFontSize(8.5);
    doc.setFont(fontName, 'normal');
    doc.setTextColor(209, 250, 229);
    doc.text(`${displaySchool}  |  Ano Letivo: ${yr}  |  Emissão: ${new Date().toLocaleDateString('pt-BR')}`, 14, orgLine ? 20.5 : 19);

    doc.setFillColor(240, 253, 244);
    doc.roundedRect(14, 28, 269, 17, 2, 2, 'F');
    doc.setFontSize(8.5);
    doc.setFont(fontName, 'bold');
    doc.setTextColor(6, 95, 70);
    doc.text(
      `RESUMO GERAL: ${analysis.totalIntegralCount} alunos em Tempo Integral (${analysis.totalIntegralPct}% de ${dataset.students.length} matrículas)  |  Turma Direta 35h+: ${analysis.directIntegralCountX}  |  Regular + Complementar: ${analysis.composedIntegralCountY}`,
      18,
      35
    );
    doc.setFont(fontName, 'normal');
    doc.setTextColor(51, 65, 85);
    doc.setFontSize(8);
    doc.text(
      `Rural: ${analysis.integralRuralStudents.length}  |  Com Transporte Escolar: ${analysis.integralWithTransport.length}  |  Inclusão/PCD/Transtornos: ${analysis.integralInclusionStudents.length}  |  Alerta "Quase Integral" (25h-34h): ${analysis.almostIntegralStudents.length}`,
      18,
      41
    );

    let nextY = 50;
    if (allSchoolsTableRows.length > 1) {
      autoTable(doc, {
        startY: nextY,
        head: [['Escola', 'Total Alunos', 'Total Integral (35h+)', 'Turma Direta 35h+', 'Regular + Complementar', '% Integral']],
        body: [
          ...allSchoolsTableRows.map(s => [
            s.schoolName,
            s.totalSchoolStudents.toString(),
            s.totalIntegral.toString(),
            s.directIntegralX.toString(),
            s.composedIntegralY.toString(),
            `${s.integralPct}%`
          ]),
          [
            'TOTAL CONSOLIDADO',
            schoolTableTotals.totalStudents.toString(),
            schoolTableTotals.totalIntegral.toString(),
            schoolTableTotals.directX.toString(),
            schoolTableTotals.composedY.toString(),
            `${schoolTableTotals.pct}%`
          ]
        ],
        theme: 'grid',
        styles: { fontSize: 7.5, cellPadding: 2, font: fontName },
        headStyles: { fillColor: [5, 150, 105], textColor: 255, fontStyle: 'bold' },
        margin: { left: 14, right: 14 }
      });
      nextY = (doc as any).lastAutoTable.finalY + 8;
    }

    autoTable(doc, {
      startY: nextY,
      head: [['#', 'ID INEP', 'Nome do Aluno(a)', 'Escola', 'Turma(s) Vinculada(s)', 'Modalidade', 'Carga Semanal']],
      body: filteredIntegralStudents.map((st, idx) => {
        const isDirectX = directStudentsSet.has(st);
        const turmasStr = st.allTurmas && st.allTurmas.length > 0 ? st.allTurmas.map(t => t.nomeTurma).join(' + ') : st.nomeTurma;
        const hrs = analysis.studentWeeklyHoursMap.get(st) ?? st.totalHorasVinculo ?? 35;
        return [
          (idx + 1).toString(),
          !isSentinelText(st.identificacaoUnica) ? st.identificacaoUnica! : '-',
          st.nome,
          st.schoolName || schoolName,
          turmasStr,
          isDirectX ? 'Turma Direta 35h+' : 'Regular + Complementar',
          `${formatWeeklyHoursLabel(hrs)}/sem`
        ];
      }),
      theme: 'grid',
      styles: { fontSize: 7, cellPadding: 1.8, overflow: 'linebreak', font: fontName },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 14, right: 14 }
    });

    const totalPages = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setFont(fontName, 'normal');
      doc.setTextColor(148, 163, 184);
      const footerLine = customFooter
        ? `${customFooter}  |  Página ${i} de ${totalPages}`
        : `Relatório de Tempo Integral - ${displaySchool} (${yr}) - Página ${i} de ${totalPages}`;
      doc.text(footerLine, 14, 200);
    }

    doc.save(`tempo_integral_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${yr}.pdf`);
  };

  const handleExportXLSX = () => {
    const wb = XLSX.utils.book_new();
    const yr = dataset.year || new Date().getFullYear().toString();

    const studentsSheet = filteredIntegralStudents.map((st, idx) => {
      const isDirectX = directStudentsSet.has(st);
      const turmasStr = st.allTurmas && st.allTurmas.length > 0 ? st.allTurmas.map(t => t.nomeTurma).join(' + ') : st.nomeTurma;
      const hrs = analysis.studentWeeklyHoursMap.get(st) ?? st.totalHorasVinculo ?? 35;
      return {
        '#': idx + 1,
        'ID INEP': !isSentinelText(st.identificacaoUnica) ? st.identificacaoUnica! : '-',
        'CPF': !isSentinelText(st.cpf) ? st.cpf! : '-',
        'Nome do Aluno': st.nome,
        'Escola': st.schoolName || schoolName,
        'Turma(s) Vinculada(s)': turmasStr,
        'Modalidade Integral': isDirectX ? 'Turma Direta 35h+' : 'Regular + Complementar',
        'Carga Horária Semanal': `${formatWeeklyHoursLabel(hrs)}/sem`
      };
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(studentsSheet), 'Alunos Tempo Integral');

    if (allSchoolsTableRows.length > 0) {
      const schoolSheet = allSchoolsTableRows.map(s => ({
        'Escola': s.schoolName,
        'Total Alunos': s.totalSchoolStudents,
        'Total Integral (35h+)': s.totalIntegral,
        'Turma Direta 35h+': s.directIntegralX,
        'Regular + Complementar': s.composedIntegralY,
        '% Integral': `${s.integralPct}%`
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(schoolSheet), 'Por Escola');
    }

    if (analysis.integralByStage.length > 0) {
      const stageSheet = analysis.integralByStage.map(s => ({
        'Etapa': s.etapa,
        'Total Alunos Etapa': s.totalStageStudents,
        'Total Integral (35h+)': s.totalIntegral,
        'Turma Direta 35h+': s.directIntegralX,
        'Regular + Complementar': s.composedIntegralY,
        '% da Etapa': `${s.pctOfStage}%`
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(stageSheet), 'Por Etapa');
    }

    XLSX.writeFile(wb, `tempo_integral_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${yr}.xlsx`);
  };

  const compositionPieData = [
    {
      name: 'Turma Direta 35h+',
      value: analysis.directIntegralCountX,
      color: '#059669',
      list: analysis.directIntegralStudentsX
    },
    {
      name: 'Regular + Complementar',
      value: analysis.composedIntegralCountY,
      color: '#0284c7',
      list: analysis.composedIntegralStudentsY
    }
  ].filter(d => d.value > 0);

  return (
    <div className="space-y-6">
      {/* Header & Composition Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-center space-x-3">
            <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl border border-emerald-200 shrink-0">
              <Clock className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 tracking-tight">
                Central de Tempo Integral (Jornada ≥ 35h Semanais) — {schoolName}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Consolidação oficial de estudantes com jornada igual ou superior a 35h semanais, separando Turma Direta 35h+ e Regular + Complementar.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Formula Pill */}
            <div className="bg-emerald-50/90 border border-emerald-200 rounded-2xl px-4 py-2.5 flex flex-wrap items-center gap-2 text-xs shadow-2xs">
              <span className="font-extrabold text-emerald-950 uppercase tracking-wider">Composição:</span>
              <button
                onClick={() =>
                  openStudentsDrilldown(
                    `Total em Tempo Integral (${analysis.totalIntegralCount})`,
                    `Todos os estudantes com jornada >= 35h semanais`,
                    analysis.totalIntegralStudents
                  )
                }
                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-lg transition cursor-pointer"
              >
                {analysis.totalIntegralCount} Integral ({analysis.totalIntegralPct}%)
              </button>
              <span className="font-black text-slate-400">=</span>
              <button
                onClick={() =>
                  openStudentsDrilldown(
                    `Turma 35h+ (${analysis.directIntegralCountX})`,
                    `Alunos matriculados em turmas regulares de turno único integral (35h+)`,
                    analysis.directIntegralStudentsX
                  )
                }
                className="px-2.5 py-1 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-extrabold rounded-lg transition cursor-pointer"
              >
                {analysis.directIntegralCountX} Turma 35h+
              </button>
              <span className="font-black text-slate-400">;</span>
              <button
                onClick={() =>
                  openStudentsDrilldown(
                    `Regular + Complementar (${analysis.composedIntegralCountY})`,
                    `Alunos que atingem 35h+ somando a Turma Regular + Turma(s) de Atividade Complementar`,
                    analysis.composedIntegralStudentsY
                  )
                }
                className="px-2.5 py-1 bg-white hover:bg-sky-100 text-sky-800 border border-sky-300 font-extrabold rounded-lg transition cursor-pointer"
              >
                {analysis.composedIntegralCountY} Regular + Complementar
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={handleExportPDF}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                title="Exportar relatório completo de Tempo Integral em PDF"
              >
                <FileText className="w-3.5 h-3.5 text-emerald-400" />
                <span>PDF</span>
              </button>
              <button
                onClick={handleExportXLSX}
                className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                title="Exportar planilhas de Tempo Integral em Excel (XLSX)"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Excel</span>
              </button>
            </div>
          </div>
        </div>

        {/* Top 6 KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {/* Card 1: Total Integral */}
          <div
            onClick={() =>
              openStudentsDrilldown(
                `Total de Alunos em Tempo Integral (${analysis.totalIntegralCount})`,
                `Jornada 35h+ semanais (${analysis.directIntegralCountX} Turma 35h+ ; ${analysis.composedIntegralCountY} Regular + Complementar)`,
                analysis.totalIntegralStudents
              )
            }
            className="p-3.5 bg-emerald-50/80 hover:bg-emerald-100/80 border border-emerald-200 rounded-2xl cursor-pointer transition-all group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-emerald-900 uppercase">Total Integral</span>
              <Clock className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-black text-emerald-800 mt-1">{analysis.totalIntegralCount}</p>
            <p className="text-[10px] font-bold text-emerald-700 mt-0.5">
              {analysis.totalIntegralPct}% dos {dataset.students.length} alunos
            </p>
          </div>

          {/* Card 2: Turma 35h+ */}
          <div
            onClick={() =>
              openStudentsDrilldown(
                `Turma 35h+ (${analysis.directIntegralCountX})`,
                `Estudantes em turmas regulares com carga horária direta 35h+ semanais`,
                analysis.directIntegralStudentsX
              )
            }
            className="p-3.5 bg-teal-50/80 hover:bg-teal-100/80 border border-teal-200 rounded-2xl cursor-pointer transition-all group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-teal-900 uppercase">Turma 35h+</span>
              <School className="w-4 h-4 text-teal-600" />
            </div>
            <p className="text-2xl font-black text-teal-800 mt-1">{analysis.directIntegralCountX}</p>
            <p className="text-[10px] font-semibold text-teal-700 mt-0.5">
              {analysis.integralDirectClasses.length} turmas 35h+
            </p>
          </div>

          {/* Card 3: Regular + Complementar */}
          <div
            onClick={() =>
              openStudentsDrilldown(
                `Regular + Complementar (${analysis.composedIntegralCountY})`,
                `Estudantes que somam 35h+ através de Turma Regular + Atividade Complementar`,
                analysis.composedIntegralStudentsY
              )
            }
            className="p-3.5 bg-sky-50/80 hover:bg-sky-100/80 border border-sky-200 rounded-2xl cursor-pointer transition-all group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-sky-900 uppercase">Regular + Complementar</span>
              <Layers className="w-4 h-4 text-sky-600" />
            </div>
            <p className="text-2xl font-black text-sky-800 mt-1">{analysis.composedIntegralCountY}</p>
            <p className="text-[10px] font-semibold text-sky-700 mt-0.5">
              Regular + Contraturno ≥ 35h
            </p>
          </div>

          {/* Card 4: Zona Rural & Transporte no Integral */}
          <div
            onClick={() =>
              openStudentsDrilldown(
                `Alunos do Tempo Integral na Zona Rural (${analysis.integralRuralStudents.length})`,
                `Estudantes rurais atendidos em jornada de Tempo Integral`,
                analysis.integralRuralStudents
              )
            }
            className="p-3.5 bg-amber-50/80 hover:bg-amber-100/80 border border-amber-200 rounded-2xl cursor-pointer transition-all group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-amber-900 uppercase">Rural & Transp.</span>
              <Bus className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-black text-amber-800 mt-1">{analysis.integralRuralStudents.length}</p>
            <p className="text-[10px] font-semibold text-amber-700 mt-0.5">
              {analysis.integralWithTransport.length} usam transporte
            </p>
          </div>

          {/* Card 5: Inclusão no Integral */}
          <div
            onClick={() =>
              openStudentsDrilldown(
                `Educação Especial & Inclusão no Tempo Integral (${analysis.integralInclusionStudents.length})`,
                `${analysis.integralPcdStudents.length} PCD/TEA e ${analysis.integralTranstornosStudents.length} com Transtornos em Tempo Integral`,
                analysis.integralInclusionStudents
              )
            }
            className="p-3.5 bg-purple-50/80 hover:bg-purple-100/80 border border-purple-200 rounded-2xl cursor-pointer transition-all group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-purple-900 uppercase">Inclusão Integral</span>
              <HeartHandshake className="w-4 h-4 text-purple-600" />
            </div>
            <p className="text-2xl font-black text-purple-800 mt-1">{analysis.integralInclusionStudents.length}</p>
            <p className="text-[10px] font-semibold text-purple-700 mt-0.5">
              {analysis.integralPcdStudents.length} PCD/TEA • {analysis.integralTranstornosStudents.length} Transt.
            </p>
          </div>

          {/* Card 6: Docentes em Turmas Integrais */}
          <div
            onClick={() =>
              openTeachersDrilldown(
                `Profissionais nas Turmas de Tempo Integral (${analysis.integralTeachers.length})`,
                `Docentes e profissionais vinculados às turmas de turno integral`,
                analysis.integralTeachers
              )
            }
            className="p-3.5 bg-indigo-50/80 hover:bg-indigo-100/80 border border-indigo-200 rounded-2xl cursor-pointer transition-all group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-indigo-900 uppercase">Profissionais</span>
              <GraduationCap className="w-4 h-4 text-indigo-600" />
            </div>
            <p className="text-2xl font-black text-indigo-800 mt-1">{analysis.integralTeachers.length}</p>
            <p className="text-[10px] font-semibold text-indigo-700 mt-0.5">
              Atuando em turmas 35h+
            </p>
          </div>
        </div>

        {/* Smart Audit Alert: "Quase Integral" (25h to 34.9h) */}
        {analysis.almostIntegralStudents.length > 0 && (
          <div
            onClick={() =>
              openStudentsDrilldown(
                `Alerta "Quase Integral" — Jornada entre 25h e 34h (${analysis.almostIntegralStudents.length} Alunos)`,
                `Alunos com múltiplos vínculos ou carga horária entre 25h e 34h semanais (faltando poucas horas para atingir as 35h do FUNDEB/MEC)`,
                analysis.almostIntegralStudents
              )
            }
            className="p-4 bg-amber-50 hover:bg-amber-100/90 border border-amber-300 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 cursor-pointer transition-all"
          >
            <div className="flex items-start space-x-3">
              <div className="p-2 bg-amber-200 text-amber-900 rounded-xl shrink-0 mt-0.5">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-black text-amber-950 uppercase tracking-wide">
                  Auditoria de Financiamento MEC/FUNDEB: {analysis.almostIntegralStudents.length} Aluno(s) com Jornada entre 25h e 34h ("Quase Integral")
                </h4>
                <p className="text-xs text-amber-800 mt-0.5">
                  Estes alunos possuem vínculos que somam entre 25h e 34h semanais. Verifique se falta vincular mais uma oficina de Atividade Complementar ou ajustar a carga horária da turma para alcançar as 35h semanais.
                </p>
              </div>
            </div>
            <span className="px-3 py-1.5 bg-amber-700 text-white text-xs font-extrabold rounded-xl shrink-0 flex items-center gap-1">
              <span>Ver {analysis.almostIntegralStudents.length} Alunos</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </div>
        )}
      </div>

      {/* Charts Section: Etapa de Ensino & Divisão */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Chart 1: Integral por Etapa de Ensino */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-emerald-600" />
                <span>Tempo Integral por Etapa de Ensino (Turma Direta 35h+ ; Regular + Complementar)</span>
              </h3>
              <p className="text-xs text-slate-500">
                Comparativo entre alunos de Turma Direta 35h+ e alunos de Regular + Complementar em cada etapa.
              </p>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analysis.integralByStage} margin={{ top: 10, right: 15, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="etapa" stroke="#475569" fontSize={11} fontWeight={600} />
                <YAxis stroke="#475569" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '12px' }} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar
                  dataKey="directIntegralX"
                  name="Turma Direta 35h+"
                  fill="#059669"
                  stackId="int"
                  onClick={(data) => {
                    if (data && data.etapa) {
                      const found = analysis.integralByStage.find(s => s.etapa === data.etapa);
                      if (found) openStudentsDrilldown(`Turma Direta 35h+ — ${found.etapa} (${found.directIntegralX})`, `Alunos de Tempo Integral Direto na etapa ${found.etapa}`, found.directList);
                    }
                  }}
                  className="cursor-pointer hover:opacity-85"
                />
                <Bar
                  dataKey="composedIntegralY"
                  name="Regular + Complementar"
                  fill="#0284c7"
                  stackId="int"
                  radius={[6, 6, 0, 0]}
                  onClick={(data) => {
                    if (data && data.etapa) {
                      const found = analysis.integralByStage.find(s => s.etapa === data.etapa);
                      if (found) openStudentsDrilldown(`Regular + Complementar — ${found.etapa} (${found.composedIntegralY})`, `Alunos de Tempo Integral via Contraturno na etapa ${found.etapa}`, found.composedList);
                    }
                  }}
                  className="cursor-pointer hover:opacity-85"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100">
            {analysis.integralByStage.map((stg, i) => (
              <div
                key={i}
                onClick={() =>
                  openStudentsDrilldown(
                    `Tempo Integral — ${stg.etapa} (${stg.totalIntegral})`,
                    `${stg.directIntegralX} Turma Direta 35h+ ; ${stg.composedIntegralY} Regular + Complementar`,
                    stg.studentsList
                  )
                }
                className="p-2.5 bg-slate-50 hover:bg-emerald-50 border border-slate-200 rounded-xl cursor-pointer transition-all text-xs"
              >
                <p className="font-extrabold text-slate-900 truncate">{stg.etapa}</p>
                <p className="text-base font-black text-emerald-700 mt-0.5">
                  {stg.totalIntegral} <span className="text-[10px] font-semibold text-slate-500">({stg.pctOfStage}% da etapa)</span>
                </p>
                <p className="text-[10px] text-slate-600 mt-0.5">
                  <strong className="text-emerald-700">{stg.directIntegralX}</strong> Direta ; <strong className="text-sky-700">{stg.composedIntegralY}</strong> Reg.+Comp.
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Chart 2: Proporção */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs flex flex-col justify-between space-y-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-600" />
              <span>Origem da Jornada Integral</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Proporção entre Turma Direta 35h+ e Regular + Complementar.
            </p>
            <div className="h-52 w-full mt-2">
              {compositionPieData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={compositionPieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={75}
                      paddingAngle={4}
                      onClick={(entry) => {
                        const found = compositionPieData.find(d => d.name === entry?.name);
                        if (found) {
                          openStudentsDrilldown(`${found.name} (${found.value})`, `Estudantes desta modalidade de Tempo Integral`, found.list);
                        }
                      }}
                      className="cursor-pointer"
                    >
                      {compositionPieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '11px' }} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  Nenhum aluno em Tempo Integral identificado.
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
            <div
              onClick={() =>
                openStudentsDrilldown(
                  `Turma Direta 35h+ (${analysis.directIntegralCountX})`,
                  `Alunos em turmas regulares com jornada direta >= 35h`,
                  analysis.directIntegralStudentsX
                )
              }
              className="p-2.5 bg-emerald-50/80 hover:bg-emerald-100 border border-emerald-200 rounded-xl flex items-center justify-between cursor-pointer"
            >
              <span className="font-bold text-emerald-950">Turma Direta 35h+</span>
              <span className="font-black text-emerald-800">{analysis.directIntegralCountX} alunos</span>
            </div>
            <div
              onClick={() =>
                openStudentsDrilldown(
                  `Regular + Complementar (${analysis.composedIntegralCountY})`,
                  `Alunos que somam 35h+ com Atividade Complementar`,
                  analysis.composedIntegralStudentsY
                )
              }
              className="p-2.5 bg-sky-50/80 hover:bg-sky-100 border border-sky-200 rounded-xl flex items-center justify-between cursor-pointer"
            >
              <span className="font-bold text-sky-950">Regular + Complementar</span>
              <span className="font-black text-sky-800">{analysis.composedIntegralCountY} alunos</span>
            </div>
          </div>
        </div>
      </div>

      {/* School Ranking Table for Tempo Integral */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-200">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Detalhamento de Tempo Integral por Escola (Turma Direta 35h+ ; Regular + Complementar)
              </h3>
              <p className="text-xs text-slate-500">
                Clique em qualquer linha ou número para abrir a lista nominal de estudantes daquela escola.
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showZeroSchools}
              onChange={(e) => setShowZeroSchools(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span>Mostrar escolas com 0%</span>
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px] bg-slate-50">
                <th className="py-3 px-3 font-extrabold rounded-tl-xl">Escola</th>
                <th className="py-3 px-3 font-extrabold text-center">Total Alunos</th>
                <th className="py-3 px-3 font-extrabold text-center">Total Integral (35h+)</th>
                <th className="py-3 px-3 font-extrabold text-center">Turma Direta 35h+</th>
                <th className="py-3 px-3 font-extrabold text-center">Regular + Complementar</th>
                <th className="py-3 px-3 font-extrabold text-center">% Integral</th>
                <th className="py-3 px-3 font-extrabold text-right rounded-tr-xl">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {allSchoolsTableRows.map((sch, idx) => (
                <tr
                  key={sch.schoolName || idx}
                  onClick={() =>
                    openStudentsDrilldown(
                      `Tempo Integral — ${sch.schoolName} (${sch.totalIntegral} alunos)`,
                      `${sch.directIntegralX} em Turma Direta 35h+ ; ${sch.composedIntegralY} em Regular + Complementar`,
                      sch.studentsList
                    )
                  }
                  className="hover:bg-emerald-50/50 cursor-pointer transition-colors"
                >
                  <td className="py-3 px-3 font-bold text-slate-900">{sch.schoolName}</td>
                  <td className="py-3 px-3 text-center font-semibold text-slate-600">{sch.totalSchoolStudents}</td>
                  <td className="py-3 px-3 text-center">
                    <span className={`px-2.5 py-1 font-black rounded-lg ${sch.totalIntegral > 0 ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-500'}`}>
                      {sch.totalIntegral}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-center font-bold text-teal-700">{sch.directIntegralX}</td>
                  <td className="py-3 px-3 text-center font-bold text-sky-700">{sch.composedIntegralY}</td>
                  <td className="py-3 px-3 text-center font-extrabold text-slate-800">{sch.integralPct}%</td>
                  <td className="py-3 px-3 text-right">
                    <span className="text-emerald-700 font-bold hover:underline inline-flex items-center gap-1">
                      <span>Ver Alunos</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </span>
                  </td>
                </tr>
              ))}
              {allSchoolsTableRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-400">
                    Nenhuma escola com alunos em Tempo Integral na seleção atual.
                  </td>
                </tr>
              )}
            </tbody>
            {allSchoolsTableRows.length > 1 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-black text-slate-900">
                  <td className="py-3 px-3">TOTAL CONSOLIDADO ({allSchoolsTableRows.length} escolas)</td>
                  <td className="py-3 px-3 text-center">{schoolTableTotals.totalStudents}</td>
                  <td className="py-3 px-3 text-center text-emerald-800">{schoolTableTotals.totalIntegral}</td>
                  <td className="py-3 px-3 text-center text-teal-700">{schoolTableTotals.directX}</td>
                  <td className="py-3 px-3 text-center text-sky-700">{schoolTableTotals.composedY}</td>
                  <td className="py-3 px-3 text-center">{schoolTableTotals.pct}%</td>
                  <td className="py-3 px-3 text-right text-[11px] font-semibold text-slate-500">-</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Nominal List of Integral Students with Filter */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Relação Nominal de Alunos em Tempo Integral ({filteredIntegralStudents.length})
            </h3>
            <p className="text-xs text-slate-500">
              Ordenada por Escola &gt; Turma &gt; Nome do Aluno. Filtre entre Todos, Turma Direta 35h+ ou Regular + Complementar.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
              <button
                onClick={() => setOriginFilter('all')}
                className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer ${
                  originFilter === 'all' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todos ({analysis.totalIntegralCount})
              </button>
              <button
                onClick={() => setOriginFilter('direct_x')}
                className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer ${
                  originFilter === 'direct_x' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Turma Direta 35h+ ({analysis.directIntegralCountX})
              </button>
              <button
                onClick={() => setOriginFilter('composed_y')}
                className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer ${
                  originFilter === 'composed_y' ? 'bg-sky-600 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Regular + Complementar ({analysis.composedIntegralCountY})
              </button>
            </div>

            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar aluno, INEP, turma ou escola..."
                className="w-full pl-9 pr-8 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Limpar busca"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 z-10">
              <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <th className="py-2.5 px-3 font-extrabold">ID INEP / CPF</th>
                <th className="py-2.5 px-3 font-extrabold">Nome do Aluno</th>
                <th className="py-2.5 px-3 font-extrabold">Escola</th>
                <th className="py-2.5 px-3 font-extrabold">Turma(s) Vinculada(s)</th>
                <th className="py-2.5 px-3 font-extrabold text-center">Modalidade Integral</th>
                <th className="py-2.5 px-3 font-extrabold text-center">Carga Horária</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(showAllRows ? filteredIntegralStudents : filteredIntegralStudents.slice(0, 150)).map((st, idx) => {
                const isDirectX = directStudentsSet.has(st);
                const turmasStr =
                  st.allTurmas && st.allTurmas.length > 0
                    ? st.allTurmas.map(t => t.nomeTurma).join(' + ')
                    : st.nomeTurma;
                const displayHours = analysis.studentWeeklyHoursMap.get(st) ?? st.totalHorasVinculo ?? 35;
                const cleanInep = !isSentinelText(st.identificacaoUnica) ? st.identificacaoUnica! : '-';
                const cleanCpf = !isSentinelText(st.cpf) ? st.cpf! : '';
                return (
                  <tr
                    key={`${st.id || idx}_${idx}`}
                    onClick={() => onSelectStudentDetail && onSelectStudentDetail(st)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                      <div>{cleanInep}</div>
                      {cleanCpf && <div className="text-[10px] text-slate-400">CPF: {cleanCpf}</div>}
                    </td>
                    <td className="py-2.5 px-3 font-bold text-slate-900">{st.nome}</td>
                    <td className="py-2.5 px-3 text-slate-600 truncate max-w-[180px]">{st.schoolName || schoolName}</td>
                    <td className="py-2.5 px-3 text-slate-700 font-medium">{turmasStr}</td>
                    <td className="py-2.5 px-3 text-center">
                      {isDirectX ? (
                        <span className="px-2 py-0.5 bg-teal-100 text-teal-800 rounded-md font-bold text-[11px]">
                          Turma Direta 35h+
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 bg-sky-100 text-sky-800 rounded-md font-bold text-[11px]">
                          Regular + Complementar
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center font-black text-emerald-700">
                      {formatWeeklyHoursLabel(displayHours)}/sem
                    </td>
                  </tr>
                );
              })}
              {filteredIntegralStudents.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    Nenhum estudante em Tempo Integral encontrado com os filtros atuais.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {filteredIntegralStudents.length > 150 && (
            <div className="p-3 text-center text-xs text-slate-500 bg-slate-50 border-t border-slate-100 flex items-center justify-center gap-3">
              <span>
                {showAllRows
                  ? `Exibindo todos os ${filteredIntegralStudents.length} alunos.`
                  : `Exibindo os primeiros 150 de ${filteredIntegralStudents.length} alunos.`}
              </span>
              <button
                onClick={() => setShowAllRows(!showAllRows)}
                className="px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-700 font-bold border border-emerald-200 rounded-lg cursor-pointer transition"
              >
                {showAllRows ? 'Recolher para 150' : `Mostrar Todos (${filteredIntegralStudents.length})`}
              </button>
            </div>
          )}
        </div>
      </div>

      <InteractiveDrilldownModal
        isOpen={drilldownModal.isOpen}
        onClose={() => setDrilldownModal(prev => ({ ...prev, isOpen: false }))}
        title={drilldownModal.title}
        subtitle={drilldownModal.subtitle}
        type={drilldownModal.type}
        students={drilldownModal.students}
        teachers={drilldownModal.teachers}
        classes={drilldownModal.classes}
        schoolName={schoolName}
        year={dataset.year}
        headerConfig={headerConfig}
        onSelectStudent={onSelectStudentDetail}
      />
    </div>
  );
};
