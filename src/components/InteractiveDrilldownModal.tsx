import React, { useState, useMemo, useEffect } from 'react';
import { StudentRecord, TeacherRecord, ClassRecord, ReportHeaderConfig } from '../types';
import { hasDeficienciaOuAutismo, hasTranstornoAprendizagem, hasAEE } from '../utils/pcdUtils';
import { ClassSubjectStatus, cleanTurmaNameForMatch } from '../utils/teacherSubjectUtils';
import { resolveContextSchoolHeader } from '../utils/stageModalitiesSummaryUtils';
import { X, Search, Download, Users, GraduationCap, School, FileText, FileSpreadsheet, Building2, Layers, ArrowUpDown, ArrowUp, ArrowDown, AlertTriangle, CheckCircle2 } from 'lucide-react';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface InteractiveDrilldownModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  type: 'alunos' | 'profissionais' | 'turmas';
  students?: StudentRecord[];
  teachers?: TeacherRecord[];
  initialTeacherMode?: 'por_escola' | 'cpf_unico' | 'compartilhados';
  classes?: ClassRecord[];
  classStatuses?: ClassSubjectStatus[];
  schoolName: string;
  year: string;
  headerConfig?: ReportHeaderConfig;
  onSelectStudent?: (student: StudentRecord) => void;
}

export const InteractiveDrilldownModal: React.FC<InteractiveDrilldownModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  type,
  students = [],
  teachers = [],
  initialTeacherMode = 'por_escola',
  classes = [],
  classStatuses = [],
  schoolName,
  year,
  headerConfig,
  onSelectStudent
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortField, setSortField] = useState<string>('padrao');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [teacherMode, setTeacherMode] = useState<'por_escola' | 'cpf_unico' | 'compartilhados'>(initialTeacherMode);

  useEffect(() => {
    if (isOpen) {
      setTeacherMode(initialTeacherMode);
      setSearchTerm('');
    }
  }, [isOpen, initialTeacherMode, title]);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  // Build Por Escola (236) vs CPF Único (206) vs Em 2+ Escolas teacher lists
  const teacherViews = useMemo(() => {
    if (type !== 'profissionais') {
      return {
        bySchool: [] as TeacherRecord[],
        cpfUnico: [] as TeacherRecord[],
        shared: [] as TeacherRecord[],
        sharedPeopleCount: 0,
        hasMultiSchoolDiff: false
      };
    }

    const getPersonKey = (t: TeacherRecord) => {
      const cleanCpf = (t.cpf || '').replace(/\D/g, '');
      return cleanCpf.length >= 11 ? `CPF:${cleanCpf}` : `NAME:${(t.nome || '').trim().toUpperCase()}`;
    };

    // 1. Group by Person across network (CPF Único - 206)
    const cpfMap = new Map<string, { record: TeacherRecord; schools: Set<string>; turmas: Set<string> }>();
    teachers.forEach(t => {
      const pKey = getPersonKey(t);
      if (!pKey || pKey === 'NAME:') return;
      const sch = (t.schoolName || schoolName || '').trim();
      const turmasArr = (t.nomeTurma || '')
        .split(';')
        .map(s => s.trim())
        .filter(Boolean);

      if (!cpfMap.has(pKey)) {
        cpfMap.set(pKey, {
          record: { ...t },
          schools: new Set(sch ? [sch] : []),
          turmas: new Set(turmasArr)
        });
      } else {
        const entry = cpfMap.get(pKey)!;
        if (sch) entry.schools.add(sch);
        turmasArr.forEach(tr => entry.turmas.add(tr));
        if (!entry.record.cpf && t.cpf) entry.record.cpf = t.cpf;
        if (!entry.record.posGraduacao && t.posGraduacao) entry.record.posGraduacao = t.posGraduacao;
      }
    });

    const cpfUnico: TeacherRecord[] = Array.from(cpfMap.values()).map(({ record, schools, turmas }) => ({
      ...record,
      schoolName: Array.from(schools).join(' • ') || schoolName,
      nomeTurma: Array.from(turmas).join('; ') || record.nomeTurma
    }));

    // 2. Group by (School + Person) (Por Escola - 236)
    const schoolPersonMap = new Map<string, { record: TeacherRecord; personKey: string; turmas: Set<string> }>();
    teachers.forEach(t => {
      const pKey = getPersonKey(t);
      if (!pKey || pKey === 'NAME:') return;
      const sch = (t.schoolName || schoolName || '').trim();
      const compKey = `${sch.toUpperCase()}::${pKey}`;
      const turmasArr = (t.nomeTurma || '')
        .split(';')
        .map(s => s.trim())
        .filter(Boolean);

      if (!schoolPersonMap.has(compKey)) {
        schoolPersonMap.set(compKey, {
          record: { ...t, schoolName: sch || schoolName },
          personKey: pKey,
          turmas: new Set(turmasArr)
        });
      } else {
        const entry = schoolPersonMap.get(compKey)!;
        turmasArr.forEach(tr => entry.turmas.add(tr));
      }
    });

    const bySchool: TeacherRecord[] = [];
    const shared: TeacherRecord[] = [];
    const sharedPeopleSet = new Set<string>();

    schoolPersonMap.forEach(({ record, personKey, turmas }) => {
      const personEntry = cpfMap.get(personKey);
      const schoolCount = personEntry ? personEntry.schools.size : 1;
      const mergedRec: TeacherRecord = {
        ...record,
        nomeTurma: Array.from(turmas).join('; ') || record.nomeTurma
      };
      bySchool.push(mergedRec);
      if (schoolCount > 1) {
        shared.push(mergedRec);
        sharedPeopleSet.add(personKey);
      }
    });

    return {
      bySchool,
      cpfUnico,
      shared,
      sharedPeopleCount: sharedPeopleSet.size,
      hasMultiSchoolDiff: bySchool.length > cpfUnico.length
    };
  }, [teachers, type, schoolName]);

  const activeTeachersSource = useMemo(() => {
    if (type !== 'profissionais') return teachers;
    if (!teacherViews.hasMultiSchoolDiff) return teachers;
    if (teacherMode === 'cpf_unico') return teacherViews.cpfUnico;
    if (teacherMode === 'compartilhados') return teacherViews.shared;
    return teacherViews.bySchool;
  }, [type, teachers, teacherViews, teacherMode]);

  const hasMultipleSchools = useMemo(() => {
    if (type === 'alunos') {
      const names = new Set(students.map(s => s.schoolName).filter(Boolean));
      return names.size > 1;
    }
    if (type === 'profissionais') {
      const names = new Set(teachers.map(t => t.schoolName).filter(Boolean));
      return names.size > 1 || teacherViews.hasMultiSchoolDiff;
    }
    if (type === 'turmas') {
      const names = new Set(classes.map(c => c.schoolName).filter(Boolean));
      return names.size > 1;
    }
    return false;
  }, [students, teachers, classes, type, teacherViews.hasMultiSchoolDiff]);

  // Filter & Sort Students (Default: Escola > Turma > Nome do Aluno)
  const filteredStudents = useMemo(() => {
    if (type !== 'alunos') return [];
    let list = students;
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase().trim();
      list = students.filter(s =>
        s.nome.toLowerCase().includes(term) ||
        (s.cpf && s.cpf.includes(term)) ||
        s.nomeTurma.toLowerCase().includes(term) ||
        (s.schoolName && s.schoolName.toLowerCase().includes(term)) ||
        (s.etapaEnsino && s.etapaEnsino.toLowerCase().includes(term))
      );
    }

    return [...list].sort((a, b) => {
      if (sortField === 'padrao') {
        const schCmp = (a.schoolName || '').localeCompare(b.schoolName || '', 'pt-BR');
        if (schCmp !== 0) return sortDir === 'asc' ? schCmp : -schCmp;
        const turCmp = (a.nomeTurma || '').localeCompare(b.nomeTurma || '', 'pt-BR', { numeric: true });
        if (turCmp !== 0) return sortDir === 'asc' ? turCmp : -turCmp;
        const nameCmp = (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
        return sortDir === 'asc' ? nameCmp : -nameCmp;
      }

      let valA: any = '';
      let valB: any = '';
      if (sortField === 'nome') { valA = a.nome; valB = b.nome; }
      else if (sortField === 'escola') {
        const schCmp = (a.schoolName || '').localeCompare(b.schoolName || '', 'pt-BR');
        if (schCmp !== 0) return sortDir === 'asc' ? schCmp : -schCmp;
        const turCmp = (a.nomeTurma || '').localeCompare(b.nomeTurma || '', 'pt-BR', { numeric: true });
        if (turCmp !== 0) return sortDir === 'asc' ? turCmp : -turCmp;
        return (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
      }
      else if (sortField === 'idade') { valA = a.idade || 0; valB = b.idade || 0; }
      else if (sortField === 'turma') {
        const turCmp = (a.nomeTurma || '').localeCompare(b.nomeTurma || '', 'pt-BR', { numeric: true });
        if (turCmp !== 0) return sortDir === 'asc' ? turCmp : -turCmp;
        return (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
      }
      else if (sortField === 'deficiencia') { valA = a.deficienciasRaw || (a.deficiencias?.join(', ') || ''); valB = b.deficienciasRaw || (b.deficiencias?.join(', ') || ''); }
      else if (sortField === 'transtorno') { valA = a.transtornosRaw || (a.transtornos?.join(', ') || ''); valB = b.transtornosRaw || (b.transtornos?.join(', ') || ''); }
      else if (sortField === 'aee') { valA = a.hasAEE ? 1 : 0; valB = b.hasAEE ? 1 : 0; }
      else if (sortField === 'saeb') { valA = a.recursosSaeb ? a.recursosSaeb.length : 0; valB = b.recursosSaeb ? b.recursosSaeb.length : 0; }
      else { valA = a.nome; valB = b.nome; }

      if (typeof valA === 'string') {
        const comp = valA.localeCompare(valB as string, 'pt-BR');
        return sortDir === 'asc' ? comp : -comp;
      }
      return sortDir === 'asc' ? (valA > valB ? 1 : -1) : (valA < valB ? 1 : -1);
    });
  }, [students, type, searchTerm, sortField, sortDir]);

  // Filter & Sort Teachers (Default: Escola > Turma > Nome)
  const filteredTeachers = useMemo(() => {
    if (type !== 'profissionais') return [];
    let list = activeTeachersSource;
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase().trim();
      list = activeTeachersSource.filter(t =>
        t.nome.toLowerCase().includes(term) ||
        (t.cpf && t.cpf.includes(term)) ||
        t.nomeTurma.toLowerCase().includes(term) ||
        (t.schoolName && t.schoolName.toLowerCase().includes(term)) ||
        t.situacaoFuncional.toLowerCase().includes(term) ||
        (t.funcao && t.funcao.toLowerCase().includes(term))
      );
    }

    return [...list].sort((a, b) => {
      if (sortField === 'padrao' || sortField === 'escola') {
        const schCmp = (a.schoolName || '').localeCompare(b.schoolName || '', 'pt-BR');
        if (schCmp !== 0) return sortDir === 'asc' ? schCmp : -schCmp;
        const turCmp = (a.nomeTurma || '').localeCompare(b.nomeTurma || '', 'pt-BR', { numeric: true });
        if (turCmp !== 0) return sortDir === 'asc' ? turCmp : -turCmp;
        return (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
      }
      let valA: any = '';
      let valB: any = '';
      if (sortField === 'nome') { valA = a.nome; valB = b.nome; }
      else if (sortField === 'turma') { valA = a.nomeTurma; valB = b.nomeTurma; }
      else if (sortField === 'situacao') { valA = a.situacaoFuncional; valB = b.situacaoFuncional; }
      else if (sortField === 'escolaridade') { valA = a.escolaridadeMax; valB = b.escolaridadeMax; }
      else { valA = a.nome; valB = b.nome; }

      const comp = (valA || '').toString().localeCompare((valB || '').toString(), 'pt-BR');
      return sortDir === 'asc' ? comp : -comp;
    });
  }, [activeTeachersSource, type, searchTerm, sortField, sortDir]);

  // Filter & Sort Classes (Default: Escola > Nome da Turma)
  const filteredClasses = useMemo(() => {
    if (type !== 'turmas') return [];
    let list = classes;
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase().trim();
      list = classes.filter(c =>
        c.nomeTurma.toLowerCase().includes(term) ||
        (c.codigoTurma && c.codigoTurma.includes(term)) ||
        (c.schoolName && c.schoolName.toLowerCase().includes(term)) ||
        (c.etapaEnsino && c.etapaEnsino.toLowerCase().includes(term))
      );
    }

    return [...list].sort((a, b) => {
      if (sortField === 'padrao' || sortField === 'escola') {
        const schCmp = (a.schoolName || '').localeCompare(b.schoolName || '', 'pt-BR');
        if (schCmp !== 0) return sortDir === 'asc' ? schCmp : -schCmp;
        return (a.nomeTurma || '').localeCompare(b.nomeTurma || '', 'pt-BR', { numeric: true });
      }
      let valA: any = '';
      let valB: any = '';
      if (sortField === 'nome') { valA = a.nomeTurma; valB = b.nomeTurma; }
      else if (sortField === 'codigo') { valA = a.codigoTurma; valB = b.codigoTurma; }
      else if (sortField === 'etapa') { valA = a.etapaEnsino; valB = b.etapaEnsino; }
      else if (sortField === 'qtd') { valA = a.qtdAlunosInformada || 0; valB = b.qtdAlunosInformada || 0; }
      else { valA = a.nomeTurma; valB = b.nomeTurma; }

      if (typeof valA === 'number') {
        return sortDir === 'asc' ? valA - (valB as number) : (valB as number) - valA;
      }
      const comp = (valA || '').toString().localeCompare((valB || '').toString(), 'pt-BR', { numeric: true });
      return sortDir === 'asc' ? comp : -comp;
    });
  }, [classes, type, searchTerm, sortField, sortDir]);

  if (!isOpen) return null;

  const totalCount =
    type === 'alunos'
      ? filteredStudents.length
      : type === 'profissionais'
      ? filteredTeachers.length
      : filteredClasses.length;

  const activeRecords = type === 'alunos' ? filteredStudents : type === 'profissionais' ? filteredTeachers : filteredClasses;
  const resolvedHeader = resolveContextSchoolHeader(activeRecords, schoolName);
  const effectiveSchoolName = resolvedHeader.schoolName;
  const effectiveSchoolInep = resolvedHeader.schoolInep;

  const getExportRows = () => {
    if (type === 'alunos') {
      return filteredStudents.map((s, idx) => ({
        '#': idx + 1,
        'Escola': s.schoolName || effectiveSchoolName,
        'Turma Principal': s.nomeTurma,
        'Nome do Aluno': s.nome,
        'Data Nascimento': s.dataNascimento || '',
        'Idade': s.idade || '',
        'Gênero': s.sexo,
        'Etapa Ensino': s.etapaEnsino,
        'Tempo Integral': s.isIntegral ? 'SIM' : 'NÃO',
        'Deficiência / TEA (Ed. Especial)': hasDeficienciaOuAutismo(s) ? (s.deficienciasRaw || (s.deficiencias && s.deficiencias.length > 0 ? s.deficiencias.join(', ') : 'SIM')) : 'NÃO',
        'Transtorno Específico (TDAH/TOD)': hasTranstornoAprendizagem(s) ? (s.transtornosRaw || (s.transtornos && s.transtornos.length > 0 ? s.transtornos.join(', ') : 'SIM')) : 'NÃO',
        'Atendimento AEE': s.hasAEE ? 'SIM' : 'NÃO',
        'Recursos de Acessibilidade SAEB': s.recursosSaeb && s.recursosSaeb.length > 0 ? s.recursosSaeb.join(', ') : 'NENHUM'
      }));
    } else if (type === 'profissionais') {
      return filteredTeachers.map((t, idx) => ({
        '#': idx + 1,
        'Escola / Unidade': t.schoolName || effectiveSchoolName,
        'CPF': t.cpf || '',
        'Nome do Profissional': t.nome,
        'Função / Cargo': t.funcao || 'Docente',
        'Turma / Atuação': t.nomeTurma,
        'Situação Funcional': t.situacaoFuncional,
        'Escolaridade': t.escolaridadeMax,
        'Pós-Graduação': t.posGraduacao || ''
      }));
    } else {
      return filteredClasses.map((c, idx) => ({
        '#': idx + 1,
        'Escola': c.schoolName || effectiveSchoolName,
        'Código': c.codigoTurma,
        'Nome da Turma': c.nomeTurma,
        'Etapa de Ensino': c.etapaEnsino,
        'Turno': c.turno || '',
        'Dias e Horários': c.diasHorarios || '',
        'Qtd Alunos': c.qtdAlunosInformada || 0
      }));
    }
  };

  const handleExportCSV = () => {
    const exportData = getExportRows();
    const modeSuffix = type === 'profissionais' ? `_${teacherMode}` : '';
    const filename = `relatorio_${title.toLowerCase().replace(/[^a-z0-9]/g, '_')}${modeSuffix}_${new Date().toISOString().slice(0, 10)}.csv`;
    const csvStr = Papa.unparse(exportData, { delimiter: ';' });
    const blob = new Blob(['\ufeff' + csvStr], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportXLSX = () => {
    const exportData = getExportRows();
    const modeSuffix = type === 'profissionais' ? `_${teacherMode}` : '';
    const filename = `relatorio_${title.toLowerCase().replace(/[^a-z0-9]/g, '_')}${modeSuffix}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Relatorio');
    XLSX.writeFile(wb, filename);
  };

  const isStrictIntegralStudent = (st: StudentRecord) => {
    if (st.totalHorasVinculo !== undefined && st.totalHorasVinculo > 0 && st.totalHorasVinculo < 35) return false;
    return !!(st.isIntegral || (st.totalHorasVinculo && st.totalHorasVinculo >= 35));
  };

  const handleGeneratePDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';

    // Official Header
    doc.setFillColor(248, 250, 252);
    doc.rect(0, 0, 210, 38, 'F');

    if (headerConfig?.leftLogoUrl) {
      try { doc.addImage(headerConfig.leftLogoUrl, 'PNG', 14, 7, 15, 15); } catch (e) {}
    }
    if (headerConfig?.rightLogoUrl) {
      try { doc.addImage(headerConfig.rightLogoUrl, 'PNG', 181, 7, 15, 15); } catch (e) {}
    }

    const line1 = headerConfig?.line1 || 'ESTADO DE ALAGOAS';
    const line2 = headerConfig?.line2 || 'PREFEITURA MUNICIPAL DE PORTO DE PEDRAS';
    const line3 = headerConfig?.line3 || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO';
    const line4 = headerConfig?.line4 || `CENSO ESCOLAR - ${year}`;
    const line5 = (resolvedHeader.isSingleSchoolContext && resolvedHeader.displayHeaderLine)
      ? resolvedHeader.displayHeaderLine
      : (headerConfig?.line5 || `${effectiveSchoolName.toUpperCase()}${effectiveSchoolInep ? ` (INEP: ${effectiveSchoolInep})` : ''}`);

    doc.setFont(fontName, 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(line1.toUpperCase(), 105, 9, { align: 'center' });
    doc.text(line2.toUpperCase(), 105, 13.5, { align: 'center' });
    doc.setFontSize(8.5);
    doc.setTextColor(30, 58, 138);
    doc.text(line3.toUpperCase(), 105, 18, { align: 'center' });
    doc.setFontSize(8);
    doc.text(line4.toUpperCase(), 105, 22.5, { align: 'center' });

    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(line5.toUpperCase(), 105, 27.5, { align: 'center' });

    doc.setFontSize(7.5);
    doc.setFont(fontName, 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(`Censo Escolar ${year} — Relatório Analítico Consolidado`, 105, 32.5, { align: 'center' });

    doc.setDrawColor(226, 232, 240);
    doc.line(14, 38, 196, 38);

    // Title & Subtitle Box
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(14, 41, 182, 14, 2, 2, 'F');

    doc.setFont(fontName, 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(title, 18, 47);

    doc.setFont(fontName, 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(subtitle || `Listagem detalhada (${totalCount} registros)`, 18, 52);

    doc.text(`Emissão: ${new Date().toLocaleDateString('pt-BR')} ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`, 192, 49, { align: 'right' });

    const pdfHasMultipleSchools = !resolvedHeader.isSingleSchoolContext;

    let tableHead: string[][] = [];
    let tableBody: string[][] = [];

    if (type === 'alunos') {
      tableHead = pdfHasMultipleSchools
        ? [['#', 'Nome do Estudante', 'Escola', 'Idade', 'Turma', 'Deficiência / TEA', 'Transtornos', 'AEE', 'Recursos SAEB']]
        : [['#', 'Nome do Estudante', 'Idade', 'Turma', 'Deficiência / TEA', 'Transtornos', 'AEE', 'Recursos SAEB']];
      
      tableBody = filteredStudents.map((st, i) => {
        const row = [(i + 1).toString(), `${st.nome} (${st.sexo ? st.sexo.charAt(0) : 'N'})`];
        if (pdfHasMultipleSchools) row.push(st.schoolName || effectiveSchoolName);
        row.push(
          st.idade ? `${st.idade} anos` : '-',
          st.nomeTurma + (isStrictIntegralStudent(st) ? ' [Integral]' : ''),
          hasDeficienciaOuAutismo(st) ? (st.deficienciasRaw || 'Sim') : '-',
          hasTranstornoAprendizagem(st) ? (st.transtornosRaw || 'Sim') : '-',
          hasAEE(st) ? 'Sim' : 'Não',
          st.recursosSaeb && st.recursosSaeb.length > 0 ? st.recursosSaeb.join(', ') : '-'
        );
        return row;
      });
    } else if (type === 'profissionais') {
      tableHead = pdfHasMultipleSchools
        ? [['#', 'Nome do Profissional', 'Escola', 'Turma / Atuação', 'Situação Funcional', 'Escolaridade', 'Pós-Graduação']]
        : [['#', 'Nome do Profissional', 'Turma / Atuação', 'Situação Funcional', 'Escolaridade', 'Pós-Graduação']];

      tableBody = filteredTeachers.map((t, i) => {
        const row = [(i + 1).toString(), t.nome];
        if (pdfHasMultipleSchools) row.push(t.schoolName || effectiveSchoolName);
        row.push(
          t.nomeTurma,
          t.situacaoFuncional,
          t.escolaridadeMax,
          t.posGraduacao || '-'
        );
        return row;
      });
    } else {
      tableHead = pdfHasMultipleSchools
        ? [['#', 'Nome da Turma', 'Escola', 'Código', 'Etapa de Ensino', 'Turno / Horário', 'Matriculados']]
        : [['#', 'Nome da Turma', 'Código', 'Etapa de Ensino', 'Turno / Horário', 'Matriculados']];

      tableBody = filteredClasses.map((c, i) => {
        const row = [(i + 1).toString(), c.nomeTurma];
        if (pdfHasMultipleSchools) row.push(c.schoolName || effectiveSchoolName);
        row.push(
          c.codigoTurma || '-',
          c.etapaEnsino,
          c.turno || c.diasHorarios || '-',
          (c.qtdAlunosInformada || 0).toString()
        );
        return row;
      });
    }

    autoTable(doc, {
      startY: 59,
      head: tableHead,
      body: tableBody,
      theme: 'grid',
      styles: { font: fontName },
      headStyles: {
        fillColor: [30, 58, 138],
        textColor: [255, 255, 255],
        fontSize: 8,
        fontStyle: 'bold',
        halign: 'left'
      },
      bodyStyles: {
        fontSize: 8,
        textColor: [51, 65, 85]
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252]
      },
      margin: { left: 14, right: 14, bottom: 20 }
    });

    const pageCount = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    const defaultFooter = `${effectiveSchoolName}${effectiveSchoolInep ? ` (INEP: ${effectiveSchoolInep})` : ''} • Censo Escolar ${year}`;
    for (let p = 1; p <= pageCount; p++) {
      doc.setPage(p);
      doc.setFont(fontName, 'normal');
      doc.setFontSize(7);
      doc.setTextColor(148, 163, 184);
      doc.line(14, 285, 196, 285);
      doc.text(customFooter || defaultFooter, 14, 289);
      doc.text(`Página ${p} de ${pageCount}`, 196, 289, { align: 'right' });
    }

    doc.save(`relatorio_${title.toLowerCase().replace(/[^a-z0-9]/g, '_')}.pdf`);
  };

  const renderSortHeader = (label: string, field: string) => {
    const isActive = sortField === field;
    return (
      <th
        onClick={() => handleSort(field)}
        className="py-2.5 px-3 cursor-pointer hover:bg-slate-200/60 transition-colors select-none"
      >
        <div className="flex items-center space-x-1">
          <span>{label}</span>
          {isActive ? (
            sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-600 shrink-0" /> : <ArrowDown className="w-3 h-3 text-blue-600 shrink-0" />
          ) : (
            <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 shrink-0" />
          )}
        </div>
      </th>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        
        {/* Modal Header */}
        <div className="p-5 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-blue-100 text-blue-700 rounded-xl">
              {type === 'alunos' && <Users className="w-5 h-5" />}
              {type === 'profissionais' && <GraduationCap className="w-5 h-5" />}
              {type === 'turmas' && <School className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center space-x-2 flex-wrap">
                <h3 className="text-base font-extrabold text-slate-900">{title}</h3>
                <span className="bg-blue-600 text-white text-xs font-bold px-2.5 py-0.5 rounded-full">
                  {totalCount} {type === 'alunos' ? 'Alunos' : type === 'profissionais' ? 'Profissionais' : 'Turmas'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {subtitle || `${effectiveSchoolName}${effectiveSchoolInep ? ` (INEP: ${effectiveSchoolInep})` : ''} — Censo Escolar ${year}`}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 w-full sm:w-auto justify-end flex-wrap gap-y-2">
            <button
              onClick={handleGeneratePDF}
              className="flex items-center space-x-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-bold transition-colors shadow-xs cursor-pointer"
              title="Exportar Relatório em PDF"
            >
              <FileText className="w-4 h-4" />
              <span>Gerar PDF ({totalCount})</span>
            </button>

            <button
              onClick={handleExportXLSX}
              className="flex items-center space-x-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors shadow-xs cursor-pointer"
              title="Exportar dados em planilha Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Excel (.xlsx)</span>
            </button>

            <button
              onClick={handleExportCSV}
              className="flex items-center space-x-1.5 px-3 py-2 bg-slate-700 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-colors shadow-xs cursor-pointer"
              title="Exportar dados em planilha CSV"
            >
              <Download className="w-4 h-4" />
              <span>CSV</span>
            </button>

            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Por Escola (236) vs CPF Único (206) Toggle Banner when viewing Professionals */}
        {type === 'profissionais' && teacherViews.hasMultiSchoolDiff && (
          <div className="px-5 py-3 bg-slate-900 text-white border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="text-xs">
              <span className="font-extrabold text-emerald-400 uppercase tracking-wide block">
                Modo de Contagem do Corpo Docente:
              </span>
              <span className="text-slate-300 text-[11px]">
                Alternar entre a lista <strong>Por Escola ({teacherViews.bySchool.length} em sala)</strong> e a lista por <strong>CPF Único na Rede ({teacherViews.cpfUnico.length})</strong>.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTeacherMode('por_escola')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer border transition-all ${
                  teacherMode === 'por_escola'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm'
                    : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Por Escola (Censo): {teacherViews.bySchool.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setTeacherMode('cpf_unico')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer border transition-all ${
                  teacherMode === 'cpf_unico'
                    ? 'bg-sky-400 text-slate-950 border-sky-300 shadow-sm'
                    : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>CPF Único: {teacherViews.cpfUnico.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setTeacherMode('compartilhados')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer border transition-all ${
                  teacherMode === 'compartilhados'
                    ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-sm'
                    : 'bg-slate-800 text-amber-200 border-amber-500/40 hover:bg-slate-700'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Em 2+ Escolas: {teacherViews.shared.length} ({teacherViews.sharedPeopleCount} pessoas)</span>
              </button>
            </div>
          </div>
        )}

        {/* Search Bar & Stats */}
        <div className="p-4 bg-white border-b border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder={`Pesquisar por nome, escola, turma, CPF...`}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <p className="text-xs text-slate-500">
            Exibindo <strong>{totalCount}</strong> registro(s) filtrado(s). Clique no cabeçalho das colunas para ordenar.
          </p>
        </div>

        {/* Printable Section Container */}
        <div className="flex-1 overflow-y-auto p-5">
          
          {/* TABLE CONTENT */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700 border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                  <th className="py-2.5 px-3 w-10">#</th>
                  {renderSortHeader('Nome', 'nome')}
                  {hasMultipleSchools && renderSortHeader('Escola', 'escola')}
                  {type === 'alunos' && (
                    <>
                      {renderSortHeader('Idade / Nasc.', 'idade')}
                      {renderSortHeader('Turma', 'turma')}
                      {renderSortHeader('Deficiência / TEA (Ed. Especial)', 'deficiencia')}
                      {renderSortHeader('Transtorno /TDAH', 'transtorno')}
                      {renderSortHeader('Atendimento AEE', 'aee')}
                      {renderSortHeader('Recursos SAEB', 'saeb')}
                    </>
                  )}
                  {type === 'profissionais' && (
                    <>
                      {renderSortHeader('Turma / Componente', 'turma')}
                      {renderSortHeader('Regime Funcional', 'situacao')}
                      {renderSortHeader('Escolaridade', 'escolaridade')}
                      <th className="py-2.5 px-3">Pós-Graduação</th>
                    </>
                  )}
                  {type === 'turmas' && (
                    <>
                      {renderSortHeader('Código', 'codigo')}
                      {renderSortHeader('Etapa de Ensino', 'etapa')}
                      <th className="py-2.5 px-3">Turno / Horário</th>
                      {renderSortHeader('Alunos Matriculados', 'qtd')}
                      <th className="py-2.5 px-3 min-w-[180px]">Situação Docente / Matérias Faltando</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-medium">
                {type === 'alunos' && filteredStudents.length > 0 ? (
                  filteredStudents.map((st, i) => (
                    <tr
                      key={st.id || i}
                      className="hover:bg-blue-50/50 transition-colors cursor-pointer group"
                      onClick={() => onSelectStudent && onSelectStudent(st)}
                    >
                      <td className="py-2.5 px-3 text-slate-400 font-mono text-[11px]">{i + 1}</td>
                      <td className="py-2.5 px-3 font-bold text-slate-900 group-hover:text-blue-700">
                        {st.nome}
                        {st.sexo && (
                          <span className="ml-2 text-[10px] text-slate-500 font-normal">
                            ({st.sexo.toLowerCase().startsWith('f') ? 'F' : 'M'})
                          </span>
                        )}
                      </td>
                      {hasMultipleSchools && (
                        <td className="py-2.5 px-3">
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-900 border border-indigo-200 text-[10px] font-bold inline-block max-w-[150px] truncate" title={st.schoolName || schoolName}>
                            {st.schoolName || schoolName}
                          </span>
                        </td>
                      )}
                      <td className="py-2.5 px-3 text-slate-600">
                        {st.idade ? `${st.idade} anos` : '-'}
                        {st.dataNascimento && <span className="block text-[10px] text-slate-400">{st.dataNascimento}</span>}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-semibold text-slate-800">{st.nomeTurma}</span>
                        {isStrictIntegralStudent(st) && (
                          <span className="ml-1.5 px-1.5 py-0.5 bg-emerald-100 text-emerald-800 rounded text-[9px] font-bold">
                            Integral
                          </span>
                        )}
                      </td>
                      {/* Deficiência / TEA (Ed. Especial) */}
                      <td className="py-2.5 px-3">
                        {hasDeficienciaOuAutismo(st) ? (
                          <span className="inline-block px-2.5 py-1 bg-blue-100 text-blue-900 border border-blue-200 rounded-lg text-[11px] font-bold">
                            {st.deficienciasRaw || (st.deficiencias && st.deficiencias.length > 0 ? st.deficiencias.join(', ') : 'Ed. Especial / TEA')}
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px] font-normal">-</span>
                        )}
                      </td>

                      {/* Transtorno (TDAH / TOD / etc) */}
                      <td className="py-2.5 px-3">
                        {hasTranstornoAprendizagem(st) ? (
                          <span className="inline-block px-2.5 py-1 bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-lg text-[11px] font-bold">
                            {st.transtornosRaw || (st.transtornos && st.transtornos.length > 0 ? st.transtornos.join(', ') : 'Transtorno')}
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px] font-normal">-</span>
                        )}
                      </td>

                      {/* Atendimento AEE */}
                      <td className="py-2.5 px-3">
                        {hasAEE(st) ? (
                          <span className="inline-block px-2.5 py-1 bg-purple-100 text-purple-900 border border-purple-200 rounded-lg text-[11px] font-bold">
                            Sim (AEE)
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px] font-normal">Não</span>
                        )}
                      </td>

                      {/* Recursos SAEB */}
                      <td className="py-2.5 px-3">
                        {st.recursosSaeb && st.recursosSaeb.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {st.recursosSaeb.map((rec, rIdx) => (
                              <span key={rIdx} className="px-2 py-0.5 bg-amber-100 text-amber-900 border border-amber-200 rounded-md text-[10px] font-bold">
                                {rec}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[11px] font-normal">-</span>
                        )}
                      </td>
                    </tr>
                  ))
                ) : type === 'profissionais' && filteredTeachers.length > 0 ? (
                  filteredTeachers.map((t, i) => (
                    <tr key={t.id || i} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 text-slate-400 font-mono text-[11px]">{i + 1}</td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{t.nome}</td>
                      {hasMultipleSchools && (
                        <td className="py-2.5 px-3">
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-900 border border-indigo-200 text-[10px] font-bold inline-block max-w-[150px] truncate" title={t.schoolName || schoolName}>
                            {t.schoolName || schoolName}
                          </span>
                        </td>
                      )}
                      <td className="py-2.5 px-3 font-semibold text-slate-800">{t.nomeTurma}</td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          t.situacaoFuncional.toLowerCase().includes('concursado') || t.situacaoFuncional.toLowerCase().includes('efetivo')
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}>
                          {t.situacaoFuncional}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">{t.escolaridadeMax}</td>
                      <td className="py-2.5 px-3 text-slate-600">{t.posGraduacao || '-'}</td>
                    </tr>
                  ))
                ) : type === 'turmas' && filteredClasses.length > 0 ? (
                  filteredClasses.map((c, i) => {
                    const cSchool = (c.schoolName || '').trim().toLowerCase();
                    const cNameClean = cleanTurmaNameForMatch(c.nomeTurma);
                    const matchStatus = classStatuses.find(cs => {
                      if (c.codigoTurma && cs.codigoTurma && c.codigoTurma.trim() === cs.codigoTurma.trim()) {
                        return true;
                      }
                      const csSchool = (cs.schoolName || '').trim().toLowerCase();
                      const sameSchool = !cSchool || !csSchool || cSchool === csSchool;
                      return sameSchool && cNameClean !== '' && cNameClean === cleanTurmaNameForMatch(cs.nomeTurma);
                    });

                    return (
                      <tr key={c.id || i} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 text-slate-400 font-mono text-[11px]">{i + 1}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">{c.nomeTurma}</td>
                        {hasMultipleSchools && (
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-900 border border-indigo-200 text-[10px] font-bold inline-block max-w-[150px] truncate" title={c.schoolName || schoolName}>
                              {c.schoolName || schoolName}
                            </span>
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-slate-600">{c.codigoTurma || '-'}</td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800">{c.etapaEnsino}</td>
                        <td className="py-2.5 px-3 text-slate-700">{c.turno || c.diasHorarios || '-'}</td>
                        <td className="py-2.5 px-3 text-center font-bold text-blue-700">{c.qtdAlunosInformada || 0}</td>
                        <td className="py-2.5 px-3">
                          {matchStatus ? (
                            matchStatus.statusType === 'sem_docente' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-100 text-rose-900 border border-rose-300 rounded-lg text-[10px] font-black">
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                <span>Sem Docente Vinculado</span>
                              </span>
                            ) : matchStatus.statusType === 'materias_faltando' ? (
                              <div className="space-y-1">
                                <div className="text-[10px] font-extrabold text-amber-900 flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                  <span>{matchStatus.missingSubjects.length} matéria(s) sem prof:</span>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                  {matchStatus.missingSubjects.map((sub, sIdx) => (
                                    <span key={sIdx} className="px-1.5 py-0.5 bg-rose-100 text-rose-900 border border-rose-200 rounded text-[10px] font-bold">
                                      {sub}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-100 text-emerald-900 border border-emerald-200 rounded-lg text-[10px] font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>Docentes ok</span>
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400 text-[11px]">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-slate-400">
                      Nenhum registro encontrado nesta categoria com os termos informados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-500">
          <span>Dica: Clique em qualquer cabeçalho de coluna para alterar a ordenação.</span>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-xl transition-colors cursor-pointer"
          >
            Fechar
          </button>
        </div>

      </div>
    </div>
  );
};
