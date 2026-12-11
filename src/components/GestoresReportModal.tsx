import React, { useState, useMemo } from 'react';
import { SchoolInfo, TeacherRecord, ReportHeaderConfig } from '../types';
import { fixMojibake } from '../utils/csvParser';
import { X, Printer, Download, FileSpreadsheet, Copy, Check, Users, Building2, ShieldCheck } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

export interface GestoresReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  schools: SchoolInfo[];
  teachers?: TeacherRecord[];
  municipio?: string;
  uf?: string;
  year?: string;
  headerConfig?: ReportHeaderConfig;
}

export type GestorExportMode = 'apenas_nomes' | 'nome_e_escola';

// Helper to check if string is a real person's name (and not a boolean or status string)
export function isRealPersonName(name?: string): boolean {
  if (!name) return false;
  const clean = name.trim().toLowerCase();
  if (!clean) return false;

  const nonNames = [
    'sim', 'não', 'nao', 's', 'n', 'true', 'false',
    'não informado', 'nao informado', 'não informada', 'nao informada', 'não informado em ata',
    'não se aplica', 'nao se aplica', '-', '--', 'null', 'undefined',
    'em atividade', 'paralisada', 'extinta'
  ];

  if (nonNames.includes(clean)) return false;
  if (clean.length <= 3) return false;

  return true;
}

// Helper to check if teacher funcao or nomeTurma indicates a management role
export function isManagerRole(funcao?: string, nomeTurma?: string): boolean {
  const f = (funcao || '').toLowerCase();
  const t = (nomeTurma || '').toLowerCase();
  return (
    f.includes('diretor') ||
    f.includes('gestor') ||
    f.includes('direção') ||
    f.includes('direcao') ||
    f.includes('coordenador') ||
    f.includes('supervision') ||
    f.includes('supervisor') ||
    t.includes('direção') ||
    t.includes('direcao') ||
    t.includes('gestão') ||
    t.includes('gestao')
  );
}

export function GestoresReportModal({
  isOpen,
  onClose,
  schools = [],
  teachers = [],
  municipio = 'Porto de Pedras',
  uf = 'AL',
  year = '2026',
  headerConfig
}: GestoresReportModalProps) {
  const [exportMode, setExportMode] = useState<GestorExportMode>('nome_e_escola');
  const [onlyActiveSchools, setOnlyActiveSchools] = useState<boolean>(true);
  const [includeTeacherManagers, setIncludeTeacherManagers] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);

  // Extract all teachers if not explicitly passed
  const allTeachers: TeacherRecord[] = useMemo(() => {
    if (teachers && teachers.length > 0) return teachers;
    return schools.flatMap(s =>
      Object.values(s.datasets || {}).flatMap(d => d?.teachers || [])
    );
  }, [teachers, schools]);

  // Gather gestor entries
  const gestorItems = useMemo(() => {
    const list: {
      gestorNome: string;
      escolaNome: string;
      codigoInep: string;
      situacaoEscola: string;
      fonte: 'Censo (Escola)' | 'Corpo Docente';
      cargo?: string;
    }[] = [];

    const nameSchoolSet = new Set<string>();

    const addGestor = (
      nome: string,
      escola: string,
      inep: string,
      situacao: string,
      fonte: 'Censo (Escola)' | 'Corpo Docente',
      cargo: string
    ) => {
      const cleanName = fixMojibake(nome).trim().toUpperCase();
      const cleanEscola = fixMojibake(escola).trim();
      if (!isRealPersonName(cleanName)) return;

      const key = `${cleanName.toLowerCase()}_${cleanEscola.toLowerCase()}`;
      if (!nameSchoolSet.has(key)) {
        nameSchoolSet.add(key);
        list.push({
          gestorNome: cleanName,
          escolaNome: cleanEscola,
          codigoInep: inep || 'Não informado',
          situacaoEscola: situacao || 'Em atividade',
          fonte,
          cargo
        });
      }
    };

    // 1. Process Schools
    schools.forEach(sc => {
      if (onlyActiveSchools && sc.situacaoFuncionamento !== 'Em atividade') {
        return;
      }

      const rawGestor = fixMojibake(sc.gestorEscolar || '').trim();
      const cleanSchoolNome = fixMojibake(sc.nome);

      // Case A: School has a real person name in gestorEscolar
      if (isRealPersonName(rawGestor)) {
        addGestor(
          rawGestor,
          cleanSchoolNome,
          sc.codigoInep || '',
          sc.situacaoFuncionamento || 'Em atividade',
          'Censo (Escola)',
          'Diretor(a) / Gestor(a) Escolar'
        );
      } else {
        // Case B: sc.gestorEscolar is "Sim" or empty -> Search for managers in teachers assigned to this school
        const schoolManagers = allTeachers.filter(t => {
          const tSch = fixMojibake(t.schoolName || '').toLowerCase().trim();
          const matchSchool =
            (tSch && cleanSchoolNome && tSch === cleanSchoolNome.toLowerCase().trim()) ||
            (t.schoolInep && sc.codigoInep && t.schoolInep.trim() === sc.codigoInep.trim());

          return matchSchool && isManagerRole(t.funcao, t.nomeTurma);
        });

        if (schoolManagers.length > 0) {
          schoolManagers.forEach(t => {
            if (t.nome) {
              addGestor(
                t.nome,
                cleanSchoolNome,
                sc.codigoInep || '',
                sc.situacaoFuncionamento || 'Em atividade',
                'Corpo Docente',
                t.funcao || 'Diretor / Gestor'
              );
            }
          });
        } else if (exportMode === 'nome_e_escola') {
          // If in "nome_e_escola" mode and no manager person name is found, add entry indicating unassigned manager
          const label = rawGestor.toLowerCase() === 'sim'
            ? 'Gestor Cadastrado no Censo (Nome não informado em ata)'
            : 'Gestor Não Identificado';

          list.push({
            gestorNome: label,
            escolaNome: cleanSchoolNome,
            codigoInep: sc.codigoInep || 'Não informado',
            situacaoEscola: sc.situacaoFuncionamento || 'Em atividade',
            fonte: 'Censo (Escola)',
            cargo: 'Diretor(a) / Gestor(a) Escolar'
          });
        }
      }
    });

    // 2. Also process teacher managers that might not have been matched to schools above
    if (includeTeacherManagers && allTeachers.length > 0) {
      allTeachers.forEach(t => {
        if (isManagerRole(t.funcao, t.nomeTurma) && t.nome && isRealPersonName(t.nome)) {
          const tSchoolNorm = fixMojibake(t.schoolName || '').toLowerCase().trim();
          const matchedSchool = schools.find(sc =>
            (tSchoolNorm && fixMojibake(sc.nome).toLowerCase().trim() === tSchoolNorm) ||
            (t.schoolInep && sc.codigoInep && sc.codigoInep.trim() === t.schoolInep.trim())
          );

          if (onlyActiveSchools && matchedSchool && matchedSchool.situacaoFuncionamento !== 'Em atividade') {
            return;
          }

          addGestor(
            t.nome,
            matchedSchool ? matchedSchool.nome : (t.schoolName || 'Rede Municipal'),
            matchedSchool?.codigoInep || t.schoolInep || 'Não informado',
            matchedSchool?.situacaoFuncionamento || 'Em atividade',
            'Corpo Docente',
            t.funcao || 'Gestor / Diretor'
          );
        }
      });
    }

    return list.sort((a, b) => a.gestorNome.localeCompare(b.gestorNome, 'pt-BR'));
  }, [schools, allTeachers, onlyActiveSchools, includeTeacherManagers, exportMode]);

  // Unique gestor names list (strictly real person names)
  const uniqueGestoresList = useMemo<string[]>(() => {
    const names: string[] = gestorItems
      .map(item => item.gestorNome)
      .filter(nome => isRealPersonName(nome));

    return Array.from(new Set(names)).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [gestorItems]);

  if (!isOpen) return null;

  // Copy to clipboard safely
  const handleCopy = async () => {
    let text = '';
    if (exportMode === 'apenas_nomes') {
      text = `LISTA DE GESTORES ESCOLARES (${municipio} - ${uf} - ${year})\n\n` +
        uniqueGestoresList.map((nome, idx) => `${idx + 1}. ${nome}`).join('\n');
    } else {
      text = `LISTA DE GESTORES E UNIDADES ESCOLARES (${municipio} - ${uf} - ${year})\n\n` +
        gestorItems.map((item, idx) => `${idx + 1}. ${item.gestorNome} - ${item.escolaNome} (INEP: ${item.codigoInep})`).join('\n');
    }

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard unavailable');
      }
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  // Export XLSX
  const handleExportXLSX = () => {
    let data: any[] = [];
    if (exportMode === 'apenas_nomes') {
      data = uniqueGestoresList.map((nome, idx) => ({
        'Nº': idx + 1,
        'Nome do Gestor / Diretor': nome
      }));
    } else {
      data = gestorItems.map((item, idx) => ({
        'Nº': idx + 1,
        'Nome do Gestor / Diretor': item.gestorNome,
        'Escola / Unidade Escolar': item.escolaNome,
        'Código INEP': item.codigoInep,
        'Situação da Escola': item.situacaoEscola,
        'Cargo / Função': item.cargo || 'Gestor Escolar'
      }));
    }

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Gestores Escolares');
    XLSX.writeFile(workbook, `gestores_escolares_${municipio.toLowerCase().replace(/\s+/g, '_')}_${year}.xlsx`);
  };

  // Export PDF
  const handleExportPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';
    const orgLine = [headerConfig?.line2, headerConfig?.line3].filter(Boolean).join(' · ');

    // Header
    doc.setFillColor(15, 23, 42); // Slate 900
    doc.rect(0, 0, 210, 24, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont(fontName, 'bold');
    if (orgLine) {
      doc.setFontSize(8);
      doc.setTextColor(203, 213, 225);
      doc.text(orgLine.toUpperCase(), 14, 7.5);
      doc.setFontSize(12);
      doc.setTextColor(255, 255, 255);
      doc.text('RELAÇÃO DE GESTORES ESCOLARES DA REDE MUNICIPAL', 14, 14);
    } else {
      doc.setFontSize(13);
      doc.text('RELAÇÃO DE GESTORES ESCOLARES DA REDE MUNICIPAL', 14, 11);
    }

    doc.setFontSize(8.5);
    doc.setFont(fontName, 'normal');
    doc.setTextColor(203, 213, 225);
    doc.text(`Município: ${municipio} - ${uf}  |  Ano Letivo: ${year}  |  Emissão: ${new Date().toLocaleDateString('pt-BR')}`, 14, 19.5);

    if (exportMode === 'apenas_nomes') {
      const tableRows = uniqueGestoresList.map((nome, idx) => [idx + 1, nome]);
      autoTable(doc, {
        startY: 28,
        head: [['Nº', 'Nome Completo do Gestor / Diretor Escolar']],
        body: tableRows,
        styles: { fontSize: 9, font: fontName, cellPadding: 3.5 },
        headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 15, halign: 'center' },
          1: { fontStyle: 'bold' }
        },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        margin: { left: 14, right: 14, bottom: 16 }
      });
    } else {
      const tableRows = gestorItems.map((item, idx) => [
        idx + 1,
        item.gestorNome,
        item.escolaNome,
        item.codigoInep,
        item.situacaoEscola
      ]);

      autoTable(doc, {
        startY: 28,
        head: [['Nº', 'Nome do Gestor / Diretor', 'Unidade Escolar', 'Código INEP', 'Situação']],
        body: tableRows,
        styles: { fontSize: 8.5, font: fontName, cellPadding: 3 },
        headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 12, halign: 'center' },
          1: { fontStyle: 'bold', cellWidth: 58 },
          2: { cellWidth: 65 },
          3: { cellWidth: 28, halign: 'center' },
          4: { cellWidth: 25, halign: 'center' }
        },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        margin: { left: 14, right: 14, bottom: 16 }
      });
    }

    const totalPages = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setFont(fontName, 'normal');
      doc.setTextColor(148, 163, 184);
      doc.text(customFooter || `Relação de Gestores Escolares • ${municipio} - ${uf} (${year})`, 14, 287);
      doc.text(`Página ${i} de ${totalPages}`, 196, 287, { align: 'right' });
    }

    doc.save(`relacao_gestores_${municipio.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
  };

  // Print
  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto print:p-0 print:bg-white print:static">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto print:shadow-none print:border-none print:max-h-none print:w-full">
        
        {/* Header (Hidden on print) */}
        <div className="p-4 bg-slate-900 text-white flex items-center justify-between shrink-0 print:hidden">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-blue-600/30 rounded-xl border border-blue-500/40 text-blue-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white leading-tight">
                Exportar Lista de Gestores Escolares
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                Gere listagens formatadas com os nomes dos diretores e gestores da rede.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Configuration Options (Hidden on print) */}
        <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-col md:flex-row gap-4 items-stretch md:items-center justify-between shrink-0 print:hidden">
          
          {/* Mode Selector */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2">
            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Conteúdo da Lista:</span>
            <div className="flex items-center bg-white border border-slate-300 rounded-xl p-1 shadow-2xs">
              <button
                onClick={() => setExportMode('nome_e_escola')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  exportMode === 'nome_e_escola'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                Nome + Escola Vinculada
              </button>

              <button
                onClick={() => setExportMode('apenas_nomes')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  exportMode === 'apenas_nomes'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Apenas Nomes dos Gestores
              </button>
            </div>
          </div>

          {/* Filter Toggles */}
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700 font-semibold">
            <label className="flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyActiveSchools}
                onChange={(e) => setOnlyActiveSchools(e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
              />
              Apenas Escolas Ativas
            </label>

            <label className="flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeTeacherManagers}
                onChange={(e) => setIncludeTeacherManagers(e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
              />
              Incluir Docentes com Cargo de Gestão
            </label>
          </div>
        </div>

        {/* Action Toolbar (Hidden on print) */}
        <div className="p-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 print:hidden">
          <div className="text-xs font-bold text-slate-600 px-1">
            Total Identificado: <span className="text-blue-600 font-extrabold">{exportMode === 'apenas_nomes' ? uniqueGestoresList.length : gestorItems.length}</span> {exportMode === 'apenas_nomes' ? 'Gestor(es) Único(s)' : 'Vínculo(s) de Gestão'}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleCopy}
              className={`flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl border transition cursor-pointer ${
                copied
                  ? 'bg-emerald-50 border-emerald-500 text-emerald-700'
                  : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
              }`}
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
              {copied ? 'Copiado!' : 'Copiar Texto'}
            </button>

            <button
              onClick={handleExportXLSX}
              className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 py-1.5 rounded-xl transition cursor-pointer shadow-2xs"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel (.xlsx)
            </button>

            <button
              onClick={handleExportPDF}
              className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold px-3 py-1.5 rounded-xl transition cursor-pointer shadow-2xs"
            >
              <Download className="w-3.5 h-3.5" />
              PDF (.pdf)
            </button>

            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold px-3 py-1.5 rounded-xl transition cursor-pointer shadow-2xs"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir
            </button>
          </div>
        </div>

        {/* Preview Area */}
        <div className="p-5 overflow-y-auto flex-1 bg-slate-100/50">
          <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-2xs max-w-3xl mx-auto print:border-none print:shadow-none print:p-0">
            
            {/* Header Document */}
            <div className="border-b border-slate-200 pb-4 mb-5 text-center">
              <h1 className="text-base font-extrabold text-slate-900 uppercase tracking-tight">
                SECRETARIA MUNICIPAL DE EDUCAÇÃO - {municipio.toUpperCase()} ({uf})
              </h1>
              <h2 className="text-sm font-bold text-blue-900 mt-1 uppercase">
                {exportMode === 'apenas_nomes' ? 'RELAÇÃO DOS GESTORES E DIRETORES ESCOLARES' : 'RELAÇÃO DE GESTORES E UNIDADES ESCOLARES VINCULADAS'}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Ano Letivo: {year} • Emissão: {new Date().toLocaleDateString('pt-BR')}
              </p>
            </div>

            {/* List / Table Content */}
            {exportMode === 'apenas_nomes' ? (
              uniqueGestoresList.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500">
                  Nenhum gestor identificado com os filtros selecionados.
                </div>
              ) : (
                <div className="space-y-2">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-300 text-slate-700 font-bold uppercase">
                        <th className="py-2 px-3 w-12 text-center">Nº</th>
                        <th className="py-2 px-3">Nome do Gestor / Diretor Escolar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {uniqueGestoresList.map((nome, idx) => (
                        <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                          <td className="py-2 px-3 text-center font-bold text-slate-500">{idx + 1}</td>
                          <td className="py-2 px-3 font-extrabold text-slate-900">{nome}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : (
              gestorItems.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500">
                  Nenhuma escola ou gestor identificado com os filtros selecionados.
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-300 text-slate-700 font-bold uppercase">
                      <th className="py-2 px-2.5 w-10 text-center">Nº</th>
                      <th className="py-2 px-2.5">Nome do Gestor</th>
                      <th className="py-2 px-2.5">Escola / Unidade Escolar</th>
                      <th className="py-2 px-2.5 text-center">INEP</th>
                      <th className="py-2 px-2.5 text-center">Situação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {gestorItems.map((item, idx) => (
                      <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                        <td className="py-2 px-2.5 text-center font-bold text-slate-500">{idx + 1}</td>
                        <td className="py-2 px-2.5 font-extrabold text-slate-900">{item.gestorNome}</td>
                        <td className="py-2 px-2.5 font-semibold text-slate-800">{item.escolaNome}</td>
                        <td className="py-2 px-2.5 text-center font-mono text-slate-600">{item.codigoInep}</td>
                        <td className="py-2 px-2.5 text-center">
                          <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            item.situacaoEscola === 'Em atividade'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {item.situacaoEscola}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}

            {/* Footer */}
            <div className="mt-8 pt-4 border-t border-slate-200 text-center text-[11px] text-slate-400">
              Documento gerado pelo Sistema de Gestão e Monitoramento do Censo Escolar
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
