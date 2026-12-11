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
  Sparkles,
  Users,
  School,
  GraduationCap,
  Clock,
  Bus,
  HeartHandshake,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Search,
  Layers,
  Building2,
  BookOpen,
  FileText,
  FileSpreadsheet,
  X,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid
} from 'recharts';

interface AtividadeComplementarTabProps {
  dataset: SchoolDataset;
  schoolName: string;
  headerConfig?: ReportHeaderConfig;
  onSelectStudentDetail?: (student: StudentRecord) => void;
}

const normSearch = (val?: string): string =>
  (val || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

export const AtividadeComplementarTab: React.FC<AtividadeComplementarTabProps> = ({
  dataset: rawDataset,
  schoolName: rawSchoolName,
  headerConfig,
  onSelectStudentDetail
}) => {
  const dataset = useMemo(() => fixMojibakeDeep(rawDataset), [rawDataset]);
  const schoolName = useMemo(() => fixMojibake(rawSchoolName), [rawSchoolName]);

  const [searchTerm, setSearchTerm] = useState('');
  const [showConflictDetails, setShowConflictDetails] = useState(false);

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

  const openClassesDrilldown = (title: string, subtitle: string, list: ClassRecord[]) => {
    setDrilldownModal({
      isOpen: true,
      title,
      subtitle,
      type: 'turmas',
      classes: list
    });
  };

  const integralSet = useMemo(
    () => new Set<StudentRecord>(analysis.totalIntegralStudents),
    [analysis.totalIntegralStudents]
  );

  const schoolTableTotals = useMemo(
    () =>
      analysis.complementarBySchool.reduce(
        (acc, row) => ({
          uniqueStudents: acc.uniqueStudents + row.uniqueStudentsCount,
          enrollments: acc.enrollments + row.totalEnrollmentsCount,
          reachingIntegral: acc.reachingIntegral + row.reachingIntegralCount,
          classesCount: acc.classesCount + row.classesCount
        }),
        { uniqueStudents: 0, enrollments: 0, reachingIntegral: 0, classesCount: 0 }
      ),
    [analysis.complementarBySchool]
  );

  const filteredClasses = useMemo(() => {
    const q = normSearch(searchTerm);
    if (!q) return analysis.complementarClassesDetails;
    return analysis.complementarClassesDetails.filter(cd => {
      const teacherNames = cd.teachers.map(t => t.nome).join(' ');
      return (
        normSearch(cd.nomeTurma).includes(q) ||
        normSearch(cd.schoolName).includes(q) ||
        normSearch(cd.codigoTurma).includes(q) ||
        normSearch(cd.turno).includes(q) ||
        normSearch(teacherNames).includes(q)
      );
    });
  }, [analysis.complementarClassesDetails, searchTerm]);

  const handleExportPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const fontFamily = headerConfig?.fontFamily || 'helvetica';
    let startY = 14;

    if (headerConfig) {
      const headerLines = [
        headerConfig.line1,
        headerConfig.line2,
        headerConfig.line3,
        headerConfig.line4,
        headerConfig.line5
      ].filter(l => l && l.trim() !== '');
      if (headerLines.length > 0) {
        doc.setFont(fontFamily, 'bold');
        headerLines.forEach((line, idx) => {
          doc.setFontSize(idx === 0 ? 11 : 9);
          doc.text(line, pageWidth / 2, startY, { align: 'center' });
          startY += idx === 0 ? 5 : 4;
        });
        startY += 2;
      }
    }

    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(13);
    doc.setTextColor(30, 41, 59);
    doc.text(`Relatório de Atividade Complementar & Oficinas — ${schoolName}`, 14, startY);
    startY += 5;
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Ano Base: ${dataset.year} | Alunos Únicos: ${analysis.complementarUniqueCount} (${analysis.complementarTotalEnrollments} matrículas) | Viram Integral (35h+): ${analysis.complementarReachingIntegral.length} | Turmas: ${analysis.complementarClassesRaw.length} | Emitido em ${new Date().toLocaleDateString('pt-BR')}`,
      14,
      startY
    );
    startY += 6;

    autoTable(doc, {
      startY,
      head: [['Turma / Oficina', 'Cód. Turma', 'Escola', 'Turno', 'CH Semanal', 'Alunos', 'Profissional(is)']],
      body: filteredClasses.map(cd => [
        cd.nomeTurma,
        cd.codigoTurma || '-',
        cd.schoolName,
        cd.turno,
        `${cd.cargaHoraria}/sem`,
        String(cd.students.length),
        cd.teachers.length > 0
          ? cd.teachers.map(t => t.nome).join(', ')
          : cd.hasTeacher
          ? 'Informado no Censo (sem lista nominal)'
          : 'Sem profissional vinculado'
      ]),
      styles: { font: fontFamily, fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [67, 56, 202], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    if (analysis.complementarBySchool.length > 0) {
      doc.addPage();
      doc.setFont(fontFamily, 'bold');
      doc.setFontSize(12);
      doc.setTextColor(30, 41, 59);
      doc.text('Resumo por Escola — Atividade Complementar', 14, 16);
      autoTable(doc, {
        startY: 22,
        head: [['Escola', 'Alunos Únicos', 'Matrículas em Oficinas', 'Viram 35h+ (Integral)', 'Parcial (< 35h)', 'Turmas', 'Profissionais']],
        body: [
          ...analysis.complementarBySchool.map(s => [
            s.schoolName,
            String(s.uniqueStudentsCount),
            String(s.totalEnrollmentsCount),
            String(s.reachingIntegralCount),
            String(s.partialHoursCount),
            String(s.classesCount),
            String(s.teachersCount)
          ]),
          [
            'TOTAL CONSOLIDADO',
            String(schoolTableTotals.uniqueStudents),
            String(schoolTableTotals.enrollments),
            String(schoolTableTotals.reachingIntegral),
            String(schoolTableTotals.uniqueStudents - schoolTableTotals.reachingIntegral),
            String(schoolTableTotals.classesCount),
            String(analysis.complementarTeachers.length)
          ]
        ],
        styles: { font: fontFamily, fontSize: 8.5, cellPadding: 2.5 },
        headStyles: { fillColor: [67, 56, 202], textColor: 255, fontStyle: 'bold' },
        margin: { left: 14, right: 14, bottom: 16 }
      });
    }

    const totalPages = doc.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      if (headerConfig?.footerText) {
        doc.text(headerConfig.footerText, 14, pageHeight - 8);
      }
      doc.text(`Página ${i} de ${totalPages}`, pageWidth - 14, pageHeight - 8, { align: 'right' });
    }

    doc.save(`atividade_complementar_${dataset.year}.pdf`);
  };

  const handleExportXLSX = () => {
    const wb = XLSX.utils.book_new();

    const wsClasses = XLSX.utils.json_to_sheet(
      filteredClasses.map((cd, idx) => ({
        '#': idx + 1,
        'Código Turma': cd.codigoTurma || '-',
        'Turma / Oficina': cd.nomeTurma,
        Escola: cd.schoolName,
        Turno: cd.turno,
        'Carga Horária': `${cd.cargaHoraria}/sem`,
        'Dias / Horários': cd.diasHorarios,
        'Qtd Alunos': cd.students.length,
        'Profissional(is)':
          cd.teachers.length > 0
            ? cd.teachers.map(t => t.nome).join(', ')
            : cd.hasTeacher
            ? 'Informado no Censo (sem lista nominal)'
            : 'Sem profissional vinculado'
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsClasses, 'Turmas e Oficinas');

    const wsSchools = XLSX.utils.json_to_sheet([
      ...analysis.complementarBySchool.map(s => ({
        Escola: s.schoolName,
        'Alunos Únicos': s.uniqueStudentsCount,
        'Matrículas em Oficinas': s.totalEnrollmentsCount,
        'Viram Integral (35h+)': s.reachingIntegralCount,
        'Parcial (<35h)': s.partialHoursCount,
        'Turmas': s.classesCount,
        'Profissionais': s.teachersCount
      })),
      {
        Escola: 'TOTAL CONSOLIDADO',
        'Alunos Únicos': schoolTableTotals.uniqueStudents,
        'Matrículas em Oficinas': schoolTableTotals.enrollments,
        'Viram Integral (35h+)': schoolTableTotals.reachingIntegral,
        'Parcial (<35h)': schoolTableTotals.uniqueStudents - schoolTableTotals.reachingIntegral,
        'Turmas': schoolTableTotals.classesCount,
        'Profissionais': analysis.complementarTeachers.length
      }
    ]);
    XLSX.utils.book_append_sheet(wb, wsSchools, 'Por Escola');

    const sortedStudents = sortStudentsBySchoolTurmaName(analysis.complementarUniqueStudents);
    const wsStudents = XLSX.utils.json_to_sheet(
      sortedStudents.map((st, idx) => ({
        '#': idx + 1,
        'Nome do Aluno': st.nome,
        Escola: st.schoolName || schoolName,
        'Turma Principal': st.nomeTurma,
        'Carga Horária Semanal': `${analysis.studentWeeklyHoursMap.get(st) ?? st.totalHorasVinculo ?? 15}h`,
        'Atinge Tempo Integral': integralSet.has(st) ? 'Sim (35h+)' : 'Não (Parcial)',
        'Zona': st.zonaResidencia || '-',
        'Transporte Escolar': st.transporteEscolar ? 'Sim' : 'Não'
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsStudents, 'Alunos Complementar');

    if (analysis.complementarSameShiftConflictStudents.length > 0) {
      const wsConflicts = XLSX.utils.json_to_sheet(
        analysis.complementarSameShiftConflictStudents.map((c, idx) => ({
          '#': idx + 1,
          'Nome do Aluno': c.student.nome,
          Escola: c.student.schoolName || schoolName,
          'Turma Regular': c.regularTurma,
          'Turno Regular': c.regularShift,
          'Turma Complementar': c.complementarTurma,
          'Turno Complementar': c.complementarShift
        }))
      );
      XLSX.utils.book_append_sheet(wb, wsConflicts, 'Conflitos de Turno');
    }

    XLSX.writeFile(wb, `atividade_complementar_${dataset.year}.xlsx`);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-center space-x-3">
            <div className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl border border-indigo-200 shrink-0">
              <Layers className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 tracking-tight">
                Central de Atividade Complementar & Oficinas de Contraturno — {schoolName}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Mapeamento completo das turmas de Atividade Complementar, impacto na conversão para Tempo Integral (35h+), quadro de monitores/docentes e auditoria de vínculos.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="bg-indigo-50/90 border border-indigo-200 rounded-2xl px-4 py-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-extrabold text-indigo-950">Impacto na Jornada:</span>
              <button
                onClick={() =>
                  openStudentsDrilldown(
                    `Atividade Complementar — Atingem 35h+ Integral (${analysis.complementarReachingIntegral.length})`,
                    `Alunos da Atividade Complementar que somam >= 35h semanais`,
                    analysis.complementarReachingIntegral
                  )
                }
                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-lg transition cursor-pointer"
              >
                {analysis.complementarReachingIntegral.length} Viram Integral (≥ 35h)
              </button>
              <button
                onClick={() =>
                  openStudentsDrilldown(
                    `Atividade Complementar — Jornada Parcial < 35h (${analysis.complementarRemainingPartial.length})`,
                    `Alunos que fazem Atividade Complementar mas permanecem com menos de 35h semanais`,
                    analysis.complementarRemainingPartial
                  )
                }
                className="px-2.5 py-1 bg-white hover:bg-amber-50 text-amber-900 border border-amber-300 font-bold rounded-lg transition cursor-pointer"
              >
                {analysis.complementarRemainingPartial.length} Parcial (&lt; 35h)
              </button>
            </div>
            <button
              type="button"
              onClick={handleExportPDF}
              className="flex items-center gap-1.5 px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors cursor-pointer"
              title="Exportar relatório completo da Atividade Complementar em PDF"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={handleExportXLSX}
              className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors cursor-pointer"
              title="Exportar planilhas de turmas, escolas, alunos e conflitos em Excel"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>
          </div>
        </div>

        {/* Top 6 KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {/* Card 1: Alunos Únicos */}
          <div
            onClick={() =>
              openStudentsDrilldown(
                `Alunos Únicos na Atividade Complementar (${analysis.complementarUniqueCount})`,
                `Total de ${analysis.complementarTotalEnrollments} matrículas em oficinas`,
                analysis.complementarUniqueStudents
              )
            }
            className="p-3.5 bg-indigo-50/80 hover:bg-indigo-100/80 border border-indigo-200 rounded-2xl cursor-pointer transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-indigo-900 uppercase">Alunos Únicos</span>
              <Users className="w-4 h-4 text-indigo-600" />
            </div>
            <p className="text-2xl font-black text-indigo-800 mt-1">{analysis.complementarUniqueCount}</p>
            <p className="text-[10px] font-bold text-indigo-700 mt-0.5">
              {analysis.complementarTotalEnrollments} matrículas em oficinas
            </p>
          </div>

          {/* Card 2: Atingem 35h+ (Integral) */}
          <div
            onClick={() =>
              openStudentsDrilldown(
                `Alunos da Complementar que Atingem 35h+ (${analysis.complementarReachingIntegral.length})`,
                `Contabilizados como Tempo Integral (Regular + Complementar >= 35h)`,
                analysis.complementarReachingIntegral
              )
            }
            className="p-3.5 bg-emerald-50/80 hover:bg-emerald-100/80 border border-emerald-200 rounded-2xl cursor-pointer transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-emerald-900 uppercase">Somam 35h+</span>
              <Clock className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-black text-emerald-800 mt-1">{analysis.complementarReachingIntegral.length}</p>
            <p className="text-[10px] font-semibold text-emerald-700 mt-0.5">
              Contam no Tempo Integral
            </p>
          </div>

          {/* Card 3: Turmas de Atividade Complementar */}
          <div
            onClick={() =>
              openClassesDrilldown(
                `Turmas de Atividade Complementar (${analysis.complementarClassesRaw.length})`,
                `Oficinas e turmas de contraturno ativas`,
                analysis.complementarClassesRaw
              )
            }
            className="p-3.5 bg-sky-50/80 hover:bg-sky-100/80 border border-sky-200 rounded-2xl cursor-pointer transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-sky-900 uppercase">Turmas / Oficinas</span>
              <School className="w-4 h-4 text-sky-600" />
            </div>
            <p className="text-2xl font-black text-sky-800 mt-1">{analysis.complementarClassesRaw.length}</p>
            <p className="text-[10px] font-semibold text-sky-700 mt-0.5">
              Em {analysis.complementarBySchool.length} escola(s)
            </p>
          </div>

          {/* Card 4: Profissionais / Oficineiros */}
          <div
            onClick={() =>
              openTeachersDrilldown(
                `Profissionais da Atividade Complementar (${analysis.complementarTeachers.length})`,
                `Docentes e monitores vinculados às turmas de Atividade Complementar`,
                analysis.complementarTeachers
              )
            }
            className="p-3.5 bg-teal-50/80 hover:bg-teal-100/80 border border-teal-200 rounded-2xl cursor-pointer transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-teal-900 uppercase">Profissionais</span>
              <GraduationCap className="w-4 h-4 text-teal-600" />
            </div>
            <p className="text-2xl font-black text-teal-800 mt-1">{analysis.complementarTeachers.length}</p>
            <p className="text-[10px] font-semibold text-teal-700 mt-0.5">
              Vinculados às oficinas
            </p>
          </div>

          {/* Card 5: Rural & Transporte */}
          <div
            onClick={() =>
              openStudentsDrilldown(
                `Alunos da Zona Rural na Atividade Complementar (${analysis.complementarRuralStudents.length})`,
                `${analysis.complementarWithTransport.length} utilizam transporte escolar`,
                analysis.complementarRuralStudents
              )
            }
            className="p-3.5 bg-amber-50/80 hover:bg-amber-100/80 border border-amber-200 rounded-2xl cursor-pointer transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-amber-900 uppercase">Zona Rural</span>
              <Bus className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-black text-amber-800 mt-1">{analysis.complementarRuralStudents.length}</p>
            <p className="text-[10px] font-semibold text-amber-700 mt-0.5">
              {analysis.complementarWithTransport.length} usam transporte
            </p>
          </div>

          {/* Card 6: Educação Especial na Complementar */}
          <div
            onClick={() =>
              openStudentsDrilldown(
                `Inclusão na Atividade Complementar (${analysis.complementarInclusionStudents.length})`,
                `Estudantes com Deficiência/TEA ou Transtornos atendidos nas oficinas`,
                analysis.complementarInclusionStudents
              )
            }
            className="p-3.5 bg-purple-50/80 hover:bg-purple-100/80 border border-purple-200 rounded-2xl cursor-pointer transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-purple-900 uppercase">Inclusão</span>
              <HeartHandshake className="w-4 h-4 text-purple-600" />
            </div>
            <p className="text-2xl font-black text-purple-800 mt-1">{analysis.complementarInclusionStudents.length}</p>
            <p className="text-[10px] font-semibold text-purple-700 mt-0.5">
              Atendidos no contraturno
            </p>
          </div>
        </div>

        {/* Smart Audit Cards for Atividade Complementar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
          {/* Audit 1: Turmas sem Profissional */}
          <div
            onClick={() =>
              openClassesDrilldown(
                `Turmas de Atividade Complementar sem Profissional (${analysis.complementarClassesWithoutTeacher.length})`,
                `Turmas de oficinas que constam sem docente/monitor vinculado`,
                analysis.complementarClassesWithoutTeacher.map(c => c.classRecord)
              )
            }
            className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
              analysis.complementarClassesWithoutTeacher.length > 0
                ? 'bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-950'
                : 'bg-emerald-50 border-emerald-200 text-emerald-950'
            }`}
          >
            <div>
              <p className="text-xs font-extrabold flex items-center gap-1.5">
                {analysis.complementarClassesWithoutTeacher.length > 0 ? (
                  <AlertCircle className="w-4 h-4 text-rose-600" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                )}
                <span>Turmas s/ Profissional</span>
              </p>
              <p className="text-[11px] mt-1 opacity-85">
                {analysis.complementarClassesWithoutTeacher.length > 0
                  ? `${analysis.complementarClassesWithoutTeacher.length} turma(s) complementar(es) sem docente.`
                  : 'Todas as turmas possuem profissional.'}
              </p>
            </div>
            <span className="text-lg font-black px-2.5 py-1 rounded-lg bg-white/80">
              {analysis.complementarClassesWithoutTeacher.length}
            </span>
          </div>

          {/* Audit 2: Conflito de Turno (Regular e Complementar no mesmo turno) */}
          <div
            onClick={() =>
              openStudentsDrilldown(
                `Conflito de Turno: Regular + Complementar no Mesmo Horário (${analysis.complementarSameShiftConflictStudents.length})`,
                `Alunos cuja turma de Atividade Complementar está no mesmo turno da turma de escolarização regular`,
                analysis.complementarSameShiftConflictStudents.map(item => item.student)
              )
            }
            className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
              analysis.complementarSameShiftConflictStudents.length > 0
                ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-950'
                : 'bg-emerald-50 border-emerald-200 text-emerald-950'
            }`}
          >
            <div>
              <p className="text-xs font-extrabold flex items-center gap-1.5">
                {analysis.complementarSameShiftConflictStudents.length > 0 ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                )}
                <span>Conflito de Mesmo Turno</span>
              </p>
              <p className="text-[11px] mt-1 opacity-85">
                {analysis.complementarSameShiftConflictStudents.length > 0
                  ? `${analysis.complementarSameShiftConflictStudents.length} aluno(s) com Regular e Compl. no mesmo turno.`
                  : 'Todos os alunos estão em contraturno correto.'}
              </p>
            </div>
            <span className="text-lg font-black px-2.5 py-1 rounded-lg bg-white/80">
              {analysis.complementarSameShiftConflictStudents.length}
            </span>
          </div>

          {/* Audit 3: Alunos Exclusivos de Complementar (Sem matrícula regular na escola) */}
          <div
            onClick={() =>
              openStudentsDrilldown(
                `Alunos Exclusivos de Atividade Complementar (${analysis.complementarOnlyNoRegularClass.length})`,
                `Estudantes matriculados na Atividade Complementar sem turma curricular regular vinculada na mesma escola`,
                analysis.complementarOnlyNoRegularClass
              )
            }
            className="p-3.5 rounded-xl border bg-sky-50 hover:bg-sky-100 border-sky-200 text-sky-950 cursor-pointer transition-all flex items-center justify-between"
          >
            <div>
              <p className="text-xs font-extrabold flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-sky-600" />
                <span>Exclusivos de Contraturno</span>
              </p>
              <p className="text-[11px] mt-1 opacity-85">
                {analysis.complementarOnlyNoRegularClass.length} aluno(s) apenas em turma complementar nesta escola.
              </p>
            </div>
            <span className="text-lg font-black px-2.5 py-1 rounded-lg bg-white/80">
              {analysis.complementarOnlyNoRegularClass.length}
            </span>
          </div>
        </div>

        {/* Inline Expandable Conflict Details if any Same-Shift Conflicts exist */}
        {analysis.complementarSameShiftConflictStudents.length > 0 && (
          <div className="border border-amber-200 bg-amber-50/60 rounded-xl p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>
                  Detalhamento dos Conflitos de Mesmo Turno ({analysis.complementarSameShiftConflictStudents.length} aluno(s))
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowConflictDetails(prev => !prev)}
                className="flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
              >
                {showConflictDetails ? (
                  <>
                    <span>Ocultar detalhes</span>
                    <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    <span>Ver turmas em conflito</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
            {showConflictDetails && (
              <div className="overflow-x-auto max-h-56 bg-white rounded-lg border border-amber-200">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="sticky top-0 bg-amber-100/70 text-amber-950 uppercase text-[10px]">
                    <tr>
                      <th className="py-2 px-2.5 font-extrabold">Aluno</th>
                      <th className="py-2 px-2.5 font-extrabold">Escola</th>
                      <th className="py-2 px-2.5 font-extrabold">Turma Regular</th>
                      <th className="py-2 px-2.5 font-extrabold">Turma Complementar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-100">
                    {analysis.complementarSameShiftConflictStudents.map((c, idx) => (
                      <tr
                        key={`${c.student.id}-${idx}`}
                        onClick={() => onSelectStudentDetail?.(c.student)}
                        className="hover:bg-amber-50/70 cursor-pointer"
                      >
                        <td className="py-1.5 px-2.5 font-bold text-slate-900">{c.student.nome}</td>
                        <td className="py-1.5 px-2.5 text-slate-600">{c.student.schoolName || schoolName}</td>
                        <td className="py-1.5 px-2.5">
                          <span className="font-semibold text-slate-800">{c.regularTurma}</span>{' '}
                          <span className="text-[10px] px-1.5 py-0.5 bg-slate-100 rounded text-slate-600 font-bold">{c.regularShift}</span>
                        </td>
                        <td className="py-1.5 px-2.5">
                          <span className="font-semibold text-indigo-800">{c.complementarTurma}</span>{' '}
                          <span className="text-[10px] px-1.5 py-0.5 bg-amber-100 rounded text-amber-900 font-bold">{c.complementarShift}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Chart & School Summary Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Chart: Atividade Complementar por Etapa de Origem */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-indigo-600" />
            <span>Alunos da Atividade Complementar por Etapa Regular</span>
          </h3>
          <p className="text-xs text-slate-500">
            Mostra de quais etapas vêm os alunos e quantos atingem 35h+ (Tempo Integral).
          </p>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analysis.complementarByOriginStage} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="etapa" stroke="#475569" fontSize={11} fontWeight={600} />
                <YAxis stroke="#475569" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '12px' }} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar
                  dataKey="reachingIntegral"
                  name="Atingem 35h+ (Integral)"
                  fill="#059669"
                  stackId="cmp"
                  onClick={(data: any) => {
                    const etapa = data?.etapa || data?.payload?.etapa;
                    if (etapa) {
                      const found = analysis.complementarByOriginStage.find(s => s.etapa === etapa);
                      if (found) {
                        const filtered = found.students.filter(st => integralSet.has(st));
                        openStudentsDrilldown(
                          `Atividade Complementar (${found.etapa}) — Atingem 35h+ (${filtered.length})`,
                          `Estudantes desta etapa que atingem jornada integral (≥ 35h)`,
                          filtered
                        );
                      }
                    }
                  }}
                  className="cursor-pointer"
                />
                <Bar
                  dataKey="partial"
                  name="Parcial (< 35h)"
                  fill="#6366f1"
                  stackId="cmp"
                  radius={[6, 6, 0, 0]}
                  onClick={(data: any) => {
                    const etapa = data?.etapa || data?.payload?.etapa;
                    if (etapa) {
                      const found = analysis.complementarByOriginStage.find(s => s.etapa === etapa);
                      if (found) {
                        const filtered = found.students.filter(st => !integralSet.has(st));
                        openStudentsDrilldown(
                          `Atividade Complementar (${found.etapa}) — Jornada Parcial (${filtered.length})`,
                          `Estudantes desta etapa que permanecem com menos de 35h semanais`,
                          filtered
                        );
                      }
                    }
                  }}
                  className="cursor-pointer"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* School Breakdown Table */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-600" />
            <span>Escolas que Ofertam Atividade Complementar</span>
          </h3>
          <p className="text-xs text-slate-500">
            Resumo de alunos únicos, matrículas em oficinas, turmas e conversão em Tempo Integral por escola.
          </p>

          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 z-10">
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                  <th className="py-2.5 px-2.5 font-extrabold">Escola</th>
                  <th className="py-2.5 px-2.5 font-extrabold text-center">Alunos Únicos</th>
                  <th className="py-2.5 px-2.5 font-extrabold text-center">Matrículas</th>
                  <th className="py-2.5 px-2.5 font-extrabold text-center">Viram 35h+</th>
                  <th className="py-2.5 px-2.5 font-extrabold text-center">Turmas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analysis.complementarBySchool.map((sch, i) => (
                  <tr
                    key={`${sch.schoolName}-${i}`}
                    onClick={() =>
                      openStudentsDrilldown(
                        `Atividade Complementar — ${sch.schoolName} (${sch.uniqueStudentsCount} alunos)`,
                        `${sch.totalEnrollmentsCount} matrículas em ${sch.classesCount} turma(s)`,
                        sch.studentsList
                      )
                    }
                    className="hover:bg-indigo-50/50 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 px-2.5 font-bold text-slate-900">{sch.schoolName}</td>
                    <td className="py-2.5 px-2.5 text-center font-black text-indigo-700">{sch.uniqueStudentsCount}</td>
                    <td className="py-2.5 px-2.5 text-center font-semibold text-slate-600">{sch.totalEnrollmentsCount}</td>
                    <td className="py-2.5 px-2.5 text-center font-bold text-emerald-700">{sch.reachingIntegralCount}</td>
                    <td className="py-2.5 px-2.5 text-center font-bold text-sky-700">{sch.classesCount}</td>
                  </tr>
                ))}
                {analysis.complementarBySchool.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      Nenhuma turma de Atividade Complementar encontrada.
                    </td>
                  </tr>
                )}
              </tbody>
              {analysis.complementarBySchool.length > 0 && (
                <tfoot className="sticky bottom-0 bg-indigo-50/95 border-t-2 border-indigo-200 font-extrabold text-slate-900">
                  <tr>
                    <td className="py-2 px-2.5">TOTAL CONSOLIDADO ({analysis.complementarBySchool.length} esc.)</td>
                    <td className="py-2 px-2.5 text-center text-indigo-800">{schoolTableTotals.uniqueStudents}</td>
                    <td className="py-2 px-2.5 text-center text-slate-800">{schoolTableTotals.enrollments}</td>
                    <td className="py-2 px-2.5 text-center text-emerald-800">{schoolTableTotals.reachingIntegral}</td>
                    <td className="py-2 px-2.5 text-center text-sky-800">{schoolTableTotals.classesCount}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      </div>

      {/* Detailed List of All Atividade Complementar Classes / Workshops */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Quadro de Turmas e Oficinas de Atividade Complementar ({filteredClasses.length})
            </h3>
            <p className="text-xs text-slate-500">
              Clique em qualquer turma para ver os alunos matriculados ou os profissionais vinculados.
            </p>
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar turma, oficina, escola ou docente..."
              className="w-full pl-9 pr-8 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                title="Limpar busca"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 z-10">
              <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <th className="py-2.5 px-3 font-extrabold">Código / Turma</th>
                <th className="py-2.5 px-3 font-extrabold">Escola</th>
                <th className="py-2.5 px-3 font-extrabold text-center">Turno</th>
                <th className="py-2.5 px-3 font-extrabold">Horário / Carga Horária</th>
                <th className="py-2.5 px-3 font-extrabold text-center">Alunos</th>
                <th className="py-2.5 px-3 font-extrabold">Profissional(is) Vinculado(s)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredClasses.map((cd, idx) => (
                <tr
                  key={`${cd.schoolName}-${cd.codigoTurma || cd.nomeTurma}-${idx}`}
                  onClick={() =>
                    openStudentsDrilldown(
                      `Turma Complementar: ${cd.nomeTurma} (${cd.students.length} alunos)`,
                      `${cd.schoolName} • Turno ${cd.turno} • Carga Horária: ${cd.cargaHoraria}/sem`,
                      cd.students
                    )
                  }
                  className="hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-slate-900">{cd.nomeTurma}</div>
                    {cd.codigoTurma && <div className="text-[10px] font-mono text-slate-400">Cód: {cd.codigoTurma}</div>}
                  </td>
                  <td className="py-2.5 px-3 text-slate-600">{cd.schoolName}</td>
                  <td className="py-2.5 px-3 text-center">
                    <span className="px-2 py-0.5 bg-indigo-50 text-indigo-800 border border-indigo-200 rounded-md font-bold text-[11px]">
                      {cd.turno}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-600">
                    <div className="font-semibold text-slate-800">{cd.cargaHoraria}/sem</div>
                    <div className="text-[10px] text-slate-500 truncate max-w-[220px]">{cd.diasHorarios}</div>
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <span className="px-2 py-0.5 bg-indigo-100 text-indigo-900 font-black rounded-md">
                      {cd.students.length}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    {cd.teachers.length > 0 ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openTeachersDrilldown(
                            `Profissionais — ${cd.nomeTurma} (${cd.teachers.length})`,
                            `${cd.schoolName} • Turma de Atividade Complementar`,
                            cd.teachers
                          );
                        }}
                        className="text-left text-slate-700 hover:text-indigo-700 font-medium underline-offset-2 hover:underline cursor-pointer"
                      >
                        {cd.teachers.map(t => t.nome).join(', ')}
                      </button>
                    ) : cd.hasTeacher ? (
                      <span className="px-2 py-0.5 bg-amber-100 text-amber-800 font-bold rounded-md text-[10px]">
                        Informado no Censo (sem lista nominal)
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 bg-rose-100 text-rose-800 font-bold rounded-md text-[10px]">
                        Sem profissional vinculado
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {filteredClasses.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    Nenhuma turma de Atividade Complementar encontrada{searchTerm ? ' para o filtro aplicado' : ''}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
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
