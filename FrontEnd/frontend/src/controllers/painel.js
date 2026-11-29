const API_URL = '/api'
const token = localStorage.getItem('token')
const INTERVALO_ATUALIZACAO = 15000

let limiteLotacao = null

const els = {
    estacao: document.getElementById('nome-estacao'),
    atualizado: document.getElementById('atualizado'),
    relogio: document.getElementById('relogio'),
    agora: document.getElementById('agora'),
    entradas: document.getElementById('entradas'),
    saidas: document.getElementById('saidas'),
    barra: document.getElementById('barra'),
    barraPreenchida: document.getElementById('barra-preenchida'),
    lotacaoTexto: document.getElementById('lotacao-texto'),
    tituloCameras: document.getElementById('titulo-cameras'),
    cameras: document.getElementById('lista-cameras'),
    aviso: document.getElementById('aviso')
}

function escapar(texto) {
    const div = document.createElement('div')
    div.textContent = texto ?? ''
    return div.innerHTML
}

async function buscar(caminho) {
    const res = await fetch(`${API_URL}${caminho}`, { headers: { 'Authorization': `Bearer ${token}` } })

    if (res.status === 401 || res.status === 403) {
        window.location.href = 'login.html'
    }

    const dados = await res.json()
    if (!res.ok) throw new Error(dados.message)
    return dados.data
}

function mostrarLotacao(ocupacao) {
    if (!limiteLotacao) {
        els.barra.hidden = true
        els.lotacaoTexto.textContent = ''
        return
    }

    const percentual = Math.round((ocupacao / limiteLotacao) * 100)
    const cor = percentual >= 100 ? 'var(--vermelho)' : percentual >= 80 ? 'var(--amarelo)' : 'var(--verde)'

    els.barra.hidden = false
    els.barraPreenchida.style.width = `${Math.min(percentual, 100)}%`
    els.barraPreenchida.style.background = cor
    els.lotacaoTexto.textContent = `${percentual}% do limite de ${limiteLotacao.toLocaleString('pt-BR')} pessoas`
}

async function atualizar() {
    try {
        const dados = await buscar('/dashboard')
        const entradas = Number(dados.totalIn) || 0
        const saidas = Number(dados.totalOut) || 0
        const ocupacao = Math.max(0, entradas - saidas)

        els.agora.textContent = ocupacao.toLocaleString('pt-BR')
        els.entradas.textContent = entradas.toLocaleString('pt-BR')
        els.saidas.textContent = saidas.toLocaleString('pt-BR')
        mostrarLotacao(ocupacao)

        const cameras = [...dados.cameraStatus].sort((a, b) => a.status.localeCompare(b.status))
        const online = cameras.filter(c => c.status === 'online').length

        els.tituloCameras.textContent = `Câmeras: ${online} de ${cameras.length} online`
        els.cameras.innerHTML = cameras.map(c => `
            <div class="camera ${c.status}">
                <span>${escapar(c.name)}</span>
                <span>${c.status === 'online' ? 'Online' : 'Sem sinal'}</span>
            </div>
        `).join('')

        els.atualizado.textContent = `Atualizado às ${new Date().toLocaleTimeString('pt-BR')}`
        els.aviso.textContent = ''
    } catch {
        els.aviso.textContent = 'Sem conexão com o servidor. Tentando de novo...'
    }
}

async function carregarEstacao() {
    try {
        const dados = await buscar('/tenant-info')
        els.estacao.textContent = dados.tenant.name
        limiteLotacao = dados.tenant.capacity_alert_threshold || null
    } catch {
        els.estacao.textContent = 'SNEF'
    }
}

function atualizarRelogio() {
    els.relogio.textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

document.getElementById('btn-tela-cheia').addEventListener('click', () => {
    if (document.fullscreenElement) {
        document.exitFullscreen()
    } else {
        document.documentElement.requestFullscreen()
    }
})

async function iniciar() {
    atualizarRelogio()
    setInterval(atualizarRelogio, 1000)

    await carregarEstacao()
    await atualizar()
    setInterval(atualizar, INTERVALO_ATUALIZACAO)
    setInterval(carregarEstacao, INTERVALO_ATUALIZACAO * 8)
}

iniciar()
