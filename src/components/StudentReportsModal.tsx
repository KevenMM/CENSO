import React, { useState, useMemo } from 'react';
import { StudentRecord, ClassRecord, ReportHeaderConfig } from '../types';
import { analyzeIntegralAndComplementar, isClassComplementar } from '../utils/integralComplementarUtils';
import { getPcdBreakdown, hasAEE, hasDeficienciaOuAutismo, hasTranstornoAprendizagem, isInclusaoGeral } from '../utils/pcdUtils';
import {
  classifyStudentExactYearSeries,
  buildSeriesNumericSummary,
  sortStudentsBySchoolTurmaName,
  resolveContextSchoolHeader
} from '../utils/stageModalitiesSummaryUtils';
import { 
  X, 
  FileText, 
  Download, 
  HeartHandshake, 
  Bus, 
  Users, 
  GraduationCap, 
  Clock, 
  Sparkles,
  Layers,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  AlertTriangle,
  Compass,
  School,
  BarChart3
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface StudentReportsModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: StudentRecord[];
  classes?: ClassRecord[];
  schoolName: string;
  schoolInep?: string;
  year: string;
  headerConfig?: ReportHeaderConfig;
}

export type StudentReportType = 
  | 'geral'
  | 'especial'
  | 'integral'
  | 'turmas'
  | 'transporte'
  | 'demografia'
  | 'etapas'
  | 'escolas'
  | 'numerico_series';

export type ReportOrientation = 'portrait' | 'landscape';

function formatCPF(cpfRaw?: string): string {
  if (!cpfRaw || cpfRaw === 'Não informado' || cpfRaw === 'ND' || cpfRaw === '-' || cpfRaw === '--') return '-';
  const clean = cpfRaw.replace(/\D/g, '');
  if (clean.length === 11) {
    return `${clean.slice(0, 3)}.${clean.slice(3, 6)}.${clean.slice(6, 9)}-${clean.slice(9, 11)}`;
  }
  return cpfRaw;
}

function cleanRawTokens(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,|;]+/)
    .map(x => x.trim())
    .filter(x => {
      const l = x.toLowerCase();
      return Boolean(
        x &&
        x !== '-' &&
        x !== '--' &&
        l !== 'não informado' &&
        l !== 'nao informado' &&
        l !== 'nenhum' &&
        l !== 'nenhuma' &&
        l !== 'não' &&
        l !== 'nao'
      );
    });
}

function getCompactPcdPdfLabel(s: StudentRecord, detailed = false): string {
  const hasDef = hasDeficienciaOuAutismo(s);
  const hasTrans = hasTranstornoAprendizagem(s);
  if (hasDef) return detailed ? 'Deficiência/TEA' : 'Deficiência';
  if (hasTrans) return 'Transtorno';
  if (s.hasEE) return 'EE';
  if (hasAEE(s)) return 'AEE';
  return '-';
}

export const StudentReportsModal: React.FC<StudentReportsModalProps> = ({
  isOpen,
  onClose,
  students,
  classes = [],
  schoolName,
  schoolInep,
  year,
  headerConfig
}) => {
  const [reportType, setReportType] = useState<StudentReportType>('geral');
  const [orientation, setOrientation] = useState<ReportOrientation>('portrait');
  const [selectedTurma, setSelectedTurma] = useState<string>('TODAS');
  const [selectedSeries, setSelectedSeries] = useState<string>('TODAS');

  // List of unique class names for filter dropdown
  const availableTurmas = useMemo(
    () =>
      Array.from(
        new Set<string>(students.map((s: StudentRecord) => s.nomeTurma).filter((t): t is string => Boolean(t)))
      ).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })),
    [students]
  );

  // List of unique exact series/years (extracting Multi-grade students via Etapa de vínculo)
  const availableSeries = useMemo(() => {
    const map = new Map<string, { label: string; order: number; count: number }>();
    students.forEach(s => {
      const info = classifyStudentExactYearSeries(s, classes);
      if (!map.has(info.seriesLabel)) {
        map.set(info.seriesLabel, { label: info.seriesLabel, order: info.groupOrder, count: 0 });
      }
      map.get(info.seriesLabel)!.count += 1;
    });
    return Array.from(map.values()).sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      return a.label.localeCompare(b.label, 'pt-BR', { numeric: true });
    });
  }, [students, classes]);

  const effectiveSelectedTurma = useMemo(
    () => (selectedTurma === 'TODAS' || availableTurmas.includes(selectedTurma) ? selectedTurma : 'TODAS'),
    [selectedTurma, availableTurmas]
  );

  const effectiveSelectedSeries = useMemo(
    () => (selectedSeries === 'TODAS' || availableSeries.some(sr => sr.label === selectedSeries) ? selectedSeries : 'TODAS'),
    [selectedSeries, availableSeries]
  );

  // Selected students slice, universally sorted by Escola > Turma > Nome do Aluno
  const targetStudents = useMemo(() => {
    let filtered = students;
    if (effectiveSelectedTurma !== 'TODAS') {
      filtered = filtered.filter(
        s => s.nomeTurma === effectiveSelectedTurma || s.allTurmas?.some(t => t.nomeTurma === effectiveSelectedTurma)
      );
    }
    if (effectiveSelectedSeries !== 'TODAS') {
      filtered = filtered.filter(
        s => classifyStudentExactYearSeries(s, classes).seriesLabel === effectiveSelectedSeries
      );
    }
    return sortStudentsBySchoolTurmaName(filtered);
  }, [students, classes, effectiveSelectedTurma, effectiveSelectedSeries]);

  // Resolve specific School Name and INEP if all targetStudents belong to 1 school
  const resolvedHeader = useMemo(
    () => resolveContextSchoolHeader(targetStudents, schoolName, schoolInep),
    [targetStudents, schoolName, schoolInep]
  );

  if (!isOpen) return null;

  const effectiveSchoolName = resolvedHeader.schoolName;
  const effectiveSchoolInep = resolvedHeader.schoolInep;
  const hasMultipleSchools = !resolvedHeader.isSingleSchoolContext;

  // Draw official header banner
  const renderPdfHeader = (
    doc: jsPDF, 
    title: string, 
    orientationMode: ReportOrientation,
    fontName: string
  ): number => {
    const isLandscape = orientationMode === 'landscape';
    const pageWidth = isLandscape ? 297 : 210;
    const centerX = pageWidth / 2;
    const rightMargin = pageWidth - 14;

    const defaultLine5 = `${effectiveSchoolName}${effectiveSchoolInep ? ` (INEP: ${effectiveSchoolInep})` : ''}`;
    const line1 = headerConfig?.line1 || 'ESTADO DE ALAGOAS';
    const line2 = headerConfig?.line2 || 'PREFEITURA MUNICIPAL DE PORTO DE PEDRAS';
    const line3 = headerConfig?.line3 || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO';
    const line4 = headerConfig?.line4 || `CENSO ESCOLAR - ${year}`;
    const line5 =
      resolvedHeader.isSingleSchoolContext && headerConfig?.line5?.includes('REDE')
        ? defaultLine5
        : headerConfig?.line5 || defaultLine5;

    doc.setFont(fontName, 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);

    let startY = 12;

    // Render Left Logo if present
    if (headerConfig?.leftLogoUrl) {
      try {
        const fmt = headerConfig.leftLogoUrl.includes('image/jpeg') || headerConfig.leftLogoUrl.includes('image/jpg') ? 'JPEG' : 'PNG';
        doc.addImage(headerConfig.leftLogoUrl, fmt, 14, startY, 16, 16);
      } catch (e) {
        console.warn('Erro ao inserir logo esquerda no PDF:', e);
      }
    }

    // Render Right Logo if present
    if (headerConfig?.rightLogoUrl) {
      try {
        const fmt = headerConfig.rightLogoUrl.includes('image/jpeg') || headerConfig.rightLogoUrl.includes('image/jpg') ? 'JPEG' : 'PNG';
        doc.addImage(headerConfig.rightLogoUrl, fmt, rightMargin - 16, startY, 16, 16);
      } catch (e) {
        console.warn('Erro ao inserir logo direita no PDF:', e);
      }
    }

    // Header Text Lines
    doc.text(line1, centerX, startY, { align: 'center' });
    doc.text(line2, centerX, startY + 4.5, { align: 'center' });
    doc.setFontSize(9);
    doc.text(line3, centerX, startY + 9, { align: 'center' });
    doc.setTextColor(30, 58, 138); // Blue 900
    doc.text(line4, centerX, startY + 13.5, { align: 'center' });
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.5);
    doc.text(line5, centerX, startY + 18, { align: 'center' });

    // Decorative Line
    doc.setDrawColor(30, 58, 138);
    doc.setLineWidth(0.6);
    doc.line(14, startY + 21, rightMargin, startY + 21);

    // Title Section
    doc.setFillColor(30, 58, 138);
    doc.rect(14, startY + 24, pageWidth - 28, 9, 'F');

    doc.setFont(fontName, 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text(title.toUpperCase(), centerX, startY + 30, { align: 'center' });

    // Emission Date and Metadata line
    doc.setTextColor(71, 85, 105);
    doc.setFont(fontName, 'normal');
    doc.setFontSize(7.5);
    const metaStr = `Emissão: ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}  |  Alunos no Relatório: ${targetStudents.length}  |  Ordenação: Escola > Turma > Nome`;
    doc.text(metaStr, 14, startY + 37);

    return startY + 40;
  };

  // Add Page Numbers Footer
  const addPageNumbers = (doc: jsPDF, fontName: string) => {
    const total = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    const defaultFooter = `Censo Escolar ${year} - ${effectiveSchoolName}${effectiveSchoolInep ? ` (INEP: ${effectiveSchoolInep})` : ''}`;
    for (let i = 1; i <= total; i++) {
      doc.setPage(i);
      const pageSize = doc.internal.pageSize;
      const pageWidth = pageSize.width || pageSize.getWidth();
      const pageHeight = pageSize.height || pageSize.getHeight();

      doc.setFont(fontName, 'normal');
      doc.setFontSize(7);
      doc.setTextColor(148, 163, 184);

      doc.line(14, pageHeight - 10, pageWidth - 14, pageHeight - 10);
      doc.text(customFooter || defaultFooter, 14, pageHeight - 6);
      doc.text(`Página ${i} de ${total}`, pageWidth - 14, pageHeight - 6, { align: 'right' });
    }
  };

  // Main Generator Handler
  const handleGeneratePDF = () => {
    const isLandscape = orientation === 'landscape';
    const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
    const fontName = headerConfig?.fontFamily === 'times' ? 'times' : headerConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';

    let currentY = 10;

    switch (reportType) {
      case 'geral': {
        currentY = renderPdfHeader(doc, 'RELATÓRIO GERAL DE ALUNOS', orientation, fontName);

        // Summary KPI Banner
        const totalAlunos = targetStudents.length;
        const masc = targetStudents.filter(s => (s.sexo || '').toLowerCase().includes('masc')).length;
        const fem = targetStudents.filter(s => (s.sexo || '').toLowerCase().includes('fem')).length;
        const transp = targetStudents.filter(s => s.transporteEscolar).length;
        const pcd = getPcdBreakdown(targetStudents);

        const summaryRows = [
          [
            `Total de Alunos: ${totalAlunos}`,
            `Masculino: ${masc} (${totalAlunos ? Math.round((masc/totalAlunos)*100) : 0}%)`,
            `Feminino: ${fem} (${totalAlunos ? Math.round((fem/totalAlunos)*100) : 0}%)`,
            `Educ. Especial: ${pcd.educacaoEspecialCount}`,
            `Transtornos: ${pcd.transtornosCount}`,
            `Transporte: ${transp}`
          ]
        ];

        autoTable(doc, {
          startY: currentY,
          body: summaryRows,
          theme: 'plain',
          styles: { fontSize: 7.5, font: fontName, cellPadding: 2, halign: 'center', fillColor: [241, 245, 249] },
          margin: { left: 14, right: 14 }
        });

        currentY = (doc as any).lastAutoTable.finalY + 4;

        // Student Table
        const headCols = isLandscape 
          ? hasMultipleSchools
            ? ['#', 'ID INEP', 'Nome do Aluno', 'Escola', 'Turma / Série', 'CPF', 'Nascimento', 'Idade', 'Sexo', 'Zona', 'Transp.', 'PCD']
            : ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Nascimento', 'Idade', 'Sexo', 'Turma / Série', 'Zona', 'Transp.', 'PCD']
          : hasMultipleSchools
            ? ['#', 'Nome do Aluno', 'Escola', 'Turma', 'CPF', 'Nasc.', 'Sexo', 'PCD']
            : ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Nasc.', 'Sexo', 'Turma', 'Zona', 'PCD'];

        const bodyData = targetStudents.map((s, idx) => {
          const pcdText = getCompactPcdPdfLabel(s, true);

          if (isLandscape) {
            if (hasMultipleSchools) {
              return [
                (idx + 1).toString(),
                (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
                s.nome,
                s.schoolName || effectiveSchoolName,
                s.allTurmas?.map(t => t.nomeTurma).join(', ') || s.nomeTurma || '-',
                formatCPF(s.cpf),
                s.dataNascimento || '-',
                s.idade !== undefined ? `${s.idade}a` : '-',
                s.sexo ? s.sexo.charAt(0).toUpperCase() : '-',
                s.zonaResidencia || '-',
                s.transporteEscolar ? 'Sim' : 'Não',
                pcdText
              ];
            }
            return [
              (idx + 1).toString(),
              (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
              s.nome,
              formatCPF(s.cpf),
              s.dataNascimento || '-',
              s.idade !== undefined ? `${s.idade} anos` : '-',
              s.sexo || '-',
              s.allTurmas?.map(t => t.nomeTurma).join(', ') || s.nomeTurma || '-',
              s.zonaResidencia || '-',
              s.transporteEscolar ? 'Sim' : 'Não',
              pcdText
            ];
          } else {
            if (hasMultipleSchools) {
              return [
                (idx + 1).toString(),
                s.nome,
                s.schoolName || effectiveSchoolName,
                s.nomeTurma || '-',
                formatCPF(s.cpf),
                s.dataNascimento || '-',
                s.sexo ? s.sexo.charAt(0).toUpperCase() : '-',
                pcdText
              ];
            }
            return [
              (idx + 1).toString(),
              (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
              s.nome,
              formatCPF(s.cpf),
              s.dataNascimento || '-',
              s.sexo ? s.sexo.charAt(0).toUpperCase() : '-',
              s.nomeTurma || '-',
              s.zonaResidencia || '-',
              pcdText
            ];
          }
        });

        autoTable(doc, {
          startY: currentY,
          head: [headCols],
          body: bodyData,
          theme: 'grid',
          styles: { fontSize: isLandscape ? 7 : 7.5, font: fontName, cellPadding: 2 },
          headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
          alternateRowStyles: { fillColor: [248, 250, 252] },
          margin: { left: 14, right: 14 }
        });

        break;
      }

      case 'especial': {
        currentY = renderPdfHeader(doc, 'RELATÓRIO DE EDUCAÇÃO ESPECIAL, AEE & RECURSOS SAEB', orientation, fontName);

        const pcdInfo = getPcdBreakdown(targetStudents);
        const comRecursos = targetStudents.filter(s => s.recursosSaeb && s.recursosSaeb.length > 0).length;

        // KPI summary table
        const summaryRows = [
          [
            `Educ. Especial: ${pcdInfo.educacaoEspecialCount}`,
            `Transtornos: ${pcdInfo.transtornosCount}`,
            `Atendimento (AEE): ${pcdInfo.aeeCount}`,
            `Geral (Únicos): ${pcdInfo.uniqueInclusionCount}`,
            `Com Recursos SAEB: ${comRecursos}`
          ]
        ];

        autoTable(doc, {
          startY: currentY,
          body: summaryRows,
          theme: 'plain',
          styles: { fontSize: 7.5, font: fontName, cellPadding: 2, halign: 'center', fillColor: [243, 232, 255] },
          margin: { left: 14, right: 14 }
        });

        currentY = (doc as any).lastAutoTable.finalY + 4;

        // Filter special education / PCD students (already sorted by Escola > Turma > Nome)
        const specialStudents = targetStudents.filter(s => isInclusaoGeral(s) || !!s.hasEE);

        const headCols = isLandscape 
          ? hasMultipleSchools
            ? ['#', 'Nome do Aluno', 'Escola', 'Turma', 'Categoria', 'Diagnóstico / Especificação', 'AEE', 'Recursos SAEB']
            : ['#', 'ID INEP', 'Nome do Aluno', 'Turma', 'Categoria PCD', 'Diagnóstico / Especificação', 'Vínculo AEE', 'Recursos Acessibilidade (SAEB/Censo)', 'Alerta']
          : hasMultipleSchools
            ? ['#', 'Nome do Aluno', 'Escola', 'Turma', 'Diagnóstico', 'AEE', 'Recursos']
            : ['#', 'Nome do Aluno', 'Turma', 'Categoria', 'Diagnóstico/Deficiência', 'AEE', 'Recursos Solicitados'];

        const bodyData = specialStudents.map((s, idx) => {
          const hasDef = hasDeficienciaOuAutismo(s);
          const hasTrans = hasTranstornoAprendizagem(s);
          const studentHasAee = hasAEE(s);

          const categoria = (hasDef && hasTrans) ? 'Deficiência + Transtorno' :
            hasDef ? 'Deficiência / TEA' :
            hasTrans ? 'Transtorno / TDAH' :
            studentHasAee ? 'Atendimento AEE' : 'Educação Especial';

          const diagList = Array.from(new Set([
            ...(s.deficiencias || []),
            ...(s.transtornos || []),
            ...cleanRawTokens(s.deficienciasRaw),
            ...cleanRawTokens(s.transtornosRaw)
          ].filter(Boolean))).join(', ') || (studentHasAee ? 'Público AEE' : 'EE Registrada');

          const recursos = s.recursosSaeb?.join(', ') || 'Nenhum informado';
          const noRecursoAlert = (!s.recursosSaeb || s.recursosSaeb.length === 0) ? 'Sem Recurso' : 'OK';

          if (isLandscape) {
            if (hasMultipleSchools) {
              return [
                (idx + 1).toString(),
                s.nome,
                s.schoolName || effectiveSchoolName,
                s.nomeTurma || '-',
                categoria,
                diagList,
                studentHasAee ? 'Sim' : 'Não',
                recursos
              ];
            }
            return [
              (idx + 1).toString(),
              (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
              s.nome,
              s.nomeTurma || '-',
              categoria,
              diagList,
              studentHasAee ? 'AEE Ativo' : 'Não',
              recursos,
              noRecursoAlert
            ];
          } else {
            if (hasMultipleSchools) {
              return [
                (idx + 1).toString(),
                s.nome,
                s.schoolName || effectiveSchoolName,
                s.nomeTurma || '-',
                diagList,
                studentHasAee ? 'Sim' : 'Não',
                recursos
              ];
            }
            return [
              (idx + 1).toString(),
              s.nome,
              s.nomeTurma || '-',
              categoria,
              diagList,
              studentHasAee ? 'Sim' : 'Não',
              recursos
            ];
          }
        });

        autoTable(doc, {
          startY: currentY,
          head: [headCols],
          body: bodyData,
          theme: 'grid',
          styles: { fontSize: isLandscape ? 7 : 7.5, font: fontName, cellPadding: 2 },
          headStyles: { fillColor: [126, 34, 206], textColor: 255, fontStyle: 'bold' },
          alternateRowStyles: { fillColor: [250, 245, 255] },
          margin: { left: 14, right: 14 }
        });

        break;
      }

      case 'integral': {
        currentY = renderPdfHeader(doc, 'RELATÓRIO DE TEMPO INTEGRAL & ATIVIDADES COMPLEMENTARES', orientation, fontName);

        const integralComp = analyzeIntegralAndComplementar(targetStudents, classes, []);
        const integralSet = new Set(integralComp.totalIntegralStudents);
        const directIntegralSet = new Set(integralComp.directIntegralStudentsX);
        const integralStudents = targetStudents.filter(s => integralSet.has(s));

        const summaryRows = [
          [
            `Total de Alunos em Tempo Integral (35h+): ${integralStudents.length} (${targetStudents.length ? Math.round((integralStudents.length/targetStudents.length)*100) : 0}%)`,
            `Alunos em Ativ. Complementar: ${integralComp.complementarUniqueCount}`,
            `Jornada Parcial: ${targetStudents.length - integralStudents.length}`
          ]
        ];

        autoTable(doc, {
          startY: currentY,
          body: summaryRows,
          theme: 'plain',
          styles: { fontSize: 7.5, font: fontName, cellPadding: 2, halign: 'center', fillColor: [236, 253, 245] },
          margin: { left: 14, right: 14 }
        });

        currentY = (doc as any).lastAutoTable.finalY + 4;

        const headCols = isLandscape
          ? hasMultipleSchools
            ? ['#', 'Nome do Aluno', 'Escola', 'Turma Principal', 'Horas Semanal', 'Tipo Jornada', 'Ativ. Complementares']
            : ['#', 'ID INEP', 'Nome do Aluno', 'Turma Principal', 'Horas Semanal', 'Tipo Jornada', 'Turmas de Apoio / Ativ. Comp.', 'Etapa']
          : hasMultipleSchools
            ? ['#', 'Nome do Aluno', 'Escola', 'Turma Principal', 'Horas', 'Ativ. Complementares']
            : ['#', 'Nome do Aluno', 'Turma Principal', 'Horas/Sem', 'Tipo Jornada', 'Ativ. Complementares'];

        const bodyData = integralStudents.map((s, idx) => {
          const horas = s.totalHorasVinculo && s.totalHorasVinculo >= 35 ? s.totalHorasVinculo : 35;
          const compTurmas = Array.from(
            new Set(
              (s.allTurmas || [])
                .filter(t => isClassComplementar(undefined, `${t.nomeTurma || ''} ${t.etapaEnsino || ''}`))
                .map(t => t.nomeTurma)
                .filter((n): n is string => Boolean(n))
            )
          );
          const isDirect = directIntegralSet.has(s) && compTurmas.length === 0;
          const turmasComp = isDirect ? 'Turma Direta 35h+' : (compTurmas.join(', ') || 'Regular + Complementar');
          const jornadaLabel = isDirect ? 'Turma Direta 35h+' : 'Regular + Complementar';

          if (isLandscape) {
            if (hasMultipleSchools) {
              return [
                (idx + 1).toString(),
                s.nome,
                s.schoolName || effectiveSchoolName,
                s.nomeTurma || '-',
                `${horas}h / sem`,
                jornadaLabel,
                turmasComp
              ];
            }
            return [
              (idx + 1).toString(),
              (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
              s.nome,
              s.nomeTurma || '-',
              `${horas}h / sem`,
              jornadaLabel,
              turmasComp,
              s.etapaEnsino || '-'
            ];
          } else {
            if (hasMultipleSchools) {
              return [
                (idx + 1).toString(),
                s.nome,
                s.schoolName || effectiveSchoolName,
                s.nomeTurma || '-',
                `${horas}h`,
                turmasComp
              ];
            }
            return [
              (idx + 1).toString(),
              s.nome,
              s.nomeTurma || '-',
              `${horas}h`,
              jornadaLabel,
              turmasComp
            ];
          }
        });

        autoTable(doc, {
          startY: currentY,
          head: [headCols],
          body: bodyData,
          theme: 'grid',
          styles: { fontSize: isLandscape ? 7 : 7.5, font: fontName, cellPadding: 2 },
          headStyles: { fillColor: [5, 150, 105], textColor: 255, fontStyle: 'bold' },
          alternateRowStyles: { fillColor: [240, 253, 244] },
          margin: { left: 14, right: 14 }
        });

        break;
      }

      case 'transporte': {
        currentY = renderPdfHeader(doc, 'RELATÓRIO DE ZONA DE RESIDÊNCIA & TRANSPORTE ESCOLAR', orientation, fontName);

        const transpStudents = targetStudents.filter(s => s.transporteEscolar);
        const ruralCount = targetStudents.filter(s => (s.zonaResidencia || '').toLowerCase().includes('rural')).length;
        const urbanaCount = targetStudents.filter(s => (s.zonaResidencia || '').toLowerCase().includes('urban')).length;

        const summaryRows = [
          [
            `Usuários de Transporte Escolar: ${transpStudents.length} (${targetStudents.length ? Math.round((transpStudents.length/targetStudents.length)*100) : 0}%)`,
            `Zona Rural: ${ruralCount}`,
            `Zona Urbana: ${urbanaCount}`,
            `Sem Transporte: ${targetStudents.length - transpStudents.length}`
          ]
        ];

        autoTable(doc, {
          startY: currentY,
          body: summaryRows,
          theme: 'plain',
          styles: { fontSize: 7.5, font: fontName, cellPadding: 2, halign: 'center', fillColor: [254, 243, 199] },
          margin: { left: 14, right: 14 }
        });

        currentY = (doc as any).lastAutoTable.finalY + 4;

        const headCols = isLandscape
          ? hasMultipleSchools
            ? ['#', 'Nome do Aluno', 'Escola', 'Turma', 'CPF', 'Zona Residência', 'Poder Público', 'Tipo de Veículo']
            : ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Turma', 'Zona Residência', 'Poder Público Responsável', 'Tipo de Veículo Utilizado']
          : hasMultipleSchools
            ? ['#', 'Nome do Aluno', 'Escola', 'Turma', 'Zona', 'Tipo Veículo']
            : ['#', 'Nome do Aluno', 'CPF', 'Turma', 'Zona', 'Poder Público', 'Tipo Veículo'];

        const bodyData = transpStudents.map((s, idx) => {
          if (isLandscape) {
            if (hasMultipleSchools) {
              return [
                (idx + 1).toString(),
                s.nome,
                s.schoolName || effectiveSchoolName,
                s.nomeTurma || '-',
                formatCPF(s.cpf),
                s.zonaResidencia || '-',
                s.poderPublicoResponsavel || 'Municipal',
                s.tipoVeiculoTransporte || 'Rodoviário'
              ];
            }
            return [
              (idx + 1).toString(),
              (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
              s.nome,
              formatCPF(s.cpf),
              s.nomeTurma || '-',
              s.zonaResidencia || '-',
              s.poderPublicoResponsavel || 'Municipal',
              s.tipoVeiculoTransporte || 'Rodoviário'
            ];
          } else {
            if (hasMultipleSchools) {
              return [
                (idx + 1).toString(),
                s.nome,
                s.schoolName || effectiveSchoolName,
                s.nomeTurma || '-',
                s.zonaResidencia || '-',
                s.tipoVeiculoTransporte || 'Rodoviário'
              ];
            }
            return [
              (idx + 1).toString(),
              s.nome,
              formatCPF(s.cpf),
              s.nomeTurma || '-',
              s.zonaResidencia || '-',
              s.poderPublicoResponsavel || 'Municipal',
              s.tipoVeiculoTransporte || 'Rodoviário'
            ];
          }
        });

        autoTable(doc, {
          startY: currentY,
          head: [headCols],
          body: bodyData,
          theme: 'grid',
          styles: { fontSize: isLandscape ? 7 : 7.5, font: fontName, cellPadding: 2 },
          headStyles: { fillColor: [217, 119, 6], textColor: 255, fontStyle: 'bold' },
          alternateRowStyles: { fillColor: [254, 252, 232] },
          margin: { left: 14, right: 14 }
        });

        break;
      }

      case 'demografia': {
        currentY = renderPdfHeader(doc, 'RELATÓRIO DE PERFIL DEMOGRÁFICO & FAIXA ETÁRIA', orientation, fontName);

        const masc = targetStudents.filter(s => (s.sexo || '').toLowerCase().includes('masc')).length;
        const fem = targetStudents.filter(s => (s.sexo || '').toLowerCase().includes('fem')).length;

        const f0_3 = targetStudents.filter(s => s.idade !== undefined && s.idade <= 3).length;
        const f4_5 = targetStudents.filter(s => s.idade !== undefined && s.idade >= 4 && s.idade <= 5).length;
        const f2 = targetStudents.filter(s => s.idade !== undefined && s.idade >= 6 && s.idade <= 10).length;
        const f3 = targetStudents.filter(s => s.idade !== undefined && s.idade >= 11 && s.idade <= 14).length;
        const f4 = targetStudents.filter(s => s.idade !== undefined && s.idade >= 15).length;

        const summaryRows = [
          [
            `Masculino: ${masc}`,
            `Feminino: ${fem}`,
            `0-3 anos: ${f0_3}`,
            `4-5 anos: ${f4_5}`,
            `6-10 anos: ${f2}`,
            `11-14 anos: ${f3}`,
            `15+ anos: ${f4}`
          ]
        ];

        autoTable(doc, {
          startY: currentY,
          body: summaryRows,
          theme: 'plain',
          styles: { fontSize: 7.5, font: fontName, cellPadding: 2, halign: 'center', fillColor: [224, 242, 254] },
          margin: { left: 14, right: 14 }
        });

        currentY = (doc as any).lastAutoTable.finalY + 4;

        const headCols = isLandscape
          ? hasMultipleSchools
            ? ['#', 'Nome do Aluno', 'Escola', 'Turma', 'CPF', 'Data Nasc.', 'Idade', 'Sexo', 'Cor / Raça']
            : ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Data Nasc.', 'Idade', 'Sexo', 'Cor / Raça', 'Turma']
          : hasMultipleSchools
            ? ['#', 'Nome do Aluno', 'Escola', 'Turma', 'Nascimento', 'Idade', 'Sexo']
            : ['#', 'Nome do Aluno', 'CPF', 'Nascimento', 'Idade', 'Sexo', 'Turma'];

        const bodyData = targetStudents.map((s, idx) => {
          if (isLandscape) {
            if (hasMultipleSchools) {
              return [
                (idx + 1).toString(),
                s.nome,
                s.schoolName || effectiveSchoolName,
                s.nomeTurma || '-',
                formatCPF(s.cpf),
                s.dataNascimento || '-',
                s.idade !== undefined ? `${s.idade} anos` : '-',
                s.sexo || '-',
                s.corRaca || '-'
              ];
            }
            return [
              (idx + 1).toString(),
              (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
              s.nome,
              formatCPF(s.cpf),
              s.dataNascimento || '-',
              s.idade !== undefined ? `${s.idade} anos` : '-',
              s.sexo || '-',
              s.corRaca || '-',
              s.nomeTurma || '-'
            ];
          } else {
            if (hasMultipleSchools) {
              return [
                (idx + 1).toString(),
                s.nome,
                s.schoolName || effectiveSchoolName,
                s.nomeTurma || '-',
                s.dataNascimento || '-',
                s.idade !== undefined ? `${s.idade}a` : '-',
                s.sexo ? s.sexo.charAt(0).toUpperCase() : '-'
              ];
            }
            return [
              (idx + 1).toString(),
              s.nome,
              formatCPF(s.cpf),
              s.dataNascimento || '-',
              s.idade !== undefined ? `${s.idade}a` : '-',
              s.sexo ? s.sexo.charAt(0).toUpperCase() : '-',
              s.nomeTurma || '-'
            ];
          }
        });

        autoTable(doc, {
          startY: currentY,
          head: [headCols],
          body: bodyData,
          theme: 'grid',
          styles: { fontSize: isLandscape ? 7 : 7.5, font: fontName, cellPadding: 2 },
          headStyles: { fillColor: [3, 105, 161], textColor: 255, fontStyle: 'bold' },
          alternateRowStyles: { fillColor: [240, 249, 255] },
          margin: { left: 14, right: 14 }
        });

        break;
      }

      case 'turmas': {
        // Smart mode requested by user:
        // - Single school selected (!hasMultipleSchools): group by each individual class (1º ANO A, 1º ANO B, AMIZADE, etc.)
        // - Multiple schools selected (hasMultipleSchools): merge equal series/years across all schools AND extract Multi-class students into their exact Year/Series!
        if (!hasMultipleSchools) {
          currentY = renderPdfHeader(doc, 'RELATÓRIO AGRUPADO POR TURMAS (POR SALA)', orientation, fontName);

          const groupsMap = new Map<string, StudentRecord[]>();
          targetStudents.forEach(s => {
            const tName = s.nomeTurma || 'Sem Turma Definida';
            if (!groupsMap.has(tName)) groupsMap.set(tName, []);
            groupsMap.get(tName)!.push(s);
          });

          const sortedGroupNames = Array.from(groupsMap.keys()).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));

          sortedGroupNames.forEach((tName) => {
            const list = sortStudentsBySchoolTurmaName(groupsMap.get(tName)!);

            doc.setFont(fontName, 'bold');
            doc.setFontSize(9);
            doc.setTextColor(30, 58, 138);

            if (currentY > (isLandscape ? 170 : 250)) {
              doc.addPage();
              currentY = 15;
            }

            doc.setFillColor(238, 242, 255);
            doc.rect(14, currentY, isLandscape ? 269 : 182, 6, 'F');
            doc.text(`TURMA: ${tName.toUpperCase()} (${list.length} Alunos)`, 16, currentY + 4.5);

            currentY += 8;

            const headCols = isLandscape
              ? ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Nascimento', 'Sexo', 'Zona', 'Transp.', 'PCD']
              : ['#', 'Nome do Aluno', 'CPF', 'Nasc.', 'Sexo', 'PCD'];

            const bodyData = list.map((s, idx) => {
              const pcdText = getCompactPcdPdfLabel(s);

              if (isLandscape) {
                return [
                  (idx + 1).toString(),
                  (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
                  s.nome,
                  formatCPF(s.cpf),
                  s.dataNascimento || '-',
                  s.sexo || '-',
                  s.zonaResidencia || '-',
                  s.transporteEscolar ? 'Sim' : 'Não',
                  pcdText
                ];
              } else {
                return [
                  (idx + 1).toString(),
                  s.nome,
                  formatCPF(s.cpf),
                  s.dataNascimento || '-',
                  s.sexo ? s.sexo.charAt(0).toUpperCase() : '-',
                  pcdText
                ];
              }
            });

            autoTable(doc, {
              startY: currentY,
              head: [headCols],
              body: bodyData,
              theme: 'grid',
              styles: { fontSize: isLandscape ? 6.5 : 7, font: fontName, cellPadding: 1.5 },
              headStyles: { fillColor: [49, 46, 129], textColor: 255, fontStyle: 'bold' },
              margin: { left: 14, right: 14 }
            });

            currentY = (doc as any).lastAutoTable.finalY + 6;
          });
        } else {
          currentY = renderPdfHeader(doc, 'RELATÓRIO CONSOLIDADO UNIFICADO POR SÉRIE / ANO ESCOLAR', orientation, fontName);

          const seriesMap = new Map<string, { order: number; list: StudentRecord[] }>();
          targetStudents.forEach(s => {
            const info = classifyStudentExactYearSeries(s, classes);
            if (!seriesMap.has(info.seriesLabel)) {
              seriesMap.set(info.seriesLabel, { order: info.groupOrder, list: [] });
            }
            seriesMap.get(info.seriesLabel)!.list.push(s);
          });

          const sortedSeries = Array.from(seriesMap.entries()).sort((a, b) => {
            if (a[1].order !== b[1].order) return a[1].order - b[1].order;
            return a[0].localeCompare(b[0], 'pt-BR', { numeric: true });
          });

          sortedSeries.forEach(([seriesLabel, grp]) => {
            const list = sortStudentsBySchoolTurmaName(grp.list);

            if (currentY > (isLandscape ? 170 : 250)) {
              doc.addPage();
              currentY = 15;
            }

            doc.setFont(fontName, 'bold');
            doc.setFontSize(9);
            doc.setTextColor(30, 58, 138);
            doc.setFillColor(238, 242, 255);
            doc.rect(14, currentY, isLandscape ? 269 : 182, 6, 'F');
            doc.text(`SÉRIE / ANO: ${seriesLabel.toUpperCase()} (${list.length} Alunos)`, 16, currentY + 4.5);

            currentY += 8;

            const headCols = isLandscape
              ? ['#', 'Nome do Aluno', 'Escola', 'Turma de Origem', 'CPF', 'Nascimento', 'Sexo', 'Zona', 'PCD']
              : ['#', 'Nome do Aluno', 'Escola', 'Turma', 'Nasc.', 'Sexo', 'PCD'];

            const bodyData = list.map((s, idx) => {
              const pcdText = getCompactPcdPdfLabel(s);

              if (isLandscape) {
                return [
                  (idx + 1).toString(),
                  s.nome,
                  s.schoolName || effectiveSchoolName,
                  s.nomeTurma || '-',
                  formatCPF(s.cpf),
                  s.dataNascimento || '-',
                  s.sexo || '-',
                  s.zonaResidencia || '-',
                  pcdText
                ];
              } else {
                return [
                  (idx + 1).toString(),
                  s.nome,
                  s.schoolName || effectiveSchoolName,
                  s.nomeTurma || '-',
                  s.dataNascimento || '-',
                  s.sexo ? s.sexo.charAt(0).toUpperCase() : '-',
                  pcdText
                ];
              }
            });

            autoTable(doc, {
              startY: currentY,
              head: [headCols],
              body: bodyData,
              theme: 'grid',
              styles: { fontSize: isLandscape ? 6.5 : 7, font: fontName, cellPadding: 1.5 },
              headStyles: { fillColor: [49, 46, 129], textColor: 255, fontStyle: 'bold' },
              margin: { left: 14, right: 14 }
            });

            currentY = (doc as any).lastAutoTable.finalY + 6;
          });
        }

        break;
      }

      case 'etapas': {
        currentY = renderPdfHeader(doc, 'RELATÓRIO POR ETAPA DE ENSINO & SÉRIE/ANO', orientation, fontName);

        const groupsMap = new Map<string, { order: number; list: StudentRecord[] }>();
        targetStudents.forEach(s => {
          const info = classifyStudentExactYearSeries(s, classes);
          if (!groupsMap.has(info.seriesLabel)) {
            groupsMap.set(info.seriesLabel, { order: info.groupOrder, list: [] });
          }
          groupsMap.get(info.seriesLabel)!.list.push(s);
        });

        const sortedEtapas = Array.from(groupsMap.entries()).sort((a, b) => {
          if (a[1].order !== b[1].order) return a[1].order - b[1].order;
          return a[0].localeCompare(b[0], 'pt-BR', { numeric: true });
        });

        sortedEtapas.forEach(([eName, grp]) => {
          const list = sortStudentsBySchoolTurmaName(grp.list);

          if (currentY > (isLandscape ? 170 : 250)) {
            doc.addPage();
            currentY = 15;
          }

          doc.setFont(fontName, 'bold');
          doc.setFontSize(9);
          doc.setTextColor(15, 23, 42);
          doc.setFillColor(241, 245, 249);
          doc.rect(14, currentY, isLandscape ? 269 : 182, 6, 'F');
          doc.text(`ETAPA / SÉRIE: ${eName.toUpperCase()} (${list.length} Alunos)`, 16, currentY + 4.5);

          currentY += 8;

          const headCols = isLandscape
            ? hasMultipleSchools
              ? ['#', 'Nome do Aluno', 'Escola', 'Turma Principal', 'CPF', 'Nascimento', 'Sexo', 'PCD']
              : ['#', 'ID INEP', 'Nome do Aluno', 'Turma Principal', 'CPF', 'Nascimento', 'Sexo', 'PCD']
            : hasMultipleSchools
              ? ['#', 'Nome do Aluno', 'Escola', 'Turma', 'Sexo', 'PCD']
              : ['#', 'Nome do Aluno', 'Turma', 'CPF', 'Sexo', 'PCD'];

          const bodyData = list.map((s, idx) => {
            const pcdText = getCompactPcdPdfLabel(s);

            if (isLandscape) {
              if (hasMultipleSchools) {
                return [
                  (idx + 1).toString(),
                  s.nome,
                  s.schoolName || effectiveSchoolName,
                  s.nomeTurma || '-',
                  formatCPF(s.cpf),
                  s.dataNascimento || '-',
                  s.sexo || '-',
                  pcdText
                ];
              }
              return [
                (idx + 1).toString(),
                (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
                s.nome,
                s.nomeTurma || '-',
                formatCPF(s.cpf),
                s.dataNascimento || '-',
                s.sexo || '-',
                pcdText
              ];
            } else {
              if (hasMultipleSchools) {
                return [
                  (idx + 1).toString(),
                  s.nome,
                  s.schoolName || effectiveSchoolName,
                  s.nomeTurma || '-',
                  s.sexo ? s.sexo.charAt(0).toUpperCase() : '-',
                  pcdText
                ];
              }
              return [
                (idx + 1).toString(),
                s.nome,
                s.nomeTurma || '-',
                formatCPF(s.cpf),
                s.sexo ? s.sexo.charAt(0).toUpperCase() : '-',
                pcdText
              ];
            }
          });

          autoTable(doc, {
            startY: currentY,
            head: [headCols],
            body: bodyData,
            theme: 'grid',
            styles: { fontSize: isLandscape ? 6.5 : 7, font: fontName, cellPadding: 1.5 },
            headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
            margin: { left: 14, right: 14 }
          });

          currentY = (doc as any).lastAutoTable.finalY + 6;
        });

        break;
      }

      case 'escolas': {
        currentY = renderPdfHeader(doc, 'RELATÓRIO CONSOLIDADO AGRUPADO POR ESCOLA', orientation, fontName);

        const groupsMap = new Map<string, StudentRecord[]>();
        targetStudents.forEach(s => {
          const sName = s.schoolName || effectiveSchoolName || 'Escola Não Identificada';
          if (!groupsMap.has(sName)) groupsMap.set(sName, []);
          groupsMap.get(sName)!.push(s);
        });

        const sortedSchoolNames = Array.from(groupsMap.keys()).sort((a, b) => a.localeCompare(b, 'pt-BR'));

        sortedSchoolNames.forEach((sName) => {
          const list = sortStudentsBySchoolTurmaName(groupsMap.get(sName)!);
          const sInep = list[0]?.schoolInep;

          if (currentY > (isLandscape ? 170 : 250)) {
            doc.addPage();
            currentY = 15;
          }

          doc.setFont(fontName, 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(30, 58, 138);
          doc.setFillColor(238, 242, 255);
          doc.rect(14, currentY, isLandscape ? 269 : 182, 6.5, 'F');
          doc.text(`ESCOLA: ${sName.toUpperCase()}${sInep ? ` (INEP: ${sInep})` : ''} (${list.length} Alunos)`, 16, currentY + 4.5);

          currentY += 8.5;

          const headCols = isLandscape 
            ? ['#', 'ID INEP', 'Nome do Aluno', 'Turma / Série', 'CPF', 'Nascimento', 'Sexo', 'PCD']
            : ['#', 'Nome do Aluno', 'Turma / Série', 'CPF', 'Nasc.', 'Sexo'];

          const bodyData = list.map((s, idx) => {
            const pcdText = getCompactPcdPdfLabel(s);

            if (isLandscape) {
              return [
                (idx + 1).toString(),
                (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
                s.nome,
                s.nomeTurma || '-',
                formatCPF(s.cpf),
                s.dataNascimento || '-',
                s.sexo || '-',
                pcdText
              ];
            } else {
              return [
                (idx + 1).toString(),
                s.nome,
                s.nomeTurma || '-',
                formatCPF(s.cpf),
                s.dataNascimento || '-',
                s.sexo ? s.sexo.charAt(0).toUpperCase() : '-'
              ];
            }
          });

          autoTable(doc, {
            startY: currentY,
            head: [headCols],
            body: bodyData,
            theme: 'grid',
            styles: { fontSize: isLandscape ? 6.5 : 7, font: fontName, cellPadding: 1.5 },
            headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
            margin: { left: 14, right: 14 }
          });

          currentY = (doc as any).lastAutoTable.finalY + 6;
        });

        break;
      }

      case 'numerico_series': {
        const numericSummary = buildSeriesNumericSummary(targetStudents, classes);
        const seriesSuffix = effectiveSelectedSeries !== 'TODAS' ? ` — ${effectiveSelectedSeries.toUpperCase()}` : '';
        currentY = renderPdfHeader(
          doc,
          `QUANTITATIVO NUMÉRICO POR SÉRIE / ANO (SÓ NÚMEROS)${seriesSuffix}`,
          orientation,
          fontName
        );

        if (!isLandscape) {
          // Portrait = Vertical Summary Table with Subtotals
          const bodyRows = numericSummary.verticalWithSubtotals.map(r => [
            r.seriesLabel,
            String(r.parcialCount),
            String(r.integralCount),
            String(r.fromMultiCount),
            String(r.pcdCount),
            String(r.totalCount)
          ]);

          autoTable(doc, {
            startY: currentY,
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
                const rowObj = numericSummary.verticalWithSubtotals[data.row.index];
                if (rowObj?.seriesKey === 'total_geral' || rowObj?.seriesKey === 'total_curricular') {
                  data.cell.styles.fontStyle = 'bold';
                  data.cell.styles.fillColor = [219, 234, 254];
                } else if (rowObj?.isSubtotal) {
                  data.cell.styles.fontStyle = 'bold';
                  data.cell.styles.fillColor = [241, 245, 249];
                }
              }
            },
            margin: { left: 14, right: 14 }
          });
        } else {
          // Landscape = Horizontal Consolidated Strip on Top + School x Series Matrix Below
          const ht = numericSummary.horizontalTotals;
          const hasMultiSem = ht.multiSemSerie > 0;
          const hasOut = ht.outras > 0;
          const hasAee = ht.exclusiveAee > 0;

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
            ...(hasMultiSem ? ['Multi*'] : []),
            ...(hasOut ? ['Outras'] : []),
            ...(hasAee ? ['Excl. AEE'] : []),
            'Total'
          ];
          const consBody = [
            'TOTAL CONSOLIDADO',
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
            ...(hasMultiSem ? [String(ht.multiSemSerie)] : []),
            ...(hasOut ? [String(ht.outras)] : []),
            ...(hasAee ? [String(ht.exclusiveAee)] : []),
            String(ht.totalGeral)
          ];

          autoTable(doc, {
            startY: currentY,
            head: [consHead],
            body: [consBody],
            theme: 'grid',
            styles: { fontSize: 7.5, font: fontName, cellPadding: 2, halign: 'center' },
            headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
            columnStyles: {
              0: { halign: 'left', fontStyle: 'bold', cellWidth: 42 },
              [consHead.length - 1]: { fontStyle: 'bold', fillColor: [219, 234, 254] }
            },
            margin: { left: 14, right: 14 }
          });

          const matrixStartY = (doc as any).lastAutoTable.finalY + 6;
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
            ...(hasMultiSem ? ['Multi*'] : []),
            ...(hasOut ? ['Outras'] : []),
            ...(hasAee ? ['AEE'] : []),
            'Total'
          ];
          const mapSchoolRow = (r: typeof ht) => [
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
            ...(hasMultiSem ? [String(r.multiSemSerie)] : []),
            ...(hasOut ? [String(r.outras)] : []),
            ...(hasAee ? [String(r.exclusiveAee)] : []),
            String(r.totalGeral)
          ];
          const matrixBody = [
            ...numericSummary.schoolMatrixRows.map(mapSchoolRow),
            mapSchoolRow({ ...ht, schoolName: 'TOTAL GERAL CONSOLIDADO' })
          ];

          autoTable(doc, {
            startY: matrixStartY,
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
            margin: { left: 14, right: 14 }
          });
        }

        break;
      }
    }

    // Append page numbers
    addPageNumbers(doc, fontName);

    // Save PDF file
    const fileSuffix = `${reportType}_${orientation}_${effectiveSchoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`;
    doc.save(`relatorio_${fileSuffix}`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header Modal */}
        <div className="bg-slate-900 text-white p-5 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-600/30 border border-blue-400/30 flex items-center justify-center text-blue-400">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-white">Centro de Emissão de Relatórios em PDF</h3>
              <p className="text-xs text-slate-400">
                {effectiveSchoolName}{effectiveSchoolInep ? ` (INEP: ${effectiveSchoolInep})` : ''} — Ano Letivo {year}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          
          {/* 1. Orientation Selector */}
          <div className="space-y-2">
            <label className="text-xs font-extrabold text-slate-700 uppercase tracking-wider block">
              1. Orientação da Página no PDF
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setOrientation('portrait')}
                className={`p-3.5 rounded-2xl border-2 flex items-center space-x-3 transition-all cursor-pointer ${
                  orientation === 'portrait'
                    ? 'border-blue-600 bg-blue-50/80 text-blue-900 shadow-xs'
                    : 'border-slate-200 hover:border-slate-300 text-slate-700 bg-slate-50/50'
                }`}
              >
                <div className={`w-8 h-10 border-2 rounded-md flex items-center justify-center text-[10px] font-black ${
                  orientation === 'portrait' ? 'border-blue-600 text-blue-600 bg-white' : 'border-slate-400 text-slate-500'
                }`}>
                  A4
                </div>
                <div className="text-left">
                  <p className="text-xs font-extrabold">Retrato</p>
                  <p className="text-[10px] text-slate-500">Ideal para relatórios gerenciais e leitura formal</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setOrientation('landscape')}
                className={`p-3.5 rounded-2xl border-2 flex items-center space-x-3 transition-all cursor-pointer ${
                  orientation === 'landscape'
                    ? 'border-blue-600 bg-blue-50/80 text-blue-900 shadow-xs'
                    : 'border-slate-200 hover:border-slate-300 text-slate-700 bg-slate-50/50'
                }`}
              >
                <div className={`w-10 h-8 border-2 rounded-md flex items-center justify-center text-[10px] font-black ${
                  orientation === 'landscape' ? 'border-blue-600 text-blue-600 bg-white' : 'border-slate-400 text-slate-500'
                }`}>
                  A4
                </div>
                <div className="text-left">
                  <p className="text-xs font-extrabold">Paisagem</p>
                  <p className="text-[10px] text-slate-500">Ideal para tabelas detalhadas e mais colunas</p>
                </div>
              </button>
            </div>
          </div>

          {/* 2. Report Type Selector */}
          <div className="space-y-2">
            <label className="text-xs font-extrabold text-slate-700 uppercase tracking-wider block">
              2. Selecione o Tipo de Relatório
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              
              {/* Option 1: Geral */}
              <button
                type="button"
                onClick={() => setReportType('geral')}
                className={`p-3 rounded-2xl border text-left flex items-start space-x-3 transition-all cursor-pointer ${
                  reportType === 'geral'
                    ? 'border-blue-600 bg-blue-50/90 ring-2 ring-blue-500/20 text-blue-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-800'
                }`}
              >
                <Users className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold">Relatório Geral Sintético</p>
                  <p className="text-[11px] text-slate-500 leading-tight mt-0.5">Visão global dos alunos, matrículas e turmas</p>
                </div>
              </button>

              {/* Option 2: Educação Especial / PCD / SAEB */}
              <button
                type="button"
                onClick={() => setReportType('especial')}
                className={`p-3 rounded-2xl border text-left flex items-start space-x-3 transition-all cursor-pointer ${
                  reportType === 'especial'
                    ? 'border-purple-600 bg-purple-50/90 ring-2 ring-purple-500/20 text-purple-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-800'
                }`}
              >
                <HeartHandshake className="w-5 h-5 text-purple-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold">Inclusão & Recursos SAEB</p>
                  <p className="text-[11px] text-slate-500 leading-tight mt-0.5">Deficiências/TEA, Transtornos, AEE e Acessibilidade</p>
                </div>
              </button>

              {/* Option 3: Tempo Integral */}
              <button
                type="button"
                onClick={() => setReportType('integral')}
                className={`p-3 rounded-2xl border text-left flex items-start space-x-3 transition-all cursor-pointer ${
                  reportType === 'integral'
                    ? 'border-emerald-600 bg-emerald-50/90 ring-2 ring-emerald-500/20 text-emerald-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-800'
                }`}
              >
                <Clock className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold">Tempo Integral & Atividades Comp.</p>
                  <p className="text-[11px] text-slate-500 leading-tight mt-0.5">Jornada escolar de 35h+ e turmas de reforço</p>
                </div>
              </button>

              {/* Option 4: Transporte Escolar */}
              <button
                type="button"
                onClick={() => setReportType('transporte')}
                className={`p-3 rounded-2xl border text-left flex items-start space-x-3 transition-all cursor-pointer ${
                  reportType === 'transporte'
                    ? 'border-amber-600 bg-amber-50/90 ring-2 ring-amber-500/20 text-amber-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-800'
                }`}
              >
                <Bus className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold">Zona de Residência & Transporte</p>
                  <p className="text-[11px] text-slate-500 leading-tight mt-0.5">Zona Rural/Urbana e uso de veículos</p>
                </div>
              </button>

              {/* Option 5: Agrupado por Turma */}
              <button
                type="button"
                onClick={() => setReportType('turmas')}
                className={`p-3 rounded-2xl border text-left flex items-start space-x-3 transition-all cursor-pointer ${
                  reportType === 'turmas'
                    ? 'border-indigo-600 bg-indigo-50/90 ring-2 ring-indigo-500/20 text-indigo-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-800'
                }`}
              >
                <Layers className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold">Agrupado por Turma / Série</p>
                  <p className="text-[11px] text-slate-500 leading-tight mt-0.5">Listagem dividida por sala e ano escolar</p>
                </div>
              </button>

              {/* Option 6: Demografia & Idade */}
              <button
                type="button"
                onClick={() => setReportType('demografia')}
                className={`p-3 rounded-2xl border text-left flex items-start space-x-3 transition-all cursor-pointer ${
                  reportType === 'demografia'
                    ? 'border-sky-600 bg-sky-50/90 ring-2 ring-sky-500/20 text-sky-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-800'
                }`}
              >
                <Compass className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold">Gênero & Faixa Etária</p>
                  <p className="text-[11px] text-slate-500 leading-tight mt-0.5">Perfil demográfico por sexo e idades</p>
                </div>
              </button>

              {/* Option 7: Por Etapa de Ensino */}
              <button
                type="button"
                onClick={() => setReportType('etapas')}
                className={`p-3 rounded-2xl border text-left flex items-start space-x-3 transition-all cursor-pointer ${
                  reportType === 'etapas'
                    ? 'border-slate-800 bg-slate-100 ring-2 ring-slate-400/20 text-slate-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-800'
                }`}
              >
                <GraduationCap className="w-5 h-5 text-slate-800 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold">Por Etapa de Ensino</p>
                  <p className="text-[11px] text-slate-500 leading-tight mt-0.5">Divisão por Infantil, Fundamental, Médio e EJA</p>
                </div>
              </button>

              {/* Option 8: Por Escola (Consolidado) */}
              <button
                type="button"
                onClick={() => setReportType('escolas')}
                className={`p-3 rounded-2xl border text-left flex items-start space-x-3 transition-all cursor-pointer ${
                  reportType === 'escolas'
                    ? 'border-blue-700 bg-blue-100/90 ring-2 ring-blue-500/20 text-blue-950 font-bold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-800'
                }`}
              >
                <School className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold">Agrupado por Escola (Consolidado)</p>
                  <p className="text-[11px] text-slate-500 leading-tight mt-0.5">Divisão e nome real de cada escola no relatório</p>
                </div>
              </button>

              {/* Option 9: Totais Numéricos por Série/Ano (Só Números) */}
              <button
                type="button"
                onClick={() => setReportType('numerico_series')}
                className={`sm:col-span-2 p-3 rounded-2xl border text-left flex items-start space-x-3 transition-all cursor-pointer ${
                  reportType === 'numerico_series'
                    ? 'border-indigo-700 bg-indigo-50 ring-2 ring-indigo-500/20 text-indigo-950 font-bold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-800'
                }`}
              >
                <BarChart3 className="w-5 h-5 text-indigo-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold">Totais Numéricos por Série / Ano (Só Números — Inclui Multi)</p>
                  <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                    Retrato: quadro Vertical por série (Creche, Pré, 1º ao 9º, EJA) | Paisagem: Horizontal Consolidado + Matriz por Escola
                  </p>
                </div>
              </button>

            </div>
          </div>

          {/* 3. Turma & Série/Ano Filters */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <label className="text-xs font-extrabold text-slate-700 uppercase tracking-wider block">
              3. Recorte de Alunos (Turma e/ou Série/Ano Real)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Filtrar por Série / Ano (inclui alunos de Multi)</span>
                <select
                  value={effectiveSelectedSeries}
                  onChange={(e) => setSelectedSeries(e.target.value)}
                  className="w-full px-3.5 py-2 bg-indigo-50/60 border border-indigo-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="TODAS">Todas as Séries / Anos ({students.length} Alunos)</option>
                  {availableSeries.map(sr => (
                    <option key={sr.label} value={sr.label}>
                      {sr.label} ({sr.count})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Filtrar por Turma / Sala</span>
                <select
                  value={effectiveSelectedTurma}
                  onChange={(e) => setSelectedTurma(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="TODAS">Todas as Turmas ({students.length} Alunos)</option>
                  {availableTurmas.map(t => (
                    <option key={t} value={t}>Turma: {t}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs font-bold text-slate-700 bg-slate-100 px-3.5 py-2 rounded-xl">
              <span>Recorte selecionado para o PDF:</span>
              <span className="text-blue-700 font-black">{targetStudents.length} Alunos</span>
            </div>
          </div>

        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
          >
            Cancelar
          </button>

          <button
            onClick={handleGeneratePDF}
            className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold shadow-md flex items-center space-x-2 transition-all cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Gerar e Baixar PDF ({orientation === 'portrait' ? 'Retrato' : 'Paisagem'})</span>
          </button>
        </div>

      </div>
    </div>
  );
};
