import React from 'react';
import { ClassRecord, ReportHeaderConfig, StudentRecord } from '../types';
import { analyzeIntegralAndComplementar, isClassAEE, isClassComplementar } from '../utils/integralComplementarUtils';
import { fixMojibakeDeep, parseHoursStr } from '../utils/csvParser';
import { hasAEE, hasDeficienciaOuAutismo, hasTranstornoAprendizagem } from '../utils/pcdUtils';
import { resolveContextSchoolHeader } from '../utils/stageModalitiesSummaryUtils';
import { cleanTurmaNameForMatch } from '../utils/teacherSubjectUtils';
import { loadReportDisplayPrefs } from '../utils/storage';
import { X, User, BookOpen, Bus, HeartHandshake, Download, IdCard, Sparkles } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface StudentDetailModalProps {
  student: StudentRecord | null;
  onClose: () => void;
  classes?: ClassRecord[];
  schoolName?: string;
  year?: string;
  headerConfig?: ReportHeaderConfig;
}

function isMeaningfulText(val?: string): val is string {
  if (!val) return false;
  const trimmed = val.trim();
  const lower = trimmed.toLowerCase();
  return Boolean(
    trimmed &&
    trimmed !== '-' &&
    trimmed !== '--' &&
    lower !== 'nd' &&
    lower !== 'n/d' &&
    lower !== 'n/a' &&
    lower !== 'não informado' &&
    lower !== 'nao informado' &&
    lower !== 'nenhum' &&
    lower !== 'nenhuma' &&
    lower !== 'não' &&
    lower !== 'nao'
  );
}

// Format CPF for display
function formatCPF(cpfRaw?: string): string {
  if (!cpfRaw || cpfRaw === 'Não informado' || cpfRaw === 'ND' || cpfRaw === '-' || cpfRaw === '--') return 'Não informado';
  const clean = cpfRaw.replace(/\D/g, '');
  if (clean.length === 11) {
    return `${clean.slice(0, 3)}.${clean.slice(3, 6)}.${clean.slice(6, 9)}-${clean.slice(9, 11)}`;
  }
  return cpfRaw;
}

export const StudentDetailModal: React.FC<StudentDetailModalProps> = ({ 
  student: rawStudent, 
  onClose,
  classes: rawClasses = [],
  schoolName = 'Escola Municipal',
  year = '2026',
  headerConfig
}) => {
  if (!rawStudent) return null;

  const student = fixMojibakeDeep(rawStudent);
  const classes = fixMojibakeDeep(rawClasses);
  const displayPrefs = loadReportDisplayPrefs();

  const formattedCPF = displayPrefs.showCPFInReports
    ? formatCPF(student.cpf)
    : (isMeaningfulText(student.cpf) ? 'Ocultado nas preferências' : 'Não informado');
  const studentId = !displayPrefs.showInepInReports
    ? 'Ocultado nas preferências'
    : (student.identificacaoUnica && student.identificacaoUnica !== student.nome)
    ? student.identificacaoUnica 
    : 'Não informado';

  const findMatchedClass = (cod?: string, nome?: string): ClassRecord | undefined => {
    const cCode = (cod || '').trim();
    if (cCode) {
      const byCode = classes.find(c => (c.codigoTurma || '').trim() === cCode);
      if (byCode) return byCode;
    }
    const cName = cleanTurmaNameForMatch(nome);
    if (!cName) return undefined;
    const sNorm = (student.schoolName || '').trim().toLowerCase();
    return classes.find(
      c =>
        cleanTurmaNameForMatch(c.nomeTurma) === cName &&
        (!c.schoolName || !sNorm || c.schoolName.trim().toLowerCase() === sNorm)
    );
  };

  // Strict 35h+ rule consistent with IntegralTab and StudentsTab
  const integralAnalysis = analyzeIntegralAndComplementar([student], classes, []);
  const isIntegral = integralAnalysis.totalIntegralCount > 0;
  const studentHasAEE = hasAEE(student);

  // Sum hours from links when totalHorasVinculo is absent, never forcing 35h if partial
  const linksForHours = student.allTurmas && student.allTurmas.length > 0
    ? student.allTurmas
    : [{ codigoTurma: student.codigoTurma, nomeTurma: student.nomeTurma, etapaEnsino: student.etapaEnsino, tipoAEE: student.tipoAEE, totalHorasVinculo: student.totalHorasVinculo, isIntegral: student.isIntegral }];

  const linkHoursSum = linksForHours.reduce((sum, t) => {
    const cls = findMatchedClass(t.codigoTurma, t.nomeTurma);
    const isAee = isClassAEE(cls, `${t.nomeTurma || ''} ${t.etapaEnsino || ''} ${t.tipoAEE || ''}`);
    if (isAee) return sum;
    const clsHrs = parseHoursStr(cls?.cargaHorariaTotal);
    const isComp = isClassComplementar(cls, `${t.nomeTurma || ''} ${t.etapaEnsino || ''}`);
    const hrs = t.totalHorasVinculo || clsHrs || (isComp ? 15 : t.isIntegral || cls?.isIntegral ? 35 : 20);
    return sum + hrs;
  }, 0);

  const totalHoras = student.totalHorasVinculo && student.totalHorasVinculo > 0
    ? student.totalHorasVinculo
    : (linkHoursSum > 0 ? linkHoursSum : (isIntegral ? 35 : (studentHasAEE ? 1 : 20)));

  const resolvedSchool = resolveContextSchoolHeader([student], schoolName);
  const actualSchoolName = resolvedSchool.schoolName;
  const actualSchoolInep = student.schoolInep || resolvedSchool.schoolInep;

  const cleanDefs = student.deficiencias && student.deficiencias.length > 0
    ? student.deficiencias.join(', ')
    : (isMeaningfulText(student.deficienciasRaw) ? student.deficienciasRaw : (hasDeficienciaOuAutismo(student) ? 'Educação Especial registrada' : 'Nenhuma registrada'));

  const cleanTrans = student.transtornos && student.transtornos.length > 0
    ? student.transtornos.join(', ')
    : (isMeaningfulText(student.transtornosRaw) ? student.transtornosRaw : (hasTranstornoAprendizagem(student) ? 'Transtorno registrado' : 'Nenhum registrado'));

  const cleanSaeb = student.recursosSaeb && student.recursosSaeb.length > 0
    ? student.recursosSaeb.join(', ')
    : 'Nenhum recurso cadastrado';

  const getTurmaRoleAndHours = (t: { codigoTurma?: string; nomeTurma?: string; etapaEnsino?: string; tipoAEE?: string; totalHorasVinculo?: number; isIntegral?: boolean }) => {
    const cls = findMatchedClass(t.codigoTurma, t.nomeTurma);
    const extra = `${t.nomeTurma || ''} ${t.etapaEnsino || ''} ${t.tipoAEE || ''}`;
    const isAee = isClassAEE(cls, extra);
    const isComp = !isAee && isClassComplementar(cls, extra);
    const clsHrs = parseHoursStr(cls?.cargaHorariaTotal);
    const hrsLabel = t.totalHorasVinculo
      ? `${t.totalHorasVinculo}h / semana`
      : clsHrs
      ? `${clsHrs}h / semana`
      : isAee
      ? '1h / semana (AEE)'
      : isComp
      ? '15h / semana (Complementar)'
      : (t.isIntegral || cls?.isIntegral)
      ? '35h / semana (Integral)'
      : '20h / semana (Regular)';

    const tag = isAee ? 'Atendimento AEE' : isComp ? 'Atividade Complementar' : 'Ensino Regular';
    return { isAee, isComp, hrsLabel, tag, etapa: t.etapaEnsino || cls?.etapaEnsino || student.etapaEnsino || 'Não informada' };
  };

  // Export safe PDF Ficha Individual (avoids blocked window.open popups)
  const handleExportPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName = headerConfig?.fontFamily === 'times' ? 'times' : headerConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const pageWidth = 210;
    const centerX = pageWidth / 2;
    const rightMargin = pageWidth - 14;
    let startY = 12;

    const addLogo = (url: string | undefined, x: number) => {
      if (!url) return;
      try {
        const fmt = url.includes('image/jpeg') || url.includes('image/jpg') ? 'JPEG' : 'PNG';
        doc.addImage(url, fmt, x, startY, 16, 16);
      } catch (e) {
        console.warn('Erro ao inserir logo na ficha do aluno:', e);
      }
    };

    addLogo(headerConfig?.leftLogoUrl, 14);
    addLogo(headerConfig?.rightLogoUrl, rightMargin - 16);

    const defaultLine5 = `${actualSchoolName}${actualSchoolInep ? ` (INEP: ${actualSchoolInep})` : ''}`;
    const line1 = headerConfig?.line1 || 'ESTADO DE ALAGOAS';
    const line2 = headerConfig?.line2 || 'PREFEITURA MUNICIPAL DE PORTO DE PEDRAS';
    const line3 = headerConfig?.line3 || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO';
    const line4 = headerConfig?.line4 || `CENSO ESCOLAR - ${year}`;
    const line5 =
      resolvedSchool.isSingleSchoolContext && headerConfig?.line5?.includes('REDE')
        ? defaultLine5
        : headerConfig?.line5 || defaultLine5;

    doc.setFont(fontName, 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(line1, centerX, startY, { align: 'center' });
    doc.text(line2, centerX, startY + 4.5, { align: 'center' });
    doc.setFontSize(9);
    doc.text(line3, centerX, startY + 9, { align: 'center' });
    doc.setTextColor(30, 58, 138);
    doc.text(line4, centerX, startY + 13.5, { align: 'center' });
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.5);
    doc.text(line5, centerX, startY + 18, { align: 'center' });

    doc.setDrawColor(30, 58, 138);
    doc.setLineWidth(0.6);
    doc.line(14, startY + 21, rightMargin, startY + 21);

    doc.setFillColor(30, 58, 138);
    doc.rect(14, startY + 24, pageWidth - 28, 9, 'F');
    doc.setFont(fontName, 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text(`FICHA INDIVIDUAL DO ALUNO — ${student.nome.toUpperCase()}`, centerX, startY + 30, { align: 'center' });

    let currentY = startY + 37;

    autoTable(doc, {
      startY: currentY,
      head: [['1. IDENTIFICAÇÃO & DADOS PESSOAIS', '']],
      body: [
        ['Nome Completo', student.nome],
        ['ID INEP / Identificação Única', studentId],
        ['CPF', formattedCPF],
        ['Data de Nascimento / Idade', `${student.dataNascimento || 'Não informada'}${student.idade !== undefined ? ` (${student.idade} anos)` : ''}`],
        ['Sexo / Cor ou Raça', `${student.sexo || 'Não informado'} | ${student.corRaca || 'Não informada'}`],
        ['Nacionalidade / Naturalidade', `${student.nacionalidade || 'Brasileira'} | ${student.municipioNascimento || 'Não informada'}`],
        ...(isMeaningfulText(student.povoIndigena) ? [['Povo Indígena', student.povoIndigena]] : [])
      ],
      theme: 'grid',
      styles: { fontSize: 8, font: fontName, cellPadding: 2.2 },
      headStyles: { fillColor: [30, 64, 175], textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 62, fillColor: [248, 250, 252] } },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    currentY = (doc as any).lastAutoTable.finalY + 5;

    const turmaRows = linksForHours.map(t => {
      const info = getTurmaRoleAndHours(t);
      return [
        `${t.nomeTurma || 'Turma não informada'}${t.codigoTurma ? ` (Cód: ${t.codigoTurma})` : ''}`,
        info.etapa,
        info.tag,
        info.hrsLabel
      ];
    });
    turmaRows.push([
      'Regime de Atendimento Total',
      isIntegral ? `Tempo Integral (${totalHoras}h/sem)` : `Tempo Parcial (${totalHoras}h/sem)`,
      isIntegral ? '35h+ Semanais' : '< 35h Semanais',
      `${totalHoras}h / semana`
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [['2. TURMA / VÍNCULO', 'ETAPA DE ENSINO', 'TIPO', 'CARGA HORÁRIA']],
      body: turmaRows,
      theme: 'grid',
      styles: { fontSize: 8, font: fontName, cellPadding: 2.2 },
      headStyles: { fillColor: [67, 56, 202], textColor: 255, fontStyle: 'bold' },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    currentY = (doc as any).lastAutoTable.finalY + 5;

    autoTable(doc, {
      startY: currentY,
      head: [['3. EDUCAÇÃO ESPECIAL, TRANSTORNOS & RECURSOS SAEB', '']],
      body: [
        ['Deficiência / TEA / Superdotação', cleanDefs],
        ['Transtornos de Aprendizagem', cleanTrans],
        ['Atendimento AEE', isMeaningfulText(student.tipoAEE) ? student.tipoAEE : (studentHasAEE ? 'Atendido em AEE' : 'Não possui AEE')],
        ['Recursos de Acessibilidade SAEB', cleanSaeb]
      ],
      theme: 'grid',
      styles: { fontSize: 8, font: fontName, cellPadding: 2.2 },
      headStyles: { fillColor: [126, 34, 206], textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 62, fillColor: [250, 245, 255] } },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    currentY = (doc as any).lastAutoTable.finalY + 5;

    autoTable(doc, {
      startY: currentY,
      head: [['4. RESIDÊNCIA & TRANSPORTE ESCOLAR', '']],
      body: [
        ['Zona de Residência', student.zonaResidencia || 'Não informada'],
        ['Localização Diferenciada', isMeaningfulText(student.localizacaoDiferenciada) ? student.localizacaoDiferenciada : 'Não está em área diferenciada'],
        ['Utiliza Transporte Escolar?', student.transporteEscolar ? 'SIM' : 'NÃO'],
        ['Poder Público / Tipo de Veículo', student.transporteEscolar ? `${isMeaningfulText(student.poderPublicoResponsavel) ? student.poderPublicoResponsavel : 'Municipal'} — ${isMeaningfulText(student.tipoVeiculoTransporte) ? student.tipoVeiculoTransporte : 'Rodoviário'}` : 'Não se aplica']
      ],
      theme: 'grid',
      styles: { fontSize: 8, font: fontName, cellPadding: 2.2 },
      headStyles: { fillColor: [180, 83, 9], textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 62, fillColor: [255, 251, 235] } },
      margin: { left: 14, right: 14, bottom: 16 }
    });

    const pageHeight = doc.internal.pageSize.getHeight();
    doc.setFont(fontName, 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.line(14, pageHeight - 10, pageWidth - 14, pageHeight - 10);
    doc.text((headerConfig?.footerText || '').trim() || `Censo Escolar ${year} - ${defaultLine5}`, 14, pageHeight - 6);
    doc.text(`Emitido em ${new Date().toLocaleDateString('pt-BR')}`, pageWidth - 14, pageHeight - 6, { align: 'right' });

    const safeName = student.nome.toLowerCase().replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '');
    doc.save(`ficha_aluno_${safeName || 'aluno'}_${year}.pdf`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-2xl p-6 text-slate-800 shadow-2xl relative max-h-[92vh] overflow-y-auto">
        
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 p-2 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Top Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-200 pb-5 mb-5 gap-4">
          <div className="flex items-start space-x-3.5">
            <div className="p-3.5 bg-blue-600 text-white rounded-2xl shadow-md shrink-0">
              <User className="w-7 h-7" />
            </div>
            <div>
              <span className="px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-700 font-bold text-[10px] tracking-wider uppercase border border-blue-200">
                Ficha Individual do Aluno
              </span>
              <h2 className="text-lg font-extrabold text-slate-900 uppercase tracking-tight mt-1 leading-snug">
                {student.nome}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-slate-600">
                <span>
                  ID INEP: <strong className="text-slate-900 font-bold">{studentId}</strong>
                </span>
                <span>•</span>
                <span>
                  CPF: <strong className="text-slate-900 font-bold">{formattedCPF}</strong>
                </span>
              </div>
              <div className="mt-1.5 text-[11px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-lg inline-block">
                {actualSchoolName}{actualSchoolInep ? ` (INEP: ${actualSchoolInep})` : ''}
              </div>
            </div>
          </div>

          {/* Export PDF button */}
          <button
            onClick={handleExportPDF}
            className="flex items-center space-x-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all shadow-sm shrink-0 cursor-pointer self-start sm:self-center"
          >
            <Download className="w-4 h-4" />
            <span>Baixar Ficha (PDF)</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="space-y-4 text-xs">
          
          {/* Section 1: Dados Pessoais e Cadastrais */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center space-x-2 text-blue-700 font-bold uppercase text-[11px] tracking-wider border-b border-slate-200 pb-2">
              <IdCard className="w-4 h-4" />
              <span>1. Identificação & Dados Pessoais</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-slate-700 pt-1">
              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Data de Nascimento:</p>
                <p className="font-bold text-slate-900">{student.dataNascimento || 'Não informada'}</p>
              </div>
              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Idade Calculada:</p>
                <p className="font-bold text-slate-900">{student.idade !== undefined ? `${student.idade} anos` : 'ND'}</p>
              </div>
              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Sexo / Gênero:</p>
                <p className="font-bold text-slate-900">{student.sexo || 'Não informado'}</p>
              </div>
              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Cor / Raça:</p>
                <p className="font-bold text-slate-900">{student.corRaca || 'Não informada'}</p>
              </div>
              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Nacionalidade:</p>
                <p className="font-bold text-slate-900">{student.nacionalidade || 'Brasileira'}</p>
              </div>
              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Naturalidade (Município - UF):</p>
                <p className="font-bold text-slate-900">{student.municipioNascimento || 'Não informada'}</p>
              </div>
              {student.povoIndigena && student.povoIndigena !== '--' && student.povoIndigena !== '-' && (
                <div>
                  <p className="text-slate-500 text-[11px] font-semibold">Povo Indígena:</p>
                  <p className="font-bold text-slate-900">{student.povoIndigena}</p>
                </div>
              )}
            </div>
          </div>

          {/* Section 2: Turmas e Vínculos Escolares */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center space-x-2 text-indigo-700 font-bold uppercase text-[11px] tracking-wider border-b border-slate-200 pb-2">
              <BookOpen className="w-4 h-4" />
              <span>2. Turmas e Vínculos Escolares ({student.allTurmas?.length || 1})</span>
            </div>

            <div className="space-y-2 pt-1">
              {linksForHours.map((t, idx) => {
                const info = getTurmaRoleAndHours(t);
                return (
                  <div key={idx} className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-xs">
                    <div>
                      <p className="font-bold text-slate-900 text-sm">{t.nomeTurma}</p>
                      <p className="text-[11px] text-slate-500 font-medium">{info.etapa}</p>
                      {(t.codigoTurma || (t as any).codigoMatricula) && (
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          {t.codigoTurma ? `Cód. Turma: ${t.codigoTurma}` : ''} 
                          {(t as any).codigoMatricula ? ` | Cód. Matrícula: ${(t as any).codigoMatricula}` : ''}
                        </p>
                      )}
                      <p className="text-[11px] font-semibold text-slate-700 mt-1 bg-slate-100/80 inline-block px-2 py-0.5 rounded border border-slate-200">
                        Carga Horária da Turma: <span className="text-slate-900 font-bold">{info.hrsLabel}</span>
                      </p>
                    </div>
                    {info.isAee ? (
                      <span className="px-2.5 py-1 rounded-lg bg-purple-100 text-purple-800 font-bold text-[10px] border border-purple-200 shrink-0 self-start sm:self-center">
                        Atendimento AEE
                      </span>
                    ) : info.isComp ? (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 font-bold text-[10px] border border-amber-200 shrink-0 self-start sm:self-center">
                        Atividade Complementar
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-bold text-[10px] border border-blue-200 shrink-0 self-start sm:self-center">
                        Ensino Regular
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3 text-slate-700 pt-2 border-t border-slate-200">
              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Carga Horária Semanal:</p>
                <p className="font-bold text-slate-900">
                  {totalHoras}h / semana
                </p>
              </div>
              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Regime de Atendimento:</p>
                <p className="font-bold text-slate-900">
                  {isIntegral ? (
                    <span className="inline-flex items-center text-emerald-800 font-bold bg-emerald-100 border border-emerald-200 px-2.5 py-0.5 rounded-lg text-[11px]">
                      Tempo Integral ({totalHoras}h semanais)
                    </span>
                  ) : (
                    <span className="inline-flex items-center text-slate-700 font-bold bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-lg text-[11px]">
                      Tempo Parcial ({totalHoras}h semanais)
                    </span>
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* Section 3: Educação Especial, Transtornos & SAEB */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center space-x-2 text-purple-700 font-bold uppercase text-[11px] tracking-wider border-b border-slate-200 pb-2">
              <HeartHandshake className="w-4 h-4" />
              <span>3. Educação Especial, Transtornos & Recursos SAEB</span>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-slate-700 pt-1">
              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Deficiência / TEA / Superdotação:</p>
                <p className="font-bold text-slate-900">{cleanDefs}</p>
              </div>

              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Transtornos de Aprendizagem:</p>
                <p className="font-bold text-slate-900">{cleanTrans}</p>
              </div>

              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Atendimento AEE:</p>
                <p className="font-bold text-slate-900">
                  {isMeaningfulText(student.tipoAEE) ? student.tipoAEE : (studentHasAEE ? 'Atendido em AEE' : 'Não possui AEE')}
                </p>
              </div>
            </div>

            {student.recursosSaeb && student.recursosSaeb.length > 0 && (
              <div className="pt-2 border-t border-slate-200">
                <p className="text-slate-500 text-[11px] font-semibold mb-1.5 flex items-center gap-1 text-indigo-700">
                  <Sparkles className="w-3.5 h-3.5" />
                  Recursos de Acessibilidade SAEB / INEP para Provas e Sala de Aula:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {student.recursosSaeb.map((rec, i) => (
                    <span key={i} className="px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-900 border border-indigo-200 text-[11px] font-bold">
                      {rec}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Residência & Transporte Escolar */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center space-x-2 text-amber-700 font-bold uppercase text-[11px] tracking-wider border-b border-slate-200 pb-2">
              <Bus className="w-4 h-4" />
              <span>4. Residência & Transporte Escolar</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-slate-700 pt-1">
              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Zona de Residência:</p>
                <p className="font-bold text-slate-900">{student.zonaResidencia || 'Não informada'}</p>
              </div>

              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Localização Diferenciada:</p>
                <p className="font-bold text-slate-900">{student.localizacaoDiferenciada || 'Área Padrão'}</p>
              </div>

              <div>
                <p className="text-slate-500 text-[11px] font-semibold">Transporte Escolar:</p>
                <p className="font-bold text-slate-900">
                  {student.transporteEscolar ? (
                    <span className="text-amber-800 bg-amber-100 px-2 py-0.5 rounded font-bold border border-amber-200">
                      Sim (Utiliza)
                    </span>
                  ) : (
                    'Não utiliza'
                  )}
                </p>
              </div>

              {student.transporteEscolar && (
                <>
                  <div>
                    <p className="text-slate-500 text-[11px] font-semibold">Poder Público Responsável:</p>
                    <p className="font-bold text-slate-900">{student.poderPublicoResponsavel || 'Municipal'}</p>
                  </div>
                  <div>
                    <p className="text-slate-500 text-[11px] font-semibold">Tipo de Veículo Utilizado:</p>
                    <p className="font-bold text-slate-900">{student.tipoVeiculoTransporte || 'Rodoviário'}</p>
                  </div>
                </>
              )}
            </div>
          </div>

        </div>

        {/* Modal Bottom Actions */}
        <div className="mt-6 pt-4 border-t border-slate-200 flex items-center justify-between">
          <button
            onClick={handleExportPDF}
            className="flex items-center space-x-1.5 px-4 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Baixar Ficha (PDF)</span>
          </button>

          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors cursor-pointer"
          >
            Fechar
          </button>
        </div>

      </div>
    </div>
  );
};
