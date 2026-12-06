const API_URL = '/api'

const SITUACOES = {
    critico: ['erro', 'fa-circle-xmark', 'Crítico', '#D9534F'],
    atencao: ['atencao', 'fa-triangle-exclamation', 'Atenção', '#e0a30b'],
    ok: ['ok', 'fa-circle-check', 'Normal', '#368D6D'],
    sem_cameras: ['atencao', 'fa-video-slash', 'Sem câmeras', '#9aa5a0']
}

const el = (id) => document.getElementById(id)
const numero = (v) => v.toLocaleString('pt-BR')
const cabecalhos = () => ({ 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('token')}` })

function escapar(texto) {
    const div = document.createElement('div')
    div.textContent = texto ?? ''
    return div.innerHTML
}

function grafico(valores, cor) {
    const maximo = Math.max(...valores, 1)
    const pontos = valores.map((v, h) => `${(h / 23 * 300).toFixed(1)},${(44 - v / maximo * 40).toFixed(1)}`).join(' ')

    return `<svg class="linha" viewBox="0 0 300 46" preserveAspectRatio="none" aria-label="Movimento por hora hoje">
        <polyline points="0,46 ${pontos} 300,46" fill="${cor}22" stroke="none"/>
        <polyline points="${pontos}" fill="none" stroke="${cor}" stroke-width="2"/>
    </svg>`
}

function comparacao(valor) {
    if (valor === null) return '<strong class="vazio">-</strong>'
    const texto = `${valor > 0 ? '+' : ''}${valor.toFixed(1).replace('.', ',')}%`
    return `<strong class="${valor >= 0 ? 'sobe' : 'desce'}">${texto}</strong>`
}

function cartao(e) {
    const [classe, icone, rotulo, cor] = SITUACOES[e.status]
    const percentual = e.capacity_percent

    const lotacao = percentual === null
        ? '<small class="vazio">Sem limite de lotação definido</small>'
        : `<div class="barra"><div style="width:${Math.min(percentual, 100)}%;background:${percentual >= 100 ? '#D9534F' : percentual >= 80 ? '#e0a30b' : '#368D6D'}"></div></div>
           <small class="vazio">${percentual}% do limite de ${numero(e.capacity)} pessoas</small>`

    return `<div class="card estacao ${e.status}">
        <div class="topo">
            <div><h3>${escapar(e.name)}</h3><small>${escapar(e.location || 'Endereço não informado')}</small></div>
            <span class="pill ${classe}"><i class="fa-solid ${icone}"></i> ${rotulo}</span>
        </div>
        <div class="agora"><strong>${numero(e.people_now)}</strong><span>pessoas agora</span></div>
        <div>${lotacao}</div>
        <div class="numeros">
            <div><span>Entradas</span><strong>${numero(e.total_in)}</strong></div>
            <div><span>Câmeras</span><strong>${e.cameras_online}/${e.cameras_total}</strong></div>
            <div><span>vs. semana passada</span>${comparacao(e.versus_last_week)}</div>
        </div>
        ${grafico(e.hourly, cor)}
        <button class="animated-button" data-conta="${e.account_id}" ${e.current ? 'disabled' : ''}>
            ${e.current ? 'Você está nesta estação' : '<i class="fa-solid fa-arrow-right-to-bracket"></i> Abrir estação'}
        </button>
    </div>`
}

function mostrar({ totals, stations }) {
    el('kpi-agora').textContent = numero(totals.people_now)
    el('kpi-entradas').textContent = numero(totals.total_in)
    el('kpi-cameras').textContent = `${totals.cameras_online} de ${totals.cameras_total}`
    el('kpi-atencao').textContent = `${totals.needing_attention} de ${totals.stations}`
    el('card-atencao').classList.toggle('alerta', totals.needing_attention > 0)
    el('estacoes').innerHTML = stations.map(cartao).join('')
    el('atualizado').textContent = `Atualizado às ${new Date().toLocaleTimeString('pt-BR')}`
}

async function carregar() {
    try {
        const res = await fetch(`${API_URL}/network/overview`, { headers: cabecalhos() })
        const dados = await res.json()
        if (!res.ok) throw new Error(dados.message)
        mostrar(dados.data)
    } catch (err) {
        el('atualizado').textContent = err.message || 'Sem resposta do servidor. Tentando de novo...'
    }
}

el('estacoes').addEventListener('click', async (e) => {
    const botao = e.target.closest('button[data-conta]')
    if (!botao || botao.disabled) return

    botao.disabled = true
    try {
        const res = await fetch(`${API_URL}/auth/switch`, {
            method: 'POST',
            headers: cabecalhos(),
            body: JSON.stringify({ accountId: Number(botao.dataset.conta) })
        })
        const dados = await res.json()
        if (!res.ok) throw new Error(dados.message)

        localStorage.setItem('token', dados.token)
        localStorage.setItem('role', dados.user.role)
        window.location.href = 'index.html'
    } catch {
        botao.disabled = false
        el('atualizado').textContent = 'Não foi possível abrir a estação.'
    }
})

carregar()
setInterval(carregar, 30000)
