import { indicadores, faixa, numero } from './dados.js'
import { CORES } from './graficos.js'

const MARGEM = 12
const VERDE = [54, 141, 109]
const ESCURO = [31, 92, 70]
const CLARO = [234, 245, 240]

const rgb = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))

function topo(doc, contexto, logo) {
    const largura = doc.internal.pageSize.getWidth()

    doc.setFillColor(...ESCURO)
    doc.rect(0, 0, largura, 30, 'F')
    if (logo) doc.addImage(logo, 'JPEG', MARGEM, 4, 22, 22)

    const x = MARGEM + (logo ? 27 : 0)
    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(16)
    doc.text('Relatório de contagem de pessoas', x, 13)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(11)
    doc.text(contexto.estacao, x, 20)
    doc.setFontSize(8)
    doc.text(`Gerado em ${contexto.geradoEm}`, largura - MARGEM, 26, { align: 'right' })

    doc.setTextColor(90, 90, 90)
    doc.setFontSize(9)
    const linhas = [`Período: ${contexto.periodo}`, `Horário: ${contexto.horario}`, `Zona: ${contexto.zona}   ·   Câmera: ${contexto.camera}`]
    linhas.forEach((texto, i) => doc.text(texto, MARGEM, 37 + i * 4.6))

    if (contexto.aviso) {
        doc.setTextColor(...rgb(CORES.saidas))
        doc.text(contexto.aviso, MARGEM, 37 + linhas.length * 4.6)
    }

    return 55
}

function cartoes(doc, lista, y) {
    const largura = (doc.internal.pageSize.getWidth() - MARGEM * 2 - 9) / 4

    lista.forEach((indicador, i) => {
        const x = MARGEM + (i % 4) * (largura + 3)
        const base = y + Math.floor(i / 4) * 25

        doc.setFillColor(...CLARO)
        doc.roundedRect(x, base, largura, 22, 2, 2, 'F')
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(7)
        doc.setTextColor(110, 110, 110)
        doc.text(indicador.rotulo.toUpperCase(), x + largura / 2, base + 5.5, { align: 'center' })

        const texto = String(indicador.valor)
        doc.setTextColor(...(indicador.cor ? rgb(CORES[indicador.cor]) : ESCURO))
        doc.setFontSize(16)
        const ocupa = doc.getTextWidth(texto)
        if (ocupa > largura - 4) doc.setFontSize(16 * (largura - 4) / ocupa)
        doc.text(texto, x + largura / 2, base + 13.5, { align: 'center' })

        doc.setFont('helvetica', 'normal')
        doc.setFontSize(6.5)
        doc.setTextColor(110, 110, 110)
        doc.text(indicador.detalhe || '', x + largura / 2, base + 19, { align: 'center', maxWidth: largura - 2 })
    })

    return y + Math.ceil(lista.length / 4) * 25 + 2
}

export function grafico(doc, figura, y) {
    const largura = doc.internal.pageSize.getWidth() - MARGEM * 2
    let altura = largura * figura.altura / figura.largura
    const limite = doc.internal.pageSize.getHeight() - 16

    if (y + altura > limite) {
        doc.addPage()
        y = 16
    }
    altura = Math.min(altura, limite - y)

    doc.addImage(figura.imagem, 'PNG', MARGEM, y, altura * figura.largura / figura.altura, altura, undefined, 'FAST')
    return y + altura + 5
}

export function secao(doc, titulo, y, espaco = 30) {
    if (y + espaco > doc.internal.pageSize.getHeight() - 16) {
        doc.addPage()
        y = 16
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11.5)
    doc.setTextColor(...ESCURO)
    doc.text(titulo, MARGEM, y + 3)
    return y + 6
}

export function tabela(doc, y, colunas, linhas, rodape, extra = {}) {
    const alinhamento = Object.fromEntries(colunas.map((c, i) => [i, { halign: c.numero ? 'right' : 'left' }]))

    doc.autoTable({
        startY: y,
        margin: { left: MARGEM, right: MARGEM, bottom: 14 },
        head: [colunas.map(c => c.titulo)],
        body: linhas,
        foot: rodape ? [rodape] : undefined,
        showFoot: 'lastPage',
        styles: { font: 'helvetica', fontSize: 8, cellPadding: 1.7, textColor: [51, 51, 51] },
        headStyles: { fillColor: VERDE, textColor: 255 },
        footStyles: { fillColor: CLARO, textColor: ESCURO, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [247, 249, 250] },
        columnStyles: alinhamento,
        didParseCell: (celula) => {
            if (celula.section !== 'body' && colunas[celula.column.index]?.numero) celula.cell.styles.halign = 'right'
            extra.pintar?.(celula)
        }
    })

    return doc.lastAutoTable.finalY + 7
}

export function mapaDeCalor(doc, resumo, y) {
    const ativas = resumo.horas.filter(h => h.entradas).map(h => h.hora)
    if (!ativas.length) return y

    const horas = Array.from({ length: ativas.at(-1) - ativas[0] + 1 }, (_, i) => ativas[0] + i)
    const valores = resumo.calor.flatMap(d => d.horas).filter(Boolean).sort((a, b) => a - b)
    const teto = valores[Math.floor(valores.length * 0.9)] || valores.at(-1)

    y = secao(doc, 'Mapa de calor: entradas por dia e hora', y)
    doc.autoTable({
        startY: y,
        margin: { left: MARGEM, right: MARGEM, bottom: 14 },
        head: [['Dia', ...horas.map(faixa)]],
        body: resumo.calor.map(d => [d.diaBr.slice(0, 5), ...horas.map(h => d.horas[h] || '')]),
        styles: { fontSize: 6, cellPadding: 1, halign: 'center', lineWidth: 0.2, lineColor: [255, 255, 255], fillColor: [246, 248, 249] },
        headStyles: { fillColor: VERDE, textColor: 255 },
        columnStyles: { 0: { cellWidth: 12, fontStyle: 'bold' } },
        didParseCell: (celula) => {
            if (celula.section !== 'body' || !celula.column.index || !celula.cell.raw) return
            const forca = Math.min(celula.cell.raw / teto, 1)
            celula.cell.styles.fillColor = CLARO.map((c, i) => Math.round(c + (ESCURO[i] - c) * forca))
            celula.cell.styles.textColor = forca > 0.5 ? 255 : 40
        }
    })

    return doc.lastAutoTable.finalY + 7
}

export function rodapes(doc, texto) {
    const paginas = doc.internal.getNumberOfPages()
    for (let p = 1; p <= paginas; p++) {
        doc.setPage(p)
        const largura = doc.internal.pageSize.getWidth()
        const altura = doc.internal.pageSize.getHeight()
        doc.setDrawColor(220, 227, 230)
        doc.line(MARGEM, altura - 10, largura - MARGEM, altura - 10)
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(7.5)
        doc.setTextColor(140, 140, 140)
        doc.text(texto, MARGEM, altura - 6)
        doc.text(`Página ${p} de ${paginas}`, largura - MARGEM, altura - 6, { align: 'right' })
    }
}

export function gerarPdf({ linhas, resumo, contexto, graficos, logo }) {
    const doc = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
    const inteiro = (n) => numero(n)

    let y = topo(doc, contexto, logo)
    y = cartoes(doc, indicadores(resumo, contexto.anterior), y)
    y = grafico(doc, graficos.hora, y)
    y = grafico(doc, graficos.dia, y)
    y = grafico(doc, graficos.camera, y)

    y = secao(doc, 'Por câmera', y)
    y = tabela(doc, y,
        [{ titulo: 'Câmera' }, { titulo: 'Local' }, { titulo: 'Zona' }, { titulo: 'Entradas', numero: true }, { titulo: 'Saídas', numero: true }, { titulo: '% entradas', numero: true }],
        resumo.cameras.map(c => [c.camera, c.local || '-', c.zona, inteiro(c.entradas), inteiro(c.saidas), numero(c.parte * 100) + '%']),
        ['Total', '', '', inteiro(resumo.entradas), inteiro(resumo.saidas), ''])

    y = secao(doc, 'Por zona', y)
    y = tabela(doc, y,
        [{ titulo: 'Zona' }, { titulo: 'Entradas', numero: true }, { titulo: 'Saídas', numero: true }, { titulo: '% entradas', numero: true }],
        resumo.zonas.map(z => [z.zona, inteiro(z.entradas), inteiro(z.saidas), numero(z.parte * 100) + '%']))

    y = secao(doc, 'Por dia', y)
    y = tabela(doc, y,
        [{ titulo: 'Data' }, { titulo: 'Semana' }, { titulo: 'Entradas', numero: true }, { titulo: 'Saídas', numero: true }, { titulo: 'Saldo', numero: true }],
        resumo.dias.map(d => [d.diaBr, d.semana, inteiro(d.entradas), inteiro(d.saidas), inteiro(d.entradas - d.saidas)]),
        ['Total', '', inteiro(resumo.entradas), inteiro(resumo.saidas), inteiro(resumo.saldo)])

    y = mapaDeCalor(doc, resumo, y)

    y = secao(doc, 'Hora a hora', y, 40)
    tabela(doc, y,
        [{ titulo: 'Data' }, { titulo: 'Hora' }, { titulo: 'Câmera' }, { titulo: 'Zona' }, { titulo: 'Entradas', numero: true }, { titulo: 'Saídas', numero: true }],
        resumo.porHora.map(l => [l.diaBr, faixa(l.hora), l.camera, l.zona, inteiro(l.entradas), inteiro(l.saidas)]),
        ['Total', '', '', '', inteiro(resumo.entradas), inteiro(resumo.saidas)])

    y = secao(doc, 'Todos os registros', doc.lastAutoTable.finalY + 7, 40)
    tabela(doc, y,
        [{ titulo: 'Data/Hora' }, { titulo: 'Câmera' }, { titulo: 'Serial' }, { titulo: 'Zona' }, { titulo: 'Entradas', numero: true }, { titulo: 'Saídas', numero: true }],
        linhas.map(l => [l.momento.toLocaleString('pt-BR'), l.camera, l.serial, l.zona, inteiro(l.entradas), inteiro(l.saidas)]),
        ['Total', '', '', '', inteiro(resumo.entradas), inteiro(resumo.saidas)])

    rodapes(doc, `SNEF · ${contexto.estacao} · ${contexto.periodo}`)

    return doc
}
