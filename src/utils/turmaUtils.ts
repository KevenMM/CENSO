export type StageLabel =
  | 'Ed. Infantil'
  | 'Anos Iniciais'
  | 'Anos Finais'
  | 'Ensino Médio'
  | 'EJA'
  | 'Atividade Complementar'
  | 'AEE / Ed. Especial'
  | 'Outros';

export function classifyStage(
  etapaEnsino?: string,
  nomeTurma?: string,
  allTurmas?: { nomeTurma?: string; etapaEnsino?: string }[],
  etapaVinculoMulti?: string
): StageLabel {
  const isSecondaryText = (text: string): boolean => {
    const upper = text.toUpperCase();
    return (
      upper.includes('AEE') ||
      upper.includes('ESPECIAL') ||
      upper.includes('SALA DE RECURSO') ||
      upper.includes('COMPLEMENTAR') ||
      upper.includes('OFICINA') ||
      upper.includes('MAIS EDUCAÇÃO') ||
      upper.includes('MAIS EDUCACAO') ||
      upper.includes('JORNADA AMPLIADA')
    );
  };

  const regularTexts: string[] = [];
  const secondaryTexts: string[] = [];

  const addText = (et?: string, nm?: string) => {
    const text = `${et || ''} ${nm || ''}`.trim();
    if (!text) return;
    if (isSecondaryText(text)) {
      secondaryTexts.push(text);
    } else {
      regularTexts.push(text);
    }
  };

  // 1. Prioritize individual Multi-grade binding stage (never age-based)
  const cleanMulti = (etapaVinculoMulti || '').trim();
  if (
    cleanMulti &&
    cleanMulti !== '--' &&
    cleanMulti !== '-' &&
    !cleanMulti.toLowerCase().includes('não se aplica') &&
    !cleanMulti.toLowerCase().includes('nao se aplica') &&
    !cleanMulti.toLowerCase().includes('multi')
  ) {
    addText(cleanMulti, '');
  }

  addText(etapaEnsino, nomeTurma);
  if (allTurmas && allTurmas.length > 0) {
    allTurmas.forEach(t => addText(t.etapaEnsino, t.nomeTurma));
  }

  const matchSingleText = (raw: string): StageLabel | null => {
    // Strip "de 9 anos", "9-anos", "9anos", "não se aplica" so duration text doesn't trigger false 9th grade matching
    const t = raw
      .toLowerCase()
      .replace(/de 9 anos/g, '')
      .replace(/9-anos/g, '')
      .replace(/9anos/g, '')
      .replace(/não se aplica/g, '')
      .replace(/nao se aplica/g, '');

    // 1. EJA
    if (t.includes('eja') || t.includes('jovens') || t.includes('adultos') || t.includes('supletivo')) {
      return 'EJA';
    }

    // 2. Ed. Infantil (Creche / Pré) - use word boundaries for 'pre'/'pré' so 'aprender'/'presencial' don't falsely match
    if (
      t.includes('creche') || t.includes('bercario') || t.includes('berçario') || t.includes('berçário') || t.includes('maternal') ||
      t.includes('pré-escola') || t.includes('pre-escola') || t.includes('pré escola') || t.includes('pre escola') ||
      /\bpr[eé]\b/i.test(t) ||
      t.includes('infantil') || t.includes('jardim') ||
      t.includes('socializacao') || t.includes('socialização')
    ) {
      return 'Ed. Infantil';
    }

    // 3. Anos Finais (Fund II: 6º ao 9º ano)
    const hasFinaisKeywords =
      t.includes('finais') || t.includes('fundamental 2') || t.includes('fundamental ii') ||
      t.includes('fund 2') || t.includes('fund ii') || t.includes('2º segmento') || t.includes('2º seg');

    const hasFinaisGrade =
      t.includes('6º') || t.includes('7º') || t.includes('8º') || t.includes('9º') ||
      t.includes('6°') || t.includes('7°') || t.includes('8°') || t.includes('9°') ||
      t.includes('6ª') || t.includes('7ª') || t.includes('8ª') || t.includes('9ª') ||
      t.includes('6 ano') || t.includes('7 ano') || t.includes('8 ano') || t.includes('9 ano') ||
      t.includes('6ºano') || t.includes('7ºano') || t.includes('8ºano') || t.includes('9ºano') ||
      t.includes('6ª serie') || t.includes('7ª serie') || t.includes('8ª serie') || t.includes('9ª serie') ||
      /\b[6789]º?\s*[a-z]\b/i.test(t) ||
      /\b[6789]\s*ano\b/i.test(t);

    if (hasFinaisKeywords || hasFinaisGrade) {
      return 'Anos Finais';
    }

    // 4. Anos Iniciais (Fund I: 1º ao 5º ano)
    const hasIniciaisKeywords =
      t.includes('iniciais') || t.includes('fundamental 1') || t.includes('fundamental i') ||
      t.includes('fund 1') || t.includes('fund i') || t.includes('1º segmento') || t.includes('1º seg') ||
      t.includes('alfabetizacao') || t.includes('alfabetização');

    const hasIniciaisGrade =
      t.includes('1º') || t.includes('2º') || t.includes('3º') || t.includes('4º') || t.includes('5º') ||
      t.includes('1°') || t.includes('2°') || t.includes('3°') || t.includes('4°') || t.includes('5°') ||
      t.includes('1ª') || t.includes('2ª') || t.includes('3ª') || t.includes('4ª') || t.includes('5ª') ||
      t.includes('1 ano') || t.includes('2 ano') || t.includes('3 ano') || t.includes('4 ano') || t.includes('5 ano') ||
      t.includes('1ºano') || t.includes('2ºano') || t.includes('3ºano') || t.includes('4ºano') || t.includes('5ºano') ||
      t.includes('1ª serie') || t.includes('2ª serie') || t.includes('3ª serie') || t.includes('4ª serie') || t.includes('5ª serie') ||
      /\b[12345]º?\s*[a-z]\b/i.test(t) ||
      /\b[12345]\s*ano\b/i.test(t);

    if (hasIniciaisKeywords || hasIniciaisGrade) {
      return 'Anos Iniciais';
    }

    // 5. Ensino Médio
    if (t.includes('médio') || t.includes('medio')) {
      return 'Ensino Médio';
    }

    // 6. Atividade Complementar
    if (
      t.includes('complementar') || t.includes('mais educação') || t.includes('mais educacao') ||
      t.includes('jornada ampliada') || t.includes('jornada extensa') || t.includes('oficina')
    ) {
      return 'Atividade Complementar';
    }

    // 7. AEE / Ed. Especial
    if (
      t.includes('aee') || t.includes('atendimento educacional') || t.includes('sala de recurso') || t.includes('especial')
    ) {
      return 'AEE / Ed. Especial';
    }

    return null;
  };

  // 1. Try regular class texts
  for (const text of regularTexts) {
    const match = matchSingleText(text);
    if (match) return match;
  }

  // 2. Try secondary class texts (AEE, Complementar)
  for (const text of secondaryTexts) {
    const match = matchSingleText(text);
    if (match) return match;
  }

  // 3. Fallback check for fundamental without explicit grade
  const fullText = [...regularTexts, ...secondaryTexts].join(' ').toLowerCase().replace(/de 9 anos/g, '');
  if (fullText.includes('fundamental')) {
    return 'Anos Iniciais';
  }

  return 'Outros';
}

export function getStageRank(cls: any): number {
  const name = (cls?.nomeTurma || '').toLowerCase();
  const etapa = (cls?.etapaEnsino || '').toLowerCase();
  const tipo = (cls?.tipoTurma || '').toLowerCase();
  const etapaAgr = (cls?.etapaAgregada || '').toLowerCase();
  const rawText = `${name} ${etapa} ${tipo} ${etapaAgr}`;
  const text = rawText
    .replace(/\bde\s+9\s+anos\b/g, '')
    .replace(/\b9[\s\-]?anos\b/g, '')
    .replace(/\bnão\s+se\s+aplica\b/g, '')
    .replace(/\bnao\s+se\s+aplica\b/g, '');

  // Rigorous order:
  // 1. Creche
  // 2. Pré-Escola
  // 3. Fundamental I (Anos Iniciais)
  // 4. Fundamental II (Anos Finais)
  // 4.5. Ensino Médio
  // 5. EJA
  // 6. Atividade Complementar
  // 7. AEE / Ed. Especial
  // 8. Outros

  // Check special modalities FIRST so classes like "AEE - 1º ao 5º" or "EJA 1º Segmento"
  // are never swallowed by grade tokens (1º..5º / Pré / etc.)
  if (
    cls?.isAEE ||
    text.includes('aee') ||
    text.includes('atendimento educacional') ||
    text.includes('sala de recurso') ||
    (etapa.includes('especial') && !etapa.includes('nao especial') && !etapa.includes('não especial'))
  ) {
    return 7;
  }

  if (
    cls?.isComplementar ||
    text.includes('complementar') ||
    text.includes('mais educação') ||
    text.includes('mais educacao') ||
    text.includes('jornada ampliada') ||
    text.includes('jornada extensa') ||
    text.includes('oficina') ||
    (name.includes('atividade') && !text.includes('regular'))
  ) {
    return 6;
  }

  if (
    cls?.isEJA ||
    text.includes('eja') ||
    text.includes('jovens') ||
    text.includes('adultos') ||
    text.includes('supletivo')
  ) {
    return 5;
  }

  if (
    text.includes('creche') ||
    text.includes('berçario') ||
    text.includes('berçário') ||
    text.includes('bercario') ||
    text.includes('maternal')
  ) {
    return 1;
  }

  if (
    text.includes('pré-escola') ||
    text.includes('pre-escola') ||
    text.includes('pré escola') ||
    text.includes('pre escola') ||
    /\bpr[eé]\b/i.test(text) ||
    text.includes('infantil') ||
    text.includes('jardim') ||
    text.includes('socializacao') ||
    text.includes('socialização')
  ) {
    return 2;
  }

  // Check Anos Finais BEFORE Anos Iniciais because "fundamental ii" contains "fundamental i" as a substring!
  if (
    text.includes('finais') ||
    /\bfund(?:amental)?\s*(?:2|ii)\b/i.test(text) ||
    text.includes('2º segmento') ||
    text.includes('2° segmento') ||
    text.includes('2o segmento') ||
    text.includes('6º') || text.includes('7º') || text.includes('8º') || text.includes('9º') ||
    text.includes('6°') || text.includes('7°') || text.includes('8°') || text.includes('9°') ||
    text.includes('6ª') || text.includes('7ª') || text.includes('8ª') || text.includes('9ª') ||
    /\b[6789]\s*ano\b/i.test(text) ||
    /\b[6789]º?\s*[a-z]\b/i.test(name) ||
    /\b[6789]ª\s*s[eé]rie\b/i.test(text)
  ) {
    return 4;
  }

  if (/\bm[eé]dio\b/i.test(text)) {
    return 4.5;
  }

  // Anos Iniciais (1º ao 5º)
  if (
    text.includes('1º') || text.includes('2º') || text.includes('3º') || text.includes('4º') || text.includes('5º') ||
    text.includes('1°') || text.includes('2°') || text.includes('3°') || text.includes('4°') || text.includes('5°') ||
    text.includes('1ª') || text.includes('2ª') || text.includes('3ª') || text.includes('4ª') || text.includes('5ª') ||
    /\b[12345]\s*ano\b/i.test(text) ||
    /\b[12345]º?\s*[a-z]\b/i.test(name) ||
    /\b[12345]ª\s*s[eé]rie\b/i.test(text) ||
    text.includes('iniciais') ||
    /\bfund(?:amental)?\s*(?:1|i)\b/i.test(text) ||
    text.includes('1º segmento') ||
    text.includes('1° segmento') ||
    text.includes('1o segmento') ||
    text.includes('alfabetiz')
  ) {
    return 3;
  }

  if (text.includes('fundamental')) return 3;

  return 8;
}

export function sortClassesLogically<T extends Record<string, any>>(classes: T[]): T[] {
  return [...classes].sort((a, b) => {
    const rankA = getStageRank(a);
    const rankB = getStageRank(b);
    if (rankA !== rankB) return rankA - rankB;
    return ((a.nomeTurma || '') as string).localeCompare((b.nomeTurma || '') as string, 'pt-BR', { numeric: true, sensitivity: 'base' });
  });
}
