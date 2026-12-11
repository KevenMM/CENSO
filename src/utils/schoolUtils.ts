import { SchoolInfo } from '../types';

export type SchoolStatusCategory = 'em_atividade' | 'paralisada' | 'extinta';

export function getSchoolStatusCategory(school: SchoolInfo): SchoolStatusCategory {
  const sit = (school.situacaoFuncionamento || '').toLowerCase().trim();
  if (sit.includes('paralisad')) {
    return 'paralisada';
  }
  if (sit.includes('extint') || sit.includes('fechada')) {
    return 'extinta';
  }
  return 'em_atividade';
}

export function getActiveSchoolIds(schools: SchoolInfo[]): string[] {
  const activeSchools = schools.filter(s => getSchoolStatusCategory(s) === 'em_atividade');
  if (activeSchools.length > 0) {
    return activeSchools.map(s => s.id);
  }
  // Fallback to all schools if no active school exists
  return schools.map(s => s.id);
}

export function getSchoolDisplayName(school?: SchoolInfo | null, preferApelido: boolean = true): string {
  if (!school) return 'Escola';
  if (preferApelido && school.apelido && school.apelido.trim()) {
    return school.apelido.trim();
  }
  return school.nome || 'Escola';
}

export function getSchoolFullName(school?: SchoolInfo | null): string {
  if (!school) return 'Escola';
  return school.nome || 'Escola';
}

export function sortSchoolsAlphabetically(schools: SchoolInfo[]): SchoolInfo[] {
  return [...schools].sort((a, b) => {
    const nameA = getSchoolDisplayName(a);
    const nameB = getSchoolDisplayName(b);
    return nameA.localeCompare(nameB, 'pt-BR');
  });
}

export interface CategorizedSchools {
  emAtividade: SchoolInfo[];
  paralisadas: SchoolInfo[];
  extintas: SchoolInfo[];
}

export function groupAndSortSchools(schools: SchoolInfo[]): CategorizedSchools {
  const emAtividade: SchoolInfo[] = [];
  const paralisadas: SchoolInfo[] = [];
  const extintas: SchoolInfo[] = [];

  schools.forEach(s => {
    const category = getSchoolStatusCategory(s);
    if (category === 'em_atividade') {
      emAtividade.push(s);
    } else if (category === 'paralisada') {
      paralisadas.push(s);
    } else {
      extintas.push(s);
    }
  });

  return {
    emAtividade: sortSchoolsAlphabetically(emAtividade),
    paralisadas: sortSchoolsAlphabetically(paralisadas),
    extintas: sortSchoolsAlphabetically(extintas)
  };
}
