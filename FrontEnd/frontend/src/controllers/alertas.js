const API_URL = '/api/analytics/alert-history'
const token = localStorage.getItem('token')

const els = {
    switcher: document.getElementById('period-switch'),
    tbody: document.getElementById('alertas-tbody'),
    total: document.getElementById('kpi-total'),
    abertas: document.getElementById('kpi-abertas'),
    media: document.getElementById('kpi-media')
}

function escapar(texto) {
    const div = document.createElement('div')
    div.textContent = texto ?? ''
    return div.innerHTML
}

function formatarDuracao(minutos) {
    if (minutos === null) return '-'
    if (minutos < 60) return `${minutos} min`
    const horas = Math.floor(minutos / 60)
    const resto = minutos % 60
    if (horas < 24) return resto ? `${horas}h ${resto}min` : `${horas}h`
    const dias = Math.floor(horas / 24)
    return horas % 24 ? `${dias}d ${horas % 24}h` : `${dias}d`
}

function linhaVazia(mensagem) {
    els.tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:#999">${mensagem}</td></tr>`
}

async function carregar(dias) {
    try {
        const res = await fetch(`${API_URL}?days=${dias}`, { headers: { 'Authorization': `Bearer ${token}` } })
        const result = await res.json()

        if (!res.ok || result.status !== 'success') {
            linhaVazia('Erro ao carregar o histórico.')
            return
        }

        const { summary, outages } = result.data

        els.total.textContent = summary.total
        els.abertas.textContent = summary.ongoing
        els.media.textContent = formatarDuracao(summary.average_minutes)

        if (outages.length === 0) {
            linhaVazia('Nenhuma queda registrada nesse período.')
            return
        }

        els.tbody.innerHTML = outages.map(q => `
            <tr>
                <td><strong>${escapar(q.camera)}</strong></td>
                <td>${new Date(q.start).toLocaleString('pt-BR')}</td>
                <td>${q.end ? new Date(q.end).toLocaleString('pt-BR') : '-'}</td>
                <td>${formatarDuracao(q.minutes)}</td>
                <td>${q.end
                    ? '<span class="badge resolvido"><i class="fa-solid fa-circle-check"></i> Resolvido</span>'
                    : '<span class="badge aberto"><i class="fa-solid fa-circle-xmark"></i> Sem sinal</span>'}</td>
            </tr>
        `).join('')
    } catch {
        linhaVazia('Erro ao comunicar com o servidor.')
    }
}

els.switcher.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
        els.switcher.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn))
        carregar(btn.dataset.days)
    })
})

document.addEventListener('DOMContentLoaded', () => carregar(30))
