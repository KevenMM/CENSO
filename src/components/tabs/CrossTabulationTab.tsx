import React, { useState, useMemo, useEffect } from 'react';
import { StudentRecord, TeacherRecord, ClassRecord, ReportHeaderConfig, SchoolInfo } from '../../types';
import { Sparkles, Download, Printer, Search, Filter, RefreshCw, School, Check, X, CheckSquare, Square, FileSpreadsheet } from 'lucide-react';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { classifyStage } from '../../utils/turmaUtils';
import { determineShift, fixMojibake, fixMojibakeDeep } from '../../utils/csvParser';
import { InteractiveDrilldownModal } from '../InteractiveDrilldownModal';
import { hasDeficienciaOuAutismo, hasTranstornoAprendizagem, hasAEE } from '../../utils/pcdUtils';
import { analyzeIntegralAndComplementar } from '../../utils/integralComplementarUtils';
import { getDeduplicatedTeachers } from '../../utils/teacherSubjectUtils';

interface CrossTabulationTabProps {
  students: StudentRecord[];
  teachers: TeacherRecord[];
  classes?: ClassRecord[];
  schoolName?: string;
  year?: string;
  headerConfig?: ReportHeaderConfig;
  allSchools?: SchoolInfo[];
  currentSchoolId?: string;
  onSelectStudentDetail?: (student: StudentRecord) => void;
}

const normSearch = (val?: string): string =>
  (val || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

export const CrossTabulationTab: React.FC<CrossTabulationTabProps> = ({
  students: rawStudents,
  teachers: rawTeachers,
  classes: rawClasses = [],
  schoolName: rawSchoolName = 'Escola',
  year = '2026',
  headerConfig,
  allSchools: rawAllSchools = [],
  currentSchoolId = '',
  onSelectStudentDetail
}) => {
  const students = useMemo(() => fixMojibakeDeep(rawStudents), [rawStudents]);
  const teachers = useMemo(() => fixMojibakeDeep(rawTeachers), [rawTeachers]);
  const classes = useMemo(() => fixMojibakeDeep(rawClasses), [rawClasses]);
  const schoolName = useMemo(() => fixMojibake(rawSchoolName), [rawSchoolName]);
  const allSchools = useMemo(() => fixMojibakeDeep(rawAllSchools), [rawAllSchools]);

  const [targetEntity, setTargetEntity] = useState<'alunos' | 'profissionais'>('alunos');

  // Multi-School Selection State
  const [selectedSchoolIds, setSelectedSchoolIds] = useState<string[]>([]);

  // Initialize school selection
  useEffect(() => {
    if (allSchools && allSchools.length > 0) {
      if (currentSchoolId === 'ALL_SCHOOLS' || !currentSchoolId) {
        setSelectedSchoolIds(allSchools.map(s => s.id));
      } else if (currentSchoolId.includes(',')) {
        setSelectedSchoolIds(currentSchoolId.split(','));
      } else {
        setSelectedSchoolIds([currentSchoolId]);
      }
    }
  }, [allSchools, currentSchoolId]);

  // Compute effective datasets based on selected schools
  const { effectiveStudents, effectiveTeachers, effectiveClasses, effectiveSchoolName } = useMemo(() => {
    if (!allSchools || allSchools.length === 0) {
      const dedupSchoolTeachers = getDeduplicatedTeachers(
        teachers.map(t => ({ ...t, schoolName: t.schoolName || schoolName }))
      );
      return {
        effectiveStudents: students.map(s => ({ ...s, schoolName: s.schoolName || schoolName })),
        effectiveTeachers: dedupSchoolTeachers,
        effectiveClasses: classes.map(c => ({ ...c, schoolName: c.schoolName || schoolName })),
        effectiveSchoolName: schoolName
      };
    }

    const selectedSchools = allSchools.filter(s => selectedSchoolIds.includes(s.id));
    if (selectedSchools.length === 0) {
      return {
        effectiveStudents: [],
        effectiveTeachers: [],
        effectiveClasses: [],
        effectiveSchoolName: 'Nenhuma Escola Selecionada'
      };
    }

    const mergedStudents: StudentRecord[] = [];
    const mergedTeachers: TeacherRecord[] = [];
    const mergedClasses: ClassRecord[] = [];

    selectedSchools.forEach(sc => {
      const ds = sc.datasets[year];
      if (ds) {
        if (ds.students) {
          ds.students.forEach(st => mergedStudents.push({ ...st, schoolName: sc.nome }));
        }
        if (ds.teachers) {
          // Deduplicate within each school so "Por Escola" matches the official per-school unique professional count
          getDeduplicatedTeachers(ds.teachers).forEach(tc =>
            mergedTeachers.push({
              ...tc,
              schoolName: sc.nome,
              turmaCompPairs: tc.turmaCompPairs?.map(p => ({ ...p, schoolName: p.schoolName || sc.nome }))
            })
          );
        }
        if (ds.classes) {
          ds.classes.forEach(cl => mergedClasses.push({ ...cl, schoolName: sc.nome }));
        }
      }
    });

    const nameLabel = selectedSchools.length === allSchools.length
      ? 'REDE MUNICIPAL (Todas as Escolas)'
      : selectedSchools.length === 1
        ? selectedSchools[0].nome
        : `${selectedSchools.length} Escolas Selecionadas`;

    return {
      effectiveStudents: mergedStudents,
      effectiveTeachers: mergedTeachers,
      effectiveClasses: mergedClasses,
      effectiveSchoolName: nameLabel
    };
  }, [allSchools, selectedSchoolIds, year, students, teachers, classes, schoolName]);

  // Filter States for Alunos
  const [alunoZona, setAlunoZona] = useState<string>('TODOS');
  const [alunoTransporte, setAlunoTransporte] = useState<string>('TODOS');
  const [alunoAEE, setAlunoAEE] = useState<string>('TODOS');
  const [alunoEdEspecial, setAlunoEdEspecial] = useState<string>('TODOS'); // PCD, TEA, Altas Habilidades
  const [alunoTranstornos, setAlunoTranstornos] = useState<string>('TODOS'); // TDAH, Dislexia, TOD, etc.
  const [alunoSaeb, setAlunoSaeb] = useState<string>('TODOS');
  const [selectedEtapas, setSelectedEtapas] = useState<string[]>([]); // Multi-select etapas
  const [selectedTurnos, setSelectedTurnos] = useState<string[]>([]); // Multi-select turnos
  const [alunoIntegral, setAlunoIntegral] = useState<string>('TODOS');
  const [alunoGenero, setAlunoGenero] = useState<string>('TODOS');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Filter States for Profissionais
  const [profViewMode, setProfViewMode] = useState<'por_escola' | 'cpf_unico'>('cpf_unico');
  const [profRegime, setFilterProfRegime] = useState<string>('TODOS');
  const [profPos, setFilterProfPos] = useState<string>('TODOS');
  const [profEscolaridade, setFilterProfEscolaridade] = useState<string>('TODOS');

  // Strict 35h+ Integral classification consistent with entire dashboard
  const integralCompAnalysis = useMemo(
    () => analyzeIntegralAndComplementar(effectiveStudents, effectiveClasses, effectiveTeachers),
    [effectiveStudents, effectiveClasses, effectiveTeachers]
  );
  const integralStudentsSet = useMemo(
    () => new Set(integralCompAnalysis.totalIntegralStudents),
    [integralCompAnalysis]
  );
  const complementarStudentsSet = useMemo(
    () => new Set(integralCompAnalysis.complementarUniqueStudents),
    [integralCompAnalysis]
  );
  const dedupedEffectiveTeachers = useMemo(
    () => getDeduplicatedTeachers(effectiveTeachers),
    [effectiveTeachers]
  );
  const activeTeachersBase = profViewMode === 'cpf_unico' ? dedupedEffectiveTeachers : effectiveTeachers;

  // Drilldown modal for PDF print
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);

  // Class shift lookup map (scoped by school to prevent cross-school collisions)
  const classShiftMap = useMemo(() => {
    const map = new Map<string, string>();
    effectiveClasses.forEach(cls => {
      let s = cls.turno && cls.turno !== 'Outro'
        ? cls.turno
        : determineShift(cls.diasHorarios, cls.nomeTurma, cls.cargaHorariaTotal || cls.cargaHorariaSemanal);
      if (cls.isIntegral) s = 'Integral';
      const sNorm = normSearch(cls.schoolName);
      const code = (cls.codigoTurma || '').trim();
      const name = normSearch(cls.nomeTurma);
      if (code) {
        if (sNorm) map.set(`${sNorm}::code:${code}`, s);
        if (code.length > 4 || !sNorm) map.set(`code:${code}`, s);
      }
      if (name) {
        if (sNorm) map.set(`${sNorm}::name:${name}`, s);
        if (!map.has(`name:${name}`)) map.set(`name:${name}`, s);
      }
    });
    return map;
  }, [effectiveClasses]);

  // School Selection Handlers
  const toggleSchool = (id: string) => {
    if (selectedSchoolIds.includes(id)) {
      // Don't allow unselecting all schools if only 1 is selected unless user explicitly clicks clear
      setSelectedSchoolIds(prev => prev.filter(sId => sId !== id));
    } else {
      setSelectedSchoolIds(prev => [...prev, id]);
    }
  };

  const selectAllSchools = () => {
    if (allSchools) {
      setSelectedSchoolIds(allSchools.map(s => s.id));
    }
  };

  const clearSchoolSelection = () => {
    setSelectedSchoolIds([]);
  };

  // Toggle Etapa Selection
  const toggleEtapa = (etapaKey: string) => {
    if (selectedEtapas.includes(etapaKey)) {
      setSelectedEtapas(prev => prev.filter(e => e !== etapaKey));
    } else {
      setSelectedEtapas(prev => [...prev, etapaKey]);
    }
  };

  // Toggle Turno Selection
  const toggleTurno = (turnoKey: string) => {
    if (selectedTurnos.includes(turnoKey)) {
      setSelectedTurnos(prev => prev.filter(t => t !== turnoKey));
    } else {
      setSelectedTurnos(prev => [...prev, turnoKey]);
    }
  };

  // Apply Quick Preset
  const applyPreset = (presetKey: string) => {
    resetFilters();
    setTargetEntity('alunos');

    if (presetKey === 'rural_transporte') {
      setAlunoZona('RURAL');
      setAlunoTransporte('SIM');
    } else if (presetKey === 'autismo_aee') {
      setAlunoAEE('SIM');
      setAlunoEdEspecial('SIM');
    } else if (presetKey === 'saeb_fundamental') {
      setAlunoSaeb('SIM');
      setSelectedEtapas(['FUNDAMENTAL_1', 'FUNDAMENTAL_2']);
    } else if (presetKey === 'integral_rural') {
      setAlunoZona('RURAL');
      setAlunoIntegral('SIM');
    } else if (presetKey === 'eja_noturno') {
      setSelectedEtapas(['EJA']);
      setSelectedTurnos(['Noturno']);
    } else if (presetKey === 'infantil_integral') {
      setSelectedEtapas(['INFANTIL']);
      setAlunoIntegral('SIM');
    } else if (presetKey === 'prof_temp_pos') {
      setTargetEntity('profissionais');
      setFilterProfRegime('TEMPORARIO');
      setFilterProfPos('SIM');
    }
  };

  const resetFilters = () => {
    setAlunoZona('TODOS');
    setAlunoTransporte('TODOS');
    setAlunoAEE('TODOS');
    setAlunoEdEspecial('TODOS');
    setAlunoTranstornos('TODOS');
    setAlunoSaeb('TODOS');
    setSelectedEtapas([]);
    setSelectedTurnos([]);
    setAlunoIntegral('TODOS');
    setAlunoGenero('TODOS');
    setSearchQuery('');
    setFilterProfRegime('TODOS');
    setFilterProfPos('TODOS');
    setFilterProfEscolaridade('TODOS');
  };

  // Filtered Alunos Result
  const filteredStudents = useMemo(() => {
    if (targetEntity !== 'alunos') return [];

    const qNorm = normSearch(searchQuery);
    const qDigits = searchQuery.replace(/\D/g, '');

    return effectiveStudents.filter(st => {
      // Live search (accent-insensitive, includes allTurmas and clean CPF digits)
      if (qNorm) {
        const cpfDigits = (st.cpf || '').replace(/\D/g, '');
        const allTurmaNames = (st.allTurmas || []).map(t => normSearch(t.nomeTurma)).join(' ');
        const matches =
          normSearch(st.nome).includes(qNorm) ||
          (st.cpf && st.cpf.toLowerCase().includes(qNorm)) ||
          (qDigits.length >= 3 && cpfDigits.includes(qDigits)) ||
          normSearch(st.nomeTurma).includes(qNorm) ||
          allTurmaNames.includes(qNorm) ||
          normSearch(st.schoolName).includes(qNorm) ||
          normSearch(st.etapaEnsino).includes(qNorm) ||
          normSearch(st.etapaVinculoMulti).includes(qNorm);
        if (!matches) return false;
      }

      if (alunoZona === 'RURAL' && !normSearch(st.zonaResidencia).includes('rural')) return false;
      if (alunoZona === 'URBANA' && !normSearch(st.zonaResidencia).includes('urbana')) return false;

      if (alunoTransporte === 'SIM' && !st.transporteEscolar) return false;
      if (alunoTransporte === 'NAO' && st.transporteEscolar) return false;

      if (alunoAEE === 'SIM' && !hasAEE(st)) return false;
      if (alunoAEE === 'NAO' && hasAEE(st)) return false;

      if (alunoEdEspecial === 'SIM' && !hasDeficienciaOuAutismo(st)) return false;
      if (alunoEdEspecial === 'NAO' && hasDeficienciaOuAutismo(st)) return false;

      if (alunoTranstornos === 'SIM' && !hasTranstornoAprendizagem(st)) return false;
      if (alunoTranstornos === 'NAO' && hasTranstornoAprendizagem(st)) return false;

      const hasSaeb = st.recursosSaeb && st.recursosSaeb.length > 0;
      if (alunoSaeb === 'SIM' && !hasSaeb) return false;
      if (alunoSaeb === 'NAO' && hasSaeb) return false;

      const isStudentIntegral = integralStudentsSet.has(st);
      if (alunoIntegral === 'SIM' && !isStudentIntegral) return false;
      if (alunoIntegral === 'NAO' && isStudentIntegral) return false;

      if (alunoGenero === 'FEMININO' && !normSearch(st.sexo).startsWith('f')) return false;
      if (alunoGenero === 'MASCULINO' && !normSearch(st.sexo).startsWith('m')) return false;

      // Multi-Select Etapas (always includes 4th arg st.etapaVinculoMulti for Multi-grade students)
      if (selectedEtapas.length > 0) {
        const stage = classifyStage(st.etapaEnsino, st.nomeTurma, st.allTurmas, st.etapaVinculoMulti);
        const matchesAnyEtapa = selectedEtapas.some(eKey => {
          if (eKey === 'INFANTIL') return stage === 'Ed. Infantil';
          if (eKey === 'FUNDAMENTAL') return stage === 'Anos Iniciais' || stage === 'Anos Finais';
          if (eKey === 'FUNDAMENTAL_1') return stage === 'Anos Iniciais';
          if (eKey === 'FUNDAMENTAL_2') return stage === 'Anos Finais';
          if (eKey === 'EJA') return stage === 'EJA';
          if (eKey === 'MEDIO') return stage === 'Ensino Médio';
          if (eKey === 'COMPLEMENTAR') return stage === 'Atividade Complementar' || complementarStudentsSet.has(st);
          if (eKey === 'AEE') return stage === 'AEE / Ed. Especial' || hasAEE(st);
          return false;
        });
        if (!matchesAnyEtapa) return false;
      }

      // Multi-Select Turnos (school-scoped classShiftMap lookup)
      if (selectedTurnos.length > 0) {
        let studentShift = 'Matutino';
        if (integralStudentsSet.has(st)) {
          studentShift = 'Integral';
        } else {
          const sNorm = normSearch(st.schoolName);
          const code = (st.codigoTurma || '').trim();
          const tName = normSearch(st.nomeTurma);
          let s: string | undefined;
          if (code) {
            s = (sNorm ? classShiftMap.get(`${sNorm}::code:${code}`) : undefined) || (code.length > 4 ? classShiftMap.get(`code:${code}`) : undefined);
          }
          if ((!s || s === 'Outro') && tName) {
            s = (sNorm ? classShiftMap.get(`${sNorm}::name:${tName}`) : undefined) || classShiftMap.get(`name:${tName}`);
          }
          if (!s || s === 'Outro') s = determineShift(undefined, st.nomeTurma);
          studentShift = s || 'Matutino';
        }

        const shiftNorm = normSearch(studentShift);
        const matchesAnyTurno = selectedTurnos.some(tKey => {
          if (tKey === 'Matutino') return shiftNorm.includes('matutino') || shiftNorm.includes('manha');
          if (tKey === 'Vespertino') return shiftNorm.includes('vespertino') || shiftNorm.includes('tarde');
          if (tKey === 'Noturno') return shiftNorm.includes('noturno') || shiftNorm.includes('noite');
          if (tKey === 'Integral') return shiftNorm === 'integral';
          return false;
        });
        if (!matchesAnyTurno) return false;
      }

      return true;
    });
  }, [effectiveStudents, targetEntity, searchQuery, alunoZona, alunoTransporte, alunoAEE, alunoEdEspecial, alunoTranstornos, alunoSaeb, selectedEtapas, selectedTurnos, alunoIntegral, alunoGenero, classShiftMap, integralStudentsSet, complementarStudentsSet]);

  // Filtered Teachers Result
  const filteredTeachers = useMemo(() => {
    if (targetEntity !== 'profissionais') return [];

    const qNorm = normSearch(searchQuery);
    const qDigits = searchQuery.replace(/\D/g, '');

    return activeTeachersBase.filter(t => {
      if (qNorm) {
        const cpfDigits = (t.cpf || '').replace(/\D/g, '');
        const pairsText = (t.turmaCompPairs || []).map(p => `${p.turma} ${p.comps.join(' ')}`).join(' ');
        const matches =
          normSearch(t.nome).includes(qNorm) ||
          (t.cpf && t.cpf.toLowerCase().includes(qNorm)) ||
          (qDigits.length >= 3 && cpfDigits.includes(qDigits)) ||
          normSearch(t.nomeTurma).includes(qNorm) ||
          normSearch(pairsText).includes(qNorm) ||
          normSearch(t.schoolName).includes(qNorm) ||
          normSearch(t.situacaoFuncional).includes(qNorm) ||
          normSearch(t.funcao).includes(qNorm);
        if (!matches) return false;
      }

      const sitNorm = normSearch(t.situacaoFuncional);
      if (profRegime === 'EFETIVO') {
        const isEf = sitNorm.includes('concursado') || sitNorm.includes('efetivo') || sitNorm.includes('estavel');
        if (!isEf) return false;
      }
      if (profRegime === 'TEMPORARIO') {
        const isTemp = sitNorm.includes('temporar') || sitNorm.includes('contrato') || sitNorm.includes('terceiriz') || sitNorm.includes('clt');
        if (!isTemp) return false;
      }

      const posNorm = normSearch(t.posGraduacao);
      const hasPos = Boolean(posNorm && posNorm !== '-' && posNorm !== '--' && !posNorm.includes('nao') && !posNorm.includes('nenhum') && !posNorm.includes('sem '));
      if (profPos === 'SIM' && !hasPos) return false;
      if (profPos === 'NAO' && hasPos) return false;

      const escNorm = normSearch(t.escolaridadeMax);
      if (profEscolaridade === 'SUPERIOR' && !escNorm.includes('superior')) return false;
      if (profEscolaridade === 'MEDIO' && (!escNorm.includes('medio') && !escNorm.includes('magisterio'))) return false;

      return true;
    });
  }, [activeTeachersBase, targetEntity, searchQuery, profRegime, profPos, profEscolaridade]);

  const currentCount = targetEntity === 'alunos' ? filteredStudents.length : filteredTeachers.length;
  const totalBase = targetEntity === 'alunos' ? effectiveStudents.length : activeTeachersBase.length;
  const currentPct = totalBase ? Math.round((currentCount / totalBase) * 100) : 0;

  // Sub-breakdowns of crossed results
  const crossedFemales = filteredStudents.filter(s => normSearch(s.sexo).startsWith('f')).length;
  const crossedMales = filteredStudents.filter(s => normSearch(s.sexo).startsWith('m')).length;
  const crossedRural = filteredStudents.filter(s => normSearch(s.zonaResidencia).includes('rural')).length;
  const crossedTransport = filteredStudents.filter(s => s.transporteEscolar).length;
  const crossedAee = filteredStudents.filter(s => hasAEE(s)).length;
  const crossedIntegral = filteredStudents.filter(s => integralStudentsSet.has(s)).length;

  const buildExportRows = () => {
    if (targetEntity === 'alunos') {
      return filteredStudents.map((s, idx) => ({
        '#': idx + 1,
        'Escola': s.schoolName || effectiveSchoolName,
        'Nome do Aluno': s.nome,
        'CPF': s.cpf || '-',
        'Data Nascimento': s.dataNascimento || '',
        'Idade': s.idade || '',
        'Gênero': s.sexo,
        'Turma Principal': s.nomeTurma,
        'Outras Turmas': s.allTurmas?.map(t => t.nomeTurma).join(' | ') || '',
        'Etapa Ensino': s.etapaEnsino,
        'Etapa Vínculo (Multi)': s.etapaVinculoMulti || '',
        'Tempo Integral': integralStudentsSet.has(s) ? 'SIM' : 'NÃO',
        'Atendimento AEE': hasAEE(s) ? 'SIM' : 'NÃO',
        'Inclusão/PCD': s.deficienciasRaw || (s.deficiencias?.join(', ') || 'Sem registro'),
        'Transporte Escolar': s.transporteEscolar ? 'SIM' : 'NÃO',
        'Zona Residência': s.zonaResidencia || ''
      }));
    }
    return filteredTeachers.map((t, idx) => ({
      '#': idx + 1,
      'Escola': t.schoolName || effectiveSchoolName,
      'Nome do Profissional': t.nome,
      'CPF': t.cpf || '-',
      'Função': t.funcao || '-',
      'Turma / Atuação': t.turmaCompPairs?.length
        ? t.turmaCompPairs.map(p => p.turma).join(' | ')
        : t.nomeTurma,
      'Situação Funcional': t.situacaoFuncional,
      'Escolaridade': t.escolaridadeMax,
      'Pós-Graduação': t.posGraduacao || ''
    }));
  };

  const handleExportCSV = () => {
    const data = buildExportRows();
    const csvStr = Papa.unparse(data, { delimiter: ';' });
    const blob = new Blob(['\ufeff' + csvStr], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `cruzamento_${targetEntity}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportXLSX = () => {
    const data = buildExportRows();
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, targetEntity === 'alunos' ? 'Alunos Cruzados' : 'Profissionais Cruzados');
    XLSX.writeFile(wb, `cruzamento_${targetEntity}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const etapaOptions = [
    { key: 'INFANTIL', label: 'Ed. Infantil' },
    { key: 'FUNDAMENTAL_1', label: 'Anos Iniciais (1º-5º)' },
    { key: 'FUNDAMENTAL_2', label: 'Anos Finais (6º-9º)' },
    { key: 'EJA', label: 'EJA' },
    { key: 'MEDIO', label: 'Ensino Médio' },
    { key: 'COMPLEMENTAR', label: 'Ativ. Complementar' },
    { key: 'AEE', label: 'AEE / Ed. Especial' },
  ];

  const turnoOptions = [
    { key: 'Matutino', label: 'Matutino (Manhã)' },
    { key: 'Vespertino', label: 'Vespertino (Tarde)' },
    { key: 'Noturno', label: 'Noturno (Noite)' },
    { key: 'Integral', label: 'Integral' },
  ];

  // Count active filters for badge
  const activeFiltersCount = (alunoZona !== 'TODOS' ? 1 : 0) +
    (alunoTransporte !== 'TODOS' ? 1 : 0) +
    (alunoAEE !== 'TODOS' ? 1 : 0) +
    (alunoEdEspecial !== 'TODOS' ? 1 : 0) +
    (alunoTranstornos !== 'TODOS' ? 1 : 0) +
    (alunoSaeb !== 'TODOS' ? 1 : 0) +
    (alunoIntegral !== 'TODOS' ? 1 : 0) +
    (alunoGenero !== 'TODOS' ? 1 : 0) +
    selectedEtapas.length +
    selectedTurnos.length +
    (profRegime !== 'TODOS' ? 1 : 0) +
    (profPos !== 'TODOS' ? 1 : 0) +
    (profEscolaridade !== 'TODOS' ? 1 : 0);

  return (
    <div className="space-y-6">
      
      {/* Header Info & Presets */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <Sparkles className="w-5 h-5 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">Cruzador de Dados Multi-Escolas & Filtros Avançados</h2>
          </div>
          <p className="text-xs text-slate-600 mt-1">
            Selecione qualquer combinação de escolas e aplique múltiplos filtros para analisar indicadores em tempo real.
          </p>
        </div>

        {/* Presets buttons */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => applyPreset('rural_transporte')}
            className="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold border border-amber-200 transition-colors cursor-pointer"
          >
            Rural + Transporte
          </button>
          <button
            onClick={() => applyPreset('autismo_aee')}
            className="px-2.5 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-800 text-xs font-semibold border border-purple-200 transition-colors cursor-pointer"
          >
            Autismo + AEE
          </button>
          <button
            onClick={() => applyPreset('integral_rural')}
            className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold border border-emerald-200 transition-colors cursor-pointer"
          >
            Integral + Rural
          </button>
          <button
            onClick={() => applyPreset('saeb_fundamental')}
            className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold border border-blue-200 transition-colors cursor-pointer"
          >
            Fund. + Rec. SAEB
          </button>
          <button
            onClick={() => applyPreset('eja_noturno')}
            className="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold border border-indigo-200 transition-colors cursor-pointer"
          >
            EJA + Noturno
          </button>
          <button
            onClick={() => applyPreset('infantil_integral')}
            className="px-2.5 py-1.5 rounded-xl bg-pink-50 hover:bg-pink-100 text-pink-800 text-xs font-semibold border border-pink-200 transition-colors cursor-pointer"
          >
            Ed. Infantil + Integral
          </button>
          <button
            onClick={() => applyPreset('prof_temp_pos')}
            className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold border border-slate-200 transition-colors cursor-pointer"
          >
            Prof. Temp. + Pós
          </button>
        </div>
      </div>

      {/* Multi-School Selection Panel */}
      {allSchools && allSchools.length > 0 && (
        <div className="bg-gradient-to-r from-slate-900 to-indigo-950 text-white rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div className="flex items-center space-x-2.5">
              <div className="p-2 bg-indigo-500/20 text-indigo-300 rounded-xl border border-indigo-500/30">
                <School className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                  <span>Escolas no Cruzamento</span>
                  <span className="px-2 py-0.5 bg-indigo-500/30 text-indigo-200 text-[11px] rounded-full font-bold border border-indigo-400/30">
                    {selectedSchoolIds.length} de {allSchools.length} selecionadas
                  </span>
                </h3>
                <p className="text-xs text-slate-400">
                  Marque as escolas que deseja incluir na análise comparativa ou consolidação.
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-2">
              <button
                onClick={selectAllSchools}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Selecionar Todas ({allSchools.length})</span>
              </button>
              <button
                onClick={clearSchoolSelection}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition-colors cursor-pointer border border-slate-700"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Desmarcar</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
            {allSchools.map(sc => {
              const isSelected = selectedSchoolIds.includes(sc.id);
              const hasDatasetInYear = !!sc.datasets[year];
              const studentCount = sc.datasets[year]?.students?.length || 0;

              return (
                <button
                  key={sc.id}
                  onClick={() => toggleSchool(sc.id)}
                  className={`flex items-center justify-between p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-indigo-600/30 border-indigo-400/60 text-white font-semibold shadow-xs ring-1 ring-indigo-500/40'
                      : 'bg-slate-800/50 border-slate-700/60 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-center space-x-2.5 min-w-0">
                    <div className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                      isSelected
                        ? 'bg-indigo-500 border-indigo-400 text-white'
                        : 'border-slate-600 bg-slate-900'
                    }`}>
                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>
                    <span className="text-xs truncate font-medium">{sc.nome}</span>
                  </div>

                  <span className={`text-[10px] px-2 py-0.5 rounded-full shrink-0 font-bold ml-2 ${
                    hasDatasetInYear
                      ? isSelected ? 'bg-indigo-500/40 text-indigo-100' : 'bg-slate-700/60 text-slate-300'
                      : 'bg-red-950/50 text-red-300 border border-red-800/40'
                  }`}>
                    {hasDatasetInYear ? `${studentCount} alunos` : 'Sem dados'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Query Filter Controls */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-4">
        
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-slate-200 pb-3 gap-3">
          <div className="flex items-center space-x-3">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Analisar:</span>
            <div className="flex items-center space-x-2">
              <button
                onClick={() => { setTargetEntity('alunos'); resetFilters(); }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  targetEntity === 'alunos'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Alunos Únicos
              </button>
              <button
                onClick={() => { setTargetEntity('profissionais'); resetFilters(); }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  targetEntity === 'profissionais'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Profissionais
              </button>
            </div>
            {targetEntity === 'profissionais' && (
              <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px]">
                <button
                  type="button"
                  onClick={() => setProfViewMode('cpf_unico')}
                  className={`px-2 py-1 rounded-md font-bold cursor-pointer transition ${
                    profViewMode === 'cpf_unico'
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  CPF Único ({dedupedEffectiveTeachers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProfViewMode('por_escola')}
                  className={`px-2 py-1 rounded-md font-bold cursor-pointer transition ${
                    profViewMode === 'por_escola'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Por Escola ({effectiveTeachers.length})
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center space-x-3 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Pesquisar nome, CPF, escola, turma..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-7 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  title="Limpar pesquisa"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              onClick={resetFilters}
              className="flex items-center space-x-1 px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer shrink-0"
              title="Limpar todos os filtros"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Limpar Filtros{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ''}</span>
            </button>
          </div>
        </div>

        {/* Multi-Select Etapas and Turnos Bars for Alunos */}
        {targetEntity === 'alunos' && (
          <div className="space-y-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
            {/* Etapas Multi-Select */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[11px] font-bold text-slate-700 flex items-center space-x-1">
                  <Filter className="w-3 h-3 text-indigo-600" />
                  <span>Filtrar por Etapas de Ensino (Pode selecionar várias):</span>
                </label>
                {selectedEtapas.length > 0 && (
                  <button
                    onClick={() => setSelectedEtapas([])}
                    className="text-[10px] text-indigo-600 font-semibold hover:underline"
                  >
                    Mostrar Todas
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {etapaOptions.map(opt => {
                  const isSelected = selectedEtapas.includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      onClick={() => toggleEtapa(opt.key)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {isSelected ? `✓ ${opt.label}` : opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Turnos Multi-Select */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[11px] font-bold text-slate-700 flex items-center space-x-1">
                  <Filter className="w-3 h-3 text-blue-600" />
                  <span>Filtrar por Turnos (Pode selecionar vários):</span>
                </label>
                {selectedTurnos.length > 0 && (
                  <button
                    onClick={() => setSelectedTurnos([])}
                    className="text-[10px] text-blue-600 font-semibold hover:underline"
                  >
                    Mostrar Todos
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {turnoOptions.map(opt => {
                  const isSelected = selectedTurnos.includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      onClick={() => toggleTurno(opt.key)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {isSelected ? `✓ ${opt.label}` : opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Filter Dropdowns for Alunos */}
        {targetEntity === 'alunos' ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Zona Residência:</label>
              <select value={alunoZona} onChange={(e) => setAlunoZona(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-slate-800 font-medium">
                <option value="TODOS">Todas as Zonas</option>
                <option value="RURAL">Zona Rural</option>
                <option value="URBANA">Zona Urbana</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Transporte Escolar?</label>
              <select value={alunoTransporte} onChange={(e) => setAlunoTransporte(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-slate-800 font-medium">
                <option value="TODOS">Todos</option>
                <option value="SIM">Sim (Usa Transporte)</option>
                <option value="NAO">Não utiliza</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tempo Integral (35h+)?</label>
              <select value={alunoIntegral} onChange={(e) => setAlunoIntegral(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-slate-800 font-medium">
                <option value="TODOS">Todos</option>
                <option value="SIM">Sim (Integral 35h+)</option>
                <option value="NAO">Parcial</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-blue-700 mb-1">Ed. Especial (PCD/TEA)?</label>
              <select value={alunoEdEspecial} onChange={(e) => setAlunoEdEspecial(e.target.value)} className="w-full bg-blue-50/50 border border-blue-200 rounded-lg p-2 text-blue-950 font-semibold">
                <option value="TODOS">Todos</option>
                <option value="SIM">Sim (Deficiência/TEA)</option>
                <option value="NAO">Sem registro</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-indigo-700 mb-1">Transtornos (TDAH/etc)?</label>
              <select value={alunoTranstornos} onChange={(e) => setAlunoTranstornos(e.target.value)} className="w-full bg-indigo-50/50 border border-indigo-200 rounded-lg p-2 text-indigo-950 font-semibold">
                <option value="TODOS">Todos</option>
                <option value="SIM">Sim (TDAH/Dislexia/etc)</option>
                <option value="NAO">Sem registro</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-purple-700 mb-1">Atendimento AEE?</label>
              <select value={alunoAEE} onChange={(e) => setAlunoAEE(e.target.value)} className="w-full bg-purple-50/50 border border-purple-200 rounded-lg p-2 text-purple-950 font-semibold">
                <option value="TODOS">Todos</option>
                <option value="SIM">Sim (Atendido no AEE)</option>
                <option value="NAO">Não vinculado</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Recursos SAEB?</label>
              <select value={alunoSaeb} onChange={(e) => setAlunoSaeb(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-slate-800 font-medium">
                <option value="TODOS">Todos</option>
                <option value="SIM">Sim (Com Ledor/Ampliada)</option>
                <option value="NAO">Sem solicitação</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Gênero / Sexo:</label>
              <select value={alunoGenero} onChange={(e) => setAlunoGenero(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-slate-800 font-medium">
                <option value="TODOS">Todos</option>
                <option value="FEMININO">Feminino</option>
                <option value="MASCULINO">Masculino</option>
              </select>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Regime de Contratação:</label>
              <select value={profRegime} onChange={(e) => setFilterProfRegime(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-slate-800 font-medium">
                <option value="TODOS">Todos os Regimes</option>
                <option value="EFETIVO">Efetivo / Concursado / Estável</option>
                <option value="TEMPORARIO">Contrato Temporário</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Pós-Graduação?</label>
              <select value={profPos} onChange={(e) => setFilterProfPos(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-slate-800 font-medium">
                <option value="TODOS">Todos</option>
                <option value="SIM">Sim (Especialização / Mestrado)</option>
                <option value="NAO">Não possui</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Escolaridade Máxima:</label>
              <select value={profEscolaridade} onChange={(e) => setFilterProfEscolaridade(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-slate-800 font-medium">
                <option value="TODOS">Todas</option>
                <option value="SUPERIOR">Ensino Superior Completo</option>
                <option value="MEDIO">Ensino Médio / Magistério</option>
              </select>
            </div>
          </div>
        )}

      </div>

      {/* Result Display Box */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-4">
        
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-slate-200 pb-4 gap-3">
          <div>
            <span className="text-xs text-slate-500 uppercase font-semibold">Resultado do Cruzamento em ({effectiveSchoolName}):</span>
            <div className="flex items-baseline space-x-3 mt-1">
              <span className="text-3xl font-extrabold text-blue-700">{currentCount}</span>
              <span className="text-sm text-slate-700 font-semibold">
                de {totalBase} {targetEntity === 'alunos' ? 'alunos' : 'profissionais'} ({currentPct}%)
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setIsPdfModalOpen(true)}
              className="flex items-center space-x-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-colors shadow-xs cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Gerar Relatório PDF</span>
            </button>

            <button
              onClick={handleExportXLSX}
              className="flex items-center space-x-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors shadow-xs cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Exportar Excel</span>
            </button>

            <button
              onClick={handleExportCSV}
              className="flex items-center space-x-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold transition-colors shadow-xs cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Breakdown Badges for Alunos Crossed Results */}
        {targetEntity === 'alunos' && currentCount > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-center text-xs">
            <div className="bg-slate-50 p-2 rounded-xl border border-slate-200">
              <span className="text-[10px] text-slate-500 font-bold block">Feminino / Masc.</span>
              <strong className="text-slate-800 font-extrabold">{crossedFemales} F / {crossedMales} M</strong>
            </div>
            <div className="bg-emerald-50 p-2 rounded-xl border border-emerald-200">
              <span className="text-[10px] text-emerald-800 font-bold block">Zona Rural</span>
              <strong className="text-emerald-900 font-extrabold">{crossedRural} ({Math.round((crossedRural/currentCount)*100)}%)</strong>
            </div>
            <div className="bg-amber-50 p-2 rounded-xl border border-amber-200">
              <span className="text-[10px] text-amber-800 font-bold block">Transporte Escolar</span>
              <strong className="text-amber-900 font-extrabold">{crossedTransport} ({Math.round((crossedTransport/currentCount)*100)}%)</strong>
            </div>
            <div className="bg-purple-50 p-2 rounded-xl border border-purple-200">
              <span className="text-[10px] text-purple-800 font-bold block">Atendidos AEE</span>
              <strong className="text-purple-900 font-extrabold">{crossedAee} ({Math.round((crossedAee/currentCount)*100)}%)</strong>
            </div>
            <div className="bg-blue-50 p-2 rounded-xl border border-blue-200">
              <span className="text-[10px] text-blue-800 font-bold block">Tempo Integral</span>
              <strong className="text-blue-900 font-extrabold">{crossedIntegral} ({Math.round((crossedIntegral/currentCount)*100)}%)</strong>
            </div>
            <div className="bg-indigo-50 p-2 rounded-xl border border-indigo-200">
              <span className="text-[10px] text-indigo-800 font-bold block">Proporção no Censo</span>
              <strong className="text-indigo-900 font-extrabold">{currentPct}% do Total</strong>
            </div>
          </div>
        )}

        {/* Result Table Preview */}
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-slate-50 text-slate-600 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200 sticky top-0">
              <tr>
                <th className="py-2.5 px-3">#</th>
                {selectedSchoolIds.length > 1 && <th className="py-2.5 px-3">Escola</th>}
                <th className="py-2.5 px-3">Nome</th>
                <th className="py-2.5 px-3">{targetEntity === 'alunos' ? 'Turma & Etapa' : 'Escolaridade'}</th>
                <th className="py-2.5 px-3">{targetEntity === 'alunos' ? 'Jornada / Inclusão' : 'Regime Funcional'}</th>
                <th className="py-2.5 px-3">{targetEntity === 'alunos' ? 'Transporte & Zona' : 'Pós-Graduação'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-medium">
              {targetEntity === 'alunos' ? (
                filteredStudents.length > 0 ? (
                  filteredStudents.map((st, i) => (
                    <tr
                      key={st.id || i}
                      className="hover:bg-blue-50/50 transition-colors cursor-pointer group"
                      onClick={() => onSelectStudentDetail && onSelectStudentDetail(st)}
                    >
                      <td className="py-2 px-3 text-slate-400 font-mono text-[11px]">{i + 1}</td>
                      {selectedSchoolIds.length > 1 && (
                        <td className="py-2 px-3">
                          <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 font-semibold text-[10px] border border-indigo-200 truncate max-w-[140px] inline-block" title={st.schoolName}>
                            {st.schoolName}
                          </span>
                        </td>
                      )}
                      <td className="py-2 px-3 font-bold text-slate-900 group-hover:text-blue-700">
                        {st.nome}
                        {st.sexo && (
                          <span className="ml-1.5 text-[10px] text-slate-500 font-normal">
                            ({st.sexo.toLowerCase().startsWith('f') ? 'F' : 'M'})
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        <span className="font-semibold text-slate-800">{st.nomeTurma}</span>
                        <span className="block text-[10px] text-slate-500">{st.etapaEnsino}</span>
                      </td>
                      <td className="py-2 px-3">
                        {integralStudentsSet.has(st) && <span className="text-emerald-700 font-bold mr-2 bg-emerald-50 px-1.5 py-0.5 rounded">Integral</span>}
                        {hasAEE(st) ? (
                          <span className="text-purple-700 font-bold bg-purple-50 px-1.5 py-0.5 rounded">AEE Sim</span>
                        ) : st.deficienciasRaw && st.deficienciasRaw !== '-' ? (
                          <span className="text-amber-700 font-bold bg-amber-50 px-1.5 py-0.5 rounded">PCD</span>
                        ) : (
                          <span className="text-slate-400">Regular</span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-slate-600">
                        {st.transporteEscolar ? (
                          <span className="text-amber-700 font-bold">{st.tipoVeiculoTransporte || 'Rodoviário'}</span>
                        ) : (
                          'Não'
                        )}{' '}
                        ({st.zonaResidencia || 'ND'})
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={selectedSchoolIds.length > 1 ? 6 : 5} className="py-8 text-center text-slate-400">
                      Nenhum aluno atende a esta combinação de filtros nas escolas selecionadas.
                    </td>
                  </tr>
                )
              ) : (
                filteredTeachers.length > 0 ? (
                  filteredTeachers.map((t, i) => (
                    <tr key={`${t.schoolName || ''}-${t.id || t.cpf || t.nome}-${i}`} className="hover:bg-slate-50">
                      <td className="py-2 px-3 text-slate-400 font-mono text-[11px]">{i + 1}</td>
                      {selectedSchoolIds.length > 1 && (
                        <td className="py-2 px-3">
                          <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 font-semibold text-[10px] border border-indigo-200 truncate max-w-[140px] inline-block" title={t.schoolName}>
                            {t.schoolName}
                          </span>
                        </td>
                      )}
                      <td className="py-2 px-3 font-bold text-slate-900">
                        {t.nome}
                        {t.funcao && <span className="block text-[10px] text-slate-500 font-normal">{t.funcao}</span>}
                      </td>
                      <td className="py-2 px-3">{t.escolaridadeMax}</td>
                      <td className="py-2 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          normSearch(t.situacaoFuncional).includes('concursado') || normSearch(t.situacaoFuncional).includes('efetivo') || normSearch(t.situacaoFuncional).includes('estavel')
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}>
                          {t.situacaoFuncional}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-600">{t.posGraduacao && t.posGraduacao !== '--' ? t.posGraduacao : '-'}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={selectedSchoolIds.length > 1 ? 6 : 5} className="py-8 text-center text-slate-400">
                      Nenhum profissional atende a esta combinação de filtros nas escolas selecionadas.
                    </td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>

      </div>

      {/* PDF Report Drilldown Modal */}
      <InteractiveDrilldownModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        title={`Relatório do Cruzamento: ${targetEntity === 'alunos' ? 'Alunos Selecionados' : 'Profissionais'}`}
        subtitle={`Filtro Aplicado: ${currentCount} de ${totalBase} registros em ${effectiveSchoolName}`}
        type={targetEntity}
        students={filteredStudents}
        teachers={filteredTeachers}
        classes={effectiveClasses}
        schoolName={effectiveSchoolName}
        year={year}
        headerConfig={headerConfig}
        onSelectStudent={onSelectStudentDetail}
      />

    </div>
  );
};
