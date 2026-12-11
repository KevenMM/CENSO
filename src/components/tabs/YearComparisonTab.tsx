import React, { useState, useMemo, useEffect } from 'react';
import { ReportHeaderConfig, SchoolInfo } from '../../types';
import { fixMojibake } from '../../utils/csvParser';
import {
  getAvailableComparisonYears,
  buildYearComparisonSummary,
  ComparisonMetricRow
} from '../../utils/yearComparisonUtils';
import {
  GitCompare,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  ArrowLeftRight,
  FileText,
  FileSpreadsheet,
  FileType,
  Clock
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from 'recharts';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';

interface YearComparisonTabProps {
  school: SchoolInfo;
  headerConfig?: ReportHeaderConfig;
}

export const YearComparisonTab: React.FC<YearComparisonTabProps> = ({ school, headerConfig }) => {
  const schoolName = useMemo(() => fixMojibake(school?.nome || 'Escola'), [school?.nome]);
  const years = useMemo(() => getAvailableComparisonYears(school), [school]);

  const [selectedYr1, setSelectedYr1] = useState<string>(() =>
    years.length >= 2 ? years[years.length - 2] : years[0] || ''
  );
  const [selectedYr2, setSelectedYr2] = useState<string>(() =>
    years.length >= 2 ? years[years.length - 1] : years[0] || ''
  );
  const [chartMode, setChartMode] = useState<'indicadores' | 'etapas'>('indicadores');

  useEffect(() => {
    if (years.length === 0) {
      setSelectedYr1('');
      setSelectedYr2('');
      return;
    }
    if (years.length === 1) {
      setSelectedYr1(years[0]);
      setSelectedYr2(years[0]);
      return;
    }
    if (!years.includes(selectedYr1) || !years.includes(selectedYr2) || selectedYr1 === selectedYr2) {
      setSelectedYr1(years[years.length - 2]);
      setSelectedYr2(years[years.length - 1]);
    }
  }, [years]);

  const yr1 = years.includes(selectedYr1) ? selectedYr1 : years[0] || '';
  const yr2 = years.includes(selectedYr2) ? selectedYr2 : years[years.length - 1] || '';

  const comparison = useMemo(
    () => (yr1 && yr2 ? buildYearComparisonSummary(school, yr1, yr2) : null),
    [school, yr1, yr2]
  );

  if (years.length < 2 || !comparison) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-800 space-y-3 shadow-xs">
        <GitCompare className="w-10 h-10 text-slate-400 mx-auto" />
        <h3 className="text-base font-bold text-slate-900">Comparação Multianual</h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Para realizar a comparação de evolução, importe ou cadastre dados válidos (com alunos, turmas ou professores) de pelo menos 2 anos letivos (ex: 2025 e 2026) para esta unidade/seleção.
        </p>
      </div>
    );
  }

  const { snapshotA: sA, snapshotB: sB, rows } = comparison;

  const chartDataIndicadores = [
    { metrica: 'Alunos Únicos', [yr1]: sA.totalStudents, [yr2]: sB.totalStudents },
    { metrica: 'Integral 35h+', [yr1]: sA.integralStudents, [yr2]: sB.integralStudents },
    { metrica: 'Atend. AEE', [yr1]: sA.aeeStudents, [yr2]: sB.aeeStudents },
    { metrica: 'Transporte', [yr1]: sA.transportStudents, [yr2]: sB.transportStudents },
    { metrica: 'Profissionais', [yr1]: sA.teachersUnique, [yr2]: sB.teachersUnique },
    { metrica: 'Turmas Ativas', [yr1]: sA.activeClasses, [yr2]: sB.activeClasses }
  ];

  const chartDataEtapas = [
    { metrica: 'Creche', [yr1]: sA.creche, [yr2]: sB.creche },
    { metrica: 'Pré-escola', [yr1]: sA.preEscola, [yr2]: sB.preEscola },
    { metrica: 'Fund. Iniciais', [yr1]: sA.anosIniciais, [yr2]: sB.anosIniciais },
    { metrica: 'Fund. Finais', [yr1]: sA.anosFinais, [yr2]: sB.anosFinais },
    { metrica: 'EJA', [yr1]: sA.eja, [yr2]: sB.eja },
    { metrica: 'Ativ. Compl.', [yr1]: sA.complementarStudents, [yr2]: sB.complementarStudents }
  ];

  const activeChartData = chartMode === 'indicadores' ? chartDataIndicadores : chartDataEtapas;

  const renderDiffBadge = (
    diff: number,
    pctLabel: string,
    positiveClass = 'bg-emerald-50 text-emerald-700 border-emerald-200',
    negativeClass = 'bg-rose-50 text-rose-700 border-rose-200'
  ) => {
    if (diff === 0) {
      return (
        <div className="px-2.5 py-1.5 rounded-xl flex items-center space-x-1 text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
          <Minus className="w-3.5 h-3.5" />
          <span>0 (0,0%)</span>
        </div>
      );
    }
    const isPos = diff > 0;
    return (
      <div
        className={`px-2.5 py-1.5 rounded-xl flex items-center space-x-1 text-xs font-bold border ${
          isPos ? positiveClass : negativeClass
        }`}
      >
        {isPos ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
        <span>{isPos ? `+${diff}` : diff}</span>
        <span className="text-[10px] opacity-80">({pctLabel})</span>
      </div>
    );
  };

  const getRowPctLabel = (row: ComparisonMetricRow) => {
    if (row.diff === 0) return '0,0%';
    return row.pctLabel;
  };

  const handleExportExcel = () => {
    const data = rows.map(r => ({
      Categoria: r.category,
      'Etapa / Indicador': r.label,
      [`Ano ${yr1}`]: r.countA,
      [`Ano ${yr2}`]: r.countB,
      Diferença: r.diff > 0 ? `+${r.diff}` : r.diff,
      'Variação (%)': getRowPctLabel(r)
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Comparacao_${yr1}_vs_${yr2}`);
    XLSX.writeFile(wb, `comparativo_censo_${yr1}_vs_${yr2}.xlsx`);
  };

  const handleExportCSV = () => {
    const data = rows.map(r => ({
      Categoria: r.category,
      Indicador: r.label,
      [`Ano_${yr1}`]: r.countA,
      [`Ano_${yr2}`]: r.countB,
      Diferenca: r.diff,
      Variacao_Pct: getRowPctLabel(r)
    }));
    const csv = Papa.unparse(data, { delimiter: ';', header: true });
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `comparativo_censo_${yr1}_vs_${yr2}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';
    const pageWidth = doc.internal.pageSize.getWidth();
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
    doc.text(headerConfig?.line4 || `CENSO ESCOLAR — COMPARATIVO ${yr1} × ${yr2}`, centerX, startY + 12.9, { align: 'center' });
    doc.setTextColor(15, 23, 42);
    doc.text((headerConfig?.line5 || '').trim() || schoolName, centerX, startY + 17.2, { align: 'center' });
    startY += 21;

    doc.setFillColor(30, 58, 138);
    doc.rect(14, startY, pageWidth - 28, 8.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9.5);
    doc.text(`ANÁLISE COMPARATIVA MULTIANUAL (${yr1} VS ${yr2})`, centerX, startY + 5.7, { align: 'center' });

    autoTable(doc, {
      startY: startY + 12,
      head: [['Categoria', 'Indicador / Etapa', `Ano ${yr1}`, `Ano ${yr2}`, 'Diferença', 'Variação']],
      body: rows.map(r => [
        r.category,
        r.label,
        r.countA.toLocaleString('pt-BR'),
        r.countB.toLocaleString('pt-BR'),
        r.diff > 0 ? `+${r.diff}` : String(r.diff),
        getRowPctLabel(r)
      ]),
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
      columnStyles: {
        2: { halign: 'right' },
        3: { halign: 'right', fontStyle: 'bold' },
        4: { halign: 'right' },
        5: { halign: 'right' }
      },
      didParseCell: data => {
        if (data.section === 'body' && data.row.index === 0) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [239, 246, 255];
        }
      },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    if (headerConfig?.showSignaturesInPdf !== false && headerConfig?.signatures?.length) {
      const sigs = headerConfig.signatures;
      const ph = doc.internal.pageSize.getHeight();
      let sigY = ((doc as any).lastAutoTable?.finalY || 60) + 18;
      if (sigY + 24 > ph - 16) {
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
    }

    const totalPages = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    const footerSchool = (headerConfig?.line5 || '').trim() || schoolName;
    const footerLabel = customFooter || `Comparativo Censo Escolar ${yr1} × ${yr2} — ${footerSchool}`;
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      const ph = doc.internal.pageSize.getHeight();
      doc.setFont(fontName, 'normal');
      doc.setFontSize(7);
      doc.setTextColor(148, 163, 184);
      doc.line(14, ph - 10, pageWidth - 14, ph - 10);
      doc.text(footerLabel, 14, ph - 6);
      doc.text(`Página ${i} de ${totalPages}`, pageWidth - 14, ph - 6, { align: 'right' });
    }

    doc.save(`comparativo_censo_${yr1}_vs_${yr2}.pdf`);
  };

  const stPct = rows.find(r => r.key === 'totalStudents')?.pctLabel || '0,0%';
  const intDiff = sB.integralStudents - sA.integralStudents;
  const intPct = rows.find(r => r.key === 'integralStudents')?.pctLabel || '0,0%';
  const aeeDiff = sB.aeeStudents - sA.aeeStudents;
  const aeePct = rows.find(r => r.key === 'aeeStudents')?.pctLabel || '0,0%';
  const trDiff = sB.transportStudents - sA.transportStudents;
  const trPct = rows.find(r => r.key === 'transportStudents')?.pctLabel || '0,0%';
  const profDiff = sB.teachersUnique - sA.teachersUnique;
  const profPct = rows.find(r => r.key === 'teachersUnique')?.pctLabel || '0,0%';

  return (
    <div className="space-y-6">
      {/* Header & Year Selectors */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <GitCompare className="w-5 h-5 text-indigo-600" />
            <h2 className="text-base font-extrabold text-slate-900">
              Análise Comparativa: Ano {yr1} vs Ano {yr2}
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Evolução real de matrículas, etapas de ensino, Tempo Integral 35h+, AEE, transporte e equipe em{' '}
            <strong className="text-slate-700">{schoolName}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl p-1.5 text-xs">
            <label className="text-[11px] font-bold text-slate-500 pl-1.5">Base:</label>
            <select
              value={yr1}
              onChange={(e) => setSelectedYr1(e.target.value)}
              className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-extrabold text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {years.map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setSelectedYr1(yr2);
                setSelectedYr2(yr1);
              }}
              className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 transition cursor-pointer"
              title="Inverter anos comparados"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
            </button>

            <label className="text-[11px] font-bold text-slate-500">Comparado:</label>
            <select
              value={yr2}
              onChange={(e) => setSelectedYr2(e.target.value)}
              className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-extrabold text-indigo-700 cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {years.map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleExportPDF}
            className="flex items-center space-x-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold transition cursor-pointer shadow-xs"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="flex items-center space-x-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold transition cursor-pointer shadow-xs"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center space-x-1.5 px-3 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-extrabold transition cursor-pointer shadow-xs"
          >
            <FileType className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Comparison Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Alunos Evolution */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase">Matrículas Únicas</span>
          <div className="mt-2 flex items-center justify-between gap-2">
            <div>
              <p className="text-xs text-slate-500">{yr1}: <strong className="text-slate-800">{sA.totalStudents}</strong></p>
              <p className="text-lg font-extrabold text-slate-900">{yr2}: {sB.totalStudents}</p>
            </div>
            {renderDiffBadge(sB.totalStudents - sA.totalStudents, stPct)}
          </div>
        </div>

        {/* Integral 35h+ Evolution */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs">
          <div className="flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-emerald-600" />
            <span className="text-[11px] font-bold text-slate-500 uppercase">Tempo Integral (35h+)</span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <div>
              <p className="text-xs text-slate-500">{yr1}: <strong className="text-slate-800">{sA.integralStudents}</strong></p>
              <p className="text-lg font-extrabold text-emerald-700">{yr2}: {sB.integralStudents}</p>
            </div>
            {renderDiffBadge(intDiff, intPct)}
          </div>
        </div>

        {/* AEE Evolution */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase">Alunos em AEE</span>
          <div className="mt-2 flex items-center justify-between gap-2">
            <div>
              <p className="text-xs text-slate-500">{yr1}: <strong className="text-slate-800">{sA.aeeStudents}</strong></p>
              <p className="text-lg font-extrabold text-purple-700">{yr2}: {sB.aeeStudents}</p>
            </div>
            {renderDiffBadge(
              aeeDiff,
              aeePct,
              'bg-purple-50 text-purple-700 border-purple-200',
              'bg-slate-100 text-slate-700 border-slate-200'
            )}
          </div>
        </div>

        {/* Transport Evolution */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase">Transporte Escolar</span>
          <div className="mt-2 flex items-center justify-between gap-2">
            <div>
              <p className="text-xs text-slate-500">{yr1}: <strong className="text-slate-800">{sA.transportStudents}</strong></p>
              <p className="text-lg font-extrabold text-amber-700">{yr2}: {sB.transportStudents}</p>
            </div>
            {renderDiffBadge(
              trDiff,
              trPct,
              'bg-amber-50 text-amber-800 border-amber-200',
              'bg-slate-100 text-slate-700 border-slate-200'
            )}
          </div>
        </div>

        {/* Teachers Evolution */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase">Profissionais (CPF Único)</span>
          <div className="mt-2 flex items-center justify-between gap-2">
            <div>
              <p className="text-xs text-slate-500">{yr1}: <strong className="text-slate-800">{sA.teachersUnique}</strong></p>
              <p className="text-lg font-extrabold text-blue-700">{yr2}: {sB.teachersUnique}</p>
              {(sA.teachersBySchool !== sA.teachersUnique || sB.teachersBySchool !== sB.teachersUnique) && (
                <p className="text-[10px] text-slate-400 font-semibold mt-0.5">
                  Por escola: {sA.teachersBySchool} → {sB.teachersBySchool}
                </p>
              )}
            </div>
            {renderDiffBadge(
              profDiff,
              profPct,
              'bg-blue-50 text-blue-700 border-blue-200',
              'bg-rose-50 text-rose-700 border-rose-200'
            )}
          </div>
        </div>
      </div>

      {/* Comparison Chart */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h3 className="text-sm font-bold text-slate-900">
            Gráfico de Comparação Lado a Lado ({yr1} vs {yr2})
          </h3>
          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs self-start">
            <button
              type="button"
              onClick={() => setChartMode('indicadores')}
              className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer ${
                chartMode === 'indicadores' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Indicadores Gerais
            </button>
            <button
              type="button"
              onClick={() => setChartMode('etapas')}
              className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer ${
                chartMode === 'etapas' ? 'bg-indigo-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Por Etapa de Ensino
            </button>
          </div>
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={activeChartData} margin={{ top: 16, right: 24, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="metrica" stroke="#64748b" fontSize={11} />
              <YAxis stroke="#64748b" fontSize={11} width={48} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#ffffff',
                  borderColor: '#e2e8f0',
                  borderRadius: '12px',
                  fontSize: '12px',
                  color: '#0f172a'
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey={yr1} fill="#6366f1" radius={[4, 4, 0, 0]} name={`Ano ${yr1}`} />
              <Bar dataKey={yr2} fill="#10b981" radius={[4, 4, 0, 0]} name={`Ano ${yr2}`} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Detailed Stage & Metric Comparison Table */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900">
            Quadro Comparativo Completo por Etapa e Indicador ({yr1} × {yr2})
          </h3>
          <span className="text-[11px] font-semibold text-slate-500">
            Diferença = {yr2} − {yr1}
          </span>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-900 text-white uppercase text-[11px] font-extrabold">
                <th className="py-2.5 px-4">Categoria</th>
                <th className="py-2.5 px-4">Etapa / Indicador</th>
                <th className="py-2.5 px-4 text-right">Ano {yr1}</th>
                <th className="py-2.5 px-4 text-right">Ano {yr2}</th>
                <th className="py-2.5 px-4 text-right">Diferença</th>
                <th className="py-2.5 px-4 text-right">Variação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.map((r, idx) => (
                <tr
                  key={r.key}
                  className={idx === 0 ? 'bg-blue-50/70 font-bold text-slate-950' : 'hover:bg-slate-50 transition-colors'}
                >
                  <td className="py-2.5 px-4 text-slate-500 font-semibold">{r.category}</td>
                  <td className="py-2.5 px-4 font-bold text-slate-900">{r.label}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums text-slate-700">{r.countA.toLocaleString('pt-BR')}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums font-extrabold text-slate-900">
                    {r.countB.toLocaleString('pt-BR')}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums font-bold">
                    <span
                      className={
                        r.diff > 0
                          ? 'text-emerald-700'
                          : r.diff < 0
                          ? 'text-rose-700'
                          : 'text-slate-400'
                      }
                    >
                      {r.diff > 0 ? `+${r.diff}` : r.diff}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        r.diff > 0
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : r.diff < 0
                          ? 'bg-rose-50 text-rose-800 border border-rose-200'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {getRowPctLabel(r)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
