import React, { useState, useMemo, useEffect } from 'react';
import { TeacherRecord, ReportHeaderConfig } from '../types';
import { fixMojibake, fixMojibakeDeep } from '../utils/csvParser';
import {
  formatCPF,
  formatTeacherComponentes,
  parsePosGraduacao,
  detectTeacherEtapaStage,
  extractCleanTurmaList
} from '../utils/teacherUtils';
import { getTeacherClassLinks } from '../utils/teacherSubjectUtils';
import { buildTeacherStageSummaryFromEntries, buildTeacherStageTableModel } from '../utils/teacherStageSummaryUtils';
import { resolveContextSchoolHeader } from '../utils/stageModalitiesSummaryUtils';
import { TeacherStagePreferencesPanel, useTeacherStagePreferences } from './TeacherStagePreferencesPanel';
import { X, Download, FileSpreadsheet, Eye, EyeOff, Filter, Users, Building2, Layers, SlidersHorizontal } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';

export interface TeacherReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  teachers: TeacherRecord[];
  teachersBySchool?: TeacherRecord[];
  initialListingMode?: 'por_escola' | 'cpf_unico';
  schoolName: string;
  year: string;
  headerConfig?: ReportHeaderConfig;
}

export type GroupByOption = 'geral' | 'escola' | 'turma' | 'etapa' | 'funcao' | 'vinculo';

export interface ColumnSelection {
  idInep: boolean;
  cpf: boolean;
  nome: boolean;
  escola: boolean;
  funcao: boolean;
  turmas: boolean;
  etapas: boolean;
  componentes: boolean;
  escolaridade: boolean;
  posGraduacao: boolean;
  vinculo: boolean;
}

export const TeacherReportModal: React.FC<TeacherReportModalProps> = ({
  isOpen,
  onClose,
  teachers: rawTeachers,
  teachersBySchool: rawTeachersBySchool,
  initialListingMode = 'por_escola',
  schoolName: rawSchoolName,
  year,
  headerConfig
}) => {
  const teachers = useMemo(() => fixMojibakeDeep(rawTeachers), [rawTeachers]);
  const teachersBySchool = useMemo(
    () => (rawTeachersBySchool && rawTeachersBySchool.length > 0 ? fixMojibakeDeep(rawTeachersBySchool) : teachers),
    [rawTeachersBySchool, teachers]
  );
  const schoolName = useMemo(() => fixMojibake(rawSchoolName), [rawSchoolName]);

  // States for report customization
  const { preferences: stagePrefs, updatePreferences: updateStagePrefs, resetPreferences: resetStagePrefs } = useTeacherStagePreferences();
  const [showStagePrefs, setShowStagePrefs] = useState<boolean>(false);
  const [listingMode, setListingMode] = useState<'por_escola' | 'cpf_unico'>(
    stagePrefs.countCriterion === 'cpf_unico' || stagePrefs.countCriterion === 'por_escola'
      ? stagePrefs.countCriterion
      : initialListingMode
  );
  const [groupBy, setGroupBy] = useState<GroupByOption>('geral');
  const [showCpf, setShowCpf] = useState<boolean>(false); // default CPF is hidden or toggleable
  const [selectedFuncaoFilter, setSelectedFuncaoFilter] = useState<string>('all');
  const [selectedEtapaFilter, setSelectedEtapaFilter] = useState<string>('all');
  const [includeStageSummary, setIncludeStageSummary] = useState<boolean>(true);

  useEffect(() => {
    if (stagePrefs.countCriterion === 'cpf_unico' || stagePrefs.countCriterion === 'por_escola') {
      setListingMode(stagePrefs.countCriterion);
    } else {
      setListingMode(initialListingMode);
    }
  }, [initialListingMode, isOpen, stagePrefs.countCriterion]);

  const [cols, setCols] = useState<ColumnSelection>({
    idInep: true,
    cpf: false, // synced with showCpf
    nome: true,
    escola: true,
    funcao: true,
    turmas: true,
    etapas: true,
    componentes: true,
    escolaridade: true,
    posGraduacao: true,
    vinculo: true
  });

  if (!isOpen) return null;

  // Toggle CPF and sync column
  const handleToggleCpf = (value: boolean) => {
    setShowCpf(value);
    setCols(prev => ({ ...prev, cpf: value }));
  };

  const isGenericSchoolName = (name?: string) =>
    !name || name.toUpperCase().startsWith('SELEÇÃO') || name.toUpperCase().startsWith('REDE MUNICIPAL');

  const resolveRecordSchool = (t: TeacherRecord): string => {
    const actualSchool = !isGenericSchoolName(t.schoolName)
      ? t.schoolName
      : !isGenericSchoolName(rawSchoolName)
      ? rawSchoolName
      : !isGenericSchoolName(schoolName)
      ? schoolName
      : t.schoolName || schoolName || 'Escola';
    return (actualSchool || 'Escola').trim();
  };

  // Compute counts for both modes to display on the toggle buttons
  const sourceRecordsForBySchool = teachersBySchool.length > 0 ? teachersBySchool : teachers;
  const bySchoolKeysSet = new Set<string>();
  const cpfUnicoKeysSet = new Set<string>();

  sourceRecordsForBySchool.forEach(t => {
    const cleanCpf = (t.cpf || '').replace(/\D/g, '');
    const personKey = cleanCpf.length >= 11 ? `CPF:${cleanCpf}` : `NAME:${(t.nome || '').trim().toUpperCase()}`;
    if (!personKey || personKey === 'NAME:') return;
    const tSchool = resolveRecordSchool(t);
    bySchoolKeysSet.add(`${tSchool.toUpperCase()}::${personKey}`);
    cpfUnicoKeysSet.add(personKey);
  });

  const bySchoolTotalCount = bySchoolKeysSet.size;
  const cpfUnicoTotalCount = cpfUnicoKeysSet.size;

  // Process professionals list according to listingMode ('por_escola' = 236 vs 'cpf_unico' = 206)
  const uniqueProfMap = new Map<string, {
    id: string;
    cpf: string;
    primary: TeacherRecord;
    allRecords: TeacherRecord[];
    funcaoNormalizada: string;
    turmas: string[];
    escolas: string[];
    etapas: string[];
    componentesSet: Set<string>;
  }>();

  sourceRecordsForBySchool.forEach(t => {
    const cleanCpf = (t.cpf || '').replace(/\D/g, '');
    const personKey = cleanCpf.length >= 11 ? `CPF:${cleanCpf}` : `NAME:${(t.nome || '').trim().toUpperCase()}`;
    if (!personKey || personKey === 'NAME:') return;

    const tSchool = resolveRecordSchool(t);
    const mapKey = listingMode === 'por_escola'
      ? `${tSchool.toUpperCase()}::${personKey}`
      : personKey;

    const links = getTeacherClassLinks(t);
    const rawTurmas = links.length > 0 ? links.map(l => l.turma) : [t.nomeTurma];
    const cleanTurmas = extractCleanTurmaList(rawTurmas);
    const extractedComps = new Set<string>(t.componentesCurriculares || []);
    links.forEach(l => (l.comps || []).forEach(c => c && extractedComps.add(c)));

    const extractedEtapas: string[] = [];
    if (links.length > 0) {
      links.forEach(l => {
        const stg = detectTeacherEtapaStage(l.etapaEnsino || t.etapaEnsino, l.turma || t.nomeTurma);
        if (stg && !extractedEtapas.includes(stg)) extractedEtapas.push(stg);
      });
    } else if (t.etapaEnsino) {
      const stg = detectTeacherEtapaStage(t.etapaEnsino, t.nomeTurma);
      if (stg) extractedEtapas.push(stg);
    }

    const isDocenteFuncao = (t.funcao || '').toLowerCase().includes('docente') || (t.funcao || '').toLowerCase().includes('professor');

    if (!uniqueProfMap.has(mapKey)) {
      uniqueProfMap.set(mapKey, {
        id: t.identificacaoUnica || t.id || 'N/A',
        cpf: formatCPF(t.cpf),
        primary: t,
        allRecords: [t],
        funcaoNormalizada: t.funcao || 'Docente',
        turmas: cleanTurmas,
        escolas: tSchool ? [tSchool] : [],
        etapas: extractedEtapas,
        componentesSet: extractedComps
      });
    } else {
      const existing = uniqueProfMap.get(mapKey)!;
      existing.allRecords.push(t);

      if (tSchool && !existing.escolas.includes(tSchool)) {
        existing.escolas.push(tSchool);
      }

      cleanTurmas.forEach(trimmed => {
        if (trimmed && !existing.turmas.includes(trimmed)) {
          existing.turmas.push(trimmed);
        }
      });

      extractedEtapas.forEach(stg => {
        if (stg && !existing.etapas.includes(stg)) {
          existing.etapas.push(stg);
        }
      });

      extractedComps.forEach(c => existing.componentesSet.add(c));

      if ((!existing.cpf || existing.cpf === 'Não informado') && formatCPF(t.cpf) !== 'Não informado') {
        existing.cpf = formatCPF(t.cpf);
      }
      if ((!existing.id || existing.id === 'N/A') && t.identificacaoUnica) {
        existing.id = t.identificacaoUnica;
      }

      const existingIsDocente =
        existing.funcaoNormalizada.toLowerCase().includes('docente') ||
        existing.funcaoNormalizada.toLowerCase().includes('professor');
      if (!existingIsDocente && isDocenteFuncao) {
        existing.funcaoNormalizada = t.funcao || 'Docente';
      }
    }
  });

  let profList = Array.from(uniqueProfMap.values()).map(p => ({
    id: p.id,
    cpf: p.cpf,
    nome: p.primary.nome,
    escolaStr: p.escolas.join(' • ') || schoolName,
    funcao: p.funcaoNormalizada,
    turmasStr: p.turmas.join('; ') || 'Sem alocação',
    etapasStr: p.etapas.join(', ') || 'Geral',
    componentesStr: formatTeacherComponentes(Array.from(p.componentesSet), p.primary.funcao),
    escolaridade: p.primary.escolaridadeMax || 'Não informada',
    posGraduacao: parsePosGraduacao(p.primary.posGraduacao).join(', ') || '--',
    vinculo: p.primary.situacaoFuncional || 'Não informado',
    raw: p
  })).sort((a, b) => {
    const cmpName = a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' });
    if (cmpName !== 0) return cmpName;
    return a.escolaStr.localeCompare(b.escolaStr, 'pt-BR', { sensitivity: 'base' });
  });

  // Apply filters if selected
  if (selectedFuncaoFilter !== 'all') {
    profList = profList.filter(p => p.funcao === selectedFuncaoFilter);
  }

  if (selectedEtapaFilter !== 'all') {
    profList = profList.filter(p => p.raw.etapas.includes(selectedEtapaFilter));
  }

  // Available filter options
  const allFuncoes = Array.from(new Set(Array.from(uniqueProfMap.values()).map(p => p.funcaoNormalizada)))
    .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }));
  const allEtapasSet = new Set<string>();
  uniqueProfMap.forEach(p => p.etapas.forEach(e => allEtapasSet.add(e)));
  const allEtapas = Array.from(allEtapasSet)
    .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }));

  // Grouping logic for rendering/exporting
  const getGroupedData = () => {
    if (groupBy === 'geral') {
      return [{
        groupTitle: listingMode === 'por_escola'
          ? `TODOS OS PROFISSIONAIS EM SALA — POR ESCOLA / CENSO (${profList.length})`
          : `TODOS OS PROFISSIONAIS — CPF ÚNICO NA REDE (${profList.length})`,
        items: profList
      }];
    }

    const groupsMap = new Map<string, typeof profList>();

    profList.forEach(p => {
      let key = 'Outros';
      if (groupBy === 'escola') {
        const escolas = p.raw.escolas.length > 0 ? p.raw.escolas : [schoolName || 'Escola'];
        escolas.forEach(sName => {
          if (!groupsMap.has(sName)) groupsMap.set(sName, []);
          groupsMap.get(sName)!.push(p);
        });
        return;
      } else if (groupBy === 'turma') {
        const turmas = p.raw.turmas.length > 0 ? p.raw.turmas : ['Sem Turma Alocada'];
        turmas.forEach(tName => {
          if (!groupsMap.has(tName)) groupsMap.set(tName, []);
          groupsMap.get(tName)!.push(p);
        });
        return;
      } else if (groupBy === 'etapa') {
        const etapas = p.raw.etapas.length > 0 ? p.raw.etapas : ['Sem Etapa Definida'];
        etapas.forEach(eName => {
          if (!groupsMap.has(eName)) groupsMap.set(eName, []);
          groupsMap.get(eName)!.push(p);
        });
        return;
      } else if (groupBy === 'funcao') {
        key = p.funcao || 'Outros';
      } else if (groupBy === 'vinculo') {
        key = p.vinculo || 'Outros';
      }

      if (!groupsMap.has(key)) groupsMap.set(key, []);
      groupsMap.get(key)!.push(p);
    });

    const result: Array<{ groupTitle: string; items: typeof profList }> = [];
    groupsMap.forEach((items, groupTitle) => {
      result.push({ groupTitle, items });
    });

    return result.sort((a, b) => a.groupTitle.localeCompare(b.groupTitle, 'pt-BR', { numeric: true, sensitivity: 'base' }));
  };


  const groupedData = getGroupedData();

  const stageSummary = buildTeacherStageSummaryFromEntries(
    profList.map((p, idx) => ({
      entryKey: `${p.escolaStr}::${p.id}::${idx}`,
      funcao: p.funcao,
      records: p.raw.allRecords
    })),
    { mode: listingMode, preferences: stagePrefs }
  );
  const stageTableModel = buildTeacherStageTableModel(stageSummary);
  const stagePdfTableModel = buildTeacherStageTableModel(stageSummary, { pdfBulletPrefix: true });

  const resolvedSchool = resolveContextSchoolHeader(
    profList.flatMap(p => p.raw.allRecords),
    schoolName
  );
  const effectiveSchoolName = resolvedSchool.schoolName;
  const effectiveSchoolInep = resolvedSchool.schoolInep;

  const modeCriterionLabel = listingMode === 'por_escola'
    ? `Critério Censo Por Escola (${bySchoolTotalCount} em sala)`
    : `CPFs Únicos na Rede (${cpfUnicoTotalCount} pessoas)`;

  // PDF Export
  const handleExportPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';

    let currentY = 12;

    // Header
    doc.setFillColor(30, 41, 59); // slate-800
    doc.rect(0, 0, 297, 23, 'F');

    doc.setFont(fontName, 'bold');
    doc.setFontSize(8);
    doc.setTextColor(203, 213, 225);
    const orgLine = [headerConfig?.line2, headerConfig?.line3].filter(Boolean).join(' · ') || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO';
    doc.text(orgLine.toUpperCase(), 14, 7.5);

    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    const schoolTitle = headerConfig?.line5?.trim()
      ? headerConfig.line5.trim().toUpperCase()
      : `${effectiveSchoolName.toUpperCase()}${effectiveSchoolInep ? ` (INEP: ${effectiveSchoolInep})` : ''}`;
    doc.text(`${schoolTitle} — RELATÓRIO DE PROFISSIONAIS DA EDUCAÇÃO`, 14, 13.5);

    doc.setFontSize(8);
    doc.setFont(fontName, 'normal');
    doc.text(`Censo Escolar ${year} · ${modeCriterionLabel} · Total listado: ${profList.length} · Agrupado por: ${groupBy.toUpperCase()} · CPF: ${showCpf ? 'EXIBIDO' : 'OCULTO'}`, 14, 19);

    currentY = 29;

    // Construct table headers
    const headers: string[] = ['#'];
    if (cols.idInep) headers.push('ID INEP / CENSO');
    if (cols.cpf && showCpf) headers.push('CPF');
    if (cols.nome) headers.push('NOME DO PROFISSIONAL');
    if (cols.escola) headers.push('ESCOLA / UNIDADE');
    if (cols.funcao) headers.push('FUNÇÃO / CARGO');
    if (cols.turmas) headers.push('TURMAS');
    if (cols.etapas) headers.push('ETAPAS');
    if (cols.componentes) headers.push('DISCIPLINAS / COMPONENTES');
    if (cols.escolaridade) headers.push('ESCOLARIDADE');
    if (cols.posGraduacao) headers.push('PÓS-GRADUAÇÃO');
    if (cols.vinculo) headers.push('VÍNCULO FUNCIONAL');

    if (includeStageSummary) {
      doc.setFont(fontName, 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(30, 41, 59);
      doc.text('QUADRO-RESUMO QUANTITATIVO POR ETAPA DE ENSINO', 14, currentY);
      currentY += 3;

      const summaryBody = stagePdfTableModel.rows.map(r => r.cells);
      summaryBody.push(stagePdfTableModel.footerCells);

      const extraCount = Math.max(1, stagePdfTableModel.columns.length - 1);
      const firstColW = Math.max(92, 269 - extraCount * 28);
      const otherColW = (269 - firstColW) / extraCount;
      const stageColStyles: Record<number, any> = {};
      stagePdfTableModel.columns.forEach((col, idx) => {
        stageColStyles[idx] =
          idx === 0
            ? { cellWidth: firstColW }
            : { cellWidth: otherColW, halign: 'center', fontStyle: col.key === 'total' ? 'bold' : 'normal' };
      });

      autoTable(doc, {
        startY: currentY,
        head: [stagePdfTableModel.columns.map(c => c.label)],
        body: summaryBody,
        theme: 'grid',
        styles: { fontSize: 7.4, font: fontName, cellPadding: 1.5 },
        headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
        columnStyles: stageColStyles,
        didParseCell: (data) => {
          if (data.section === 'body') {
            const rIdx = data.row.index;
            if (rIdx === summaryBody.length - 1) {
              data.cell.styles.fillColor = [226, 232, 240];
              data.cell.styles.fontStyle = 'bold';
            } else {
              const rowMeta = stagePdfTableModel.rows[rIdx]?.meta;
              if (rowMeta?.isGroupTotal) {
                data.cell.styles.fillColor = [239, 246, 255];
                data.cell.styles.fontStyle = 'bold';
              } else if (rowMeta?.isSubRow) {
                data.cell.styles.textColor = [71, 85, 105];
              }
            }
          }
        },
        margin: { left: 14, right: 14 }
      });

      currentY = (doc as any).lastAutoTable.finalY + 8;
    }

    groupedData.forEach((grp) => {
      if (currentY > 170) {
        doc.addPage();
        currentY = 15;
      }

      doc.setFont(fontName, 'bold');
      doc.setFontSize(10);
      doc.setTextColor(30, 41, 59);
      doc.text(`${grp.groupTitle.toUpperCase()} (${grp.items.length} profissional${grp.items.length > 1 ? 'is' : ''})`, 14, currentY);
      currentY += 4;

      const tableRows = grp.items.map((item, idx) => {
        const row: string[] = [(idx + 1).toString()];
        if (cols.idInep) row.push(item.id);
        if (cols.cpf && showCpf) row.push(formatCPF(item.cpf));
        if (cols.nome) row.push(item.nome);
        if (cols.escola) row.push(item.escolaStr);
        if (cols.funcao) row.push(item.funcao);
        if (cols.turmas) row.push(item.turmasStr);
        if (cols.etapas) row.push(item.etapasStr);
        if (cols.componentes) row.push(item.componentesStr);
        if (cols.escolaridade) row.push(item.escolaridade);
        if (cols.posGraduacao) row.push(item.posGraduacao);
        if (cols.vinculo) row.push(item.vinculo);
        return row;
      });

      autoTable(doc, {
        startY: currentY,
        head: [headers],
        body: tableRows,
        theme: 'grid',
        styles: { fontSize: 6.8, font: fontName, cellPadding: 1.4 },
        headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        margin: { left: 14, right: 14 }
      });

      currentY = (doc as any).lastAutoTable.finalY + 8;
    });

    // Page numbers & custom footer
    const totalP = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    const defaultFooter = `Documento Oficial · ${effectiveSchoolName}${effectiveSchoolInep ? ` (INEP: ${effectiveSchoolInep})` : ''} · ${modeCriterionLabel}`;
    for (let i = 1; i <= totalP; i++) {
      doc.setPage(i);
      doc.setFontSize(7.5);
      doc.setFont(fontName, 'normal');
      doc.setTextColor(148, 163, 184);
      doc.line(14, 196, 283, 196);
      doc.text(customFooter || defaultFooter, 14, 200);
      doc.text(`Página ${i} de ${totalP}`, 283, 200, { align: 'right' });
    }

    doc.save(`relatorio_profissionais_${listingMode}_${effectiveSchoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
  };

  // CSV Export
  const handleExportCSV = () => {
    const exportRows: any[] = [];

    groupedData.forEach(grp => {
      grp.items.forEach((item, idx) => {
        const row: any = { 'Nº': idx + 1 };
        if (groupBy !== 'geral') row['Grupo'] = grp.groupTitle;
        if (cols.idInep) row['ID INEP / Censo'] = item.id;
        if (cols.cpf && showCpf) row['CPF'] = formatCPF(item.cpf);
        if (cols.nome) row['Nome do Profissional'] = item.nome;
        if (cols.escola) row['Escola / Unidade'] = item.escolaStr;
        if (cols.funcao) row['Função / Cargo'] = item.funcao;
        if (cols.turmas) row['Turmas'] = item.turmasStr;
        if (cols.etapas) row['Etapas de Ensino'] = item.etapasStr;
        if (cols.componentes) row['Componentes Curriculares'] = item.componentesStr;
        if (cols.escolaridade) row['Escolaridade'] = item.escolaridade;
        if (cols.posGraduacao) row['Pós-Graduação'] = item.posGraduacao;
        if (cols.vinculo) row['Vínculo Funcional'] = item.vinculo;

        exportRows.push(row);
      });
    });

    const csvStr = Papa.unparse(exportRows, { delimiter: ';' });
    const blob = new Blob(['\ufeff' + csvStr], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `relatorio_profissionais_${listingMode}_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Excel (.xlsx) Export
  const handleExportXLSX = () => {
    const exportRows: any[] = [];

    groupedData.forEach(grp => {
      grp.items.forEach((item, idx) => {
        const row: any = { 'Nº': idx + 1 };
        if (groupBy !== 'geral') row['Grupo'] = grp.groupTitle;
        if (cols.idInep) row['ID INEP / Censo'] = item.id;
        if (cols.cpf && showCpf) row['CPF'] = formatCPF(item.cpf);
        if (cols.nome) row['Nome do Profissional'] = item.nome;
        if (cols.escola) row['Escola / Unidade'] = item.escolaStr;
        if (cols.funcao) row['Função / Cargo'] = item.funcao;
        if (cols.turmas) row['Turmas'] = item.turmasStr;
        if (cols.etapas) row['Etapas de Ensino'] = item.etapasStr;
        if (cols.componentes) row['Componentes Curriculares'] = item.componentesStr;
        if (cols.escolaridade) row['Escolaridade'] = item.escolaridade;
        if (cols.posGraduacao) row['Pós-Graduação'] = item.posGraduacao;
        if (cols.vinculo) row['Vínculo Funcional'] = item.vinculo;

        exportRows.push(row);
      });
    });

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Profissionais');

    if (includeStageSummary) {
      const stageRows = [
        ...stageTableModel.rows.map(r => {
          const obj: Record<string, string | number> = {};
          stageTableModel.columns.forEach((col, idx) => {
            obj[col.label] = idx === 0 || col.key === 'pct' ? r.cells[idx] : Number(r.cells[idx]);
          });
          return obj;
        }),
        (() => {
          const obj: Record<string, string | number> = {};
          stageTableModel.columns.forEach((col, idx) => {
            obj[col.label] = idx === 0 || col.key === 'pct' ? stageTableModel.footerCells[idx] : Number(stageTableModel.footerCells[idx]);
          });
          return obj;
        })()
      ];
      const stageWs = XLSX.utils.json_to_sheet(stageRows);
      stageWs['!cols'] = stageTableModel.columns.map((_, cIdx) => ({ wch: cIdx === 0 ? 44 : 15 }));
      XLSX.utils.book_append_sheet(workbook, stageWs, 'Resumo por Etapa');
    }

    XLSX.writeFile(workbook, `relatorio_profissionais_${listingMode}_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.xlsx`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-6xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[92vh]">
        
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-blue-600/30 text-blue-400 rounded-2xl border border-blue-500/30">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black leading-tight">
                Relatório Personalizado de Profissionais ({profList.length} listados)
              </h2>
              <p className="text-xs text-slate-400">
                {schoolName} · Censo {year} · Alterne entre {bySchoolTotalCount} Por Escola (Censo) e {cpfUnicoTotalCount} CPFs Únicos
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Configuration Bar */}
        <div className="p-5 bg-slate-50 border-b border-slate-200 space-y-4 shrink-0">

          {/* Critério de Listagem Toggle + Personalização */}
          <div className="bg-white p-3 rounded-2xl border border-slate-200 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
            <div>
              <span className="text-xs font-extrabold uppercase text-slate-800 tracking-wider flex items-center space-x-1.5">
                <Building2 className="w-4 h-4 text-emerald-600" />
                <span>Critério de Contagem e Listagem (Educacenso):</span>
              </span>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Escolha entre <strong>{bySchoolTotalCount} por escola</strong> ou <strong>{cpfUnicoTotalCount} CPFs únicos na rede</strong> e personalize a hierarquia das etapas e funções.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 w-full lg:w-auto">
              <button
                type="button"
                onClick={() => {
                  setListingMode('por_escola');
                  updateStagePrefs({ countCriterion: 'por_escola' });
                }}
                className={`flex-1 sm:flex-none px-3 py-2 rounded-xl text-xs font-black transition cursor-pointer border ${
                  listingMode === 'por_escola'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
              >
                Por Escola / Censo ({bySchoolTotalCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setListingMode('cpf_unico');
                  updateStagePrefs({ countCriterion: 'cpf_unico' });
                }}
                className={`flex-1 sm:flex-none px-3 py-2 rounded-xl text-xs font-black transition cursor-pointer border ${
                  listingMode === 'cpf_unico'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
              >
                CPF Único ({cpfUnicoTotalCount})
              </button>
              <button
                type="button"
                onClick={() => setShowStagePrefs(v => !v)}
                className={`flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-black transition cursor-pointer border ${
                  showStagePrefs
                    ? 'bg-indigo-700 text-white border-indigo-700 shadow-xs'
                    : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Personalizar Regras e Hierarquia</span>
              </button>
            </div>
          </div>

          {showStagePrefs && (
            <TeacherStagePreferencesPanel
              preferences={stagePrefs}
              onChange={updateStagePrefs}
              onReset={resetStagePrefs}
              onCriterionChange={(criterion) => {
                if (criterion === 'cpf_unico' || criterion === 'por_escola') {
                  setListingMode(criterion);
                }
              }}
              compact
            />
          )}
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            
            {/* Grouping Option */}
            <div className="space-y-1.5">
              <label className="text-xs font-extrabold uppercase text-slate-700 tracking-wider flex items-center space-x-1.5">
                <Layers className="w-3.5 h-3.5 text-blue-600" />
                <span>Agrupar Relatório Por:</span>
              </label>
              <select
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as GroupByOption)}
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-hidden focus:border-blue-500 cursor-pointer shadow-2xs"
              >
                <option value="geral">Lista Geral (Todos os {profList.length} Profissionais)</option>
                <option value="escola">Separado por Escola / Unidade Escolar</option>
                <option value="turma">Agrupado por Turmas Alocadas</option>
                <option value="etapa">Agrupado por Etapas de Ensino</option>
                <option value="funcao">Agrupado por Função / Cargo</option>
                <option value="vinculo">Agrupado por Vínculo Funcional</option>
              </select>
            </div>

            {/* CPF Toggle */}
            <div className="space-y-1.5">
              <label className="text-xs font-extrabold uppercase text-slate-700 tracking-wider flex items-center space-x-1.5">
                {showCpf ? <Eye className="w-3.5 h-3.5 text-emerald-600" /> : <EyeOff className="w-3.5 h-3.5 text-amber-600" />}
                <span>Opção de CPF:</span>
              </label>
              <div className="flex items-center space-x-2 bg-white border border-slate-300 rounded-xl p-1.5 shadow-2xs">
                <button
                  type="button"
                  onClick={() => handleToggleCpf(false)}
                  className={`flex-1 py-1 px-2 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                    !showCpf ? 'bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Ocultar CPF
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleCpf(true)}
                  className={`flex-1 py-1 px-2 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                    showCpf ? 'bg-emerald-100 text-emerald-900 border border-emerald-300 shadow-2xs' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Exibir CPF
                </button>
              </div>
            </div>

            {/* Filter by Function */}
            <div className="space-y-1.5">
              <label className="text-xs font-extrabold uppercase text-slate-700 tracking-wider flex items-center space-x-1.5">
                <Filter className="w-3.5 h-3.5 text-purple-600" />
                <span>Filtrar por Função:</span>
              </label>
              <select
                value={selectedFuncaoFilter}
                onChange={(e) => setSelectedFuncaoFilter(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-hidden focus:border-blue-500 cursor-pointer shadow-2xs"
              >
                <option value="all">Todas as Funções ({allFuncoes.length})</option>
                {allFuncoes.map(f => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </div>

            {/* Filter by Etapa */}
            <div className="space-y-1.5">
              <label className="text-xs font-extrabold uppercase text-slate-700 tracking-wider flex items-center space-x-1.5">
                <Filter className="w-3.5 h-3.5 text-indigo-600" />
                <span>Filtrar por Etapa:</span>
              </label>
              <select
                value={selectedEtapaFilter}
                onChange={(e) => setSelectedEtapaFilter(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-hidden focus:border-blue-500 cursor-pointer shadow-2xs"
              >
                <option value="all">Todas as Etapas ({allEtapas.length})</option>
                {allEtapas.map(et => (
                  <option key={et} value={et}>{et}</option>
                ))}
              </select>
            </div>

          </div>

          {/* Selectable Columns Toggles */}
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 space-y-2">
            <span className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider block">
              Escolha as colunas a serem incluídas no relatório:
            </span>
            <div className="flex flex-wrap gap-2 text-xs">
              <label className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border bg-slate-50 cursor-pointer text-slate-800 font-semibold">
                <input
                  type="checkbox"
                  checked={cols.idInep}
                  onChange={(e) => setCols(prev => ({ ...prev, idInep: e.target.checked }))}
                  className="rounded text-blue-600"
                />
                <span>ID INEP / Censo</span>
              </label>

              <label className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border cursor-pointer font-semibold ${
                showCpf ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-slate-50 border-slate-200 text-slate-500'
              }`}>
                <input
                  type="checkbox"
                  checked={cols.cpf}
                  onChange={(e) => handleToggleCpf(e.target.checked)}
                  className="rounded text-blue-600"
                />
                <span>CPF ({showCpf ? 'Visível' : 'Oculto'})</span>
              </label>

              <label className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border bg-slate-50 cursor-pointer text-slate-800 font-semibold opacity-75">
                <input type="checkbox" checked={cols.nome} disabled className="rounded text-blue-600" />
                <span>Nome (Obrigatório)</span>
              </label>

              <label className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border bg-slate-50 cursor-pointer text-slate-800 font-semibold">
                <input
                  type="checkbox"
                  checked={cols.escola}
                  onChange={(e) => setCols(prev => ({ ...prev, escola: e.target.checked }))}
                  className="rounded text-blue-600"
                />
                <span>Escola / Unidade</span>
              </label>

              <label className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border bg-slate-50 cursor-pointer text-slate-800 font-semibold">
                <input
                  type="checkbox"
                  checked={cols.funcao}
                  onChange={(e) => setCols(prev => ({ ...prev, funcao: e.target.checked }))}
                  className="rounded text-blue-600"
                />
                <span>Função / Cargo</span>
              </label>

              <label className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border bg-slate-50 cursor-pointer text-slate-800 font-semibold">
                <input
                  type="checkbox"
                  checked={cols.turmas}
                  onChange={(e) => setCols(prev => ({ ...prev, turmas: e.target.checked }))}
                  className="rounded text-blue-600"
                />
                <span>Turmas Alocadas</span>
              </label>

              <label className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border bg-slate-50 cursor-pointer text-slate-800 font-semibold">
                <input
                  type="checkbox"
                  checked={cols.etapas}
                  onChange={(e) => setCols(prev => ({ ...prev, etapas: e.target.checked }))}
                  className="rounded text-blue-600"
                />
                <span>Etapas de Ensino</span>
              </label>

              <label className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border bg-slate-50 cursor-pointer text-slate-800 font-semibold">
                <input
                  type="checkbox"
                  checked={cols.componentes}
                  onChange={(e) => setCols(prev => ({ ...prev, componentes: e.target.checked }))}
                  className="rounded text-blue-600"
                />
                <span>Disciplinas / Componentes</span>
              </label>

              <label className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border bg-slate-50 cursor-pointer text-slate-800 font-semibold">
                <input
                  type="checkbox"
                  checked={cols.escolaridade}
                  onChange={(e) => setCols(prev => ({ ...prev, escolaridade: e.target.checked }))}
                  className="rounded text-blue-600"
                />
                <span>Escolaridade</span>
              </label>

              <label className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border bg-slate-50 cursor-pointer text-slate-800 font-semibold">
                <input
                  type="checkbox"
                  checked={cols.posGraduacao}
                  onChange={(e) => setCols(prev => ({ ...prev, posGraduacao: e.target.checked }))}
                  className="rounded text-blue-600"
                />
                <span>Pós-Graduação</span>
              </label>

              <label className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border bg-slate-50 cursor-pointer text-slate-800 font-semibold">
                <input
                  type="checkbox"
                  checked={cols.vinculo}
                  onChange={(e) => setCols(prev => ({ ...prev, vinculo: e.target.checked }))}
                  className="rounded text-blue-600"
                />
                <span>Vínculo Funcional</span>
              </label>

              <label className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border cursor-pointer font-bold ${
                includeStageSummary ? 'bg-indigo-50 border-indigo-300 text-indigo-900' : 'bg-slate-50 border-slate-200 text-slate-500'
              }`}>
                <input
                  type="checkbox"
                  checked={includeStageSummary}
                  onChange={(e) => setIncludeStageSummary(e.target.checked)}
                  className="rounded text-indigo-600"
                />
                <span>Quadro-Resumo por Etapa</span>
              </label>
            </div>
          </div>

        </div>

        {/* Live Preview Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 bg-white">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="text-xs font-black uppercase text-slate-600 tracking-wider">
              Pré-visualização do Relatório ({profList.length} registro(s) — {modeCriterionLabel})
            </span>
            <span className="text-[11px] font-semibold text-slate-500">
              Mostrando agrupamento por {groupBy.toUpperCase()}
            </span>
          </div>

          <div className="space-y-6">
            {includeStageSummary && (
              <div className="border border-indigo-200 rounded-2xl overflow-hidden shadow-2xs">
                <div className="px-4 py-2.5 bg-indigo-950 text-white font-black text-xs uppercase flex items-center justify-between">
                  <span>QUADRO-RESUMO: PROFISSIONAIS POR ETAPA DE ENSINO</span>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-500/40 text-indigo-100 text-[10px]">
                    {stageSummary.totalUnique} único(s)
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-slate-700 font-extrabold border-b border-slate-200 text-[11px]">
                      <tr>
                        {stageTableModel.columns.map((col, cIdx) => (
                          <th key={col.key} className={cIdx === 0 ? 'py-2 px-3' : 'py-2 px-3 text-center'}>
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-[11px]">
                      {stageTableModel.rows.map(({ meta: row, cells }) => (
                        <tr
                          key={row.id}
                          className={
                            row.isGroupTotal
                              ? 'bg-indigo-50/70 font-extrabold text-slate-900'
                              : row.isSubRow
                              ? 'bg-slate-50/40 text-slate-600'
                              : 'hover:bg-slate-50 text-slate-800'
                          }
                        >
                          {cells.map((cell, cIdx) => {
                            const colKey = stageTableModel.columns[cIdx].key;
                            if (cIdx === 0) {
                              return (
                                <td key={colKey} className={`py-1.5 px-3 ${row.isSubRow ? 'pl-6' : 'font-bold'}`}>
                                  {cell}
                                </td>
                              );
                            }
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-3 text-center ${
                                  colKey === 'total'
                                    ? 'font-black text-slate-900'
                                    : colKey === 'docentes'
                                    ? 'font-semibold text-blue-800'
                                    : colKey === 'auxiliares'
                                    ? 'font-semibold text-sky-800'
                                    : colKey === 'apoio'
                                    ? 'font-semibold text-purple-800'
                                    : colKey === 'monitores'
                                    ? 'font-semibold text-amber-800'
                                    : colKey === 'pct'
                                    ? 'font-mono text-slate-600'
                                    : 'font-semibold text-slate-700'
                                }`}
                              >
                                {cell}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                      <tr className="bg-slate-200/80 border-t-2 border-slate-300 font-black text-slate-900">
                        {stageTableModel.footerCells.map((cell, cIdx) => (
                          <td
                            key={stageTableModel.columns[cIdx].key}
                            className={
                              cIdx === 0
                                ? 'py-2 px-3 uppercase'
                                : stageTableModel.columns[cIdx].key === 'pct'
                                ? 'py-2 px-3 text-center font-mono'
                                : 'py-2 px-3 text-center'
                            }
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

            {groupedData.map((grp, gIdx) => (
              <div key={gIdx} className="border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
                
                {/* Group Title Banner */}
                <div className="px-4 py-2.5 bg-slate-900 text-white font-black text-xs uppercase flex items-center justify-between">
                  <span>{grp.groupTitle}</span>
                  <span className="px-2 py-0.5 rounded-full bg-blue-500/30 text-blue-300 text-[10px]">
                    {grp.items.length} profissional(is)
                  </span>
                </div>

                {/* Group Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-slate-700 font-extrabold border-b border-slate-200 text-[11px]">
                      <tr>
                        <th className="py-2 px-3 text-center">#</th>
                        {cols.idInep && <th className="py-2 px-3">ID INEP</th>}
                        {cols.cpf && showCpf && <th className="py-2 px-3">CPF</th>}
                        {cols.nome && <th className="py-2 px-3">NOME DO PROFISSIONAL</th>}
                        {cols.escola && <th className="py-2 px-3">ESCOLA / UNIDADE</th>}
                        {cols.funcao && <th className="py-2 px-3">FUNÇÃO / CARGO</th>}
                        {cols.turmas && <th className="py-2 px-3">TURMAS</th>}
                        {cols.etapas && <th className="py-2 px-3">ETAPAS</th>}
                        {cols.componentes && <th className="py-2 px-3">DISCIPLINAS</th>}
                        {cols.escolaridade && <th className="py-2 px-3">ESCOLARIDADE</th>}
                        {cols.posGraduacao && <th className="py-2 px-3">PÓS-GRADUAÇÃO</th>}
                        {cols.vinculo && <th className="py-2 px-3">VÍNCULO</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-[11px]">
                      {grp.items.map((item, idx) => (
                        <tr key={idx} className="hover:bg-slate-50 transition">
                          <td className="py-2 px-3 text-center font-mono text-slate-400 font-bold">{idx + 1}</td>
                          {cols.idInep && <td className="py-2 px-3 font-mono text-slate-700 font-semibold">{item.id}</td>}
                          {cols.cpf && showCpf && <td className="py-2 px-3 font-mono text-slate-800">{formatCPF(item.cpf)}</td>}
                          {cols.nome && <td className="py-2 px-3 font-bold text-slate-900">{item.nome}</td>}
                          {cols.escola && <td className="py-2 px-3 font-semibold text-slate-700">{item.escolaStr}</td>}
                          {cols.funcao && <td className="py-2 px-3 text-slate-700 font-semibold">{item.funcao}</td>}
                          {cols.turmas && <td className="py-2 px-3 text-slate-600">{item.turmasStr}</td>}
                          {cols.etapas && <td className="py-2 px-3 text-slate-600">{item.etapasStr}</td>}
                          {cols.componentes && <td className="py-2 px-3 text-slate-600 max-w-xs truncate">{item.componentesStr}</td>}
                          {cols.escolaridade && <td className="py-2 px-3 text-slate-600">{item.escolaridade}</td>}
                          {cols.posGraduacao && <td className="py-2 px-3 text-slate-600">{item.posGraduacao}</td>}
                          {cols.vinculo && <td className="py-2 px-3 text-slate-600 font-medium">{item.vinculo}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

              </div>
            ))}
          </div>
        </div>

        {/* Footer Exports */}
        <div className="px-6 py-4 bg-slate-100 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-500 font-semibold">
            {profList.length} profissionais listados ({modeCriterionLabel}) · CPF {showCpf ? 'Visível' : 'Ocultado'}
          </p>

          <div className="flex items-center space-x-2">
            <button
              onClick={handleExportCSV}
              className="px-3.5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4 text-slate-600" />
              <span>Exportar CSV ({profList.length})</span>
            </button>

            <button
              onClick={handleExportXLSX}
              className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-xs"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Exportar Excel ({profList.length} .xlsx)</span>
            </button>

            <button
              onClick={handleExportPDF}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-md"
            >
              <Download className="w-4 h-4" />
              <span>Baixar PDF Oficial ({profList.length})</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
