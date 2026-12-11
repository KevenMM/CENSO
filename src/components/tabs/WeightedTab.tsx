import React, { useState, useMemo, useEffect } from 'react';
import { SchoolDataset, ReportHeaderConfig } from '../../types';
import { fixMojibake, fixMojibakeDeep } from '../../utils/csvParser';
import {
  FINANCIAL_YEAR_PRESETS,
  HISTORICAL_PORTO_DE_PEDRAS_CENSO,
  DEFAULT_FUNDEB_CATEGORIES,
  categorizeDatasetForFundeb,
  FinancialYearData,
  HistoricalCensoData,
  CategoryPonderacao
} from '../../utils/fundebUtils';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import {
  Calculator,
  TrendingUp,
  DollarSign,
  Users,
  HelpCircle,
  Printer,
  Settings2,
  Sparkles,
  Award,
  Clock,
  HeartHandshake,
  ChevronDown,
  ChevronUp,
  Info,
  CheckCircle2,
  FileText,
  FileSpreadsheet
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, PieChart, Pie, Cell } from 'recharts';

export { FINANCIAL_YEAR_PRESETS, HISTORICAL_PORTO_DE_PEDRAS_CENSO };
export type { FinancialYearData, HistoricalCensoData, CategoryPonderacao };

interface WeightedTabProps {
  dataset: SchoolDataset;
  schoolName: string;
  year: string;
  headerConfig?: ReportHeaderConfig;
}

const DEFAULT_CATEGORIES = DEFAULT_FUNDEB_CATEGORIES;
const COLORS = ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899', '#6366F1', '#14B8A6', '#F97316'];

export const WeightedTab: React.FC<WeightedTabProps> = ({
  dataset: rawDataset,
  schoolName: rawSchoolName,
  year,
  headerConfig
}) => {
  const dataset = useMemo(() => fixMojibakeDeep(rawDataset), [rawDataset]);
  const schoolName = useMemo(() => fixMojibake(rawSchoolName), [rawSchoolName]);

  // Financial Repasse Year selection (2021 to 2027)
  const censoYearNum = parseInt(year, 10) || 2026;
  const targetFinYearForCenso = (censoYearNum + 1).toString();
  const initialFinYear = FINANCIAL_YEAR_PRESETS[targetFinYearForCenso] ? targetFinYearForCenso : '2026';

  const [selectedFinYear, setSelectedFinYear] = useState<string>(initialFinYear);
  const financialYear = selectedFinYear;

  const currentFinData = FINANCIAL_YEAR_PRESETS[selectedFinYear] || FINANCIAL_YEAR_PRESETS['2026'];

  // State for selected VAAF / VAAT / VAAR values
  const [customVaaf, setCustomVaaf] = useState<number>(currentFinData.vaaf);
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>(selectedFinYear);
  const [includeVaat, setIncludeVaat] = useState<boolean>(true);
  const [vaatValue, setVaatValue] = useState<number>(currentFinData.vaat);
  const [includeVaar, setIncludeVaar] = useState<boolean>(true);
  const [vaarValue, setVaarValue] = useState<number>(currentFinData.vaar);

  // Toggle for Multi-Year table: historical Censo baseline vs current real enrollments across all portarias
  const [useHistoricalEnrollments, setUseHistoricalEnrollments] = useState<boolean>(true);

  const handleSelectFinancialYear = (newFinYear: string) => {
    setSelectedFinYear(newFinYear);
    setSelectedPresetKey(newFinYear);
    const data = FINANCIAL_YEAR_PRESETS[newFinYear];
    if (data) {
      setCustomVaaf(data.vaaf);
      setVaatValue(data.vaat);
      setVaarValue(data.vaar);
    }
  };

  // Sync financial year when Censo year prop changes
  useEffect(() => {
    const yrNum = parseInt(year, 10) || 2026;
    const mappedFinYear = (yrNum + 1).toString();
    if (FINANCIAL_YEAR_PRESETS[mappedFinYear]) {
      handleSelectFinancialYear(mappedFinYear);
    }
  }, [year]);

  // Total Effective Rate per Weighted Student (VAAF + VAAT + VAAR)
  const effectiveVaafTotal = useMemo(() => {
    return customVaaf + (includeVaat ? vaatValue : 0) + (includeVaar ? vaarValue : 0);
  }, [customVaaf, includeVaat, vaatValue, includeVaar, vaarValue]);

  // State for customizable factors
  const [customFactors, setCustomFactors] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    DEFAULT_CATEGORIES.forEach(cat => {
      initial[cat.id] = cat.fatorPadrao;
    });
    return initial;
  });

  // State for Simulator
  const [simulIntegralConv, setSimulIntegralConv] = useState<number>(0);
  const [simulAeeAdd, setSimulAeeAdd] = useState<number>(0);
  const [simulNewCreche, setSimulNewCreche] = useState<number>(0);
  const [showSimulator, setShowSimulator] = useState<boolean>(true);
  const [showCustomFactorsModal, setShowCustomFactorsModal] = useState<boolean>(false);
  const [showVaafGuide, setShowVaafGuide] = useState<boolean>(false);

  const formatBRL = (value: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
  };

  // Classify students into FUNDEB categories from real imported dataset
  const categorization = useMemo(() => categorizeDatasetForFundeb(dataset), [dataset]);

  // Active Categorization: always prefer real imported dataset when present; fallback to historical only when empty
  const activeCategorization = useMemo(() => {
    if (categorization.totalPhysicalStudents > 0) {
      return {
        counts: categorization.counts,
        totalPhysicalStudents: categorization.totalPhysicalStudents,
        isHistoricalPreloaded: false
      };
    }

    if (HISTORICAL_PORTO_DE_PEDRAS_CENSO[selectedFinYear]) {
      const hist = HISTORICAL_PORTO_DE_PEDRAS_CENSO[selectedFinYear];
      return {
        counts: hist.counts,
        totalPhysicalStudents: hist.totalPhysicalStudents,
        isHistoricalPreloaded: true
      };
    }

    return {
      counts: {},
      totalPhysicalStudents: 0,
      isHistoricalPreloaded: false
    };
  }, [selectedFinYear, categorization]);

  // Calculate Weighted Enrollments and Total Money using activeCategorization
  const calculations = useMemo(() => {
    let totalWeightedEnrollments = 0;
    const categoryDetails = DEFAULT_CATEGORIES.map(cat => {
      const physicalCount = activeCategorization.counts[cat.id] || 0;
      const factor = customFactors[cat.id] ?? cat.fatorPadrao;
      const weightedCount = physicalCount * factor;
      totalWeightedEnrollments += weightedCount;
      const financialValue = weightedCount * effectiveVaafTotal;

      return {
        ...cat,
        physicalCount,
        factor,
        weightedCount,
        financialValue
      };
    });

    const totalPhysical = activeCategorization.totalPhysicalStudents;
    const averageFactor = totalPhysical > 0 ? totalWeightedEnrollments / totalPhysical : 1.0;
    const totalRevenueAnnual = totalWeightedEnrollments * effectiveVaafTotal;
    const totalRevenueMonthly = totalRevenueAnnual / 12;

    const vaafPortionAnnual = totalWeightedEnrollments * customVaaf;
    const vaatPortionAnnual = totalWeightedEnrollments * (includeVaat ? vaatValue : 0);
    const vaarPortionAnnual = totalWeightedEnrollments * (includeVaar ? vaarValue : 0);

    const integralCategories = categoryDetails.filter(c => c.jornada === 'Integral');
    const integralPhysicalCount = integralCategories.reduce((acc, curr) => acc + curr.physicalCount, 0);
    const integralWeightedCount = integralCategories.reduce((acc, curr) => acc + curr.weightedCount, 0);
    const integralRevenueExtra = integralCategories.reduce((acc, curr) => {
      const baseFactor = curr.id.includes('final') ? 1.10 : 1.00;
      const extraFactor = Math.max(0, curr.factor - baseFactor);
      return acc + (curr.physicalCount * extraFactor * effectiveVaafTotal);
    }, 0);

    const aeeCategory = categoryDetails.find(c => c.id === 'aee_especial');
    const aeeRevenue = aeeCategory ? aeeCategory.financialValue : 0;

    return {
      categoryDetails,
      totalWeightedEnrollments,
      totalPhysical,
      averageFactor,
      totalRevenueAnnual,
      totalRevenueMonthly,
      vaafPortionAnnual,
      vaatPortionAnnual,
      vaarPortionAnnual,
      integralPhysicalCount,
      integralWeightedCount,
      integralRevenueExtra,
      aeeRevenue
    };
  }, [activeCategorization, customFactors, effectiveVaafTotal, customVaaf, includeVaat, vaatValue, includeVaar, vaarValue]);

  // Simulation calculations connected to active customFactors
  const simulationResults = useMemo(() => {
    const integralGainFactor = Math.max(
      0.05,
      (customFactors['fund_inicial_integral'] ?? 1.30) - (customFactors['fund_inicial_urbano'] ?? 1.00)
    );
    const aeeGainFactor = customFactors['aee_especial'] ?? 1.20;
    const crecheGainFactor = customFactors['creche_integral'] ?? 1.30;

    const extraWeightedFromIntegral = simulIntegralConv * integralGainFactor;
    const extraMoneyFromIntegral = extraWeightedFromIntegral * effectiveVaafTotal;

    const extraWeightedFromAee = simulAeeAdd * aeeGainFactor;
    const extraMoneyFromAee = extraWeightedFromAee * effectiveVaafTotal;

    const extraWeightedFromCreche = simulNewCreche * crecheGainFactor;
    const extraMoneyFromCreche = extraWeightedFromCreche * effectiveVaafTotal;

    const totalExtraWeighted = extraWeightedFromIntegral + extraWeightedFromAee + extraWeightedFromCreche;
    const totalExtraMoneyAnnual = extraMoneyFromIntegral + extraMoneyFromAee + extraMoneyFromCreche;
    const totalExtraMoneyMonthly = totalExtraMoneyAnnual / 12;

    const simulatedTotalWeighted = calculations.totalWeightedEnrollments + totalExtraWeighted;
    const simulatedTotalRevenueAnnual = calculations.totalRevenueAnnual + totalExtraMoneyAnnual;

    return {
      extraMoneyFromIntegral,
      extraMoneyFromAee,
      extraMoneyFromCreche,
      totalExtraWeighted,
      totalExtraMoneyAnnual,
      totalExtraMoneyMonthly,
      simulatedTotalWeighted,
      simulatedTotalRevenueAnnual
    };
  }, [simulIntegralConv, simulAeeAdd, simulNewCreche, effectiveVaafTotal, calculations, customFactors]);

  // Data for Charts
  const chartDataStages = useMemo(() => {
    return calculations.categoryDetails
      .filter(c => c.physicalCount > 0 || c.weightedCount > 0)
      .map(c => ({
        name: c.id === 'aee_especial' ? 'AEE (Adicional)' : `${c.etapa.split(' - ')[1] || c.etapa} (${c.jornada})`,
        Físicas: c.physicalCount,
        Ponderadas: parseFloat(c.weightedCount.toFixed(1)),
        ValorR$: Math.round(c.financialValue)
      }));
  }, [calculations]);

  const chartDataPie = useMemo(() => {
    return calculations.categoryDetails
      .filter(c => c.financialValue > 0)
      .map(c => {
        const modSuffix = c.modalidade.includes('Campo')
          ? ' Campo'
          : c.modalidade === 'Urbano'
          ? ' Urbano'
          : '';
        return {
          id: c.id,
          name: c.id === 'aee_especial'
            ? 'AEE / Especial'
            : `${c.etapa.replace('Educação Infantil - ', '').replace('E.F. ', '')} (${c.jornada}${modSuffix})`,
          value: Math.round(c.financialValue)
        };
      });
  }, [calculations]);

  const handlePrint = () => {
    window.print();
  };

  const handleSelectPreset = (key: string) => {
    setSelectedPresetKey(key);
    if (FINANCIAL_YEAR_PRESETS[key]) {
      handleSelectFinancialYear(key);
    }
  };

  // Multi-Year History (2021 to 2027) honoring useHistoricalEnrollments toggle
  const multiYearHistory = useMemo(() => {
    const activeCensoTargetFinYear = ((parseInt(year, 10) || 2026) + 1).toString();
    const hasLiveStudents = categorization.totalPhysicalStudents > 0;

    return Object.entries(FINANCIAL_YEAR_PRESETS).map(([yr, preset]) => {
      let yrPhysical = 0;
      let yrWeighted = 0;
      let yrCounts: Record<string, number> = {};

      if (!useHistoricalEnrollments && hasLiveStudents) {
        // Compare current school/network enrollments across every year's portaria
        yrPhysical = categorization.totalPhysicalStudents;
        yrCounts = categorization.counts;
      } else if (hasLiveStudents && yr === activeCensoTargetFinYear) {
        // Exact live imported Censo data for its corresponding FUNDEB financial year (no fake 1.038 multiplier)
        yrPhysical = categorization.totalPhysicalStudents;
        yrCounts = categorization.counts;
      } else if (HISTORICAL_PORTO_DE_PEDRAS_CENSO[yr]) {
        const hist = HISTORICAL_PORTO_DE_PEDRAS_CENSO[yr];
        yrPhysical = hist.totalPhysicalStudents;
        yrCounts = hist.counts;
      } else if (hasLiveStudents) {
        yrPhysical = categorization.totalPhysicalStudents;
        yrCounts = categorization.counts;
      }

      DEFAULT_CATEGORIES.forEach(cat => {
        const cPhysical = yrCounts[cat.id] || 0;
        const factor = customFactors[cat.id] ?? cat.fatorPadrao;
        yrWeighted += cPhysical * factor;
      });

      const vBase = preset.vaaf;
      const vVaat = includeVaat ? preset.vaat : 0;
      const vVaar = includeVaar ? preset.vaar : 0;
      const totalPerStudent = vBase + vVaat + vVaar;

      const vaafRevenue = yrWeighted * vBase;
      const vaatRevenue = yrWeighted * vVaat;
      const vaarRevenue = yrWeighted * vVaar;
      const totalRevenueAnnual = yrWeighted * totalPerStudent;
      const totalRevenueMonthly = totalRevenueAnnual / 12;

      return {
        financialYear: yr,
        censoYear: preset.censoYear,
        label: preset.label,
        status: preset.status,
        descricao: preset.descricao,
        physicalStudents: yrPhysical,
        weightedStudents: yrWeighted,
        vaaf: vBase,
        vaat: vVaat,
        vaar: vVaar,
        totalPerStudent,
        vaafRevenue,
        vaatRevenue,
        vaarRevenue,
        totalRevenueAnnual,
        totalRevenueMonthly,
        isCurrent: yr === selectedFinYear
      };
    });
  }, [categorization, customFactors, includeVaat, includeVaar, selectedFinYear, useHistoricalEnrollments, year]);

  // Chart Data for Multi-Year Revenue Evolution (2021 to 2027)
  const multiYearChartData = useMemo(() => {
    return multiYearHistory.map(item => ({
      year: item.financialYear,
      'VAAF Base': Math.round(item.vaafRevenue),
      'VAAT União': Math.round(item.vaatRevenue),
      'VAAR Resultado': Math.round(item.vaarRevenue),
      Total: Math.round(item.totalRevenueAnnual)
    }));
  }, [multiYearHistory]);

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
    doc.text(`Matrículas Ponderadas & Projeção FUNDEB — ${schoolName}`, 14, startY);
    startY += 5;
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Censo Base: ${year} | Exercício Financeiro: ${financialYear} | VAAF+VAAT+VAAR: ${formatBRL(effectiveVaafTotal)}/aluno | Receita Anual: ${formatBRL(calculations.totalRevenueAnnual)} | Emitido em ${new Date().toLocaleDateString('pt-BR')}`,
      14,
      startY
    );
    startY += 6;

    autoTable(doc, {
      startY,
      head: [['Etapa de Ensino', 'Modalidade / Contexto', 'Jornada', 'Matr. Físicas', 'Fator', 'Matr. Ponderadas', 'Recurso Anual (R$)', '% FUNDEB']],
      body: [
        ...calculations.categoryDetails.map(row => [
          row.etapa,
          row.modalidade,
          row.jornada,
          String(row.physicalCount),
          row.factor.toFixed(2),
          row.weightedCount.toFixed(1),
          formatBRL(row.financialValue),
          `${(calculations.totalRevenueAnnual > 0 ? (row.financialValue / calculations.totalRevenueAnnual) * 100 : 0).toFixed(1)}%`
        ]),
        [
          'TOTAL GERAL DA ESCOLA / REDE',
          activeCategorization.isHistoricalPreloaded ? 'Base Histórica' : `Censo ${year}`,
          '-',
          String(calculations.totalPhysical),
          `${calculations.averageFactor.toFixed(2)}x`,
          calculations.totalWeightedEnrollments.toFixed(1),
          formatBRL(calculations.totalRevenueAnnual),
          '100%'
        ]
      ],
      styles: { font: fontFamily, fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 14, right: 14, bottom: 16 }
    });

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

    doc.save(`fundeb_matriculas_ponderadas_${financialYear}.pdf`);
  };

  const handleExportXLSX = () => {
    const wb = XLSX.utils.book_new();
    const wsMain = XLSX.utils.json_to_sheet([
      ...calculations.categoryDetails.map(row => ({
        'Etapa de Ensino': row.etapa,
        'Modalidade': row.modalidade,
        Jornada: row.jornada,
        'Matrículas Físicas': row.physicalCount,
        'Fator Ponderador': Number(row.factor.toFixed(2)),
        'Matrículas Ponderadas': Number(row.weightedCount.toFixed(1)),
        'Valor Efetivo / Aluno (R$)': Number(effectiveVaafTotal.toFixed(2)),
        'Recurso Anual Estimado (R$)': Number(row.financialValue.toFixed(2)),
        '% FUNDEB': Number((calculations.totalRevenueAnnual > 0 ? (row.financialValue / calculations.totalRevenueAnnual) * 100 : 0).toFixed(1))
      })),
      {
        'Etapa de Ensino': 'TOTAL GERAL DA ESCOLA / REDE',
        'Modalidade': activeCategorization.isHistoricalPreloaded ? 'Base Histórica' : `Censo ${year}`,
        Jornada: '-',
        'Matrículas Físicas': calculations.totalPhysical,
        'Fator Ponderador': Number(calculations.averageFactor.toFixed(2)),
        'Matrículas Ponderadas': Number(calculations.totalWeightedEnrollments.toFixed(1)),
        'Valor Efetivo / Aluno (R$)': Number(effectiveVaafTotal.toFixed(2)),
        'Recurso Anual Estimado (R$)': Number(calculations.totalRevenueAnnual.toFixed(2)),
        '% FUNDEB': 100
      }
    ]);
    XLSX.utils.book_append_sheet(wb, wsMain, 'Ponderação FUNDEB');

    const wsHistory = XLSX.utils.json_to_sheet(
      multiYearHistory.map(row => ({
        'Ano Financeiro': row.financialYear,
        'Censo Base': row.censoYear,
        Status: row.status,
        'Alunos Físicos': row.physicalStudents,
        'Alunos Ponderados': Number(row.weightedStudents.toFixed(1)),
        'VAAF Base (R$)': row.vaaf,
        'VAAT União (R$)': row.vaat,
        'VAAR Resultado (R$)': row.vaar,
        'Total / Aluno (R$)': row.totalPerStudent,
        'Receita Anual (R$)': Number(row.totalRevenueAnnual.toFixed(2)),
        'Média Mensal (R$)': Number(row.totalRevenueMonthly.toFixed(2))
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsHistory, 'Série Histórica 2021-2027');

    XLSX.writeFile(wb, `fundeb_matriculas_ponderadas_${financialYear}.xlsx`);
  };

  return (
    <div className="space-y-6">
      
      {/* Header Banner & Rule Explanation */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md text-slate-100">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center space-x-3">
              <div className="p-2.5 bg-blue-600/20 border border-blue-500/30 rounded-xl text-blue-400 shrink-0">
                <Calculator className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold text-white flex flex-wrap items-center gap-2">
                  <span>Matrículas Ponderadas & Projeção FUNDEB</span>
                  <span className="px-2.5 py-0.5 bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded-full text-2xs font-semibold uppercase tracking-wider">
                    Lei 14.113/2020
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full text-2xs font-bold border ${
                    activeCategorization.isHistoricalPreloaded
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                  }`}>
                    {activeCategorization.isHistoricalPreloaded
                      ? 'Base Histórica Estimada (sem arquivos no ano)'
                      : `Dados Reais: ${schoolName} (${categorization.totalPhysicalStudents} alunos)`}
                  </span>
                </h2>
                <p className="text-xs text-slate-400">
                  Cálculo oficial de coeficientes de distribuição do FUNDEB para a rede / escola
                </p>
              </div>
            </div>

            {/* Rule Callout */}
            <div className="mt-3 bg-slate-800/80 border border-slate-700/60 rounded-xl p-3 flex items-start space-x-3 text-xs text-slate-300">
              <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <div>
                <strong className="text-blue-300 font-bold">Regra de Transição Financeira do Censo:</strong>
                <span className="ml-1">
                  As matrículas apuradas no <strong>Censo Escolar {year}</strong> servem como parâmetro de cálculo exato para a apuração das matrículas ponderadas que definirão os repasses financeiros do FUNDEB durante todo o <strong>Ano Financeiro de {financialYear}</strong>.
                  {categorization.exclusiveComplementarCount > 0 && (
                    <span className="ml-1 text-amber-300">
                      ({categorization.exclusiveComplementarCount} aluno(s) exclusivo(s) de Atividade Complementar sem matrícula curricular não entram no peso regular de Anos Iniciais).
                    </span>
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Actions & Exports */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => {
                const presetForYear = FINANCIAL_YEAR_PRESETS[financialYear] || FINANCIAL_YEAR_PRESETS['2026'];
                setSelectedPresetKey(financialYear);
                setCustomVaaf(presetForYear.vaaf);
                setIncludeVaat(true);
                setVaatValue(presetForYear.vaat);
                setIncludeVaar(true);
                setVaarValue(presetForYear.vaar);
              }}
              className="px-3.5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white border border-emerald-400/40 rounded-xl text-xs font-extrabold transition-all flex items-center space-x-2 cursor-pointer shadow-md"
            >
              <Sparkles className="w-4 h-4 text-yellow-300" />
              <span>Ajustar para Porto de Pedras ({financialYear})</span>
            </button>

            <button
              onClick={() => setShowCustomFactorsModal(!showCustomFactorsModal)}
              className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition-all flex items-center space-x-2 cursor-pointer"
            >
              <Settings2 className="w-4 h-4 text-blue-400" />
              <span>Ajustar Fatores ({DEFAULT_CATEGORIES.length})</span>
            </button>

            <button
              onClick={handleExportPDF}
              className="px-3.5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer shadow-md"
            >
              <FileText className="w-4 h-4" />
              <span>PDF</span>
            </button>

            <button
              onClick={handleExportXLSX}
              className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer shadow-md"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Excel</span>
            </button>

            <button
              onClick={handlePrint}
              className="px-3.5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer shadow-md"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir</span>
            </button>
          </div>
        </div>

        {/* VAAF Configuration & Complementação União (VAAT/VAAR) Bar */}
        <div className="mt-5 pt-4 border-t border-slate-800/80 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
            
            <div>
              <label className="block text-2xs font-bold uppercase text-slate-400 mb-1 flex items-center justify-between">
                <span>Ano Financeiro do Repasse</span>
                <span className="text-2xs text-emerald-400 font-semibold">{currentFinData.status}</span>
              </label>
              <select
                value={selectedFinYear}
                onChange={(e) => handleSelectFinancialYear(e.target.value)}
                className="w-full px-3 py-2 bg-slate-800 border border-blue-500/60 text-white rounded-xl text-xs font-extrabold focus:outline-none focus:border-blue-400 cursor-pointer shadow-xs"
              >
                {Object.entries(FINANCIAL_YEAR_PRESETS).map(([yr, preset]) => (
                  <option key={yr} value={yr}>
                    Ano {yr} (Censo {preset.censoYear}) - {preset.status}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-2xs font-bold uppercase text-slate-400 mb-1">
                Portaria Interministerial / Benchmark
              </label>
              <select
                value={selectedPresetKey}
                onChange={(e) => handleSelectPreset(e.target.value)}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 text-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:border-blue-500"
              >
                {Object.entries(FINANCIAL_YEAR_PRESETS).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-2xs font-bold uppercase text-blue-300 mb-1 flex items-center justify-between">
                <span>1. VAAF Base por Aluno (R$)</span>
                <span className="text-2xs text-slate-400 font-normal">Piso MEC</span>
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs text-slate-400 font-bold">R$</span>
                <input
                  type="number"
                  step="10"
                  value={customVaaf}
                  onChange={(e) => {
                    setCustomVaaf(parseFloat(e.target.value) || 0);
                    setSelectedPresetKey('custom');
                  }}
                  className="w-full pl-9 pr-3 py-2 bg-slate-800 border border-blue-500/50 text-white font-extrabold text-sm rounded-xl focus:outline-none focus:border-blue-400"
                />
              </div>
            </div>

            <div className="bg-emerald-950/50 border border-emerald-500/40 rounded-xl p-2.5 text-xs text-emerald-200 flex flex-col justify-between">
              <div>
                <p className="text-2xs uppercase text-emerald-400 font-bold">Valor Efetivo Total / Aluno Ponderado</p>
                <p className="font-black text-white text-base mt-0.5">{formatBRL(effectiveVaafTotal)} <span className="text-2xs font-normal text-emerald-300">/ aluno</span></p>
              </div>
              <button
                onClick={() => setShowVaafGuide(!showVaafGuide)}
                className="mt-1 text-2xs text-emerald-300 hover:text-white underline font-semibold flex items-center gap-1 cursor-pointer"
              >
                <HelpCircle className="w-3 h-3 text-emerald-400" />
                <span>Como consultar o valor exato no BB/SIOPE?</span>
              </button>
            </div>

          </div>

          {/* Complementações da União (VAAT + VAAR) for Porto de Pedras - AL */}
          <div className="bg-slate-800/70 border border-slate-700/80 rounded-xl p-3.5 grid grid-cols-1 md:grid-cols-2 gap-4">
            
            {/* VAAT Toggle & Input */}
            <div className="flex items-center justify-between space-x-3 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
              <div className="flex items-center space-x-2.5 min-w-0">
                <input
                  type="checkbox"
                  id="includeVaat"
                  checked={includeVaat}
                  onChange={(e) => setIncludeVaat(e.target.checked)}
                  className="w-4 h-4 text-emerald-600 bg-slate-800 border-slate-700 rounded focus:ring-emerald-500 shrink-0 cursor-pointer"
                />
                <label htmlFor="includeVaat" className="cursor-pointer min-w-0">
                  <p className="text-xs font-bold text-slate-200 flex items-center gap-1.5 truncate">
                    <span>2. Complementação VAAT (União)</span>
                    <span className="text-2xs bg-emerald-900/60 text-emerald-300 px-1.5 py-0.2 rounded border border-emerald-700/50">Porto de Pedras</span>
                  </p>
                  <p className="text-2xs text-slate-400 truncate">Valor Aluno Ano Total para municípios vulneráveis</p>
                </label>
              </div>

              {includeVaat && (
                <div className="relative shrink-0 w-28">
                  <span className="absolute left-2 top-1.5 text-2xs text-slate-400 font-bold">R$</span>
                  <input
                    type="number"
                    step="50"
                    value={vaatValue}
                    onChange={(e) => setVaatValue(parseFloat(e.target.value) || 0)}
                    className="w-full pl-7 pr-2 py-1 bg-slate-800 border border-emerald-500/50 text-emerald-300 font-extrabold text-xs rounded-lg focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* VAAR Toggle & Input */}
            <div className="flex items-center justify-between space-x-3 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
              <div className="flex items-center space-x-2.5 min-w-0">
                <input
                  type="checkbox"
                  id="includeVaar"
                  checked={includeVaar}
                  onChange={(e) => setIncludeVaar(e.target.checked)}
                  className="w-4 h-4 text-purple-600 bg-slate-800 border-slate-700 rounded focus:ring-purple-500 shrink-0 cursor-pointer"
                />
                <label htmlFor="includeVaar" className="cursor-pointer min-w-0">
                  <p className="text-xs font-bold text-slate-200 flex items-center gap-1.5 truncate">
                    <span>3. Complementação VAAR (Resultados)</span>
                    <span className="text-2xs bg-purple-900/60 text-purple-300 px-1.5 py-0.2 rounded border border-purple-700/50">Criança Alfabetizada</span>
                  </p>
                  <p className="text-2xs text-slate-400 truncate">Prêmio por metas de aprendizagem e IDEB</p>
                </label>
              </div>

              {includeVaar && (
                <div className="relative shrink-0 w-28">
                  <span className="absolute left-2 top-1.5 text-2xs text-slate-400 font-bold">R$</span>
                  <input
                    type="number"
                    step="10"
                    value={vaarValue}
                    onChange={(e) => setVaarValue(parseFloat(e.target.value) || 0)}
                    className="w-full pl-7 pr-2 py-1 bg-slate-800 border border-purple-500/50 text-purple-300 font-extrabold text-xs rounded-lg focus:outline-none"
                  />
                </div>
              )}
            </div>

          </div>
        </div>

        {/* Expandable VAAF Verification Guide */}
        {showVaafGuide && (
          <div className="mt-4 pt-4 border-t border-slate-800 bg-slate-800/60 rounded-xl p-4 text-xs text-slate-300 space-y-3 animate-fadeIn">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-white flex items-center gap-2">
                <Info className="w-4 h-4 text-blue-400" />
                <span>Como consultar o VAAF Exato do seu Município</span>
              </h4>
              <button onClick={() => setShowVaafGuide(false)} className="text-2xs text-slate-400 hover:text-white">
                Fechar
              </button>
            </div>

            <p className="text-slate-300">
              O <strong>VAAF (Valor Aluno Ano FUNDEB)</strong> exibido por padrão na aba é o <strong>VAAF-MIN (Piso Mínimo Nacional)</strong> definido pela Portaria Interministerial MEC/MF do ano. No entanto, o valor exato recebido pelo seu município depende se o município recebe complementação da União ou se possui receita própria do Fundo Estadual:
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-700">
                <p className="font-bold text-blue-300 text-2xs uppercase">1. Portarias Interministeriais MEC/MF</p>
                <p className="text-2xs text-slate-400 mt-1">
                  Publicadas anualmente no Diário Oficial e atualizadas a cada quadrimestre no portal do FNDE com a estimativa das receitas e do VAAF-MIN oficial.
                </p>
              </div>

              <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-700">
                <p className="font-bold text-emerald-300 text-2xs uppercase">2. Extrato do Banco do Brasil (FUNDEB)</p>
                <p className="text-2xs text-slate-400 mt-1">
                  Acesse <em>consultas.siabe.bb.com.br</em> &gt; Governo &gt; Repasses de Recursos &gt; FUNDEB e insira o município para ver os depósitos reais das cotas.
                </p>
              </div>

              <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-700">
                <p className="font-bold text-purple-300 text-2xs uppercase">3. Sistema SIOPE (FNDE/MEC)</p>
                <p className="text-2xs text-slate-400 mt-1">
                  O SIOPE consolida a planilha orçamentária do município e o VAAF Efetivo do Estado, permitindo digitar o valor exato no campo editável.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        
        {/* Total Matrículas Físicas */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-2xs font-bold uppercase text-slate-500 tracking-wider">Matrículas Físicas</span>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-2">
            <p className="text-2xl font-black text-slate-900">{calculations.totalPhysical}</p>
            <p className="text-2xs text-slate-500 mt-0.5">Alunos reais no Censo Escolar {year}</p>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-100 flex items-center text-2xs text-slate-600 font-medium">
            <span>Integral: <strong className="text-slate-900">{calculations.integralPhysicalCount}</strong></span>
            <span className="mx-1">•</span>
            <span>AEE: <strong className="text-purple-700">{categorization.studentsWithAEECount}</strong></span>
          </div>
        </div>

        {/* Total Matrículas Ponderadas */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-2xs font-bold uppercase text-slate-500 tracking-wider">Matrículas Ponderadas</span>
            <Calculator className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-2">
            <p className="text-2xl font-black text-indigo-700">
              {calculations.totalWeightedEnrollments.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}
            </p>
            <p className="text-2xs text-slate-500 mt-0.5">Coeficiente ponderado do FUNDEB</p>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-2xs text-slate-600 font-medium">
            <span>Fator Médio:</span>
            <span className="font-extrabold text-indigo-900 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
              {calculations.averageFactor.toFixed(2)}x
            </span>
          </div>
        </div>

        {/* Previsão Anual do FUNDEB */}
        <div className="bg-gradient-to-br from-emerald-900 to-slate-900 border border-emerald-800 rounded-2xl p-4 text-white shadow-md relative overflow-hidden col-span-1 sm:col-span-2 lg:col-span-2">
          <div className="flex items-center justify-between">
            <span className="text-2xs font-bold uppercase text-emerald-300 tracking-wider flex items-center gap-1">
              <DollarSign className="w-3.5 h-3.5" />
              <span>Receita Estimada FUNDEB ({financialYear})</span>
            </span>
            <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-md text-2xs font-bold">
              Anual Bruto
            </span>
          </div>
          <div className="mt-2">
            <p className="text-3xl font-black text-emerald-400 tracking-tight">
              {formatBRL(calculations.totalRevenueAnnual)}
            </p>
            <p className="text-xs text-slate-300 mt-1 flex items-center gap-2">
              <span>Previsão Mensal: <strong className="text-white">{formatBRL(calculations.totalRevenueMonthly)}</strong> /mês</span>
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-emerald-800/80 grid grid-cols-3 gap-2 text-2xs text-emerald-200 font-medium">
            <div>
              <span>VAAF Base: </span>
              <strong className="text-white font-bold">{formatBRL(calculations.vaafPortionAnnual)}</strong>
            </div>
            <div>
              <span>VAAT União: </span>
              <strong className="text-emerald-300 font-bold">{formatBRL(calculations.vaatPortionAnnual)}</strong>
            </div>
            <div>
              <span>VAAR Result.: </span>
              <strong className="text-purple-300 font-bold">{formatBRL(calculations.vaarPortionAnnual)}</strong>
            </div>
          </div>
        </div>

        {/* Coeficiente Médio e Desempenho */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-2xs font-bold uppercase text-slate-500 tracking-wider">Aproveitamento</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2">
            <p className="text-2xl font-black text-slate-900">
              {((calculations.averageFactor - 1) * 100).toFixed(1)}%
            </p>
            <p className="text-2xs text-slate-500 mt-0.5">Adicional acima da ponderação base</p>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-100 text-2xs text-slate-500">
            <span>{calculations.totalPhysical} matrículas geram equivalente a {Math.round(calculations.totalWeightedEnrollments)} alunos ponderados</span>
          </div>
        </div>

      </div>

      {/* Custom Factors Modal / Collapsible Section */}
      {showCustomFactorsModal && (
        <div className="bg-slate-900 border border-blue-500/40 rounded-2xl p-5 shadow-xl text-slate-200 animate-fadeIn">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div className="flex items-center space-x-2">
              <Settings2 className="w-5 h-5 text-blue-400" />
              <h3 className="text-sm font-bold text-white">Configuração dos Fatores de Ponderação de Matrícula</h3>
            </div>
            <button
              onClick={() => {
                const initial: Record<string, number> = {};
                DEFAULT_CATEGORIES.forEach(cat => { initial[cat.id] = cat.fatorPadrao; });
                setCustomFactors(initial);
              }}
              className="text-xs text-blue-400 hover:underline font-semibold cursor-pointer"
            >
              Restaurar Padrões da Legislação
            </button>
          </div>

          <p className="text-xs text-slate-400 mt-2 mb-4">
            Abaixo estão os fatores de ponderação estabelecidos no Decreto de Ponderações do FUNDEB. Você pode alterar os valores temporariamente para simular novos decretos ou acordos federativos locais.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {DEFAULT_CATEGORIES.map((cat) => (
              <div key={cat.id} className="bg-slate-800/90 border border-slate-700/80 rounded-xl p-3 flex items-center justify-between space-x-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-200 truncate">{cat.etapa}</p>
                  <p className="text-2xs text-slate-400 truncate">{cat.modalidade} ({cat.jornada})</p>
                </div>
                <input
                  type="number"
                  step="0.05"
                  min="0.5"
                  max="3.0"
                  value={customFactors[cat.id] ?? cat.fatorPadrao}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value) || 1.0;
                    setCustomFactors(prev => ({ ...prev, [cat.id]: val }));
                  }}
                  className="w-16 px-2 py-1 bg-slate-900 border border-blue-500/50 rounded-lg text-center font-bold text-xs text-blue-300 focus:outline-none focus:border-blue-400 shrink-0"
                />
              </div>
            ))}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-800 text-right">
            <button
              onClick={() => setShowCustomFactorsModal(false)}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold cursor-pointer"
            >
              Concluir & Aplicar
            </button>
          </div>
        </div>
      )}

      {/* Interactive Simulator: Optimizing FUNDEB Revenues */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border border-indigo-800/80 rounded-2xl p-6 text-white shadow-lg">
        <div className="flex items-center justify-between cursor-pointer" onClick={() => setShowSimulator(!showSimulator)}>
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-purple-500/20 border border-purple-500/40 rounded-xl text-purple-300 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-white flex items-center gap-2">
                Simulador de Otimização da Arrecadação do FUNDEB
              </h3>
              <p className="text-xs text-slate-300">
                Calcule o ganho de repasses ao converter turmas para Tempo Integral ou vincular alunos laudados ao AEE
              </p>
            </div>
          </div>
          <button className="text-slate-400 hover:text-white p-1">
            {showSimulator ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </button>
        </div>

        {showSimulator && (
          <div className="mt-6 pt-5 border-t border-indigo-900/80 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              
              {/* Simulator Input 1: Integral Conversion */}
              <div className="bg-slate-900/80 border border-indigo-800/60 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-indigo-400" />
                    <span>Ampliação de Tempo Integral</span>
                  </span>
                  <span className="text-xs font-extrabold text-white bg-indigo-900 px-2 py-0.5 rounded-md">
                    +{simulIntegralConv} alunos
                  </span>
                </div>
                <p className="text-2xs text-slate-400">
                  Quantos alunos em jornada parcial serão migrados para jornada integral (7h+)?
                </p>
                <input
                  type="range"
                  min="0"
                  max="300"
                  step="5"
                  value={simulIntegralConv}
                  onChange={(e) => setSimulIntegralConv(parseInt(e.target.value, 10))}
                  className="w-full accent-indigo-500 cursor-pointer"
                />
                <div className="text-right">
                  <span className="text-xs font-bold text-emerald-400">
                    +{formatBRL(simulationResults.extraMoneyFromIntegral)} <span className="text-2xs text-slate-400 font-normal">/ano</span>
                  </span>
                </div>
              </div>

              {/* Simulator Input 2: AEE Linkage for unlinked EE */}
              <div className="bg-slate-900/80 border border-indigo-800/60 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
                    <HeartHandshake className="w-4 h-4 text-purple-400" />
                    <span>Vinculação ao AEE</span>
                  </span>
                  <span className="text-xs font-extrabold text-white bg-purple-900 px-2 py-0.5 rounded-md">
                    +{simulAeeAdd} alunos
                  </span>
                </div>
                <p className="text-2xs text-slate-400">
                  Alunos com deficiência/TEA a serem cadastrados em turma de AEE ({categorization.studentsEESemAEE} pendentes no censo).
                </p>
                <input
                  type="range"
                  min="0"
                  max={Math.max(50, categorization.studentsEESemAEE + 20)}
                  step="1"
                  value={simulAeeAdd}
                  onChange={(e) => setSimulAeeAdd(parseInt(e.target.value, 10))}
                  className="w-full accent-purple-500 cursor-pointer"
                />
                <div className="flex items-center justify-between text-2xs">
                  {categorization.studentsEESemAEE > 0 && (
                    <button
                      onClick={() => setSimulAeeAdd(categorization.studentsEESemAEE)}
                      className="text-purple-300 hover:underline font-semibold"
                    >
                      Preencher os {categorization.studentsEESemAEE} sem AEE
                    </button>
                  )}
                  <span className="text-xs font-bold text-emerald-400 ml-auto">
                    +{formatBRL(simulationResults.extraMoneyFromAee)} <span className="text-2xs text-slate-400 font-normal">/ano</span>
                  </span>
                </div>
              </div>

              {/* Simulator Input 3: New Creche Integral slots */}
              <div className="bg-slate-900/80 border border-indigo-800/60 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-blue-300 flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-blue-400" />
                    <span>Novas Vagas de Creche (Integral)</span>
                  </span>
                  <span className="text-xs font-extrabold text-white bg-blue-900 px-2 py-0.5 rounded-md">
                    +{simulNewCreche} vagas
                  </span>
                </div>
                <p className="text-2xs text-slate-400">
                  Novas matrículas abertas para Creche Integral em novas salas ou anexos.
                </p>
                <input
                  type="range"
                  min="0"
                  max="150"
                  step="5"
                  value={simulNewCreche}
                  onChange={(e) => setSimulNewCreche(parseInt(e.target.value, 10))}
                  className="w-full accent-blue-500 cursor-pointer"
                />
                <div className="text-right">
                  <span className="text-xs font-bold text-emerald-400">
                    +{formatBRL(simulationResults.extraMoneyFromCreche)} <span className="text-2xs text-slate-400 font-normal">/ano</span>
                  </span>
                </div>
              </div>

            </div>

            {/* Simulation Impact Outcome Card */}
            <div className="bg-emerald-950/50 border border-emerald-500/40 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs uppercase font-bold text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>Resultado da Simulação do FUNDEB ({financialYear})</span>
                </p>
                <p className="text-2xs text-slate-300">
                  Com as alterações acima, você gera +<strong>{simulationResults.totalExtraWeighted.toFixed(1)}</strong> matrículas ponderadas extras para o município.
                </p>
              </div>

              <div className="text-left sm:text-right shrink-0">
                <p className="text-2xs text-emerald-200 uppercase font-semibold">Incremento Financeiro Adicional</p>
                <p className="text-xl font-black text-emerald-400">
                  +{formatBRL(simulationResults.totalExtraMoneyAnnual)} <span className="text-xs text-white font-normal">/ano</span>
                </p>
                <p className="text-2xs text-slate-300">
                  (Nova receita estimada total: <strong>{formatBRL(simulationResults.simulatedTotalRevenueAnnual)}</strong>)
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Visual Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Bar Chart: Physical vs Weighted */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Comparativo de Matrículas: Físicas vs. Ponderadas por Etapa
            </h3>
            <span className="text-2xs text-slate-500 font-medium">Censo {year}</span>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartDataStages} margin={{ top: 10, right: 10, left: -20, bottom: 25 }}>
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748B' }} interval={0} angle={-15} textAnchor="end" />
                <YAxis tick={{ fontSize: 10, fill: '#64748B' }} />
                <Tooltip 
                  formatter={(val: any, name: any) => [
                    name === 'ValorR$' ? formatBRL(val) : `${val}`, 
                    name === 'Físicas' ? 'Matrículas Físicas' : name === 'Ponderadas' ? 'Matrículas Ponderadas' : 'Receita Gerada'
                  ]}
                  contentStyle={{ backgroundColor: '#0F172A', color: '#FFF', borderRadius: '12px', fontSize: '11px', border: 'none' }}
                />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }} />
                <Bar dataKey="Físicas" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Ponderadas" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Donut Chart: Revenue Distribution */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-4 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Composição da Receita do FUNDEB por Etapa
            </h3>
            <p className="text-2xs text-slate-500 mt-1">
              Percentual do recurso financeiro gerado por cada segmento educacional.
            </p>
          </div>

          <div className="h-56 w-full my-auto">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartDataPie}
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {chartDataPie.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip 
                  formatter={(val: any) => [formatBRL(val), 'Recurso Gerado']}
                  contentStyle={{ backgroundColor: '#0F172A', color: '#FFF', borderRadius: '12px', fontSize: '11px', border: 'none' }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-2 gap-1 text-2xs pt-2 border-t border-slate-100 max-h-24 overflow-y-auto">
            {chartDataPie.map((entry, index) => (
              <div key={entry.id || `pie-${index}`} className="flex items-center space-x-1.5 truncate">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: COLORS[index % COLORS.length] }}></span>
                <span className="text-slate-600 truncate">{entry.name}:</span>
                <strong className="text-slate-900 shrink-0">{((entry.value / (calculations.totalRevenueAnnual || 1)) * 100).toFixed(0)}%</strong>
              </div>
            ))}
          </div>
        </div>

      </div>

      {/* Detailed Breakdown Table */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-slate-800 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Detalhamento de Matrículas e Ponderação do FUNDEB
            </h3>
            <p className="text-xs text-slate-500">
              Censo Escolar {year} • Exercício Financeiro {financialYear} • VAAF: {formatBRL(customVaaf)}
            </p>
          </div>

          <span className="text-2xs font-semibold text-slate-500 bg-slate-100 px-3 py-1 rounded-full self-start sm:self-auto">
            Total Matrículas Ponderadas: <strong className="text-slate-900">{calculations.totalWeightedEnrollments.toFixed(1)}</strong>
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-y border-slate-200 text-slate-600 font-bold uppercase text-2xs">
                <th className="py-3 px-3">Etapa de Ensino</th>
                <th className="py-3 px-3">Modalidade / Contexto</th>
                <th className="py-3 px-3 text-center">Jornada</th>
                <th className="py-3 px-3 text-center">Matrículas Físicas</th>
                <th className="py-3 px-3 text-center">Fator Ponderador</th>
                <th className="py-3 px-3 text-center">Matrículas Ponderadas</th>
                <th className="py-3 px-3 text-right">Recurso Anual Previsto (R$)</th>
                <th className="py-3 px-3 text-right">% FUNDEB</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {calculations.categoryDetails.map((row) => {
                const percentShare = calculations.totalRevenueAnnual > 0 
                  ? (row.financialValue / calculations.totalRevenueAnnual) * 100 
                  : 0;

                return (
                  <tr key={row.id} className={`hover:bg-slate-50/80 transition-colors ${row.physicalCount > 0 ? 'font-medium' : 'text-slate-400'}`}>
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-900">{row.etapa}</div>
                      <div className="text-2xs text-slate-400">{row.descricaoLegis}</div>
                    </td>
                    <td className="py-3 px-3 text-slate-700">{row.modalidade}</td>
                    <td className="py-3 px-3 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-2xs font-bold ${
                        row.jornada === 'Integral' 
                          ? 'bg-blue-100 text-blue-800 border border-blue-200' 
                          : row.jornada === 'Parcial' 
                            ? 'bg-slate-100 text-slate-700' 
                            : 'bg-purple-100 text-purple-800'
                      }`}>
                        {row.jornada}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-bold text-slate-900 text-sm">
                      {row.physicalCount}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 font-extrabold text-slate-800 rounded-md">
                        {row.factor.toFixed(2)}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-black text-indigo-700 text-sm">
                      {row.weightedCount.toFixed(1)}
                    </td>
                    <td className="py-3 px-3 text-right font-black text-emerald-700 text-sm">
                      {formatBRL(row.financialValue)}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-600 font-bold">
                      {percentShare.toFixed(1)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-900 text-white font-extrabold text-xs">
                <td colSpan={3} className="py-3.5 px-3 uppercase tracking-wider text-2xs">
                  TOTALIZADOR GERAL DA ESCOLA / REDE
                </td>
                <td className="py-3.5 px-3 text-center text-sm text-blue-400">
                  {calculations.totalPhysical}
                </td>
                <td className="py-3.5 px-3 text-center text-slate-300">
                  {calculations.averageFactor.toFixed(2)}x (Médio)
                </td>
                <td className="py-3.5 px-3 text-center text-sm text-indigo-300">
                  {calculations.totalWeightedEnrollments.toFixed(1)}
                </td>
                <td className="py-3.5 px-3 text-right text-base text-emerald-400">
                  {formatBRL(calculations.totalRevenueAnnual)}
                </td>
                <td className="py-3.5 px-3 text-right text-slate-300">
                  100%
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Multi-Year FUNDEB History Table & Stacked Chart (2021 to 2027) */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-slate-100 shadow-md space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-emerald-400" />
              <span>Histórico de Repasses e Evolução do FUNDEB (2021 a 2027)</span>
            </h3>
            <p className="text-xs text-slate-400">
              Evolução histórica com base nos Censos Escolares e Portarias Interministeriais do Novo FUNDEB (Lei 14.113/2020)
            </p>
          </div>

          <div className="flex items-center space-x-3 shrink-0">
            <label className="flex items-center space-x-2 text-2xs text-slate-300 font-semibold cursor-pointer bg-slate-800 px-3 py-1.5 rounded-xl border border-slate-700">
              <input
                type="checkbox"
                checked={useHistoricalEnrollments}
                onChange={(e) => setUseHistoricalEnrollments(e.target.checked)}
                className="w-3.5 h-3.5 text-blue-600 bg-slate-900 border-slate-700 rounded cursor-pointer"
              />
              <span>Aplicar Evolução Histórica de Matrículas (Censos 2020-2026)</span>
            </label>

            <span className="text-2xs bg-blue-950 text-blue-300 border border-blue-800/80 px-3 py-1.5 rounded-xl font-bold">
              Porto de Pedras - AL
            </span>
          </div>
        </div>

        {/* Multi-Year Stacked Bar Chart */}
        <div className="bg-slate-800/50 border border-slate-700/60 rounded-xl p-4">
          <p className="text-xs font-bold text-slate-200 mb-3 flex items-center justify-between">
            <span>Evolução do Valor Total Recebido / Projetado pelo Município (R$)</span>
            <span className="text-2xs text-slate-400 font-normal">VAAF Base + VAAT União + VAAR Resultados</span>
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={multiYearChartData} margin={{ top: 10, right: 10, left: 20, bottom: 0 }}>
                <XAxis dataKey="year" stroke="#94A3B8" fontSize={11} tickLine={false} />
                <YAxis stroke="#94A3B8" fontSize={10} tickFormatter={(val) => `R$ ${(val / 1000000).toFixed(1)}M`} />
                <Tooltip 
                  formatter={(val: any) => [formatBRL(Number(val) || 0), '']}
                  contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', borderRadius: '12px', fontSize: '12px', color: '#fff' }}
                />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }} />
                <Bar dataKey="VAAF Base" stackId="a" fill="#3B82F6" radius={[0, 0, 0, 0]} />
                <Bar dataKey="VAAT União" stackId="a" fill="#10B981" radius={[0, 0, 0, 0]} />
                <Bar dataKey="VAAR Resultado" stackId="a" fill="#A855F7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-800/80 text-slate-300 font-bold border-b border-slate-700">
                <th className="py-3 px-3">Ano Financeiro</th>
                <th className="py-3 px-3 text-center">Censo Base</th>
                <th className="py-3 px-3 text-center">Status Portaria</th>
                <th className="py-3 px-3 text-right">Alunos Físicos</th>
                <th className="py-3 px-3 text-right">Alunos Ponderados</th>
                <th className="py-3 px-3 text-right">VAAF Base</th>
                <th className="py-3 px-3 text-right">VAAT União</th>
                <th className="py-3 px-3 text-right">VAAR Result.</th>
                <th className="py-3 px-3 text-right">Valor / Aluno</th>
                <th className="py-3 px-3 text-right">Receita Total Anual</th>
                <th className="py-3 px-3 text-right">Média Mensal</th>
                <th className="py-3 px-3 text-center">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {multiYearHistory.map((row) => (
                <tr 
                  key={row.financialYear}
                  className={`transition-all hover:bg-slate-800/50 ${
                    row.isCurrent ? 'bg-blue-950/60 font-bold border-l-4 border-l-blue-500' : ''
                  }`}
                >
                  <td className="py-3 px-3 font-extrabold text-white flex items-center gap-2">
                    <span>{row.financialYear}</span>
                    {row.isCurrent && (
                      <span className="text-2xs bg-blue-600 text-white px-2 py-0.5 rounded-md font-bold">
                        Ativo
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-center text-slate-400">
                    Censo {row.censoYear}
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span className={`text-2xs px-2 py-0.5 rounded-full font-bold ${
                      row.status === 'Oficial Realizado' ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/60' :
                      row.status === 'Estimado' ? 'bg-amber-950 text-amber-400 border border-amber-800/60' :
                      'bg-purple-950 text-purple-300 border border-purple-800/60'
                    }`}>
                      {row.status}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right font-medium text-slate-300">
                    {row.physicalStudents > 0 ? row.physicalStudents.toLocaleString('pt-BR') : '-'}
                  </td>
                  <td className="py-3 px-3 text-right font-bold text-white">
                    {row.weightedStudents > 0 ? row.weightedStudents.toFixed(1) : '-'}
                  </td>
                  <td className="py-3 px-3 text-right text-slate-300">
                    {formatBRL(row.vaaf)}
                  </td>
                  <td className="py-3 px-3 text-right text-emerald-400">
                    +{formatBRL(row.vaat)}
                  </td>
                  <td className="py-3 px-3 text-right text-purple-300">
                    +{formatBRL(row.vaar)}
                  </td>
                  <td className="py-3 px-3 text-right font-black text-white">
                    {formatBRL(row.totalPerStudent)}
                  </td>
                  <td className="py-3 px-3 text-right font-black text-emerald-400 text-sm">
                    {row.weightedStudents > 0 ? formatBRL(row.totalRevenueAnnual) : 'R$ 0,00'}
                  </td>
                  <td className="py-3 px-3 text-right text-slate-300">
                    {row.weightedStudents > 0 ? `${formatBRL(row.totalRevenueMonthly)}/mês` : 'R$ 0,00/mês'}
                  </td>
                  <td className="py-3 px-3 text-center">
                    {!row.isCurrent ? (
                      <button
                        onClick={() => handleSelectFinancialYear(row.financialYear)}
                        className="text-2xs px-2.5 py-1 bg-slate-800 hover:bg-blue-600 hover:text-white text-slate-300 rounded-lg transition-all font-semibold cursor-pointer border border-slate-700"
                      >
                        Carregar
                      </button>
                    ) : (
                      <span className="text-2xs text-emerald-400 font-extrabold flex items-center justify-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Selecionado
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Strategic Advice Card */}
      <div className="bg-blue-50 border border-blue-200 rounded-2xl p-5 text-slate-800 space-y-3">
        <h4 className="text-sm font-bold text-blue-900 flex items-center gap-2">
          <HelpCircle className="w-4 h-4 text-blue-600" />
          <span>Dicas de Gestão para Otimização de Recursos do FUNDEB no Censo Escolar</span>
        </h4>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-700">
          <li className="flex items-start space-x-2 bg-white p-3 rounded-xl border border-blue-100 shadow-2xs">
            <span className="text-blue-600 font-bold">•</span>
            <span><strong>Conferência do AEE:</strong> Verifique se todos os alunos com laudo / deficiência declarada estão regularmente matriculados e vinculados à turma de AEE na escola. O AEE garante fator de ponderação adicional de +1.20 por aluno no FUNDEB.</span>
          </li>
          <li className="flex items-start space-x-2 bg-white p-3 rounded-xl border border-blue-100 shadow-2xs">
            <span className="text-blue-600 font-bold">•</span>
            <span><strong>Carga Horária de Tempo Integral:</strong> Garantir que turmas com 7 horas diárias ou mais (35h a 40h semanais) estejam corretamente marcadas como Tempo Integral. O fator salta de 1.00 para 1.30/1.35 no Fundamental e 1.40 no Médio.</span>
          </li>
          <li className="flex items-start space-x-2 bg-white p-3 rounded-xl border border-blue-100 shadow-2xs">
            <span className="text-blue-600 font-bold">•</span>
            <span><strong>Escolas do Campo:</strong> Assegurar a identificação de localização em área rural/campo, pois assegura adicional de ponderação de 1.15 a 1.20 nos Anos Iniciais e Finais.</span>
          </li>
          <li className="flex items-start space-x-2 bg-white p-3 rounded-xl border border-blue-100 shadow-2xs">
            <span className="text-blue-600 font-bold">•</span>
            <span><strong>Prazos do Censo:</strong> As correções de vínculos no Sistema Educacenso durante a fase de retificação impactam diretamente o valor repassado no ano seguinte inteiro.</span>
          </li>
        </ul>
      </div>

      {/* Print View Section (Hidden on screen, visible when printing) */}
      <div className="hidden print:block text-black p-6 space-y-6">
        {headerConfig && (
          <div className="border-b pb-4 mb-4 text-center">
            <p className="font-bold text-sm uppercase">{headerConfig.line1}</p>
            <p className="text-xs">{headerConfig.line2}</p>
            <p className="text-xs">{headerConfig.line3}</p>
            <p className="text-xs font-semibold">{headerConfig.line4}</p>
          </div>
        )}

        <div className="text-center">
          <h1 className="text-lg font-bold uppercase">Relatório Oficial de Matrículas Ponderadas e Projeção do FUNDEB</h1>
          <p className="text-xs text-slate-600">Escola/Rede: {schoolName} • Ano do Censo: {year} • Ano Financeiro: {financialYear}</p>
        </div>

        <div className="border p-4 rounded text-xs space-y-2">
          <p><strong>Total de Matrículas Físicas:</strong> {calculations.totalPhysical}</p>
          <p><strong>Total de Matrículas Ponderadas:</strong> {calculations.totalWeightedEnrollments.toFixed(1)}</p>
          <p><strong>Fator de Ponderação Médio:</strong> {calculations.averageFactor.toFixed(2)}x</p>
          <p><strong>VAAF Utilizado:</strong> {formatBRL(customVaaf)}</p>
          <p className="text-sm font-bold"><strong>Previsão de Receita do FUNDEB ({financialYear}):</strong> {formatBRL(calculations.totalRevenueAnnual)}</p>
        </div>

        <table className="w-full text-left text-xs border-collapse border">
          <thead>
            <tr className="bg-slate-200 border-b font-bold">
              <th className="p-2 border">Etapa de Ensino</th>
              <th className="p-2 border">Jornada</th>
              <th className="p-2 border text-center">Físicas</th>
              <th className="p-2 border text-center">Fator</th>
              <th className="p-2 border text-center">Ponderadas</th>
              <th className="p-2 border text-right">Recurso Estimado (R$)</th>
            </tr>
          </thead>
          <tbody>
            {calculations.categoryDetails.map((row) => (
              <tr key={row.id} className="border-b">
                <td className="p-2 border font-semibold">{row.etapa}</td>
                <td className="p-2 border text-center">{row.jornada}</td>
                <td className="p-2 border text-center font-bold">{row.physicalCount}</td>
                <td className="p-2 border text-center">{row.factor.toFixed(2)}</td>
                <td className="p-2 border text-center font-bold">{row.weightedCount.toFixed(1)}</td>
                <td className="p-2 border text-right font-bold">{formatBRL(row.financialValue)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-bold bg-slate-100">
              <td colSpan={2} className="p-2 border text-right uppercase">TOTAL GERAL:</td>
              <td className="p-2 border text-center">{calculations.totalPhysical}</td>
              <td className="p-2 border text-center">{calculations.averageFactor.toFixed(2)}x</td>
              <td className="p-2 border text-center">{calculations.totalWeightedEnrollments.toFixed(1)}</td>
              <td className="p-2 border text-right text-sm">{formatBRL(calculations.totalRevenueAnnual)}</td>
            </tr>
          </tfoot>
        </table>

        {headerConfig?.signatures && headerConfig.signatures.length > 0 && (
          <div className="pt-16 grid grid-cols-2 gap-8 text-center text-xs">
            {headerConfig.signatures.map((sig) => (
              <div key={sig.id} className="border-t border-black pt-1">
                <p className="font-bold">{sig.name}</p>
                <p className="text-slate-600">{sig.role}</p>
                {sig.document && <p className="text-2xs text-slate-500">{sig.document}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

    </div>
  );
};
