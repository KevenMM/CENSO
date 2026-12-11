import React, { useState, useEffect, useMemo } from 'react';
import { SchoolInfo, SchoolDataset, ReportHeaderConfig } from '../types';
import {
  X,
  ChevronLeft,
  ChevronRight,
  FileText,
  Download,
  Building2,
  BarChart3,
  ListChecks,
  CheckSquare,
  Square,
  AlertCircle,
  SlidersHorizontal
} from 'lucide-react';
import { sortClassesLogically } from '../utils/turmaUtils';
import { getPcdBreakdown } from '../utils/pcdUtils';
import { getDeduplicatedTeachers, cleanTurmaNameForMatch } from '../utils/teacherSubjectUtils';
import { buildStageModalitiesSummary, resolveContextSchoolHeader } from '../utils/stageModalitiesSummaryUtils';
import { fixMojibake, fixMojibakeDeep } from '../utils/csvParser';
import {
  buildMultiSchoolNetworkReport,
  renderStageDistributionChartPng,
  renderTopSchoolsChartPng,
  renderNetworkProfileChartPng,
  renderYearlyEvolutionChartPng
} from '../utils/multiSchoolReportUtils';
import { buildTeacherStageSummaryFromTeachers, buildTeacherStageTableModel } from '../utils/teacherStageSummaryUtils';
import { TeacherStagePreferencesPanel, useTeacherStagePreferences } from './TeacherStagePreferencesPanel';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend
} from 'recharts';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface PrintReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  school: SchoolInfo;
  dataset: SchoolDataset;
  headerConfig?: ReportHeaderConfig;
  schools?: SchoolInfo[];
  selectedSchools?: SchoolInfo[];
  isAllSchools?: boolean;
  selectedYear?: string;
}

export const PrintReportModal: React.FC<PrintReportModalProps> = ({
  isOpen,
  onClose,
  school,
  dataset,
  headerConfig,
  schools = [],
  selectedSchools = [],
  isAllSchools = false,
  selectedYear
}) => {
  const [activePageIndex, setActivePageIndex] = useState<number>(1);
  const [viewAllPages, setViewAllPages] = useState<boolean>(false);
  const [includeClassesAppendix, setIncludeClassesAppendix] = useState<boolean>(true);
  const [exportError, setExportError] = useState<string | null>(null);
  const [showStagePrefs, setShowStagePrefs] = useState<boolean>(false);
  const { preferences: stagePrefs, updatePreferences: updateStagePrefs, resetPreferences: resetStagePrefs } =
    useTeacherStagePreferences();

  const cleanSchool = useMemo(() => fixMojibakeDeep(school), [school]);
  const cleanDataset = useMemo(() => fixMojibakeDeep(dataset), [dataset]);
  const effectiveYear = selectedYear || cleanDataset.year || '2026';

  const isMultiSchoolContext = useMemo(
    () =>
      Boolean(
        isAllSchools ||
          selectedSchools.length > 1 ||
          cleanSchool?.codigoInep === 'REDE_CONSOLIDADA' ||
          cleanSchool?.codigoInep === 'SELECAO_ESCOLAS'
      ),
    [isAllSchools, selectedSchools.length, cleanSchool?.codigoInep]
  );

  const [reportMode, setReportMode] = useState<'consolidated' | 'classes'>(() =>
    isMultiSchoolContext ? 'consolidated' : 'classes'
  );

  const multiScopeSchools = useMemo(() => {
    if (isAllSchools || cleanSchool?.codigoInep === 'REDE_CONSOLIDADA') {
      return schools.length > 0 ? schools : selectedSchools.length > 0 ? selectedSchools : [cleanSchool];
    }
    if (selectedSchools.length > 0) {
      return selectedSchools;
    }
    return [cleanSchool];
  }, [isAllSchools, cleanSchool, schools, selectedSchools]);

  const networkReport = useMemo(() => {
    if (!isOpen || !isMultiSchoolContext) return null;
    return buildMultiSchoolNetworkReport(multiScopeSchools, effectiveYear, cleanDataset, stagePrefs);
  }, [isOpen, isMultiSchoolContext, multiScopeSchools, effectiveYear, cleanDataset, stagePrefs]);

  const sortedClasses = useMemo(() => sortClassesLogically(cleanDataset.classes || []), [cleanDataset.classes]);

  const classesPerPage = 12;
  const schoolsPerPage = 16;

  const schoolDetailPagesCount = networkReport
    ? Math.max(1, Math.ceil(networkReport.schoolRows.length / schoolsPerPage))
    : 1;

  const totalPages =
    isMultiSchoolContext && reportMode === 'consolidated'
      ? 2 + schoolDetailPagesCount
      : Math.max(1, Math.ceil(sortedClasses.length / classesPerPage));

  useEffect(() => {
    if (isOpen) {
      setActivePageIndex(1);
      setViewAllPages(false);
      setExportError(null);
      setReportMode(isMultiSchoolContext ? 'consolidated' : 'classes');
    }
  }, [isOpen, isMultiSchoolContext]);

  useEffect(() => {
    if (activePageIndex > totalPages) {
      setActivePageIndex(Math.max(1, totalPages));
    }
  }, [activePageIndex, totalPages]);

  if (!isOpen) return null;

  const totalUnique = cleanDataset.students.length;
  const pcdInfo = getPcdBreakdown(cleanDataset.students);
  const eeCount = pcdInfo.educacaoEspecialCount;
  const transtornosCount = pcdInfo.transtornosCount;
  const aeeCount = pcdInfo.aeeCount;
  const uniqueInclusionCount = pcdInfo.uniqueInclusionCount;
  const transportCount = cleanDataset.students.filter(s => s.transporteEscolar).length;
  const ruralCount = cleanDataset.students.filter(s => (s.zonaResidencia || '').toLowerCase().includes('rural')).length;
  const urbanCount = totalUnique - ruralCount;
  const teachersCount = getDeduplicatedTeachers(cleanDataset.teachers).length;
  const allocationsCount = cleanDataset.teachersSchoolEnrollmentsCount || cleanDataset.teachers.length;
  const stageModSummary = buildStageModalitiesSummary(cleanDataset.classes, cleanDataset.students, cleanDataset.teachers);

  const resolvedSchool = resolveContextSchoolHeader(
    cleanDataset.students,
    cleanSchool?.nome || 'Escola',
    cleanSchool?.codigoInep
  );
  const effectiveSchoolName = resolvedSchool.schoolName;
  const effectiveSchoolInep = resolvedSchool.schoolInep;

  const singleCriterion: 'cpf_unico' | 'por_escola' =
    stagePrefs.countCriterion === 'cpf_unico' ? 'cpf_unico' : 'por_escola';
  const singleTeacherStageSummary = buildTeacherStageSummaryFromTeachers(cleanDataset.teachers || [], {
    mode: singleCriterion,
    fallbackSchoolName: effectiveSchoolName,
    preferences: stagePrefs
  });
  const singleTeacherStageModel = buildTeacherStageTableModel(singleTeacherStageSummary);
  const singleTeacherStagePdfModel = buildTeacherStageTableModel(singleTeacherStageSummary, { pdfBulletPrefix: true });

  const multiPrimarySummary = networkReport
    ? stagePrefs.countCriterion === 'por_escola'
      ? networkReport.teacherStageSummaryBySchool
      : networkReport.teacherStageSummaryUnique
    : null;
  const multiCompareSummary =
    networkReport && stagePrefs.countCriterion === 'ambos'
      ? networkReport.teacherStageSummaryBySchool
      : undefined;
  const multiStageModel = multiPrimarySummary
    ? buildTeacherStageTableModel(multiPrimarySummary, {
        compareSummary: multiCompareSummary,
        primaryTotalLabel: stagePrefs.countCriterion === 'por_escola' ? 'Por Escola' : 'CPFs Únicos',
        compareTotalLabel: 'Por Escola'
      })
    : null;
  const multiStagePdfModel = multiPrimarySummary
    ? buildTeacherStageTableModel(multiPrimarySummary, {
        compareSummary: multiCompareSummary,
        primaryTotalLabel: stagePrefs.countCriterion === 'por_escola' ? 'Por Escola' : 'CPFs Únicos',
        compareTotalLabel: 'Por Escola',
        pdfBulletPrefix: true
      })
    : null;
  const hasMultipleSchools =
    isMultiSchoolContext ||
    sortedClasses.some((c, _, arr) => c.schoolName && arr[0]?.schoolName && c.schoolName !== arr[0]?.schoolName);

  // Helper to count actual enrolled students for a class (scoped by school and normalized turma name)
  const getStudentCountForClass = (cls: any) => {
    const normName = cleanTurmaNameForMatch(cls.nomeTurma);
    const cleanCode = (cls.codigoTurma || '').trim();
    const cSchool = (cls.schoolName || '').toLowerCase().trim();

    const matchedCount = cleanDataset.students.filter(st => {
      const sSchool = (st.schoolName || '').toLowerCase().trim();
      const sameSchool = !cSchool || !sSchool || cSchool === sSchool;
      if (!sameSchool) return false;

      const stName = cleanTurmaNameForMatch(st.nomeTurma);
      const stCode = (st.codigoTurma || '').trim();

      if (cleanCode && stCode === cleanCode) return true;
      if (normName && stName === normName) return true;

      return (
        st.allTurmas?.some(alt => {
          const altName = cleanTurmaNameForMatch(alt.nomeTurma);
          const altCode = (alt.codigoTurma || '').trim();
          return (cleanCode && altCode === cleanCode) || (normName && altName === normName);
        }) || false
      );
    }).length;

    return matchedCount > 0 ? matchedCount : cls.qtdAlunosInformada || 0;
  };

  const renderPdfOfficialHeader = (doc: jsPDF, fontName: string, subtitleOverride?: string): number => {
    const schoolName = effectiveSchoolName;
    const defaultLine5 =
      subtitleOverride ||
      `${schoolName}${effectiveSchoolInep ? ` (INEP: ${effectiveSchoolInep})` : ''}`;

    const line1 = fixMojibake(headerConfig?.line1 || 'ESTADO DE ALAGOAS');
    const line2 = fixMojibake(headerConfig?.line2 || 'PREFEITURA MUNICIPAL DE PORTO DE PEDRAS');
    const line3 = fixMojibake(headerConfig?.line3 || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO');
    const line4 = fixMojibake(headerConfig?.line4 || `CENSO ESCOLAR - ${effectiveYear}`);
    const line5 = fixMojibake(
      subtitleOverride
        ? defaultLine5
        : resolvedSchool.isSingleSchoolContext && headerConfig?.line5?.includes('REDE')
        ? defaultLine5
        : headerConfig?.line5 || defaultLine5
    );

    doc.setFont(fontName, 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);

    const startY = 14;

    if (headerConfig?.leftLogoUrl) {
      try {
        const fmt =
          headerConfig.leftLogoUrl.includes('image/jpeg') || headerConfig.leftLogoUrl.includes('image/jpg')
            ? 'JPEG'
            : 'PNG';
        doc.addImage(headerConfig.leftLogoUrl, fmt, 14, startY, 17, 17);
      } catch (e) {
        console.warn('Erro ao inserir logo esquerda no PDF:', e);
      }
    }

    if (headerConfig?.rightLogoUrl) {
      try {
        const fmt =
          headerConfig.rightLogoUrl.includes('image/jpeg') || headerConfig.rightLogoUrl.includes('image/jpg')
            ? 'JPEG'
            : 'PNG';
        doc.addImage(headerConfig.rightLogoUrl, fmt, 179, startY, 17, 17);
      } catch (e) {
        console.warn('Erro ao inserir logo direita no PDF:', e);
      }
    }

    doc.text(line1, 105, startY + 1, { align: 'center' });
    doc.text(line2, 105, startY + 6, { align: 'center' });
    doc.text(line3, 105, startY + 11, { align: 'center' });
    doc.setTextColor(30, 58, 138);
    doc.text(line4, 105, startY + 16, { align: 'center' });
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(9.5);
    doc.text(line5, 105, startY + 21, { align: 'center' });

    doc.setDrawColor(30, 58, 138);
    doc.setLineWidth(0.8);
    doc.line(14, startY + 24, 196, startY + 24);

    return startY + 24;
  };

  const renderPdfSignaturesAndFooters = (doc: jsPDF, fontName: string, currentYInput: number, footerPrefix: string) => {
    let currentY = currentYInput;

    if (headerConfig?.showSignaturesInPdf !== false) {
      const sigs = headerConfig?.signatures?.length
        ? headerConfig.signatures
        : [
            { id: '1', name: '', role: 'DIREÇÃO ESCOLAR' },
            { id: '2', name: '', role: 'SECRETARIA MUNICIPAL DE EDUCAÇÃO' }
          ];

      const rowsNeeded = Math.ceil(sigs.length / 3);
      if (currentY + rowsNeeded * 22 > 276) {
        doc.addPage();
        currentY = 26;
      }

      const colWidth = 182 / Math.min(sigs.length, 3);
      sigs.forEach((sig, sIdx) => {
        const posX = 14 + (sIdx % 3) * colWidth + colWidth / 2;
        const posY = currentY + Math.floor(sIdx / 3) * 22;

        doc.setLineWidth(0.5);
        doc.setDrawColor(100, 100, 100);
        doc.line(posX - colWidth / 2.5, posY, posX + colWidth / 2.5, posY);

        doc.setTextColor(15, 23, 42);
        doc.setFontSize(8);
        doc.setFont(fontName, 'bold');
        doc.text(fixMojibake(sig.role).toUpperCase(), posX, posY + 4, { align: 'center' });

        if (sig.name) {
          doc.setFont(fontName, 'normal');
          doc.setFontSize(7.5);
          doc.text(fixMojibake(sig.name), posX, posY + 8, { align: 'center' });
        }
        if (sig.document) {
          doc.setFont(fontName, 'normal');
          doc.setFontSize(7);
          doc.text(fixMojibake(sig.document), posX, posY + 11, { align: 'center' });
        }
      });
    }

    const totalP = (doc as any).internal.getNumberOfPages();
    const customFooter = fixMojibake((headerConfig?.footerText || '').trim());
    for (let i = 1; i <= totalP; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setFont(fontName, 'normal');
      doc.setDrawColor(200, 210, 220);
      doc.setLineWidth(0.3);
      doc.setTextColor(120, 120, 120);
      doc.line(14, 283, 196, 283);
      doc.text(customFooter || footerPrefix, 14, 288);
      doc.text(`Página ${i} de ${totalP}`, 196, 288, { align: 'right' });
    }
  };

  // Comprehensive Multi-School Consolidated PDF Export (with KPIs, 4 Charts, Multi-Year Datasets, Per-School Table, Optional Class Appendix)
  const handleGenerateMultiSchoolPDF = () => {
    if (!networkReport) return;
    setExportError(null);
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const fontName =
        headerConfig?.fontFamily === 'times'
          ? 'times'
          : headerConfig?.fontFamily === 'courier'
          ? 'courier'
          : 'helvetica';

      const scopeBadge = isAllSchools
        ? `REDE MUNICIPAL CONSOLIDADA — TODAS AS ESCOLAS (${networkReport.totalSchools} UNIDADES | ${networkReport.schoolsWithDataCount} C/ DADOS EM ${effectiveYear})`
        : `RELATÓRIO CONSOLIDADO MULTI-ESCOLAS (${networkReport.totalSchools} UNIDADES SELECIONADAS | CENSO ${effectiveYear})`;

      const headerBottomY = renderPdfOfficialHeader(doc, fontName, scopeBadge);

      // Section 1: Network KPIs
      let currentY = headerBottomY + 7;
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10);
      doc.setFont(fontName, 'bold');
      doc.text(`1. INDICADORES CONSOLIDADOS DA REDE (CENSO ${effectiveYear})`, 14, currentY);

      const integralPct = networkReport.totalUniqueStudents
        ? Math.round((networkReport.integralCount / networkReport.totalUniqueStudents) * 100)
        : 0;
      const transpPct = networkReport.totalUniqueStudents
        ? Math.round((networkReport.transportCount / networkReport.totalUniqueStudents) * 100)
        : 0;

      autoTable(doc, {
        startY: currentY + 3,
        body: [
          [
            `UNIDADES NO ESCOPO: ${networkReport.totalSchools} (${networkReport.schoolsWithDataCount} com dados)`,
            `ALUNOS ÚNICOS: ${networkReport.totalUniqueStudents} (${networkReport.totalEnrollments} matrículas)`,
            `TURMAS ATIVAS: ${networkReport.totalClasses}`
          ],
          [
            `TEMPO INTEGRAL (35H+): ${networkReport.integralCount} (${integralPct}%)`,
            `ATIV. COMPLEMENTAR: ${networkReport.complementarCount} alunos`,
            `TRANSPORTE ESCOLAR: ${networkReport.transportCount} (${transpPct}%)`
          ],
          [
            `EDUC. ESPECIAL (PCD/TEA): ${networkReport.eeCount} | AEE: ${networkReport.aeeCount}`,
            `TRANSTORNOS: ${networkReport.transtornosCount} | INCLUSÃO: ${networkReport.uniqueInclusionCount}`,
            `DOCENTES: ${networkReport.totalTeachersUnique} CPFs (${networkReport.totalTeachersBySchool} p/ escola)`
          ],
          [
            `ZONA RURAL: ${networkReport.ruralCount} | ZONA URBANA: ${networkReport.urbanCount}`,
            `ESCOLAS EM ATIVIDADE: ${networkReport.activeSchoolsCount} (Paralis./Ext.: ${networkReport.paralisadasCount + networkReport.extintasCount})`,
            `ANOS CARREGADOS NA REDE: ${networkReport.yearlySnapshots.map(y => y.year).join(', ') || effectiveYear}`
          ]
        ],
        theme: 'grid',
        styles: { fontSize: 7.8, font: fontName, cellPadding: 2.3, halign: 'center', fontStyle: 'bold' },
        margin: { left: 14, right: 14, bottom: 16 }
      });

      currentY = (doc as any).lastAutoTable.finalY + 6;

      // Section 2: Visual Summary Charts (Chart 1 + Chart 2 on Page 1)
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10);
      doc.setFont(fontName, 'bold');
      doc.text('2. GRÁFICOS DE SÍNTESE: ETAPAS E PERFIL DA REDE', 14, currentY);
      currentY += 3;

      const stageChartPng = renderStageDistributionChartPng(networkReport.stageChartData);
      if (stageChartPng) {
        doc.addImage(stageChartPng, 'PNG', 14, currentY, 182, 81);
        currentY += 84;
      }

      const profileChartPng = renderNetworkProfileChartPng(networkReport.profileChartData);
      if (profileChartPng) {
        if (currentY + 70 > 278) {
          doc.addPage();
          currentY = 18;
        }
        doc.addImage(profileChartPng, 'PNG', 14, currentY, 182, 70);
        currentY += 73;
      }

      // Page Break for Charts 3 & 4 + Multi-Year Loaded Datasets Summary
      doc.addPage();
      currentY = 18;

      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10);
      doc.setFont(fontName, 'bold');
      doc.text('3. COMPARATIVO ENTRE ESCOLAS E EVOLUÇÃO DOS DATASETS CARREGADOS', 14, currentY);
      currentY += 3;

      const topSchoolsChartPng = renderTopSchoolsChartPng(networkReport.topSchoolsChartData);
      if (topSchoolsChartPng) {
        doc.addImage(topSchoolsChartPng, 'PNG', 14, currentY, 182, 87);
        currentY += 90;
      }

      const yearlyChartPng = renderYearlyEvolutionChartPng(networkReport.yearlySnapshots);
      if (yearlyChartPng) {
        if (currentY + 73 > 278) {
          doc.addPage();
          currentY = 18;
        }
        doc.addImage(yearlyChartPng, 'PNG', 14, currentY, 182, 73);
        currentY += 77;
      }

      // Section 4: Summary Table of All Loaded Datasets by Year
      if (currentY + 40 > 270) {
        doc.addPage();
        currentY = 18;
      }
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10);
      doc.setFont(fontName, 'bold');
      doc.text('4. CONSOLIDAÇÃO GERAL DE TODOS OS DATASETS CARREGADOS (POR ANO)', 14, currentY);

      autoTable(doc, {
        startY: currentY + 3,
        head: [['Ano Censo', 'Escolas c/ Dados', 'Alunos Únicos', 'Matrículas', 'Turmas', 'Docentes (CPFs)', 'Integral 35h+', 'Inclusão', 'AEE', 'Transp.', 'Rural']],
        body: networkReport.yearlySnapshots.length > 0
          ? networkReport.yearlySnapshots.map(snap => [
              snap.year,
              snap.schoolsLoadedCount.toString(),
              snap.studentsCount.toString(),
              snap.enrollmentsCount.toString(),
              snap.classesCount.toString(),
              snap.teachersUniqueCount.toString(),
              snap.integralCount.toString(),
              snap.inclusionCount.toString(),
              snap.aeeCount.toString(),
              snap.transportCount.toString(),
              snap.ruralCount.toString()
            ])
          : [['-', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0']],
        theme: 'grid',
        styles: { fontSize: 7.3, font: fontName, cellPadding: 1.8, halign: 'center' },
        headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
        margin: { left: 14, right: 14, bottom: 16 }
      });

      currentY = (doc as any).lastAutoTable.finalY + 7;

      // Section 5: Stage & Modality Summary Table
      if (currentY + 60 > 270) {
        doc.addPage();
        currentY = 18;
      }
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10);
      doc.setFont(fontName, 'bold');
      doc.text(`5. QUADRO RESUMO POR ETAPA E MODALIDADE — REDE (${effectiveYear})`, 14, currentY);

      const sSummary = networkReport.stageSummary;
      autoTable(doc, {
        startY: currentY + 3,
        head: [['Etapa / Modalidade', 'Especificação / Período', 'Turmas', 'Alunos']],
        body: [
          ['Educação Infantil', 'Creche — Parcial', `${sSummary.crecheParcial.classes.length}`, `${sSummary.crecheParcial.students.length}`],
          ['Educação Infantil', 'Creche — Tempo Integral (35h+)', `${sSummary.crecheIntegral.classes.length}`, `${sSummary.crecheIntegral.students.length}`],
          ['Educação Infantil', 'Pré-escola — Parcial', `${sSummary.preEscolaParcial.classes.length}`, `${sSummary.preEscolaParcial.students.length}`],
          ['Educação Infantil', 'Pré-escola — Tempo Integral (35h+)', `${sSummary.preEscolaIntegral.classes.length}`, `${sSummary.preEscolaIntegral.students.length}`],
          ['Ensino Fundamental', 'Anos Iniciais (1º ao 5º) — Regular Parcial', `${sSummary.anosIniciaisRegular.classes.length}`, `${sSummary.anosIniciaisRegular.students.length}`],
          ['Ensino Fundamental', 'Anos Iniciais (1º ao 5º) — Tempo Integral (35h+)', `${sSummary.anosIniciaisIntegral.classes.length}`, `${sSummary.anosIniciaisIntegral.students.length} (Turma 35h+: ${sSummary.anosIniciaisIntegral.directIntegralStudentsCount || 0} | Composição: ${sSummary.anosIniciaisIntegral.composedIntegralStudentsCount || 0})`],
          ['Ensino Fundamental', 'Anos Finais (6º ao 9º) — Regular Parcial', `${sSummary.anosFinaisRegular.classes.length}`, `${sSummary.anosFinaisRegular.students.length}`],
          ['Ensino Fundamental', 'Anos Finais (6º ao 9º) — Tempo Integral (35h+)', `${sSummary.anosFinaisIntegral.classes.length}`, `${sSummary.anosFinaisIntegral.students.length} (Turma 35h+: ${sSummary.anosFinaisIntegral.directIntegralStudentsCount || 0} | Composição: ${sSummary.anosFinaisIntegral.composedIntegralStudentsCount || 0})`],
          ['EJA', 'EJA — Anos Iniciais (1º ao 5º ano)', `${sSummary.ejaAnosIniciais.classes.length}`, `${sSummary.ejaAnosIniciais.students.length}`],
          ['EJA', 'EJA — Anos Finais (6º ao 9º/10º ano)', `${sSummary.ejaAnosFinais.classes.length}`, `${sSummary.ejaAnosFinais.students.length}`],
          ['Ativ. Complementar', 'Contraturno (Total / Somam 35h+)', `${sSummary.atividadeComplementarTotal.classes.length}`, `${sSummary.atividadeComplementarTotal.students.length} (${sSummary.atividadeComplementarIntegral35h.students.length} somam 35h+)`],
          ['Educação Especial', 'Atendimento AEE / Classes Inclusivas', `${sSummary.aeeAtendimento.classes.length} AEE | ${sSummary.classesInclusivas.classes.length} Incl.`, `${sSummary.aeeAtendimento.students.length} AEE | ${sSummary.alunosEducacaoEspecialMEC.students.length} Ed. Esp. | ${sSummary.alunosTranstornos.students.length} Transt. | ${sSummary.alunosInclusaoGeralTotal.students.length} Geral`]
        ],
        theme: 'grid',
        styles: { fontSize: 7.4, font: fontName, cellPadding: 1.9 },
        headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
        margin: { left: 14, right: 14, bottom: 16 }
      });

      currentY = (doc as any).lastAutoTable.finalY + 8;

      // Section 5.2: Professionals by Teaching Stage Summary Table
      if (multiStagePdfModel) {
        if (currentY + 55 > 270) {
          doc.addPage();
          currentY = 18;
        }
        doc.setTextColor(15, 23, 42);
        doc.setFontSize(10);
        doc.setFont(fontName, 'bold');
        doc.text(`5.2 QUADRO-RESUMO DE PROFISSIONAIS POR ETAPA DE ENSINO — REDE (${effectiveYear})`, 14, currentY);

        const tStageBody = multiStagePdfModel.rows.map(r => r.cells);
        tStageBody.push(multiStagePdfModel.footerCells);

        const extraCount = Math.max(1, multiStagePdfModel.columns.length - 1);
        const firstColW = Math.max(54, 182 - extraCount * 19);
        const otherColW = (182 - firstColW) / extraCount;
        const tStageColStyles: Record<number, any> = {};
        multiStagePdfModel.columns.forEach((col, idx) => {
          tStageColStyles[idx] =
            idx === 0
              ? { cellWidth: firstColW }
              : { cellWidth: otherColW, halign: 'center', fontStyle: col.key === 'total' ? 'bold' : 'normal' };
        });

        autoTable(doc, {
          startY: currentY + 3,
          head: [multiStagePdfModel.columns.map(c => c.label)],
          body: tStageBody,
          theme: 'grid',
          styles: { fontSize: 7.1, font: fontName, cellPadding: 1.6 },
          headStyles: { fillColor: [55, 48, 163], textColor: 255, fontStyle: 'bold', halign: 'center' },
          columnStyles: tStageColStyles,
          didParseCell: (data) => {
            if (data.section === 'body') {
              const rIdx = data.row.index;
              if (rIdx === tStageBody.length - 1) {
                data.cell.styles.fillColor = [226, 232, 240];
                data.cell.styles.fontStyle = 'bold';
              } else {
                const rowMeta = multiStagePdfModel.rows[rIdx]?.meta;
                if (rowMeta?.isGroupTotal) {
                  data.cell.styles.fillColor = [238, 242, 255];
                  data.cell.styles.fontStyle = 'bold';
                } else if (rowMeta?.isSubRow) {
                  data.cell.styles.textColor = [71, 85, 105];
                }
              }
            }
          },
          margin: { left: 14, right: 14, bottom: 16 }
        });

        currentY = (doc as any).lastAutoTable.finalY + 8;
      }

      // Section 6: Complete School-by-School Breakdown Table
      if (currentY + 40 > 270) {
        doc.addPage();
        currentY = 18;
      }
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10);
      doc.setFont(fontName, 'bold');
      doc.text(`6. DETALHAMENTO ANALÍTICO POR UNIDADE ESCOLAR (${networkReport.schoolRows.length} ESCOLAS)`, 14, currentY);

      const perSchoolBody = networkReport.schoolRows.map((row, idx) => [
        (idx + 1).toString(),
        row.apelido ? `${row.apelido}\n(${row.schoolName})` : row.schoolName,
        row.codigoInep,
        row.hasActiveYearData ? 'Importada' : row.situacao,
        row.loadedYears.length > 0 ? row.loadedYears.join(', ') : '-',
        row.classesCount.toString(),
        row.studentsCount.toString(),
        row.integralCount.toString(),
        row.inclusionCount.toString(),
        row.aeeCount.toString(),
        row.transportCount.toString(),
        row.teachersCount.toString()
      ]);

      perSchoolBody.push([
        'Σ',
        'TOTAL CONSOLIDADO DA REDE',
        '-',
        `${networkReport.schoolsWithDataCount}/${networkReport.totalSchools}`,
        effectiveYear,
        networkReport.totalClasses.toString(),
        networkReport.totalUniqueStudents.toString(),
        networkReport.integralCount.toString(),
        networkReport.uniqueInclusionCount.toString(),
        networkReport.aeeCount.toString(),
        networkReport.transportCount.toString(),
        `${networkReport.totalTeachersUnique} CPFs`
      ]);

      autoTable(doc, {
        startY: currentY + 3,
        head: [['#', 'Unidade Escolar', 'INEP', 'Status', 'Datasets', 'Turmas', 'Alunos', '35h+', 'Incl.', 'AEE', 'Transp.', 'Doc.']],
        body: perSchoolBody,
        theme: 'grid',
        styles: { fontSize: 6.7, font: fontName, cellPadding: 1.5, valign: 'middle' },
        headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', halign: 'center' },
        columnStyles: {
          0: { cellWidth: 7, halign: 'center' },
          1: { cellWidth: 48, fontStyle: 'bold' },
          2: { cellWidth: 16, halign: 'center' },
          3: { cellWidth: 18, halign: 'center' },
          4: { cellWidth: 16, halign: 'center' },
          5: { cellWidth: 11, halign: 'center' },
          6: { cellWidth: 12, halign: 'center', fontStyle: 'bold' },
          7: { cellWidth: 10, halign: 'center' },
          8: { cellWidth: 10, halign: 'center' },
          9: { cellWidth: 9, halign: 'center' },
          10: { cellWidth: 12, halign: 'center' },
          11: { cellWidth: 13, halign: 'center' }
        },
        didParseCell: (data) => {
          if (data.row.index === perSchoolBody.length - 1) {
            data.cell.styles.fillColor = [226, 232, 240];
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.textColor = [15, 23, 42];
          }
        },
        margin: { left: 14, right: 14, bottom: 16 }
      });

      currentY = (doc as any).lastAutoTable.finalY + 8;

      // Section 7 (Optional Appendix): Class Capacity Table across all loaded schools
      if (includeClassesAppendix && sortedClasses.length > 0) {
        if (currentY + 40 > 270) {
          doc.addPage();
          currentY = 18;
        }
        doc.setTextColor(15, 23, 42);
        doc.setFontSize(10);
        doc.setFont(fontName, 'bold');
        doc.text(`7. ANEXO: QUADRO GERAL DE TURMAS E CAPACIDADE (${sortedClasses.length} TURMAS)`, 14, currentY);

        autoTable(doc, {
          startY: currentY + 3,
          head: [['#', 'Turma', 'Escola', 'Etapa de Ensino', 'Turno', 'Alunos']],
          body: sortedClasses.map((cls, i) => {
            const count = getStudentCountForClass(cls);
            return [
              (i + 1).toString(),
              cls.nomeTurma,
              cls.schoolName || effectiveSchoolName,
              cls.etapaEnsino || '-',
              cls.turno || '-',
              count > 0 ? count.toString() : '-'
            ];
          }),
          theme: 'grid',
          styles: { fontSize: 7.2, font: fontName, cellPadding: 1.7 },
          headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
          columnStyles: {
            0: { cellWidth: 9, halign: 'center' },
            1: { cellWidth: 38, fontStyle: 'bold' },
            2: { cellWidth: 47 },
            3: { cellWidth: 47 },
            4: { cellWidth: 23 },
            5: { cellWidth: 18, halign: 'center' }
          },
          margin: { left: 14, right: 14, bottom: 16 }
        });

        currentY = (doc as any).lastAutoTable.finalY + 12;
      }

      const footerTitle = isAllSchools
        ? `Relatório Consolidado Multi-Escolas (Todas as Escolas) - Censo ${effectiveYear}`
        : `Relatório Consolidado Multi-Escolas - Censo ${effectiveYear}`;

      renderPdfSignaturesAndFooters(doc, fontName, currentY + 4, footerTitle);

      const fileName = isAllSchools
        ? `relatorio_consolidado_todas_escolas_${effectiveYear}.pdf`
        : `relatorio_consolidado_multi_escolas_${effectiveYear}.pdf`;
      doc.save(fileName);
    } catch (err: any) {
      console.error('Erro ao gerar PDF consolidado multi-escolas:', err);
      setExportError(err?.message || 'Não foi possível gerar o PDF consolidado. Tente novamente.');
    }
  };

  // Classic Single-School (or Classes Table) PDF Export handler
  const handleGeneratePDF = () => {
    setExportError(null);
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const schoolName = effectiveSchoolName;
      const fontName =
        headerConfig?.fontFamily === 'times'
          ? 'times'
          : headerConfig?.fontFamily === 'courier'
          ? 'courier'
          : 'helvetica';

      const headerBottomY = renderPdfOfficialHeader(doc, fontName);

      // Section 1: RESUMO SINTÉTICO DE MATRÍCULAS E QUADRO
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10);
      doc.setFont(fontName, 'bold');
      doc.text('RESUMO SINTÉTICO DE MATRÍCULAS E QUADRO', 14, headerBottomY + 7);

      const summaryRows = [
        [`ALUNOS ÚNICOS: ${totalUnique}`, `EDUC. ESPECIAL: ${eeCount}`, `TRANSTORNOS (TDAH/ETC): ${transtornosCount}`],
        [`VÍNCULOS AEE: ${aeeCount}`, `GERAL INCLUSÃO: ${uniqueInclusionCount}`, `TRANSPORTE ESCOLAR: ${transportCount}`],
        [`ZONA URBANA: ${urbanCount}`, `ZONA RURAL: ${ruralCount}`, `DOCENTES EM SALA: ${allocationsCount} (${teachersCount} CPFs)`]
      ];

      autoTable(doc, {
        startY: headerBottomY + 10,
        body: summaryRows,
        theme: 'grid',
        styles: { fontSize: 8.5, font: fontName, cellPadding: 2.5, halign: 'center' },
        columnStyles: {
          0: { fontStyle: 'bold' },
          1: { fontStyle: 'bold' },
          2: { fontStyle: 'bold' }
        },
        margin: { left: 14, right: 14, bottom: 16 }
      });

      let currentY = (doc as any).lastAutoTable.finalY + 7;
      if (currentY > 250) {
        doc.addPage();
        currentY = 20;
      }

      // Section 1.5: QUADRO POR ETAPA E MODALIDADE
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10);
      doc.setFont(fontName, 'bold');
      doc.text('QUADRO RESUMO POR ETAPA E MODALIDADE (TURMAS E ALUNOS)', 14, currentY);

      const stagePdfRows = [
        ['Educação Infantil', 'Creche — Parcial', `${stageModSummary.crecheParcial.classes.length}`, `${stageModSummary.crecheParcial.students.length}`],
        ['Educação Infantil', 'Creche — Tempo Integral (35h+)', `${stageModSummary.crecheIntegral.classes.length}`, `${stageModSummary.crecheIntegral.students.length}`],
        ['Educação Infantil', 'Pré-escola — Parcial', `${stageModSummary.preEscolaParcial.classes.length}`, `${stageModSummary.preEscolaParcial.students.length}`],
        ['Educação Infantil', 'Pré-escola — Tempo Integral (35h+)', `${stageModSummary.preEscolaIntegral.classes.length}`, `${stageModSummary.preEscolaIntegral.students.length}`],
        ['Ensino Fundamental', 'Anos Iniciais (1º ao 5º) — Regular Parcial', `${stageModSummary.anosIniciaisRegular.classes.length}`, `${stageModSummary.anosIniciaisRegular.students.length}`],
        ['Ensino Fundamental', 'Anos Iniciais (1º ao 5º) — Tempo Integral (35h+)', `${stageModSummary.anosIniciaisIntegral.classes.length}`, `${stageModSummary.anosIniciaisIntegral.students.length} (Turma 35h+: ${stageModSummary.anosIniciaisIntegral.directIntegralStudentsCount || 0} | Regular + Complementar: ${stageModSummary.anosIniciaisIntegral.composedIntegralStudentsCount || 0})`],
        ['Ensino Fundamental', 'Anos Finais (6º ao 9º) — Regular Parcial', `${stageModSummary.anosFinaisRegular.classes.length}`, `${stageModSummary.anosFinaisRegular.students.length}`],
        ['Ensino Fundamental', 'Anos Finais (6º ao 9º) — Tempo Integral (35h+)', `${stageModSummary.anosFinaisIntegral.classes.length}`, `${stageModSummary.anosFinaisIntegral.students.length} (Turma 35h+: ${stageModSummary.anosFinaisIntegral.directIntegralStudentsCount || 0} | Regular + Complementar: ${stageModSummary.anosFinaisIntegral.composedIntegralStudentsCount || 0})`],
        ['EJA', 'EJA — Anos Iniciais (1º ao 5º ano)', `${stageModSummary.ejaAnosIniciais.classes.length}`, `${stageModSummary.ejaAnosIniciais.students.length}`],
        ['EJA', 'EJA — Anos Finais (6º ao 9º/10º ano)', `${stageModSummary.ejaAnosFinais.classes.length}`, `${stageModSummary.ejaAnosFinais.students.length}`],
        ['Ativ. Complementar', 'Contraturno (Total / Integral 35h+)', `${stageModSummary.atividadeComplementarTotal.classes.length}`, `${stageModSummary.atividadeComplementarTotal.students.length} alunos (${stageModSummary.atividadeComplementarIntegral35h.students.length} somam 35h+)`],
        ['Educação Especial', 'Atendimento AEE / Classes Inclusivas', `${stageModSummary.aeeAtendimento.classes.length} AEE | ${stageModSummary.classesInclusivas.classes.length} Incl.`, `${stageModSummary.aeeAtendimento.students.length} em AEE | ${stageModSummary.alunosEducacaoEspecialMEC.students.length} Educ. Especial | ${stageModSummary.alunosTranstornos.students.length} Transt. | ${stageModSummary.alunosSoPcdSemTranstorno.students.length} Só PCD | ${stageModSummary.alunosInclusaoGeralTotal.students.length} Geral`]
      ];

      autoTable(doc, {
        startY: currentY + 3,
        head: [['Etapa / Modalidade', 'Especificação / Período', 'Turmas', 'Alunos']],
        body: stagePdfRows,
        theme: 'grid',
        styles: { fontSize: 7.5, font: fontName, cellPadding: 2 },
        headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
        margin: { left: 14, right: 14, bottom: 16 }
      });

      currentY = (doc as any).lastAutoTable.finalY + 8;
      if (currentY > 240) {
        doc.addPage();
        currentY = 20;
      }

      // Section 1.6: QUADRO DE PROFISSIONAIS POR ETAPA DE ENSINO
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10);
      doc.setFont(fontName, 'bold');
      doc.text('QUADRO-RESUMO DE PROFISSIONAIS POR ETAPA DE ENSINO', 14, currentY);

      const singleTeacherBody = singleTeacherStagePdfModel.rows.map(r => r.cells);
      singleTeacherBody.push(singleTeacherStagePdfModel.footerCells);

      const singleExtraCount = Math.max(1, singleTeacherStagePdfModel.columns.length - 1);
      const singleFirstW = Math.max(58, 182 - singleExtraCount * 19);
      const singleOtherW = (182 - singleFirstW) / singleExtraCount;
      const singleColStyles: Record<number, any> = {};
      singleTeacherStagePdfModel.columns.forEach((col, idx) => {
        singleColStyles[idx] =
          idx === 0
            ? { cellWidth: singleFirstW }
            : { cellWidth: singleOtherW, halign: 'center', fontStyle: col.key === 'total' ? 'bold' : 'normal' };
      });

      autoTable(doc, {
        startY: currentY + 3,
        head: [singleTeacherStagePdfModel.columns.map(c => c.label)],
        body: singleTeacherBody,
        theme: 'grid',
        styles: { fontSize: 7.2, font: fontName, cellPadding: 1.7 },
        headStyles: { fillColor: [55, 48, 163], textColor: 255, fontStyle: 'bold', halign: 'center' },
        columnStyles: singleColStyles,
        didParseCell: (data) => {
          if (data.section === 'body') {
            const rIdx = data.row.index;
            if (rIdx === singleTeacherBody.length - 1) {
              data.cell.styles.fillColor = [226, 232, 240];
              data.cell.styles.fontStyle = 'bold';
            } else {
              const rowMeta = singleTeacherStagePdfModel.rows[rIdx]?.meta;
              if (rowMeta?.isGroupTotal) {
                data.cell.styles.fillColor = [238, 242, 255];
                data.cell.styles.fontStyle = 'bold';
              } else if (rowMeta?.isSubRow) {
                data.cell.styles.textColor = [71, 85, 105];
              }
            }
          }
        },
        margin: { left: 14, right: 14, bottom: 16 }
      });

      currentY = (doc as any).lastAutoTable.finalY + 8;
      if (currentY > 250) {
        doc.addPage();
        currentY = 20;
      }

      // Section 2: QUADRO DE TURMAS E CAPACIDADE
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10);
      doc.setFont(fontName, 'bold');
      doc.text('QUADRO DE TURMAS E CAPACIDADE', 14, currentY);

      const tableHead = hasMultipleSchools
        ? [['#', 'Turma', 'Escola', 'Etapa de Ensino', 'Turno', 'Alunos']]
        : [['#', 'Turma', 'Etapa de Ensino', 'Turno', 'Alunos']];

      const tableRows = sortedClasses.map((cls, i) => {
        const count = getStudentCountForClass(cls);
        return hasMultipleSchools
          ? [
              (i + 1).toString(),
              cls.nomeTurma,
              cls.schoolName || schoolName || '-',
              cls.etapaEnsino || '-',
              cls.turno || '-',
              count > 0 ? count.toString() : '-'
            ]
          : [
              (i + 1).toString(),
              cls.nomeTurma,
              cls.etapaEnsino || '-',
              cls.turno || '-',
              count > 0 ? count.toString() : '-'
            ];
      });

      const colStyles = hasMultipleSchools
        ? {
            0: { cellWidth: 10, halign: 'center' },
            1: { cellWidth: 40, fontStyle: 'bold' },
            2: { cellWidth: 45 },
            3: { cellWidth: 45 },
            4: { cellWidth: 22 },
            5: { cellWidth: 20, halign: 'center' }
          }
        : {
            0: { cellWidth: 10, halign: 'center' },
            1: { cellWidth: 55, fontStyle: 'bold' },
            2: { cellWidth: 65 },
            3: { cellWidth: 30 },
            4: { cellWidth: 22, halign: 'center' }
          };

      autoTable(doc, {
        startY: currentY + 3,
        head: tableHead,
        body: tableRows,
        theme: 'grid',
        styles: { fontSize: 8, font: fontName, cellPadding: 2 },
        headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
        columnStyles: colStyles as any,
        margin: { left: 14, right: 14, bottom: 16 }
      });

      currentY = (doc as any).lastAutoTable.finalY + 12;

      renderPdfSignaturesAndFooters(
        doc,
        fontName,
        currentY,
        `Relatório Censo Escolar - ${schoolName} (${effectiveYear})`
      );

      doc.save(`relatorio_censo_escolar_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${effectiveYear}.pdf`);
    } catch (err: any) {
      console.error('Erro ao gerar PDF:', err);
      setExportError(err?.message || 'Erro inesperado ao gerar o PDF.');
    }
  };

  const handlePrintOrPDF = () => {
    if (isMultiSchoolContext && reportMode === 'consolidated') {
      handleGenerateMultiSchoolPDF();
    } else {
      handleGeneratePDF();
    }
  };

  const defaultLine5 =
    isMultiSchoolContext && isAllSchools && networkReport
      ? `REDE MUNICIPAL — TODAS AS ESCOLAS (${networkReport.totalSchools} UNIDADES • ${networkReport.schoolsWithDataCount} COM DADOS EM ${effectiveYear})`
      : `${effectiveSchoolName}${effectiveSchoolInep ? ` (INEP: ${effectiveSchoolInep})` : ''}`;

  const previewLine5 =
    isMultiSchoolContext && isAllSchools
      ? defaultLine5
      : resolvedSchool.isSingleSchoolContext && headerConfig?.line5?.includes('REDE')
      ? defaultLine5
      : headerConfig?.line5 || defaultLine5;

  const renderPaperHeader = () => (
    <div className="border-b-2 border-slate-900 pb-4">
      <div className="flex items-center justify-between gap-4">
        {headerConfig?.leftLogoUrl && (
          <div className="w-16 h-16 shrink-0 flex items-center justify-center overflow-hidden">
            <img src={headerConfig.leftLogoUrl} alt="Logo" className="max-w-full max-h-full object-contain" />
          </div>
        )}

        <div className="flex-1 text-center space-y-0.5 leading-tight">
          <p className="font-extrabold uppercase text-sm sm:text-base text-slate-900">
            {fixMojibake(headerConfig?.line1 || 'ESTADO DE ALAGOAS')}
          </p>
          <p className="font-bold uppercase text-xs sm:text-sm text-slate-900">
            {fixMojibake(headerConfig?.line2 || 'PREFEITURA MUNICIPAL DE PORTO DE PEDRAS')}
          </p>
          <p className="font-bold uppercase text-xs text-slate-900">
            {fixMojibake(headerConfig?.line3 || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO')}
          </p>
          <p className="font-extrabold uppercase text-xs sm:text-sm text-blue-900 mt-1">
            {fixMojibake(headerConfig?.line4 || `CENSO ESCOLAR - ${effectiveYear}`)}
          </p>
          <p className="font-bold uppercase text-xs text-slate-800">{fixMojibake(previewLine5)}</p>
        </div>

        {headerConfig?.rightLogoUrl && (
          <div className="w-16 h-16 shrink-0 flex items-center justify-center overflow-hidden">
            <img src={headerConfig.rightLogoUrl} alt="Selo" className="max-w-full max-h-full object-contain" />
          </div>
        )}
      </div>
    </div>
  );

  const renderPaperSignatures = () => {
    if (headerConfig?.showSignaturesInPdf === false) return null;
    return (
      <div className="pt-8 mt-8 border-t border-slate-300 grid grid-cols-2 sm:grid-cols-3 gap-6 text-center text-xs text-slate-800">
        {(headerConfig?.signatures?.length
          ? headerConfig.signatures
          : [
              { id: '1', name: '', role: 'DIREÇÃO ESCOLAR' },
              { id: '2', name: '', role: 'SECRETARIA MUNICIPAL DE EDUCAÇÃO' }
            ]
        ).map((sig, sIdx) => (
          <div key={sig.id || sIdx} className="space-y-0.5">
            <div className="border-t border-slate-400 w-full pt-1 font-bold uppercase text-[11px]">
              {fixMojibake(sig.role)}
            </div>
            {sig.name && <p className="text-[10px] text-slate-700 font-medium">{fixMojibake(sig.name)}</p>}
            {sig.document && <p className="text-[9px] text-slate-500">{fixMojibake(sig.document)}</p>}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex flex-col items-center justify-between p-2 sm:p-4 overflow-hidden print:p-0 print:bg-white print:overflow-visible print:static">
      {/* Outer Shell Window */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-5xl h-full max-h-[96vh] flex flex-col shadow-2xl overflow-hidden print:border-none print:shadow-none print:h-auto print:max-h-none print:w-full">
        {/* Modal Header Bar */}
        <div className="flex flex-wrap items-center justify-between p-3 sm:p-4 bg-slate-900 border-b border-slate-800 text-white shrink-0 print:hidden gap-2.5">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-blue-600/20 text-blue-400 rounded-xl border border-blue-500/30">
              {isMultiSchoolContext ? <Building2 className="w-5 h-5" /> : <FileText className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-100 flex items-center gap-2">
                <span>
                  {isMultiSchoolContext
                    ? isAllSchools
                      ? 'Relatório Consolidado — Todas as Escolas'
                      : `Relatório Consolidado (${multiScopeSchools.length} Escolas)`
                    : 'Relatório Impresso / Ficha do Censo'}
                </span>
                {isMultiSchoolContext && networkReport && (
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-blue-600/25 border border-blue-500/40 text-blue-300 font-extrabold">
                    {networkReport.schoolsWithDataCount}/{networkReport.totalSchools} c/ dados
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-slate-400">
                {isMultiSchoolContext
                  ? 'Estatísticas agregadas da rede, gráficos de síntese e comparativo de todos os datasets carregados'
                  : 'Formato A4 pronto para geração de PDF e impressão oficial'}
              </p>
            </div>
          </div>

          {/* Multi-School Mode Switcher + Appendix Toggle */}
          {isMultiSchoolContext && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center bg-slate-800/90 p-1 rounded-xl border border-slate-700 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setReportMode('consolidated');
                    setActivePageIndex(1);
                    setViewAllPages(false);
                  }}
                  className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                    reportMode === 'consolidated'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Consolidado + Gráficos</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReportMode('classes');
                    setActivePageIndex(1);
                    setViewAllPages(false);
                  }}
                  className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                    reportMode === 'classes'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
                  }`}
                >
                  <ListChecks className="w-3.5 h-3.5" />
                  <span>Quadro de Turmas ({sortedClasses.length})</span>
                </button>
              </div>

              {reportMode === 'consolidated' && sortedClasses.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIncludeClassesAppendix(!includeClassesAppendix)}
                  className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition cursor-pointer ${
                    includeClassesAppendix
                      ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                  title="Incluir a relação completa de turmas ao final do PDF consolidado"
                >
                  {includeClassesAppendix ? (
                    <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-slate-500" />
                  )}
                  <span>Incluir Anexo Turmas ({sortedClasses.length})</span>
                </button>
              )}
            </div>
          )}

          {/* Page Navigation Controls */}
          {totalPages > 1 && (
            <div className="flex items-center space-x-1.5 bg-slate-800/80 p-1 rounded-xl border border-slate-700 text-xs">
              <button
                type="button"
                onClick={() => {
                  setViewAllPages(false);
                  setActivePageIndex(prev => Math.max(1, prev - 1));
                }}
                disabled={activePageIndex === 1 && !viewAllPages}
                className="p-1.5 hover:bg-slate-700 disabled:opacity-30 rounded-lg text-slate-200 transition cursor-pointer"
                title="Página Anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <span className="px-2 font-bold text-slate-200 text-xs whitespace-nowrap">
                {viewAllPages ? `Todas (${totalPages} págs)` : `Página ${activePageIndex} de ${totalPages}`}
              </span>

              <button
                type="button"
                onClick={() => {
                  setViewAllPages(false);
                  setActivePageIndex(prev => Math.min(totalPages, prev + 1));
                }}
                disabled={activePageIndex === totalPages && !viewAllPages}
                className="p-1.5 hover:bg-slate-700 disabled:opacity-30 rounded-lg text-slate-200 transition cursor-pointer"
                title="Próxima Página"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setViewAllPages(!viewAllPages)}
                className={`ml-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  viewAllPages ? 'bg-blue-600 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                }`}
              >
                {viewAllPages ? 'Ver Páginas' : 'Ver Todas'}
              </button>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => setShowStagePrefs(v => !v)}
              className={`flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer border ${
                showStagePrefs
                  ? 'bg-indigo-600 text-white border-indigo-500 shadow-xs'
                  : 'bg-slate-800 hover:bg-slate-700 text-indigo-300 border-slate-700'
              }`}
              title="Personalizar ordem de funções, hierarquia de etapas e critério de contagem"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Personalizar Profissionais</span>
            </button>
            <button
              type="button"
              onClick={handlePrintOrPDF}
              className="flex items-center space-x-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>
                {isMultiSchoolContext && reportMode === 'consolidated'
                  ? 'Exportar PDF Multi-Escolas'
                  : 'Gerar PDF / Imprimir'}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition cursor-pointer"
              title="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Collapsible Teacher Stage Preferences Drawer */}
        {showStagePrefs && (
          <div className="p-3 sm:p-4 bg-slate-100 border-b border-slate-200 max-h-[46vh] overflow-y-auto shrink-0 print:hidden">
            <TeacherStagePreferencesPanel
              preferences={stagePrefs}
              onChange={updateStagePrefs}
              onReset={resetStagePrefs}
              allowAmbosCriterion={isMultiSchoolContext}
              compact
            />
          </div>
        )}

        {/* Inline Error Banner (if export fails) */}
        {exportError && (
          <div className="px-4 py-2 bg-rose-950/90 border-b border-rose-700 text-rose-200 text-xs flex items-center justify-between shrink-0 print:hidden">
            <span className="flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{exportError}</span>
            </span>
            <button
              type="button"
              onClick={() => setExportError(null)}
              className="text-rose-300 hover:text-white font-bold px-2 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Scrollable Viewport Frame containing A4 Paper Sheet(s) */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-slate-950 flex flex-col items-center space-y-8 print:p-0 print:bg-white print:overflow-visible">
          {isMultiSchoolContext && reportMode === 'consolidated' && networkReport ? (
            (viewAllPages ? Array.from({ length: totalPages }, (_, i) => i + 1) : [activePageIndex]).map(pIndex => {
              const isLastPage = pIndex === totalPages;
              const fontStyle = {
                fontFamily:
                  headerConfig?.fontFamily === 'times'
                    ? 'Times New Roman, serif'
                    : headerConfig?.fontFamily === 'courier'
                    ? 'Courier, monospace'
                    : 'Arial, sans-serif'
              };

              // PAGE 1: Header + Executive KPIs + Stage Chart + Profile Indicators
              if (pIndex === 1) {
                const integralPct = networkReport.totalUniqueStudents
                  ? Math.round((networkReport.integralCount / networkReport.totalUniqueStudents) * 100)
                  : 0;
                const eePct = networkReport.totalUniqueStudents
                  ? Math.round((networkReport.eeCount / networkReport.totalUniqueStudents) * 100)
                  : 0;
                const transpPct = networkReport.totalUniqueStudents
                  ? Math.round((networkReport.transportCount / networkReport.totalUniqueStudents) * 100)
                  : 0;

                return (
                  <div
                    key={pIndex}
                    className="w-full max-w-[210mm] min-h-[297mm] bg-white text-slate-900 p-8 sm:p-10 shadow-2xl border border-slate-300 rounded-sm font-sans flex flex-col justify-between relative"
                    style={fontStyle}
                  >
                    <div className="space-y-5">
                      {renderPaperHeader()}

                      {/* Consolidated Network KPIs */}
                      <div>
                        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-2.5 bg-slate-100 p-2 border-l-4 border-blue-900">
                          1. INDICADORES CONSOLIDADOS DA REDE — CENSO {effectiveYear}
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                          <div className="p-2.5 bg-blue-50/70 border border-blue-200 rounded-lg">
                            <span className="block text-blue-800 text-[10px] font-bold">UNIDADES NO ESCOPO</span>
                            <strong className="text-base font-extrabold text-slate-900">
                              {networkReport.schoolsWithDataCount} / {networkReport.totalSchools}
                            </strong>
                            <span className="block text-[9px] text-slate-600 font-semibold">
                              com dados em {effectiveYear} ({networkReport.activeSchoolsCount} ativas)
                            </span>
                          </div>

                          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                            <span className="block text-slate-500 text-[10px] font-bold">ALUNOS ÚNICOS</span>
                            <strong className="text-base font-extrabold text-slate-900">
                              {networkReport.totalUniqueStudents}
                            </strong>
                            <span className="block text-[9px] text-slate-600 font-semibold">
                              {networkReport.totalEnrollments} matrículas • {networkReport.totalClasses} turmas
                            </span>
                          </div>

                          <div className="p-2.5 bg-emerald-50/60 border border-emerald-200 rounded-lg">
                            <span className="block text-emerald-800 text-[10px] font-bold">TEMPO INTEGRAL (35H+)</span>
                            <strong className="text-base font-extrabold text-emerald-900">
                              {networkReport.integralCount} ({integralPct}%)
                            </strong>
                            <span className="block text-[9px] text-slate-600 font-semibold">
                              Complementar: {networkReport.complementarCount} alunos
                            </span>
                          </div>

                          <div className="p-2.5 bg-purple-50/60 border border-purple-200 rounded-lg">
                            <span className="block text-purple-800 text-[10px] font-bold">EDUC. ESPECIAL & INCLUSÃO</span>
                            <strong className="text-base font-extrabold text-purple-900">
                              {networkReport.eeCount} ({eePct}%)
                            </strong>
                            <span className="block text-[9px] text-slate-600 font-semibold">
                              Transtornos: {networkReport.transtornosCount} | Geral: {networkReport.uniqueInclusionCount} | AEE: {networkReport.aeeCount}
                            </span>
                          </div>

                          <div className="p-2.5 bg-amber-50/60 border border-amber-200 rounded-lg">
                            <span className="block text-amber-800 text-[10px] font-bold">TRANSPORTE & ZONA</span>
                            <strong className="text-base font-extrabold text-amber-900">
                              {networkReport.transportCount} Transp. ({transpPct}%)
                            </strong>
                            <span className="block text-[9px] text-slate-600 font-semibold">
                              {networkReport.ruralCount} Rural / {networkReport.urbanCount} Urbana
                            </span>
                          </div>

                          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                            <span className="block text-slate-500 text-[10px] font-bold">CORPO DOCENTE & APOIO</span>
                            <strong className="text-base font-extrabold text-slate-900">
                              {networkReport.totalTeachersUnique} CPFs
                            </strong>
                            <span className="block text-[9px] text-slate-600 font-semibold">
                              {networkReport.totalTeachersBySchool} vínculos por unidade escolar
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Chart 1: Stage & Modality Distribution */}
                      <div className="border border-slate-200 rounded-lg p-3 bg-white">
                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-800 mb-2">
                          2.1 DISTRIBUIÇÃO CONSOLIDADA POR ETAPA E MODALIDADE (PARCIAL VS INTEGRAL 35H+)
                        </h3>
                        <div className="w-full h-[210px]">
                          <ResponsiveContainer width="100%" height={205}>
                            <BarChart data={networkReport.stageChartData} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                              <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#334155', fontWeight: 600 }} />
                              <YAxis tick={{ fontSize: 10, fill: '#64748b' }} />
                              <Tooltip
                                contentStyle={{
                                  fontSize: '11px',
                                  backgroundColor: '#ffffff',
                                  borderColor: '#cbd5e1',
                                  color: '#0f172a'
                                }}
                              />
                              <Legend wrapperStyle={{ fontSize: '10px' }} />
                              <Bar dataKey="parcial" name="Parcial (<35h)" stackId="a" fill="#2563eb" radius={[0, 0, 0, 0]} />
                              <Bar dataKey="integral" name="Tempo Integral (35h+)" stackId="a" fill="#059669" radius={[3, 3, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      {/* Chart 2: Network Profile Breakdown Bars */}
                      <div className="border border-slate-200 rounded-lg p-3 bg-white">
                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-800 mb-2.5">
                          2.2 PERFIL ESTRUTURAL DA REDE (JORNADA, ZONA, TRANSPORTE E INCLUSÃO)
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {networkReport.profileChartData.map(item => {
                            const denom = Math.max(1, item.total);
                            const pPct = item.total > 0 ? Math.round((item.primaryValue / denom) * 100) : 0;
                            const sPct = item.total > 0 ? Math.max(0, 100 - pPct) : 0;
                            return (
                              <div key={item.group} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                                <p className="text-[10px] font-extrabold uppercase text-slate-800">{item.group}</p>
                                <div className="w-full h-3 rounded-full bg-slate-200 overflow-hidden flex">
                                  <div
                                    style={{ width: `${pPct}%`, backgroundColor: item.primaryColor }}
                                    className="h-full"
                                  />
                                  <div
                                    style={{ width: `${sPct}%`, backgroundColor: item.secondaryColor }}
                                    className="h-full"
                                  />
                                </div>
                                <div className="flex items-center justify-between text-[10px] font-semibold">
                                  <span style={{ color: item.primaryColor }}>
                                    ● {item.primaryLabel}: {item.primaryValue} ({pPct}%)
                                  </span>
                                  <span className="text-slate-600">
                                    {item.secondaryLabel}: {item.secondaryValue} ({sPct}%)
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="text-right text-[10px] text-slate-400 pt-4">
                      Página {pIndex} de {totalPages}
                    </div>
                  </div>
                );
              }

              // PAGE 2: Top Schools Chart + Multi-Year Loaded Datasets Chart & Table + Stage Matrix
              if (pIndex === 2) {
                return (
                  <div
                    key={pIndex}
                    className="w-full max-w-[210mm] min-h-[297mm] bg-white text-slate-900 p-8 sm:p-10 shadow-2xl border border-slate-300 rounded-sm font-sans flex flex-col justify-between relative"
                    style={fontStyle}
                  >
                    <div className="space-y-4">
                      <div className="flex justify-between items-center border-b border-slate-300 pb-2 text-[10px] text-slate-500 uppercase font-bold">
                        <span>{effectiveSchoolName} — Censo Escolar {effectiveYear}</span>
                        <span>Página {pIndex} de {totalPages}</span>
                      </div>

                      {/* Top Schools + Multi-Year Charts */}
                      <div className="grid grid-cols-1 gap-3.5">
                        <div className="border border-slate-200 rounded-lg p-3 bg-white">
                          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-800 mb-2">
                            3.1 DISTRIBUIÇÃO DE MATRÍCULAS POR UNIDADE ESCOLAR (TOP 12 EM {effectiveYear})
                          </h3>
                          {networkReport.topSchoolsChartData.length > 0 ? (
                            <div className="w-full h-[210px]">
                              <ResponsiveContainer width="100%" height={205}>
                                <BarChart
                                  data={networkReport.topSchoolsChartData}
                                  layout="vertical"
                                  margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
                                >
                                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                  <XAxis type="number" tick={{ fontSize: 9, fill: '#64748b' }} />
                                  <YAxis
                                    type="category"
                                    dataKey="shortName"
                                    width={135}
                                    tick={{ fontSize: 9, fill: '#1e293b', fontWeight: 600 }}
                                  />
                                  <Tooltip
                                    contentStyle={{
                                      fontSize: '11px',
                                      backgroundColor: '#ffffff',
                                      borderColor: '#cbd5e1',
                                      color: '#0f172a'
                                    }}
                                  />
                                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                                  <Bar dataKey="alunos" name="Alunos Únicos" fill="#1e3a8a" radius={[0, 3, 3, 0]} />
                                  <Bar dataKey="inclusao" name="Inclusão" fill="#7c3aed" radius={[0, 3, 3, 0]} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          ) : (
                            <p className="text-xs text-slate-500 py-8 text-center">
                              Nenhuma escola possui dados importados para {effectiveYear}.
                            </p>
                          )}
                        </div>

                        <div className="border border-slate-200 rounded-lg p-3 bg-white">
                          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-800 mb-2">
                            3.2 CONSOLIDAÇÃO HISTÓRICA DE TODOS OS DATASETS CARREGADOS (POR ANO)
                          </h3>
                          {networkReport.yearlySnapshots.length > 0 ? (
                            <div className="w-full h-[185px]">
                              <ResponsiveContainer width="100%" height={180}>
                                <BarChart
                                  data={networkReport.yearlySnapshots}
                                  margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
                                >
                                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                  <XAxis dataKey="year" tick={{ fontSize: 10, fill: '#1e293b', fontWeight: 700 }} />
                                  <YAxis tick={{ fontSize: 9, fill: '#64748b' }} />
                                  <Tooltip
                                    contentStyle={{
                                      fontSize: '11px',
                                      backgroundColor: '#ffffff',
                                      borderColor: '#cbd5e1',
                                      color: '#0f172a'
                                    }}
                                  />
                                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                                  <Bar dataKey="studentsCount" name="Alunos" fill="#1e3a8a" radius={[3, 3, 0, 0]} />
                                  <Bar dataKey="integralCount" name="Integral 35h+" fill="#059669" radius={[3, 3, 0, 0]} />
                                  <Bar dataKey="inclusionCount" name="Inclusão" fill="#7c3aed" radius={[3, 3, 0, 0]} />
                                  <Bar dataKey="classesCount" name="Turmas" fill="#d97706" radius={[3, 3, 0, 0]} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          ) : (
                            <p className="text-xs text-slate-500 py-6 text-center">Nenhum dataset anual carregado.</p>
                          )}
                        </div>
                      </div>

                      {/* Yearly Loaded Datasets Table */}
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-2 bg-slate-100 p-2 border-l-4 border-blue-900">
                          4. RESUMO CONSOLIDADO POR ANO CARREGADO (TODOS OS DATASETS)
                        </h3>
                        <table className="w-full border-collapse text-center text-[10px]">
                          <thead>
                            <tr className="bg-slate-200 text-slate-900 font-bold uppercase border border-slate-300">
                              <th className="p-1.5 border border-slate-300">Ano</th>
                              <th className="p-1.5 border border-slate-300">Escolas</th>
                              <th className="p-1.5 border border-slate-300">Alunos</th>
                              <th className="p-1.5 border border-slate-300">Matrículas</th>
                              <th className="p-1.5 border border-slate-300">Turmas</th>
                              <th className="p-1.5 border border-slate-300">Docentes</th>
                              <th className="p-1.5 border border-slate-300">35h+</th>
                              <th className="p-1.5 border border-slate-300">Inclusão</th>
                              <th className="p-1.5 border border-slate-300">AEE</th>
                              <th className="p-1.5 border border-slate-300">Transp.</th>
                            </tr>
                          </thead>
                          <tbody>
                            {networkReport.yearlySnapshots.map(snap => (
                              <tr
                                key={snap.year}
                                className={`border border-slate-300 ${snap.year === effectiveYear ? 'bg-blue-50/70 font-bold' : ''}`}
                              >
                                <td className="p-1.5 border border-slate-300 font-extrabold">{snap.year}</td>
                                <td className="p-1.5 border border-slate-300">{snap.schoolsLoadedCount}</td>
                                <td className="p-1.5 border border-slate-300 font-bold">{snap.studentsCount}</td>
                                <td className="p-1.5 border border-slate-300">{snap.enrollmentsCount}</td>
                                <td className="p-1.5 border border-slate-300">{snap.classesCount}</td>
                                <td className="p-1.5 border border-slate-300">{snap.teachersUniqueCount}</td>
                                <td className="p-1.5 border border-slate-300 text-emerald-800">{snap.integralCount}</td>
                                <td className="p-1.5 border border-slate-300 text-purple-800">{snap.inclusionCount}</td>
                                <td className="p-1.5 border border-slate-300">{snap.aeeCount}</td>
                                <td className="p-1.5 border border-slate-300">{snap.transportCount}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Stage & Modality Summary Table */}
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-2 bg-slate-100 p-2 border-l-4 border-slate-900">
                          5. QUADRO RESUMO POR ETAPA E MODALIDADE — REDE ({effectiveYear})
                        </h3>
                        <table className="w-full border-collapse text-left text-[10px]">
                          <thead>
                            <tr className="bg-slate-200 text-slate-900 font-bold uppercase border border-slate-300">
                              <th className="p-1.5 border border-slate-300">Etapa / Modalidade</th>
                              <th className="p-1.5 border border-slate-300 text-center">Período</th>
                              <th className="p-1.5 border border-slate-300 text-center">Turmas</th>
                              <th className="p-1.5 border border-slate-300 text-center">Alunos</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr className="border border-slate-300">
                              <td className="p-1 border border-slate-300 font-bold">Educação Infantil — Creche</td>
                              <td className="p-1 border border-slate-300 text-center">Parcial / Integral</td>
                              <td className="p-1 border border-slate-300 text-center">{networkReport.stageSummary.crecheTotal.classes.length}</td>
                              <td className="p-1 border border-slate-300 text-center font-bold">
                                {networkReport.stageSummary.crecheTotal.students.length} ({networkReport.stageSummary.crecheIntegral.students.length} Int.)
                              </td>
                            </tr>
                            <tr className="border border-slate-300">
                              <td className="p-1 border border-slate-300 font-bold">Educação Infantil — Pré-escola</td>
                              <td className="p-1 border border-slate-300 text-center">Parcial / Integral</td>
                              <td className="p-1 border border-slate-300 text-center">{networkReport.stageSummary.preEscolaTotal.classes.length}</td>
                              <td className="p-1 border border-slate-300 text-center font-bold">
                                {networkReport.stageSummary.preEscolaTotal.students.length} ({networkReport.stageSummary.preEscolaIntegral.students.length} Int.)
                              </td>
                            </tr>
                            <tr className="border border-slate-300">
                              <td className="p-1 border border-slate-300 font-bold">Fund. Anos Iniciais (1º ao 5º)</td>
                              <td className="p-1 border border-slate-300 text-center">Regular / Integral</td>
                              <td className="p-1 border border-slate-300 text-center">{networkReport.stageSummary.anosIniciaisTotal.classes.length}</td>
                              <td className="p-1 border border-slate-300 text-center font-bold">
                                {networkReport.stageSummary.anosIniciaisTotal.students.length} ({networkReport.stageSummary.anosIniciaisIntegral.students.length} Int.)
                              </td>
                            </tr>
                            <tr className="border border-slate-300">
                              <td className="p-1 border border-slate-300 font-bold">Fund. Anos Finais (6º ao 9º)</td>
                              <td className="p-1 border border-slate-300 text-center">Regular / Integral</td>
                              <td className="p-1 border border-slate-300 text-center">{networkReport.stageSummary.anosFinaisTotal.classes.length}</td>
                              <td className="p-1 border border-slate-300 text-center font-bold">
                                {networkReport.stageSummary.anosFinaisTotal.students.length} ({networkReport.stageSummary.anosFinaisIntegral.students.length} Int.)
                              </td>
                            </tr>
                            <tr className="border border-slate-300">
                              <td className="p-1 border border-slate-300 font-bold">EJA (1º e 2º Segmentos)</td>
                              <td className="p-1 border border-slate-300 text-center">Parcial / Noturno</td>
                              <td className="p-1 border border-slate-300 text-center">{networkReport.stageSummary.ejaTotal.classes.length}</td>
                              <td className="p-1 border border-slate-300 text-center font-bold">
                                {networkReport.stageSummary.ejaAnosIniciais.students.length} Ini. + {networkReport.stageSummary.ejaAnosFinais.students.length} Fin.
                              </td>
                            </tr>
                            <tr className="border border-slate-300 bg-purple-50/40">
                              <td className="p-1 border border-slate-300 font-bold">Ativ. Complementar & Inclusão / AEE</td>
                              <td className="p-1 border border-slate-300 text-center">Contraturno / AEE</td>
                              <td className="p-1 border border-slate-300 text-center">
                                {networkReport.stageSummary.atividadeComplementarTotal.classes.length} Comp. | {networkReport.stageSummary.aeeAtendimento.classes.length} AEE
                              </td>
                              <td className="p-1 border border-slate-300 text-center font-bold">
                                {networkReport.complementarCount} Comp. | {networkReport.uniqueInclusionCount} Inclusão | {networkReport.aeeCount} AEE
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>

                      {/* 5.2 Professionals by Teaching Stage Table */}
                      {multiStageModel && (
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-2 bg-indigo-50 p-2 border-l-4 border-indigo-700">
                            5.2 PROFISSIONAIS POR ETAPA DE ENSINO — REDE ({effectiveYear})
                          </h3>
                          <table className="w-full border-collapse text-left text-[10px]">
                            <thead>
                              <tr className="bg-slate-200 text-slate-900 font-bold uppercase border border-slate-300">
                                {multiStageModel.columns.map((col, cIdx) => (
                                  <th
                                    key={col.key}
                                    className={`p-1.5 border border-slate-300 ${cIdx === 0 ? '' : 'text-center'}`}
                                  >
                                    {col.label}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {multiStageModel.rows.map(({ meta: row, cells }) => (
                                <tr
                                  key={row.id}
                                  className={`border border-slate-300 ${
                                    row.isGroupTotal
                                      ? 'bg-indigo-50/70 font-bold'
                                      : row.isSubRow
                                      ? 'bg-slate-50/50 text-slate-600'
                                      : ''
                                  }`}
                                >
                                  {cells.map((cell, cIdx) => {
                                    const colKey = multiStageModel.columns[cIdx].key;
                                    return (
                                      <td
                                        key={colKey}
                                        className={`p-1 border border-slate-300 ${
                                          cIdx === 0
                                            ? row.isSubRow
                                              ? 'pl-4'
                                              : 'font-bold'
                                            : colKey === 'total'
                                            ? 'text-center font-extrabold'
                                            : colKey === 'compareTotal'
                                            ? 'text-center font-semibold'
                                            : colKey === 'pct'
                                            ? 'text-center font-mono'
                                            : 'text-center'
                                        }`}
                                      >
                                        {cell}
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                              <tr className="bg-slate-200 border border-slate-400 font-extrabold text-slate-900">
                                {multiStageModel.footerCells.map((cell, cIdx) => (
                                  <td
                                    key={multiStageModel.columns[cIdx].key}
                                    className={`p-1 border border-slate-300 ${
                                      cIdx === 0
                                        ? ''
                                        : multiStageModel.columns[cIdx].key === 'pct'
                                        ? 'text-center font-mono'
                                        : 'text-center'
                                    }`}
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    <div className="text-right text-[10px] text-slate-400 pt-4">
                      Página {pIndex} de {totalPages}
                    </div>
                  </div>
                );
              }

              // PAGE 3+: Per-School Analytical Breakdown (Paginated)
              const schoolPageIdx = pIndex - 3;
              const pageRows = networkReport.schoolRows.slice(
                schoolPageIdx * schoolsPerPage,
                (schoolPageIdx + 1) * schoolsPerPage
              );

              return (
                <div
                  key={pIndex}
                  className="w-full max-w-[210mm] min-h-[297mm] bg-white text-slate-900 p-8 sm:p-10 shadow-2xl border border-slate-300 rounded-sm font-sans flex flex-col justify-between relative"
                  style={fontStyle}
                >
                  <div className="space-y-4">
                    <div className="flex justify-between items-center border-b border-slate-300 pb-2 text-[10px] text-slate-500 uppercase font-bold">
                      <span>{effectiveSchoolName} — Comparativo por Unidade Escolar ({effectiveYear})</span>
                      <span>Página {pIndex} de {totalPages}</span>
                    </div>

                    <div>
                      <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-2.5 bg-slate-100 p-2 border-l-4 border-slate-900">
                        6. DESEMPENHO E ESTATÍSTICAS POR UNIDADE ESCOLAR{' '}
                        {schoolDetailPagesCount > 1 ? `(Parte ${schoolPageIdx + 1} de ${schoolDetailPagesCount})` : ''}
                      </h2>

                      <table className="w-full border-collapse text-left text-[10px]">
                        <thead>
                          <tr className="bg-slate-200 text-slate-900 font-bold uppercase border border-slate-300">
                            <th className="p-1.5 border border-slate-300 text-center">#</th>
                            <th className="p-1.5 border border-slate-300">Unidade Escolar</th>
                            <th className="p-1.5 border border-slate-300 text-center">INEP</th>
                            <th className="p-1.5 border border-slate-300 text-center">Datasets</th>
                            <th className="p-1.5 border border-slate-300 text-center">Turmas</th>
                            <th className="p-1.5 border border-slate-300 text-center">Alunos</th>
                            <th className="p-1.5 border border-slate-300 text-center">35h+</th>
                            <th className="p-1.5 border border-slate-300 text-center">Incl.</th>
                            <th className="p-1.5 border border-slate-300 text-center">AEE</th>
                            <th className="p-1.5 border border-slate-300 text-center">Transp.</th>
                            <th className="p-1.5 border border-slate-300 text-center">Doc.</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pageRows.map((row, idx) => (
                            <tr
                              key={row.schoolId}
                              className={`border border-slate-300 ${
                                row.hasActiveYearData ? 'hover:bg-slate-50' : 'bg-slate-50/50 text-slate-500'
                              }`}
                            >
                              <td className="p-1.5 border border-slate-300 text-center font-semibold">
                                {schoolPageIdx * schoolsPerPage + idx + 1}
                              </td>
                              <td className="p-1.5 border border-slate-300">
                                <p className="font-bold text-slate-900 leading-tight">
                                  {row.apelido || row.schoolName}
                                </p>
                                {row.apelido && row.apelido !== row.schoolName && (
                                  <p className="text-[8.5px] text-slate-500 leading-tight">{row.schoolName}</p>
                                )}
                              </td>
                              <td className="p-1.5 border border-slate-300 text-center font-mono text-[9px]">
                                {row.codigoInep}
                              </td>
                              <td className="p-1.5 border border-slate-300 text-center text-[9px]">
                                {row.loadedYears.length > 0 ? row.loadedYears.join(', ') : row.situacao}
                              </td>
                              <td className="p-1.5 border border-slate-300 text-center">{row.classesCount}</td>
                              <td className="p-1.5 border border-slate-300 text-center font-extrabold text-slate-900">
                                {row.studentsCount}
                              </td>
                              <td className="p-1.5 border border-slate-300 text-center text-emerald-800 font-semibold">
                                {row.integralCount}
                              </td>
                              <td className="p-1.5 border border-slate-300 text-center text-purple-800 font-semibold">
                                {row.inclusionCount}
                              </td>
                              <td className="p-1.5 border border-slate-300 text-center">{row.aeeCount}</td>
                              <td className="p-1.5 border border-slate-300 text-center">{row.transportCount}</td>
                              <td className="p-1.5 border border-slate-300 text-center">{row.teachersCount}</td>
                            </tr>
                          ))}

                          {isLastPage && (
                            <tr className="bg-slate-200 border border-slate-400 font-extrabold text-slate-900">
                              <td className="p-1.5 border border-slate-300 text-center">Σ</td>
                              <td className="p-1.5 border border-slate-300" colSpan={3}>
                                TOTAL CONSOLIDADO ({networkReport.schoolsWithDataCount}/{networkReport.totalSchools} unidades c/ dados)
                              </td>
                              <td className="p-1.5 border border-slate-300 text-center">{networkReport.totalClasses}</td>
                              <td className="p-1.5 border border-slate-300 text-center">{networkReport.totalUniqueStudents}</td>
                              <td className="p-1.5 border border-slate-300 text-center">{networkReport.integralCount}</td>
                              <td className="p-1.5 border border-slate-300 text-center">{networkReport.uniqueInclusionCount}</td>
                              <td className="p-1.5 border border-slate-300 text-center">{networkReport.aeeCount}</td>
                              <td className="p-1.5 border border-slate-300 text-center">{networkReport.transportCount}</td>
                              <td className="p-1.5 border border-slate-300 text-center">{networkReport.totalTeachersUnique}</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div>
                    {isLastPage && renderPaperSignatures()}
                    <div className="text-right text-[10px] text-slate-400 pt-4">
                      Página {pIndex} de {totalPages}
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            (viewAllPages ? Array.from({ length: totalPages }, (_, i) => i + 1) : [activePageIndex]).map(pIndex => {
              const pageClasses = sortedClasses.slice((pIndex - 1) * classesPerPage, pIndex * classesPerPage);
              const isFirstPage = pIndex === 1;
              const isLastPage = pIndex === totalPages;

              return (
                <div
                  key={pIndex}
                  className="w-full max-w-[210mm] min-h-[297mm] bg-white text-slate-900 p-8 sm:p-12 shadow-2xl border border-slate-300 rounded-sm font-sans flex flex-col justify-between relative print:shadow-none print:border-none print:p-0 print:m-0 print:min-h-0 print:break-after-page"
                  style={{
                    fontFamily:
                      headerConfig?.fontFamily === 'times'
                        ? 'Times New Roman, serif'
                        : headerConfig?.fontFamily === 'courier'
                        ? 'Courier, monospace'
                        : 'Arial, sans-serif'
                  }}
                >
                  <div className="space-y-6">
                    {/* Document Header */}
                    {isFirstPage && renderPaperHeader()}

                    {!isFirstPage && (
                      <div className="flex justify-between items-center border-b border-slate-300 pb-2 text-[10px] text-slate-500 uppercase font-bold">
                        <span>{effectiveSchoolName} - Censo Escolar {effectiveYear}</span>
                        <span>Página {pIndex} de {totalPages}</span>
                      </div>
                    )}

                    {/* Key Indicators Summary */}
                    {isFirstPage && (
                      <div>
                        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-2.5 bg-slate-100 p-2 border-l-4 border-slate-900">
                          RESUMO SINTÉTICO DE MATRÍCULAS E QUADRO
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                            <span className="block text-slate-500 text-[10px] font-semibold">ALUNOS ÚNICOS</span>
                            <strong className="text-base font-extrabold text-slate-900">{totalUnique}</strong>
                          </div>

                          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                            <span className="block text-slate-500 text-[10px] font-semibold">EDUCAÇÃO ESPECIAL / INCLUSÃO</span>
                            <strong className="text-base font-extrabold text-blue-900">
                              {eeCount} ({totalUnique ? Math.round((eeCount / totalUnique) * 100) : 0}%)
                            </strong>
                            <span className="block text-[9px] text-slate-600 font-semibold">
                              Transtornos: {transtornosCount} | Geral: {uniqueInclusionCount}
                            </span>
                          </div>

                          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                            <span className="block text-slate-500 text-[10px] font-semibold">VÍNCULOS AEE</span>
                            <strong className="text-base font-extrabold text-purple-900">
                              {aeeCount} ({totalUnique ? Math.round((aeeCount / totalUnique) * 100) : 0}%)
                            </strong>
                          </div>

                          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                            <span className="block text-slate-500 text-[10px] font-semibold">TRANSPORTE ESCOLAR</span>
                            <strong className="text-base font-extrabold text-amber-900">
                              {transportCount} ({totalUnique ? Math.round((transportCount / totalUnique) * 100) : 0}%)
                            </strong>
                          </div>

                          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                            <span className="block text-slate-500 text-[10px] font-semibold">ZONA RURAL / URBANA</span>
                            <strong className="text-base font-extrabold text-slate-900">{ruralCount} Rural / {urbanCount} Urbana</strong>
                          </div>

                          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                            <span className="block text-slate-500 text-[10px] font-semibold">PROFISSIONAIS</span>
                            <strong className="text-base font-extrabold text-slate-900">{teachersCount} ({allocationsCount} alocações)</strong>
                          </div>
                        </div>

                        {/* Quadro Resumo por Etapa e Modalidade na Página 1 */}
                        <div className="mt-4">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-2 bg-slate-100 p-2 border-l-4 border-blue-900">
                            QUADRO RESUMO POR ETAPA E MODALIDADE (TURMAS | ALUNOS)
                          </h3>
                          <table className="w-full border-collapse text-left text-[11px]">
                            <thead>
                              <tr className="bg-slate-200 text-slate-900 font-bold uppercase text-[10px] border border-slate-300">
                                <th className="p-1.5 border border-slate-300">Etapa / Modalidade</th>
                                <th className="p-1.5 border border-slate-300 text-center">Período</th>
                                <th className="p-1.5 border border-slate-300 text-center">Turmas</th>
                                <th className="p-1.5 border border-slate-300 text-center">Alunos</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              <tr className="border border-slate-300">
                                <td className="p-1.5 font-bold border border-slate-300">Educação Infantil — Creche</td>
                                <td className="p-1.5 border border-slate-300 text-center">Parcial</td>
                                <td className="p-1.5 border border-slate-300 text-center">{stageModSummary.crecheParcial.classes.length}</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold">{stageModSummary.crecheParcial.students.length}</td>
                              </tr>
                              <tr className="border border-slate-300 bg-emerald-50/30">
                                <td className="p-1.5 font-bold border border-slate-300">Educação Infantil — Creche</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold text-emerald-800">Integral (35h+)</td>
                                <td className="p-1.5 border border-slate-300 text-center">{stageModSummary.crecheIntegral.classes.length}</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold">{stageModSummary.crecheIntegral.students.length}</td>
                              </tr>
                              <tr className="border border-slate-300">
                                <td className="p-1.5 font-bold border border-slate-300">Educação Infantil — Pré-escola</td>
                                <td className="p-1.5 border border-slate-300 text-center">Parcial</td>
                                <td className="p-1.5 border border-slate-300 text-center">{stageModSummary.preEscolaParcial.classes.length}</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold">{stageModSummary.preEscolaParcial.students.length}</td>
                              </tr>
                              <tr className="border border-slate-300 bg-emerald-50/30">
                                <td className="p-1.5 font-bold border border-slate-300">Educação Infantil — Pré-escola</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold text-emerald-800">Integral (35h+)</td>
                                <td className="p-1.5 border border-slate-300 text-center">{stageModSummary.preEscolaIntegral.classes.length}</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold">{stageModSummary.preEscolaIntegral.students.length}</td>
                              </tr>
                              <tr className="border border-slate-300">
                                <td className="p-1.5 font-bold border border-slate-300">Ensino Fundamental — Anos Iniciais (1º ao 5º)</td>
                                <td className="p-1.5 border border-slate-300 text-center">Parcial</td>
                                <td className="p-1.5 border border-slate-300 text-center">{stageModSummary.anosIniciaisRegular.classes.length}</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold">{stageModSummary.anosIniciaisRegular.students.length}</td>
                              </tr>
                              <tr className="border border-slate-300 bg-emerald-50/30">
                                <td className="p-1.5 font-bold border border-slate-300">Ensino Fundamental — Anos Iniciais (1º ao 5º)</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold text-emerald-800">Integral (35h+)</td>
                                <td className="p-1.5 border border-slate-300 text-center">{stageModSummary.anosIniciaisIntegral.classes.length}</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold">{stageModSummary.anosIniciaisIntegral.students.length}</td>
                              </tr>
                              <tr className="border border-slate-300">
                                <td className="p-1.5 font-bold border border-slate-300">Ensino Fundamental — Anos Finais (6º ao 9º)</td>
                                <td className="p-1.5 border border-slate-300 text-center">Parcial</td>
                                <td className="p-1.5 border border-slate-300 text-center">{stageModSummary.anosFinaisRegular.classes.length}</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold">{stageModSummary.anosFinaisRegular.students.length}</td>
                              </tr>
                              <tr className="border border-slate-300 bg-emerald-50/30">
                                <td className="p-1.5 font-bold border border-slate-300">Ensino Fundamental — Anos Finais (6º ao 9º)</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold text-emerald-800">Integral (35h+)</td>
                                <td className="p-1.5 border border-slate-300 text-center">{stageModSummary.anosFinaisIntegral.classes.length}</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold">{stageModSummary.anosFinaisIntegral.students.length}</td>
                              </tr>
                              <tr className="border border-slate-300">
                                <td className="p-1.5 font-bold border border-slate-300">EJA — Anos Iniciais (1º ao 5º ano)</td>
                                <td className="p-1.5 border border-slate-300 text-center">Parcial</td>
                                <td className="p-1.5 border border-slate-300 text-center">{stageModSummary.ejaAnosIniciais.classes.length}</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold">{stageModSummary.ejaAnosIniciais.students.length}</td>
                              </tr>
                              <tr className="border border-slate-300">
                                <td className="p-1.5 font-bold border border-slate-300">EJA — Anos Finais (6º ao 9º/10º ano)</td>
                                <td className="p-1.5 border border-slate-300 text-center">Parcial</td>
                                <td className="p-1.5 border border-slate-300 text-center">{stageModSummary.ejaAnosFinais.classes.length}</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold">{stageModSummary.ejaAnosFinais.students.length}</td>
                              </tr>
                              <tr className="border border-slate-300">
                                <td className="p-1.5 font-bold border border-slate-300">Atividade Complementar</td>
                                <td className="p-1.5 border border-slate-300 text-center">Contraturno</td>
                                <td className="p-1.5 border border-slate-300 text-center">{stageModSummary.atividadeComplementarTotal.classes.length} turmas</td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold">
                                  {stageModSummary.atividadeComplementarTotal.students.length} alunos ({stageModSummary.atividadeComplementarIntegral35h.students.length} somam 35h+)
                                </td>
                              </tr>
                              <tr className="border border-slate-300 bg-purple-50/40">
                                <td className="p-1.5 font-bold border border-slate-300">Educação Especial & Inclusão</td>
                                <td className="p-1.5 border border-slate-300 text-center">AEE / Inclusão</td>
                                <td className="p-1.5 border border-slate-300 text-center">
                                  {stageModSummary.aeeAtendimento.classes.length} AEE | {stageModSummary.classesInclusivas.classes.length} Incl.
                                </td>
                                <td className="p-1.5 border border-slate-300 text-center font-bold">
                                  {stageModSummary.alunosEducacaoEspecialMEC.students.length} Educ. Especial ({stageModSummary.alunosSoPcdSemTranstorno.students.length} Só PCD) | {stageModSummary.alunosTranstornos.students.length} Transt. | {stageModSummary.alunosInclusaoGeralTotal.students.length} Geral
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>

                        {/* Quadro Resumo de Profissionais por Etapa na Página 1 (Individual) */}
                        <div className="mt-4">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-2 bg-indigo-50 p-2 border-l-4 border-indigo-700">
                            PROFISSIONAIS POR ETAPA DE ENSINO
                          </h3>
                          <table className="w-full border-collapse text-left text-[10px]">
                            <thead>
                              <tr className="bg-slate-200 text-slate-900 font-bold uppercase border border-slate-300">
                                {singleTeacherStageModel.columns.map((col, cIdx) => (
                                  <th
                                    key={col.key}
                                    className={`p-1.5 border border-slate-300 ${cIdx === 0 ? '' : 'text-center'}`}
                                  >
                                    {col.label}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {singleTeacherStageModel.rows.map(({ meta: row, cells }) => (
                                <tr
                                  key={row.id}
                                  className={`border border-slate-300 ${
                                    row.isGroupTotal
                                      ? 'bg-indigo-50/70 font-bold'
                                      : row.isSubRow
                                      ? 'bg-slate-50/50 text-slate-600'
                                      : ''
                                  }`}
                                >
                                  {cells.map((cell, cIdx) => {
                                    const colKey = singleTeacherStageModel.columns[cIdx].key;
                                    return (
                                      <td
                                        key={colKey}
                                        className={`p-1 border border-slate-300 ${
                                          cIdx === 0
                                            ? row.isSubRow
                                              ? 'pl-4'
                                              : 'font-bold'
                                            : colKey === 'total'
                                            ? 'text-center font-extrabold'
                                            : colKey === 'pct'
                                            ? 'text-center font-mono'
                                            : 'text-center'
                                        }`}
                                      >
                                        {cell}
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                              <tr className="bg-slate-200 border border-slate-400 font-extrabold text-slate-900">
                                {singleTeacherStageModel.footerCells.map((cell, cIdx) => (
                                  <td
                                    key={singleTeacherStageModel.columns[cIdx].key}
                                    className={`p-1 border border-slate-300 ${
                                      cIdx === 0
                                        ? ''
                                        : singleTeacherStageModel.columns[cIdx].key === 'pct'
                                        ? 'text-center font-mono'
                                        : 'text-center'
                                    }`}
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Turmas List Table */}
                    <div>
                      <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-2.5 bg-slate-100 p-2 border-l-4 border-slate-900">
                        QUADRO DE TURMAS E CAPACIDADE {totalPages > 1 ? `(Parte ${pIndex} de ${totalPages})` : ''}
                      </h2>
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="bg-slate-200 text-slate-900 font-bold uppercase text-[10px] border border-slate-300">
                            <th className="p-2 border border-slate-300">Turma</th>
                            {hasMultipleSchools && <th className="p-2 border border-slate-300">Escola</th>}
                            <th className="p-2 border border-slate-300">Etapa de Ensino</th>
                            <th className="p-2 border border-slate-300">Turno</th>
                            <th className="p-2 border border-slate-300 text-center">Alunos</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {pageClasses.length === 0 ? (
                            <tr>
                              <td
                                colSpan={hasMultipleSchools ? 5 : 4}
                                className="p-4 text-center text-slate-500 border border-slate-300"
                              >
                                Nenhuma turma registrada no ano selecionado ({effectiveYear}).
                              </td>
                            </tr>
                          ) : (
                            pageClasses.map((cls, idx) => {
                              const count = getStudentCountForClass(cls);
                              return (
                                <tr key={idx} className="border border-slate-300 hover:bg-slate-50">
                                  <td className="p-2 font-bold border border-slate-300 text-slate-900">{cls.nomeTurma}</td>
                                  {hasMultipleSchools && (
                                    <td className="p-2 border border-slate-300 text-slate-700">{cls.schoolName || effectiveSchoolName}</td>
                                  )}
                                  <td className="p-2 border border-slate-300 text-slate-700">{cls.etapaEnsino || '-'}</td>
                                  <td className="p-2 border border-slate-300 text-slate-700">{cls.turno || '-'}</td>
                                  <td className="p-2 border border-slate-300 text-center font-bold text-slate-900">
                                    {count > 0 ? count : '-'}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Footer Signature Block */}
                  <div>
                    {isLastPage && renderPaperSignatures()}
                    <div className="text-right text-[10px] text-slate-400 pt-4 print:block">
                      Página {pIndex} de {totalPages}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
