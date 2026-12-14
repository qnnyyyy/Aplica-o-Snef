import { indicadores, faixa } from './dados.js'

const ARGB = { marca: 'FF368D6D', escuro: 'FF1F5C46', claro: 'FFEAF5F0', zebra: 'FFF6F8F9', borda: 'FFDCE3E6', texto: 'FF333333', suave: 'FF777777', branco: 'FFFFFFFF', entradas: 'FF2E8B57', saidas: 'FFC0392B' }

const preencher = (cor) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: cor } })
const linhaFina = { style: 'thin', color: { argb: ARGB.borda } }
const contorno = { top: linhaFina, left: linhaFina, bottom: linhaFina, right: linhaFina }

const INTEIRO = '#,##0'
const PERCENTUAL = '0.0%'

const dataDoExcel = (d) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))

function novaAba(wb, nome, larguras, opcoes = {}) {
    const ws = wb.addWorksheet(nome, {
        views: [{ showGridLines: false, ...opcoes }],
        pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 } },
        headerFooter: { oddFooter: '&L&8SNEF · Contagem de pessoas&R&8&A · página &P de &N' }
    })
    larguras.forEach((largura, i) => { ws.getColumn(i + 1).width = largura })
    return ws
}

function faixaDeTitulo(ws, titulo, colunas) {
    ws.mergeCells(1, 1, 1, colunas)
    const celula = ws.getCell(1, 1)
    celula.value = titulo
    celula.font = { bold: true, size: 16, color: { argb: ARGB.branco } }
    celula.fill = preencher(ARGB.escuro)
    celula.alignment = { vertical: 'middle', indent: 1 }
    ws.getRow(1).height = 30
}

function cabecalho(ws, linha, coluna, titulos) {
    titulos.forEach((titulo, i) => {
        const celula = ws.getCell(linha, coluna + i)
        celula.value = titulo
        celula.font = { bold: true, color: { argb: ARGB.branco } }
        celula.fill = preencher(ARGB.marca)
        celula.alignment = { vertical: 'middle', horizontal: 'center' }
        celula.border = contorno
    })
    ws.getRow(linha).height = 22
}

function escrever(celula, valor, { formato, cor, negrito, zebra, centro } = {}) {
    celula.value = valor
    celula.border = contorno
    if (formato) celula.numFmt = formato
    if (cor || negrito) celula.font = { bold: !!negrito, color: { argb: cor || ARGB.texto } }
    if (zebra) celula.fill = preencher(ARGB.zebra)
    if (centro) celula.alignment = { horizontal: 'center' }
}

const estiloDe = (coluna, indice) => ({
    formato: coluna.formato,
    cor: ARGB[coluna.chave],
    negrito: !!ARGB[coluna.chave],
    centro: coluna.centro,
    zebra: indice % 2 === 1
})

function tabela(wb, nome, titulo, colunas, linhas) {
    const ws = novaAba(wb, nome, colunas.map(c => c.largura), { state: 'frozen', ySplit: 4 })
    faixaDeTitulo(ws, titulo, colunas.length)
    ws.getCell(2, 1).value = 'Use as setas do cabeçalho para filtrar. A linha TOTAL soma só o que estiver aparecendo.'
    ws.getCell(2, 1).font = { italic: true, size: 9, color: { argb: ARGB.suave } }

    const primeira = 5
    const ultima = primeira + linhas.length - 1

    ws.getCell(3, 1).value = 'TOTAL'
    ws.getCell(3, 1).font = { bold: true }
    colunas.forEach((coluna, i) => {
        if (!coluna.soma) return
        const letra = ws.getColumn(i + 1).letter
        const celula = ws.getCell(3, i + 1)
        celula.value = { formula: `SUBTOTAL(109,${letra}${primeira}:${letra}${ultima})`, result: linhas.reduce((s, l) => s + l[coluna.chave], 0) }
        celula.numFmt = INTEIRO
        celula.font = { bold: true, size: 12, color: { argb: ARGB[coluna.chave] || ARGB.texto } }
        celula.alignment = { horizontal: 'center' }
    })
    for (let i = 1; i <= colunas.length; i++) ws.getCell(3, i).fill = preencher(ARGB.claro)

    cabecalho(ws, 4, 1, colunas.map(c => c.titulo))
    linhas.forEach((linha, indice) => {
        colunas.forEach((coluna, i) => escrever(ws.getCell(primeira + indice, i + 1), linha[coluna.chave], estiloDe(coluna, indice)))
    })

    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: ultima, column: colunas.length } }
    ws.pageSetup.printTitlesRow = '4:4'
    return ws
}

const ENTRADAS = { titulo: 'Entradas', chave: 'entradas', largura: 12, soma: true, centro: true, formato: INTEIRO }
const SAIDAS = { titulo: 'Saídas', chave: 'saidas', largura: 12, soma: true, centro: true, formato: INTEIRO }

function cartao(ws, linha, coluna, indicador) {
    const partes = [
        [linha, indicador.rotulo.toUpperCase(), { size: 9, bold: true, color: { argb: ARGB.suave } }, 18],
        [linha + 1, indicador.valor, { size: 22, bold: true, color: { argb: ARGB[indicador.cor] || ARGB.escuro } }, 34],
        [linha + 2, indicador.detalhe, { size: 9, color: { argb: ARGB.suave } }, 18]
    ]

    partes.forEach(([numeroDaLinha, valor, fonte, altura]) => {
        ws.mergeCells(numeroDaLinha, coluna, numeroDaLinha, coluna + 2)
        const celula = ws.getCell(numeroDaLinha, coluna)
        celula.value = valor
        celula.font = fonte
        celula.fill = preencher(ARGB.claro)
        celula.alignment = { horizontal: 'center', vertical: 'middle', shrinkToFit: true }
        ws.getRow(numeroDaLinha).height = altura
    })
}

function abaResumo(wb, { resumo, contexto, graficos }) {
    const ws = novaAba(wb, 'Resumo', Array(12).fill(12.5))
    faixaDeTitulo(ws, `Relatório de contagem de pessoas · ${contexto.estacao}`, 12)

    const informacoes = [
        ['Período', contexto.periodo],
        ['Horário', contexto.horario],
        ['Filtros', `Zona: ${contexto.zona} · Câmera: ${contexto.camera}`],
        ['Gerado em', contexto.geradoEm]
    ]
    informacoes.forEach(([rotulo, valor], i) => {
        ws.getCell(2 + i, 1).value = rotulo
        ws.getCell(2 + i, 1).font = { bold: true, color: { argb: ARGB.escuro } }
        ws.mergeCells(2 + i, 2, 2 + i, 12)
        ws.getCell(2 + i, 2).value = valor
    })

    if (contexto.aviso) {
        ws.mergeCells('A6:L6')
        ws.getCell('A6').value = contexto.aviso
        ws.getCell('A6').font = { bold: true, color: { argb: ARGB.saidas } }
    }

    indicadores(resumo, contexto.anterior).forEach((indicador, i) => {
        cartao(ws, i < 4 ? 7 : 11, 1 + (i % 4) * 3, indicador)
    })

    let linha = 15
    for (const grafico of graficos ? [graficos.hora, graficos.dia, graficos.camera] : []) {
        const largura = 1080
        const altura = Math.round(largura * grafico.altura / grafico.largura)
        ws.addImage(wb.addImage({ base64: grafico.imagem, extension: 'png' }), { tl: { col: 0, row: linha - 1 }, ext: { width: largura, height: altura } })
        linha += Math.ceil(altura / 20) + 1
    }
}

function abaPainel(wb, { resumo }, registros) {
    const ws = novaAba(wb, 'Painel', [16, 24, 3, 14, 14, 14, 3, 28, 14, 14])
    faixaDeTitulo(ws, 'Painel interativo · escolha nos campos amarelos', 10)

    const listas = wb.addWorksheet('Listas', { state: 'veryHidden' })
    const opcoes = [
        ['Todas', ...new Set(resumo.cameras.map(c => c.camera))],
        ['Todas', ...resumo.zonas.map(z => z.zona)],
        ['Todos', ...resumo.dias.map(d => d.diaBr)],
        Array.from({ length: 24 }, (_, h) => h)
    ]
    opcoes.forEach((lista, coluna) => lista.forEach((valor, i) => { listas.getCell(i + 1, coluna + 1).value = valor }))
    const intervalo = (letra, coluna) => `Listas!$${letra}$1:$${letra}$${opcoes[coluna].length}`

    const campos = [
        ['Câmera', 'Todas', intervalo('A', 0)],
        ['Zona', 'Todas', intervalo('B', 1)],
        ['Dia', 'Todos', intervalo('C', 2)],
        ['Da hora', 0, intervalo('D', 3)],
        ['Até a hora', 23, intervalo('D', 3)]
    ]
    campos.forEach(([rotulo, padrao, lista], i) => {
        const linha = 3 + i
        ws.getCell(linha, 1).value = rotulo
        ws.getCell(linha, 1).font = { bold: true, color: { argb: ARGB.escuro } }
        const celula = ws.getCell(linha, 2)
        escrever(celula, padrao, { negrito: true, centro: true })
        celula.fill = preencher('FFFFF2CC')
        celula.dataValidation = { type: 'list', allowBlank: false, formulae: [lista], showErrorMessage: true, error: 'Escolha um valor da lista' }
    })

    const coluna = (letra) => `Registros!$${letra}$5:$${letra}$${4 + registros}`
    const criterios = `${coluna('D')},IF($B$3="Todas","*",$B$3),${coluna('F')},IF($B$4="Todas","*",$B$4),${coluna('J')},IF($B$5="Todos","*",$B$5)`
    const soma = (letra, hora) => `SUMIFS(${coluna(letra)},${criterios},${coluna('K')},${hora})`
    const noIntervalo = (letra) => `SUMIFS(${coluna(letra)},${criterios},${coluna('K')},">="&$B$6,${coluna('K')},"<="&$B$7)`

    cabecalho(ws, 9, 1, ['Total escolhido', 'Pessoas'])
    const totais = [
        ['Entradas', noIntervalo('G'), resumo.entradas, ARGB.entradas],
        ['Saídas', noIntervalo('H'), resumo.saidas, ARGB.saidas],
        ['Saldo', 'B10-B11', resumo.saldo, ARGB.escuro]
    ]
    totais.forEach(([rotulo, formula, resultado, cor], i) => {
        escrever(ws.getCell(10 + i, 1), rotulo, { negrito: true })
        escrever(ws.getCell(10 + i, 2), { formula, result: resultado }, { formato: INTEIRO, cor, negrito: true, centro: true })
        ws.getCell(10 + i, 2).font = { bold: true, size: 14, color: { argb: cor } }
    })

    cabecalho(ws, 2, 4, ['Hora', 'Entradas', 'Saídas'])
    resumo.horas.forEach((h, i) => {
        const linha = 3 + i
        const dentro = (letra) => `IF(AND(${h.hora}>=$B$6,${h.hora}<=$B$7),${soma(letra, h.hora)},0)`
        escrever(ws.getCell(linha, 4), faixa(h.hora), { centro: true })
        escrever(ws.getCell(linha, 5), { formula: dentro('G'), result: h.entradas }, { formato: INTEIRO })
        escrever(ws.getCell(linha, 6), { formula: dentro('H'), result: h.saidas }, { formato: INTEIRO })
    })

    cabecalho(ws, 2, 8, ['Câmera', 'Entradas', 'Saídas'])
    const nomes = [...new Set(resumo.cameras.map(c => c.camera))]
    nomes.forEach((nome, i) => {
        const linha = 3 + i
        const daCamera = (letra) => `SUMIFS(${coluna(letra)},${coluna('D')},H${linha},${coluna('F')},IF($B$4="Todas","*",$B$4),${coluna('J')},IF($B$5="Todos","*",$B$5),${coluna('K')},">="&$B$6,${coluna('K')},"<="&$B$7)`
        const total = (chave) => resumo.cameras.filter(c => c.camera === nome).reduce((s, c) => s + c[chave], 0)
        escrever(ws.getCell(linha, 8), nome)
        escrever(ws.getCell(linha, 9), { formula: daCamera('G'), result: total('entradas') }, { formato: INTEIRO })
        escrever(ws.getCell(linha, 10), { formula: daCamera('H'), result: total('saidas') }, { formato: INTEIRO })
    })

    const barra = (ref, cor) => ws.addConditionalFormatting({ ref, rules: [{ type: 'dataBar', cfvo: [{ type: 'num', value: 0 }, { type: 'max' }], color: { argb: cor }, gradient: false, priority: 1 }] })
    barra('E3:E26', 'FF9AD1B3')
    barra('F3:F26', 'FFEFA9A0')
    barra(`I3:I${2 + nomes.length}`, 'FF9AD1B3')
    barra(`J3:J${2 + nomes.length}`, 'FFEFA9A0')
}

function abaCalor(wb, { resumo }) {
    const ws = novaAba(wb, 'Mapa de calor', [12, 6, ...Array(24).fill(6.5), 11], { state: 'frozen', xSplit: 2, ySplit: 3 })
    faixaDeTitulo(ws, 'Entradas por dia e hora · quanto mais escuro, mais movimento', 27)
    cabecalho(ws, 3, 1, ['Dia', '', ...Array.from({ length: 24 }, (_, h) => faixa(h)), 'Total'])

    resumo.calor.forEach((dia, i) => {
        const linha = 4 + i
        escrever(ws.getCell(linha, 1), dia.diaBr, { negrito: true })
        escrever(ws.getCell(linha, 2), dia.semana, { centro: true })
        dia.horas.forEach((valor, h) => escrever(ws.getCell(linha, 3 + h), valor, { centro: true, formato: '#,##0;-#,##0;""' }))
        escrever(ws.getCell(linha, 27), dia.entradas, { negrito: true, centro: true, formato: INTEIRO })
    })

    ws.addConditionalFormatting({
        ref: `C4:Z${3 + resumo.calor.length}`,
        rules: [{ type: 'colorScale', priority: 1, cfvo: [{ type: 'min' }, { type: 'percentile', value: 90 }, { type: 'max' }], color: [{ argb: 'FFFFFFFF' }, { argb: 'FF7CC6A0' }, { argb: 'FF1F5C46' }] }]
    })
}

export function montarLivro(dados, ExcelJS = window.ExcelJS) {
    const { linhas, resumo } = dados
    const wb = new ExcelJS.Workbook()
    wb.creator = 'SNEF'
    wb.created = new Date()

    abaResumo(wb, dados)
    abaPainel(wb, dados, linhas.length)

    const comData = (lista) => lista.map(l => ({ ...l, data: dataDoExcel(l.momento), faixa: faixa(l.hora) }))
    const data = { titulo: 'Data', chave: 'data', largura: 13, formato: 'dd/mm/yyyy', centro: true }
    const onde = [
        { titulo: 'Câmera', chave: 'camera', largura: 28 },
        { titulo: 'Local', chave: 'local', largura: 22 },
        { titulo: 'Zona', chave: 'zona', largura: 22 }
    ]

    tabela(wb, 'Por hora', 'Movimento hora a hora', [data, { titulo: 'Hora', chave: 'faixa', largura: 9, centro: true }, ...onde, ENTRADAS, SAIDAS], comData(resumo.porHora))

    tabela(wb, 'Por dia', 'Movimento por dia', [
        { titulo: 'Data', chave: 'diaBr', largura: 14, centro: true },
        { titulo: 'Semana', chave: 'semana', largura: 10, centro: true },
        ENTRADAS, SAIDAS,
        { titulo: 'Saldo', chave: 'saldo', largura: 12, soma: true, centro: true, formato: INTEIRO }
    ], resumo.dias.map(d => ({ ...d, saldo: d.entradas - d.saidas })))

    tabela(wb, 'Por câmera', 'Comparativo entre câmeras', [
        ...onde,
        { titulo: 'Identificação', chave: 'serial', largura: 20 },
        ENTRADAS, SAIDAS,
        { titulo: '% das entradas', chave: 'parte', largura: 16, soma: false, centro: true, formato: PERCENTUAL }
    ], resumo.cameras)

    abaCalor(wb, dados)

    tabela(wb, 'Registros', 'Todos os registros', [
        data,
        { titulo: 'Hora', chave: 'faixaHora', largura: 9, centro: true },
        { titulo: 'Data/Hora', chave: 'dataHora', largura: 21, centro: true },
        onde[0],
        { titulo: 'Serial', chave: 'serial', largura: 20 },
        onde[2],
        ENTRADAS,
        SAIDAS,
        onde[1],
        { titulo: 'Dia', chave: 'diaBr', largura: 13, centro: true },
        { titulo: 'Hora (0 a 23)', chave: 'hora', largura: 15, centro: true }
    ], comData(linhas).map(l => ({ ...l, faixaHora: `${faixa(l.hora).slice(0, 2)}:00`, dataHora: l.momento.toLocaleString('pt-BR') })))

    return wb
}

export const gerarExcel = (dados) => montarLivro(dados).xlsx.writeBuffer()
