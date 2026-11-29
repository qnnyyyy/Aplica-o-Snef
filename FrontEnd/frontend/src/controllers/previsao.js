const API_URL = '/api/analytics/forecast'
const token = localStorage.getItem('token')
let grafico

const el = (id) => document.getElementById(id)
const numero = (v) => v.toLocaleString('pt-BR')
const hora = (h) => `${String(h).padStart(2, '0')}h`

function desenhar(dados) {
    if (grafico) grafico.destroy()

    grafico = new Chart(el('grafico').getContext('2d'), {
        type: 'line',
        data: {
            labels: Array.from({ length: 24 }, (_, i) => `${i}h`),
            datasets: [
                { label: 'Realizado hoje', data: dados.actual, borderColor: '#368D6D', backgroundColor: '#368D6D22', fill: true, tension: 0.4 },
                { label: 'Previsto', data: dados.expected, borderColor: '#E0A30B', borderDash: [6, 4], tension: 0.4, pointRadius: 2 }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { tooltip: { mode: 'index', intersect: false } },
            scales: { y: { beginAtZero: true }, x: { grid: { display: false } } }
        }
    })
}

function mostrar(dados) {
    el('data-hoje').textContent = dados.date.split('-').reverse().join('/')

    if (dados.weeks_used === 0) {
        el('nota').textContent = 'Ainda não há histórico suficiente: a previsão precisa de pelo menos uma semana de dados no mesmo dia da semana.'
        return
    }

    el('kpi-previsto').textContent = numero(dados.expected_total)
    el('kpi-feito').textContent = `${numero(dados.actual_total)} já registrados`

    const ritmo = el('kpi-ritmo')
    ritmo.textContent = dados.deviation === null ? '-' : `${dados.deviation > 0 ? '+' : ''}${dados.deviation.toFixed(1).replace('.', ',')}%`
    ritmo.className = dados.deviation === null ? '' : dados.deviation >= 0 ? 'up' : 'down'

    el('kpi-pico').textContent = dados.peak_hour === null ? '-' : hora(dados.peak_hour)

    const lotacao = el('kpi-lotacao')
    lotacao.textContent = numero(dados.max_occupancy)

    const partes = []
    if (dados.max_occupancy_hour !== null) partes.push(`por volta das ${hora(dados.max_occupancy_hour)}`)
    if (dados.capacity) {
        const percentual = Math.round(dados.max_occupancy / dados.capacity * 100)
        partes.push(`${percentual}% do limite`)
        lotacao.className = percentual >= 90 ? 'alerta' : ''
    }
    el('kpi-lotacao-detalhe').textContent = partes.join(', ')

    el('nota').textContent = `Previsão calculada pela média ${dados.weeks_used === 1 ? 'da última semana' : `das últimas ${dados.weeks_used} semanas`} no mesmo dia da semana.`
    desenhar(dados)
}

async function carregar() {
    try {
        const res = await fetch(API_URL, { headers: { 'Authorization': `Bearer ${token}` } })
        const result = await res.json()
        if (!res.ok) throw new Error(result.message)
        mostrar(result.data)
    } catch {
        el('nota').textContent = 'Não foi possível carregar a previsão.'
    }
}

carregar()
setInterval(carregar, 60000)
