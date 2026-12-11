import React, { useState, useMemo, useEffect } from 'react';
import { SchoolInfo, ReportHeaderConfig } from '../types';
import { fixMojibakeDeep } from '../utils/csvParser';
import {
  generateErrorAnalysisReport,
  generateCrossAuditReport,
  RecordTypeFilter,
  ErrorAnalysisReportResult,
  CrossAuditReportResult
} from '../utils/censoReportAnalyzer';
import {
  X,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Building2,
  Download,
  Filter,
  FileText,
  Sparkles,
  Info
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface CensoAuditReportsModalProps {
  isOpen: boolean;
  onClose: () => void;
  schools: SchoolInfo[];
  selectedYear: string;
  currentSchool?: SchoolInfo;
  headerConfig?: ReportHeaderConfig;
}

export const CensoAuditReportsModal: React.FC<CensoAuditReportsModalProps> = ({
  isOpen,
  onClose,
  schools,
  selectedYear,
  currentSchool,
  headerConfig
}) => {
  const cleanSchools = useMemo(() => fixMojibakeDeep(schools), [schools]);
  const cleanCurrentSchool = useMemo(() => (currentSchool ? fixMojibakeDeep(currentSchool) : undefined), [currentSchool]);

  const isConsolidatedSelection =
    cleanCurrentSchool?.codigoInep === 'REDE_CONSOLIDADA' || cleanCurrentSchool?.codigoInep === 'SELECAO_ESCOLAS';

  const [activeTab, setActiveTab] = useState<'analise_erros' | 'auditoria_cruzada'>('analise_erros');
  const [recordTypeFilter, setRecordTypeFilter] = useState<RecordTypeFilter>('todos');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(
    isConsolidatedSelection ? 'all' : cleanCurrentSchool?.id || 'all'
  );

  // Sync selected school when currentSchool or modal open state changes
  useEffect(() => {
    if (isOpen) {
      setSelectedSchoolId(isConsolidatedSelection ? 'all' : cleanCurrentSchool?.id || 'all');
    }
  }, [isOpen, cleanCurrentSchool?.id, isConsolidatedSelection]);

  const activeSchools = useMemo(() => {
    return selectedSchoolId === 'all' ? cleanSchools : cleanSchools.filter(s => s.id === selectedSchoolId);
  }, [selectedSchoolId, cleanSchools]);

  const targetSchoolForAudit = useMemo(() => {
    if (selectedSchoolId === 'all' && isConsolidatedSelection && cleanCurrentSchool) {
      return cleanCurrentSchool;
    }
    return activeSchools[0] || cleanCurrentSchool || cleanSchools[0];
  }, [selectedSchoolId, isConsolidatedSelection, cleanCurrentSchool, activeSchools, cleanSchools]);

  const errorReport: ErrorAnalysisReportResult = useMemo(
    () => generateErrorAnalysisReport(activeSchools, selectedYear, recordTypeFilter),
    [activeSchools, selectedYear, recordTypeFilter]
  );

  const crossAuditReport: CrossAuditReportResult = useMemo(
    () => generateCrossAuditReport(targetSchoolForAudit, selectedYear),
    [targetSchoolForAudit, selectedYear]
  );

  if (!isOpen) return null;

  // PDF Generator for "Análise de Erros"
  const handleGenerateErrorAnalysisPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';
    const pageHeight = doc.internal.pageSize.getHeight();

    errorReport.escolas.forEach((sch, sIdx) => {
      if (sIdx > 0) doc.addPage();

      // Document Header Band
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, 210, 26, 'F');

      doc.setFont(fontName, 'bold');
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text('DOCUMENTO OFICIAL', 14, 9);
      doc.setFontSize(10.5);
      doc.setTextColor(255, 255, 255);
      doc.text('Relatório de Análise', 196, 9, { align: 'right' });

      doc.setFontSize(13.5);
      doc.text('Análise de Erros — Educacenso', 14, 17);
      doc.setFontSize(7.5);
      doc.setFont(fontName, 'normal');
      doc.setTextColor(203, 213, 225);
      doc.text(
        'Validação de registros para o Censo Escolar. Conferência automática de inconsistências antes do envio ao INEP.',
        14,
        22.5
      );

      let currentY = 31;

      autoTable(doc, {
        startY: currentY,
        head: [['TIPO DE REGISTRO', 'ANALISADO EM', 'ESCOLAS ANALISADAS']],
        body: [[
          errorReport.tipoRegistro.toUpperCase(),
          sch.analisadoEm,
          errorReport.escolasAnalisadasCount.toString()
        ]],
        theme: 'plain',
        styles: { fontSize: 8, font: fontName, cellPadding: 2, textColor: [30, 41, 59] },
        headStyles: { fontSize: 7, fontStyle: 'bold', textColor: [100, 116, 139] },
        margin: { left: 14, right: 14, bottom: 16 }
      });

      currentY = (doc as any).lastAutoTable.finalY + 5;

      // School Block Header
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.rect(14, currentY, 182, 16, 'FD');

      doc.setFont(fontName, 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(15, 23, 42);
      doc.text(sch.schoolName.toUpperCase(), 18, currentY + 6);

      doc.setFontSize(7.8);
      doc.setFont(fontName, 'normal');
      doc.setTextColor(100, 116, 139);
      doc.text(
        `INEP ${sch.codigoInep || '—'}   Censo ${sch.censoYear}   Localização ${sch.localizacao}   Analisado ${sch.analisadoEm}`,
        18,
        currentY + 11.5
      );

      const isClean = sch.errosEncontrados === 0;
      doc.setFont(fontName, 'bold');
      doc.setFontSize(8.5);
      if (isClean) {
        doc.setFillColor(220, 252, 231);
        doc.setTextColor(22, 101, 52);
        doc.rect(150, currentY + 3, 42, 10, 'F');
        doc.text('Sem erros', 171, currentY + 9.2, { align: 'center' });
      } else {
        doc.setFillColor(254, 226, 226);
        doc.setTextColor(153, 27, 27);
        doc.rect(145, currentY + 3, 47, 10, 'F');
        doc.text(`${sch.taxaErroPorcentagem.toFixed(2)}% de erro`, 168.5, currentY + 9.2, { align: 'center' });
      }

      currentY += 20;

      autoTable(doc, {
        startY: currentY,
        body: [[
          `REGISTROS ANALISADOS\n${sch.registrosAnalisados}`,
          `ERROS ENCONTRADOS\n${sch.errosEncontrados}`,
          `TAXA DE ERRO\n${sch.taxaErroPorcentagem.toFixed(2)}%\n${sch.registrosSemProblemas} registros sem problemas`
        ]],
        theme: 'grid',
        styles: { fontSize: 8, font: fontName, cellPadding: 3, halign: 'center' },
        columnStyles: {
          0: { fontStyle: 'bold', textColor: [15, 23, 42] },
          1: { fontStyle: 'bold', textColor: sch.errosEncontrados > 0 ? [185, 28, 28] : [22, 101, 52] },
          2: { fontStyle: 'bold', textColor: [15, 23, 42] }
        },
        margin: { left: 14, right: 14, bottom: 16 }
      });

      currentY = (doc as any).lastAutoTable.finalY + 6;

      if (sch.turmasEscola && sch.turmasEscola.length > 0) {
        if (currentY + 25 > pageHeight - 16) {
          doc.addPage();
          currentY = 16;
        }
        doc.setFont(fontName, 'bold');
        doc.setFontSize(9);
        doc.setTextColor(15, 23, 42);
        doc.text('Turmas da escola', 14, currentY);

        autoTable(doc, {
          startY: currentY + 2,
          head: [['CÓDIGO', 'NOME', 'TIPO', 'ETAPA', 'CARGA', 'ALUNOS', 'JORNADA']],
          body: sch.turmasEscola.map(t => [
            t.codigo,
            t.nome,
            t.tipo,
            t.etapa,
            t.carga,
            t.alunosCount.toString(),
            t.jornada
          ]),
          theme: 'grid',
          styles: { fontSize: 7, font: fontName, cellPadding: 1.5 },
          headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'bold' },
          margin: { left: 14, right: 14, bottom: 16 }
        });

        currentY = (doc as any).lastAutoTable.finalY + 6;
      }

      if (currentY + 18 > pageHeight - 16) {
        doc.addPage();
        currentY = 16;
      }

      doc.setFont(fontName, 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text('Detalhamento das inconsistências', 14, currentY);
      currentY += 5;

      if (sch.gruposInconsistencias.length === 0) {
        doc.setFont(fontName, 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text('Nenhum erro encontrado.', 14, currentY + 2);
      } else {
        sch.gruposInconsistencias.forEach(grp => {
          if (currentY + 22 > pageHeight - 16) {
            doc.addPage();
            currentY = 16;
          }
          doc.setFont(fontName, 'bold');
          doc.setFontSize(8.5);
          if (grp.nivel === 'ERRO') {
            doc.setTextColor(185, 28, 28);
          } else {
            doc.setTextColor(180, 83, 9);
          }
          doc.text(
            `${grp.nivel}: ${grp.titulo} (${grp.ocorrenciasCount} ocorrência${grp.ocorrenciasCount > 1 ? 's' : ''})`,
            14,
            currentY
          );

          autoTable(doc, {
            startY: currentY + 2,
            head: [['LINHA', 'IDENTIFICADOR', 'PROFISSIONAL / ALUNO / TURMA', 'CAMPO', 'VALOR ATUAL → ESPERADO']],
            body: grp.detalhes.map(d => [
              d.linha.toString(),
              d.identificador,
              d.entidadeNome,
              d.campo,
              `${d.valorAtual} → ${d.valorEsperado}`
            ]),
            theme: 'grid',
            styles: { fontSize: 7, font: fontName, cellPadding: 1.5 },
            headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'bold' },
            columnStyles: {
              0: { cellWidth: 12, halign: 'center' },
              1: { cellWidth: 32 },
              2: { cellWidth: 45, fontStyle: 'bold' },
              3: { cellWidth: 32 },
              4: { cellWidth: 61, textColor: grp.nivel === 'ERRO' ? [185, 28, 28] : [180, 83, 9] }
            },
            margin: { left: 14, right: 14, bottom: 16 }
          });

          currentY = (doc as any).lastAutoTable.finalY + 6;
        });
      }
    });

    const totalP = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    for (let i = 1; i <= totalP; i++) {
      doc.setPage(i);
      doc.setFontSize(7.5);
      doc.setFont(fontName, 'normal');
      doc.setTextColor(148, 163, 184);
      doc.text(customFooter || `Documento gerado em ${errorReport.concluidoEm} · Educacenso`, 14, pageHeight - 8);
      doc.text(`Página ${i} de ${totalP}`, 196, pageHeight - 8, { align: 'right' });
    }

    doc.save(`relatorio_analise_erros_educacenso_${selectedYear}.pdf`);
  };

  // PDF Generator for "Auditoria Cruzada"
  const handleGenerateCrossAuditPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';
    const pageHeight = doc.internal.pageSize.getHeight();

    // Header Band
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 210, 26, 'F');

    doc.setFont(fontName, 'bold');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text('DOCUMENTO OFICIAL', 14, 9);
    doc.setFontSize(10.5);
    doc.setTextColor(255, 255, 255);
    doc.text('Relatório de Auditoria Cruzada', 196, 9, { align: 'right' });

    doc.setFontSize(13.5);
    doc.text('Auditoria Cruzada — Educacenso', 14, 17);
    doc.setFontSize(7.5);
    doc.setFont(fontName, 'normal');
    doc.setTextColor(203, 213, 225);
    doc.text(
      `${crossAuditReport.escolaNome} · Censo ${crossAuditReport.censoYear} · Gerado em ${crossAuditReport.geradoEm}`,
      14,
      22.5
    );

    let currentY = 31;

    autoTable(doc, {
      startY: currentY,
      head: [['Turmas', 'Alunos distintos', 'Profissionais distintos', 'Achados']],
      body: [[
        crossAuditReport.totalTurmas.toString(),
        crossAuditReport.alunosDistintosCount.toString(),
        crossAuditReport.profissionaisDistintosCount.toString(),
        crossAuditReport.achadosCount.toString()
      ]],
      theme: 'grid',
      styles: { fontSize: 10, font: fontName, cellPadding: 3, halign: 'center', fontStyle: 'bold' },
      headStyles: { fontSize: 7, fontStyle: 'bold', textColor: [100, 116, 139], fillColor: [248, 250, 252] },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    currentY = (doc as any).lastAutoTable.finalY + 6;

    // Resumo Executivo Box
    doc.setFont(fontName, 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Resumo executivo', 14, currentY);

    doc.setFont(fontName, 'normal');
    doc.setFontSize(8);
    const splitExec = doc.splitTextToSize(crossAuditReport.resumoExecutivo.textoCompleto, 176);
    const execBoxHeight = Math.max(14, splitExec.length * 4.2 + 6);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(14, currentY + 2, 182, execBoxHeight, 'FD');

    doc.setTextColor(51, 65, 85);
    doc.text(splitExec, 17, currentY + 7);

    currentY += execBoxHeight + 7;

    // Tempo Integral Box
    doc.setFont(fontName, 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Tempo integral', 14, currentY);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(14, currentY + 2, 182, 18, 'FD');

    doc.setFont(fontName, 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${crossAuditReport.tempoIntegral.totalIntegralCount} de ${crossAuditReport.tempoIntegral.totalAlunosCount} alunos em tempo integral (35h+/semana, turma regular + atividade complementar, excluindo AEE).`,
      17,
      currentY + 7
    );

    doc.setFont(fontName, 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Por zona de residência do aluno: Rural ${crossAuditReport.tempoIntegral.porZonaRural}   Urbana ${crossAuditReport.tempoIntegral.porZonaUrbana}`,
      17,
      currentY + 11.5
    );
    doc.text(`Localização da escola: ${crossAuditReport.tempoIntegral.localizacaoEscola}`, 17, currentY + 16);

    currentY += 25;

    // Achados e pontos de conferência Table
    doc.setFont(fontName, 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Achados e pontos de conferência', 14, currentY);

    const achadosBody =
      crossAuditReport.achados.length > 0
        ? crossAuditReport.achados.map(a => [
            a.prioridade,
            a.arquivo,
            a.inconsistencia,
            a.turma,
            a.alunoOuProfissional,
            a.evidenciaEAcao
          ])
        : [['—', '—', 'Nenhum achado ou inconsistência relevante encontrado', '—', '—', '—']];

    autoTable(doc, {
      startY: currentY + 2,
      head: [['Prioridade', 'Arquivo', 'Inconsistência', 'Turma', 'Aluno / Profissional', 'Evidência / Ação']],
      body: achadosBody,
      theme: 'grid',
      styles: { fontSize: 7, font: fontName, cellPadding: 1.5 },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 16, fontStyle: 'bold', halign: 'center' },
        1: { cellWidth: 20 },
        2: { cellWidth: 42, fontStyle: 'bold' },
        3: { cellWidth: 28 },
        4: { cellWidth: 28 },
        5: { cellWidth: 48 }
      },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    currentY = (doc as any).lastAutoTable.finalY + 8;

    // Conferências sem problema List
    if (crossAuditReport.conferenciasSemProblemaList.length > 0) {
      if (currentY + 20 > pageHeight - 16) {
        doc.addPage();
        currentY = 16;
      }

      doc.setFont(fontName, 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text('Conferências sem problema', 14, currentY);
      currentY += 5;

      crossAuditReport.conferenciasSemProblemaList.forEach(item => {
        if (currentY > pageHeight - 18) {
          doc.addPage();
          currentY = 16;
        }
        doc.setFont(fontName, 'normal');
        doc.setFontSize(8);
        doc.setTextColor(51, 65, 85);
        doc.text(`•  ${item}`, 18, currentY);
        currentY += 4.5;
      });
    }

    const totalP = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    for (let i = 1; i <= totalP; i++) {
      doc.setPage(i);
      doc.setFontSize(7.5);
      doc.setFont(fontName, 'normal');
      doc.setTextColor(148, 163, 184);
      doc.text(
        customFooter || `${crossAuditReport.escolaNome} · Censo ${crossAuditReport.censoYear} · ${crossAuditReport.geradoEm}`,
        14,
        pageHeight - 8
      );
      doc.text(`Página ${i} de ${totalP}`, 196, pageHeight - 8, { align: 'right' });
    }

    doc.save(
      `relatorio_auditoria_cruzada_${crossAuditReport.escolaNome.toLowerCase().replace(/\s+/g, '_')}_${selectedYear}.pdf`
    );
  };

  const footerMunicipio =
    targetSchoolForAudit?.municipio && targetSchoolForAudit?.uf
      ? `${targetSchoolForAudit.municipio} / ${targetSchoolForAudit.uf}`
      : headerConfig?.line2 || 'Rede Municipal de Ensino';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[92vh]">

        {/* Modal Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-800 gap-3 shrink-0">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-blue-600/30 text-blue-400 rounded-2xl border border-blue-500/30">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-base sm:text-lg font-black leading-tight">Relatórios de Análise & Auditoria — Educacenso</h2>
                <span className="px-2 py-0.5 bg-blue-500/20 text-blue-300 rounded-full text-[10px] font-bold border border-blue-400/30">
                  {selectedYear}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Conferência automática de inconsistências e auditoria cruzada municipal antes do envio ao INEP
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 self-end sm:self-auto">
            <button
              onClick={activeTab === 'analise_erros' ? handleGenerateErrorAnalysisPDF : handleGenerateCrossAuditPDF}
              className="flex items-center space-x-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Baixar PDF Oficial</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs Bar */}
        <div className="bg-slate-100 px-6 pt-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex space-x-2">
            <button
              onClick={() => setActiveTab('analise_erros')}
              className={`flex items-center space-x-2 px-4 py-2.5 rounded-t-2xl text-xs font-bold transition-all border-t border-x cursor-pointer ${
                activeTab === 'analise_erros'
                  ? 'bg-white text-blue-700 border-slate-200 border-b-white -mb-px shadow-2xs'
                  : 'bg-slate-200/60 text-slate-600 hover:bg-slate-200 border-transparent'
              }`}
            >
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span>Análise de Erros (Inconsistências)</span>
            </button>

            <button
              onClick={() => setActiveTab('auditoria_cruzada')}
              className={`flex items-center space-x-2 px-4 py-2.5 rounded-t-2xl text-xs font-bold transition-all border-t border-x cursor-pointer ${
                activeTab === 'auditoria_cruzada'
                  ? 'bg-white text-blue-700 border-slate-200 border-b-white -mb-px shadow-2xs'
                  : 'bg-slate-200/60 text-slate-600 hover:bg-slate-200 border-transparent'
              }`}
            >
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Auditoria Cruzada (Visão Geral)</span>
            </button>
          </div>

          {/* Filters Bar */}
          <div className="flex flex-wrap items-center gap-2 pb-2">
            {activeTab === 'analise_erros' && (
              <div className="flex items-center space-x-1.5 bg-white border border-slate-300 rounded-xl px-2.5 py-1 text-xs">
                <Filter className="w-3.5 h-3.5 text-slate-500" />
                <span className="font-semibold text-slate-600">Registro:</span>
                <select
                  value={recordTypeFilter}
                  onChange={(e) => setRecordTypeFilter(e.target.value as RecordTypeFilter)}
                  className="bg-transparent font-bold text-slate-800 outline-none cursor-pointer"
                >
                  <option value="todos">Todos (Geral)</option>
                  <option value="profissionais">Profissionais</option>
                  <option value="alunos">Alunos</option>
                  <option value="turmas">Turmas</option>
                </select>
              </div>
            )}

            <div className="flex items-center space-x-1.5 bg-white border border-slate-300 rounded-xl px-2.5 py-1 text-xs">
              <Building2 className="w-3.5 h-3.5 text-slate-500" />
              <span className="font-semibold text-slate-600">Escola:</span>
              <select
                value={selectedSchoolId}
                onChange={(e) => setSelectedSchoolId(e.target.value)}
                className="bg-transparent font-bold text-slate-800 outline-none max-w-[220px] truncate cursor-pointer"
              >
                <option value="all">
                  {activeTab === 'auditoria_cruzada' && isConsolidatedSelection
                    ? `Rede Consolidada (${cleanSchools.length} escolas)`
                    : `Todas (${cleanSchools.length} escolas)`}
                </option>
                {cleanSchools.map(s => (
                  <option key={s.id} value={s.id}>{s.nome}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Tab Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 bg-slate-50">

          {/* TAB 1: ANÁLISE DE ERROS */}
          {activeTab === 'analise_erros' && (
            <div className="space-y-6">
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-2xl text-xs text-blue-900 flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Info className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>
                    Exibindo relatório formatado sem identificadores internos. Total de <strong>{errorReport.escolasAnalisadasCount} escola(s)</strong> com dados em {selectedYear}.
                  </span>
                </div>
              </div>

              {errorReport.escolas.length === 0 ? (
                <div className="p-8 bg-white border border-slate-200 rounded-2xl text-center text-xs text-slate-500">
                  Nenhuma escola selecionada possui dados importados para o ano {selectedYear}.
                </div>
              ) : (
                errorReport.escolas.map((sch) => {
                  const isClean = sch.errosEncontrados === 0;

                  return (
                    <div key={sch.schoolId} className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden space-y-4 p-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 gap-2">
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900 uppercase tracking-wide">
                            {sch.schoolName}
                          </h3>
                          <p className="text-xs text-slate-500 mt-0.5">
                            INEP: <strong className="text-slate-700">{sch.codigoInep || '—'}</strong> · Censo {sch.censoYear} · Localização: <strong className="text-slate-700">{sch.localizacao}</strong> · Analisado em {sch.analisadoEm}
                          </p>
                        </div>

                        <div className="self-start sm:self-auto">
                          {isClean ? (
                            <span className="inline-flex items-center space-x-1.5 px-3 py-1 bg-emerald-100 text-emerald-800 rounded-xl text-xs font-black">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                              <span>Sem erros (0,00%)</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center space-x-1.5 px-3 py-1 bg-rose-100 text-rose-900 rounded-xl text-xs font-black">
                              <AlertTriangle className="w-4 h-4 text-rose-600" />
                              <span>{sch.taxaErroPorcentagem.toFixed(2)}% de erro</span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center">
                          <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">REGISTROS ANALISADOS</p>
                          <p className="text-xl font-black text-slate-900">{sch.registrosAnalisados}</p>
                        </div>

                        <div className="p-3 bg-rose-50/70 border border-rose-200 rounded-xl text-center">
                          <p className="text-[10px] uppercase font-bold text-rose-700 tracking-wider">ERROS ENCONTRADOS</p>
                          <p className="text-xl font-black text-rose-700">{sch.errosEncontrados}</p>
                        </div>

                        <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-center">
                          <p className="text-[10px] uppercase font-bold text-amber-800 tracking-wider">TAXA DE ERRO</p>
                          <p className="text-xl font-black text-amber-800">{sch.taxaErroPorcentagem.toFixed(2)}%</p>
                        </div>

                        <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl text-center">
                          <p className="text-[10px] uppercase font-bold text-emerald-800 tracking-wider">SEM PROBLEMAS</p>
                          <p className="text-xl font-black text-emerald-800">{sch.registrosSemProblemas}</p>
                        </div>
                      </div>

                      {sch.distribuicaoErros.length > 0 && (
                        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                          <h4 className="text-xs font-extrabold uppercase text-slate-700 tracking-wider">
                            Distribuição e Ocorrências por Tipo
                          </h4>

                          <div className="space-y-2">
                            {sch.distribuicaoErros.map((dist, idx) => (
                              <div key={idx} className="space-y-1">
                                <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                                  <span className="truncate">{dist.tipoTitulo}</span>
                                  <span className="shrink-0 text-slate-600">{dist.count} ({dist.percentage}%)</span>
                                </div>
                                <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                                  <div
                                    className="bg-blue-600 h-2 rounded-full transition-all"
                                    style={{ width: `${dist.percentage}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="space-y-3">
                        <h4 className="text-xs font-extrabold uppercase text-slate-800 tracking-wider">
                          Detalhamento das inconsistências
                        </h4>

                        {sch.gruposInconsistencias.length === 0 ? (
                          <p className="text-xs text-slate-500 italic p-3 bg-slate-50 rounded-xl border border-slate-200 text-center">
                            Nenhum erro ou inconsistência encontrado para esta escola.
                          </p>
                        ) : (
                          sch.gruposInconsistencias.map((grp) => (
                            <div key={grp.codigo} className="border border-slate-200 rounded-xl overflow-hidden space-y-2 bg-white">
                              <div className={`px-3 py-2 text-xs font-bold flex items-center justify-between ${
                                grp.nivel === 'ERRO' ? 'bg-rose-100 text-rose-900 border-b border-rose-200' : 'bg-amber-100 text-amber-900 border-b border-amber-200'
                              }`}>
                                <div className="flex items-center space-x-1.5">
                                  <span className="px-1.5 py-0.5 rounded-md bg-white text-[10px] uppercase font-black tracking-wider shadow-2xs">
                                    {grp.nivel}
                                  </span>
                                  <span className="font-extrabold">{grp.titulo}</span>
                                </div>
                                <span className="text-[11px] font-semibold">{grp.ocorrenciasCount} ocorrência(s)</span>
                              </div>

                              <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 text-[11px]">
                                    <tr>
                                      <th className="py-1.5 px-3">LINHA</th>
                                      <th className="py-1.5 px-3">IDENTIFICADOR</th>
                                      <th className="py-1.5 px-3">PROFISSIONAL / ALUNO / TURMA</th>
                                      <th className="py-1.5 px-3">CAMPO</th>
                                      <th className="py-1.5 px-3">VALOR ATUAL → ESPERADO</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 text-[11px]">
                                    {grp.detalhes.map((d) => (
                                      <tr key={d.linha} className="hover:bg-slate-50">
                                        <td className="py-2 px-3 font-mono font-bold text-slate-500 text-center">{d.linha}</td>
                                        <td className="py-2 px-3 font-mono text-slate-700">{d.identificador}</td>
                                        <td className="py-2 px-3 font-bold text-slate-900">{d.entidadeNome}</td>
                                        <td className="py-2 px-3 text-slate-600">{d.campo}</td>
                                        <td className="py-2 px-3">
                                          <div className="text-rose-700 font-semibold leading-tight">
                                            <span>{d.valorAtual}</span>
                                            <span className="mx-1 text-slate-400">→</span>
                                            <strong className="text-emerald-700 font-bold">{d.valorEsperado}</strong>
                                          </div>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 2: AUDITORIA CRUZADA */}
          {activeTab === 'auditoria_cruzada' && (
            <div className="space-y-6">
              <div className="bg-white p-5 border border-slate-200 rounded-2xl shadow-2xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Auditoria Cruzada — Educacenso ({crossAuditReport.escolaNome})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Censo {crossAuditReport.censoYear} · Gerado em {crossAuditReport.geradoEm}
                    </p>
                  </div>
                  <button
                    onClick={handleGenerateCrossAuditPDF}
                    className="flex items-center space-x-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>PDF Auditoria Cruzada</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center">
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">TURMAS</p>
                    <p className="text-2xl font-black text-slate-900">{crossAuditReport.totalTurmas}</p>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center">
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">ALUNOS DISTINTOS</p>
                    <p className="text-2xl font-black text-slate-900">{crossAuditReport.alunosDistintosCount}</p>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center">
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">PROFISSIONAIS DISTINTOS</p>
                    <p className="text-2xl font-black text-slate-900">{crossAuditReport.profissionaisDistintosCount}</p>
                  </div>

                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-center">
                    <p className="text-[10px] font-bold text-rose-700 uppercase tracking-wider">ACHADOS</p>
                    <p className="text-2xl font-black text-rose-700">{crossAuditReport.achadosCount}</p>
                  </div>
                </div>
              </div>

              <div className="bg-white p-5 border border-slate-200 rounded-2xl shadow-2xs space-y-2">
                <h4 className="text-xs font-extrabold uppercase text-slate-800 tracking-wider flex items-center space-x-1.5">
                  <FileText className="w-4 h-4 text-blue-600" />
                  <span>Resumo executivo</span>
                </h4>
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 leading-relaxed font-medium">
                  {crossAuditReport.resumoExecutivo.textoCompleto}
                </div>
              </div>

              <div className="bg-white p-5 border border-slate-200 rounded-2xl shadow-2xs space-y-2">
                <h4 className="text-xs font-extrabold uppercase text-slate-800 tracking-wider flex items-center space-x-1.5">
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  <span>Tempo integral</span>
                </h4>
                <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-blue-950 space-y-1">
                  <p className="font-extrabold text-sm text-blue-900">
                    {crossAuditReport.tempoIntegral.totalIntegralCount} de {crossAuditReport.tempoIntegral.totalAlunosCount} alunos em tempo integral (≥35h/semana, turma regular + atividade complementar, excluindo AEE).
                  </p>
                  <p className="text-blue-800">
                    Por zona de residência do aluno: Rural <strong>{crossAuditReport.tempoIntegral.porZonaRural}</strong> · Urbana <strong>{crossAuditReport.tempoIntegral.porZonaUrbana}</strong>
                  </p>
                  <p className="text-blue-800">
                    Localização da escola: <strong>{crossAuditReport.tempoIntegral.localizacaoEscola}</strong>
                  </p>
                </div>
              </div>

              <div className="bg-white p-5 border border-slate-200 rounded-2xl shadow-2xs space-y-3">
                <h4 className="text-xs font-extrabold uppercase text-slate-800 tracking-wider flex items-center space-x-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  <span>Achados e pontos de conferência</span>
                </h4>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-900 text-white font-bold border-b border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">Prioridade</th>
                        <th className="py-2.5 px-3">Arquivo</th>
                        <th className="py-2.5 px-3">Inconsistência</th>
                        <th className="py-2.5 px-3">Turma</th>
                        <th className="py-2.5 px-3">Aluno / Profissional</th>
                        <th className="py-2.5 px-3">Evidência / Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {crossAuditReport.achados.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-4 text-center text-slate-500 italic">
                            Nenhum achado ou inconsistência relevante encontrado.
                          </td>
                        </tr>
                      ) : (
                        crossAuditReport.achados.map((a, idx) => (
                          <tr key={idx} className="hover:bg-slate-50">
                            <td className="py-2 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                  a.prioridade === 'ALTA'
                                    ? 'bg-rose-100 text-rose-800'
                                    : a.prioridade === 'MÉDIA'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-sky-100 text-sky-800'
                                }`}
                              >
                                {a.prioridade}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-slate-700 font-semibold">{a.arquivo}</td>
                            <td className="py-2 px-3 font-bold text-slate-900">{a.inconsistencia}</td>
                            <td className="py-2 px-3 text-slate-700 font-mono text-[11px]">{a.turma}</td>
                            <td className="py-2 px-3 text-slate-800 font-medium">{a.alunoOuProfissional}</td>
                            <td className="py-2 px-3 text-slate-600 text-[11px] leading-relaxed">{a.evidenciaEAcao}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white p-5 border border-slate-200 rounded-2xl shadow-2xs space-y-3">
                <h4 className="text-xs font-extrabold uppercase text-slate-800 tracking-wider flex items-center space-x-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Conferências sem problema ({crossAuditReport.conferenciasSemProblemaList.length})</span>
                </h4>

                {crossAuditReport.conferenciasSemProblemaList.length === 0 ? (
                  <p className="text-xs text-slate-500 italic">Todas as conferências apresentaram apontamentos acima para revisão.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-800 font-medium p-4 bg-emerald-50/50 border border-emerald-200 rounded-xl">
                    {crossAuditReport.conferenciasSemProblemaList.map((item, idx) => (
                      <div key={idx} className="flex items-center space-x-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 bg-slate-100 border-t border-slate-200 flex items-center justify-between shrink-0">
          <p className="text-xs text-slate-500 font-medium">
            Sistema Educacenso · {footerMunicipio}
          </p>
          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl text-xs transition cursor-pointer"
          >
            Fechar Relatórios
          </button>
        </div>

      </div>
    </div>
  );
};
