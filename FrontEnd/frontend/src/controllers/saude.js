const API_URL = '/api/analytics/camera-health'
const token = localStorage.getItem('token')

const els = {
    switcher: document.getElementById('period-switch'),
    tbody: document.getElementById('health-tbody'),
    kpiUptime: document.getElementById('kpi-uptime'),
    kpiOnline: document.getElementById('kpi-online'),
    kpiOutages: document.getElementById('kpi-outages')
}

function escapar(texto) {
    const div = document.createElement('div')
    div.textContent = texto ?? ''
    return div.innerHTML
}

function formatarDuracao(minutos) {
    if (!minutos) return '-'
    if (minutos < 60) return `${minutos} min`
    const horas = Math.floor(minutos / 60)
    const resto = minutos % 60
    if (horas < 24) return resto ? `${horas}h ${resto}min` : `${horas}h`
    const dias = Math.floor(horas / 24)
    const horasRestantes = horas % 24
    return horasRestantes ? `${dias}d ${horasRestantes}h` : `${dias}d`
}

function corDoUptime(uptime) {
    if (uptime >= 99) return 'var(--cor-bom)'
    if (uptime >= 90) return 'var(--cor-atencao)'
    return 'var(--cor-ruim)'
}

function linhaVazia(mensagem) {
    els.tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#999">${mensagem}</td></tr>`
}

async function carregar(dias) {
    try {
        const res = await fetch(`${API_URL}?days=${dias}`, { headers: { 'Authorization': `Bearer ${token}` } })
        const result = await res.json()

        if (!res.ok || result.status !== 'success') {
            linhaVazia('Erro ao carregar os dados.')
            return
        }

        const { summary, cameras } = result.data

        els.kpiUptime.textContent = summary.average_uptime === null ? '-' : `${summary.average_uptime.toFixed(1).replace('.', ',')}%`
        els.kpiOnline.textContent = `${summary.online_now} de ${summary.total}`
        els.kpiOutages.textContent = summary.outages

        if (cameras.length === 0) {
            linhaVazia('Nenhuma câmera ativa cadastrada.')
            return
        }

        els.tbody.innerHTML = cameras.map(c => `
            <tr>
                <td class="cam-name"><strong>${escapar(c.name)}</strong><small>${escapar(c.zone)}</small></td>
                <td><span class="status-badge ${c.status}"><i class="fa-solid ${c.status === 'online' ? 'fa-circle-check' : 'fa-circle-xmark'}"></i> ${c.status === 'online' ? 'Online' : 'Offline'}</span></td>
                <td class="uptime-cell">
                    <span class="uptime-value" style="color:${corDoUptime(c.uptime)}">${c.uptime.toFixed(1).replace('.', ',')}%</span>
                    <div class="uptime-bar"><div style="width:${c.uptime}%;background:${corDoUptime(c.uptime)}"></div></div>
                </td>
                <td>${c.outages}</td>
                <td>${formatarDuracao(c.downtime_minutes)}</td>
                <td>${formatarDuracao(c.longest_outage_minutes)}</td>
                <td style="white-space:nowrap">${c.last_seen ? new Date(c.last_seen).toLocaleString('pt-BR') : 'Nunca'}</td>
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

document.addEventListener('DOMContentLoaded', () => carregar(7))
