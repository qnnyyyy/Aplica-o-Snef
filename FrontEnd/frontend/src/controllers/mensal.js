import { mapearLinha, resumir, numero as formatar } from '../relatorio/dados.js'
import { imagens } from '../relatorio/graficos.js'
import { secao, grafico as figura, tabela, mapaDeCalor, rodapes } from '../relatorio/pdf.js'

const API_URL = '/api/analytics/monthly'
const token = localStorage.getItem('token')
const VERDE = [54, 141, 109]

let grafico
let relatorio = null

const el = (id) => document.getElementById(id)
const numero = (v) => v.toLocaleString('pt-BR')
const dataBr = (iso) => iso.split('-').reverse().join('/')

function escapar(texto) {
    const div = document.createElement('div')
    div.textContent = texto ?? ''
    return div.innerHTML
}

function duracao(minutos) {
    if (!minutos) return '-'
    if (minutos < 60) return `${minutos} min`
    const resto = minutos % 60
    return resto ? `${Math.floor(minutos / 60)}h ${resto}min` : `${Math.floor(minutos / 60)}h`
}

function nomeDoMes(mes) {
    const [ano, m] = mes.split('-').map(Number)
    const texto = new Date(ano, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
    return texto.charAt(0).toUpperCase() + texto.slice(1)
}

function textoDaVariacao(variacao) {
    return variacao === null ? '-' : `${variacao > 0 ? '+' : ''}${variacao.toFixed(1).replace('.', ',')}%`
}

function desenhar(dias) {
    if (grafico) grafico.destroy()

    grafico = new Chart(el('grafico').getContext('2d'), {
        type: 'bar',
        data: {
            labels: dias.map(d => d.day.slice(8)),
            datasets: [
                { label: 'Entradas', data: dias.map(d => d.in), backgroundColor: '#368D6D' },
                { label: 'Saídas', data: dias.map(d => d.out), backgroundColor: '#D9534F' }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            scales: { y: { beginAtZero: true }, x: { grid: { display: false } } }
        }
    })
}

function mostrar(dados) {
    el('kpi-entradas').textContent = numero(dados.current.total_in)
    el('kpi-saidas').textContent = numero(dados.current.total_out)
    el('kpi-media').textContent = numero(dados.current.daily_average)

    const variacao = el('kpi-variacao')
    variacao.textContent = textoDaVariacao(dados.variation)
    variacao.className = dados.variation === null ? '' : dados.variation >= 0 ? 'up' : 'down'

    el('dias-tbody').innerHTML = dados.busiest_days.length
        ? dados.busiest_days.map(d => `<tr><td>${dataBr(d.day)}</td><td>${numero(d.in)}</td><td>${numero(d.out)}</td></tr>`).join('')
        : '<tr><td colspan="3" style="color:#999">Sem movimento nesse mês.</td></tr>'

    el('cameras-tbody').innerHTML = dados.cameras.length
        ? dados.cameras.map(c => `<tr><td>${escapar(c.name)}</td><td>${c.outages}</td><td>${duracao(c.minutes)}</td></tr>`).join('')
        : '<tr><td colspan="3" style="color:#999">Nenhuma queda registrada.</td></tr>'

    desenhar(dados.daily)
    el('btn-pdf').disabled = dados.daily.length === 0
}

async function carregar() {
    el('btn-pdf').disabled = true

    try {
        const res = await fetch(`${API_URL}?month=${el('mes').value}`, { headers: { 'Authorization': `Bearer ${token}` } })
        const result = await res.json()
        if (!res.ok) throw new Error(result.message)
        relatorio = result.data
        mostrar(relatorio)
    } catch (err) {
        alert(err.message || 'Não foi possível carregar o relatório.')
    }
}

async function registrosDoMes(mes) {
    const [ano, m] = mes.split('-').map(Number)
    const filtros = new URLSearchParams({ dateStart: `${mes}-01`, dateEnd: `${mes}-${new Date(ano, m, 0).getDate()}` })
    const res = await fetch(`/api/reports?${filtros}`, { headers: { 'Authorization': `Bearer ${token}` } })
    const result = await res.json()
    if (!res.ok) throw new Error(result.message)
    return (result.data.details || []).map(mapearLinha)
}

function detalhar(doc, linhas) {
    const resumo = resumir(linhas)
    const graficos = imagens(resumo)

    doc.addPage()
    let y = figura(doc, graficos.hora, 16)
    y = figura(doc, graficos.camera, y)

    y = secao(doc, 'Por câmera', y)
    y = tabela(doc, y,
        [{ titulo: 'Câmera' }, { titulo: 'Zona' }, { titulo: 'Entradas', numero: true }, { titulo: 'Saídas', numero: true }, { titulo: '% entradas', numero: true }],
        resumo.cameras.map(c => [c.camera, c.zona, formatar(c.entradas), formatar(c.saidas), formatar(c.parte * 100) + '%']),
        ['Total', '', formatar(resumo.entradas), formatar(resumo.saidas), ''])

    y = secao(doc, 'Dia a dia', y)
    y = tabela(doc, y,
        [{ titulo: 'Data' }, { titulo: 'Semana' }, { titulo: 'Entradas', numero: true }, { titulo: 'Saídas', numero: true }, { titulo: 'Saldo', numero: true }],
        resumo.dias.map(d => [d.diaBr, d.semana, formatar(d.entradas), formatar(d.saidas), formatar(d.entradas - d.saidas)]),
        ['Total', '', formatar(resumo.entradas), formatar(resumo.saidas), formatar(resumo.saldo)])

    mapaDeCalor(doc, resumo, y)
}

async function baixarPdf() {
    if (!window.jspdf || !relatorio) {
        alert('Biblioteca de PDF não carregada. Verifique sua conexão e tente novamente.')
        return
    }

    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' })
    const { current, variation } = relatorio

    doc.setFillColor(...VERDE)
    doc.rect(0, 0, 210, 34, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(18)
    doc.text('Relatório mensal de movimento', 14, 16)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(11)
    doc.text(`${relatorio.station}  |  ${nomeDoMes(relatorio.month)}`, 14, 26)

    const indicadores = [
        ['Entradas', numero(current.total_in)],
        ['Saídas', numero(current.total_out)],
        ['Média por dia', numero(current.daily_average)],
        ['Variação da média', textoDaVariacao(variation)]
    ]
    indicadores.forEach(([rotulo, valor], i) => {
        const x = 14 + i * 46.5
        doc.setFillColor(241, 246, 244)
        doc.roundedRect(x, 41, 43, 22, 2, 2, 'F')
        doc.setTextColor(110, 110, 110)
        doc.setFontSize(8)
        doc.text(rotulo, x + 4, 48)
        doc.setTextColor(30, 38, 36)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(14)
        doc.text(valor, x + 4, 58)
        doc.setFont('helvetica', 'normal')
    })

    doc.setFontSize(11)
    doc.setTextColor(51, 51, 51)
    doc.text('Movimento dia a dia', 14, 73)
    doc.addImage(el('grafico').toDataURL('image/png'), 'PNG', 14, 77, 182, 182 * el('grafico').height / el('grafico').width)

    let y = 77 + 182 * el('grafico').height / el('grafico').width + 8

    const pico = relatorio.peak_hours.map(p => `${p.hour}h (${numero(p.total)})`).join(', ')
    if (pico) {
        doc.setFontSize(10)
        doc.text(`Horários mais movimentados do mês: ${pico}`, 14, y)
        y += 6
    }

    const estiloTabela = { headStyles: { fillColor: VERDE }, styles: { fontSize: 9 }, margin: { left: 14, right: 14 } }

    doc.autoTable({
        ...estiloTabela,
        startY: y,
        head: [['Dias mais movimentados', 'Entradas', 'Saídas']],
        body: relatorio.busiest_days.map(d => [dataBr(d.day), numero(d.in), numero(d.out)])
    })

    doc.autoTable({
        ...estiloTabela,
        startY: doc.lastAutoTable.finalY + 6,
        head: [['Câmera', 'Quedas', 'Tempo fora do ar']],
        body: relatorio.cameras.length
            ? relatorio.cameras.map(c => [c.name, c.outages, duracao(c.minutes)])
            : [['Nenhuma queda registrada no mês', '', '']]
    })

    try {
        const linhas = await registrosDoMes(relatorio.month)
        if (linhas.length) detalhar(doc, linhas)
    } catch (err) {
        alert('O PDF saiu sem o detalhamento: ' + err.message)
    }

    rodapes(doc, `SNEF · ${relatorio.station} · ${nomeDoMes(relatorio.month)}`)
    doc.save(`Relatorio_mensal_SNEF_${relatorio.month}.pdf`)
}

el('mes').addEventListener('change', carregar)
el('btn-pdf').addEventListener('click', baixarPdf)

const hoje = new Date()
el('mes').value = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`
carregar()
