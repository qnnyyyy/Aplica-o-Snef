const API_URL = '/api/auth'
const token = localStorage.getItem('token')

const statusPill = document.getElementById('status-pill')
const feedback = document.getElementById('feedback')
const steps = {
    off: document.getElementById('step-off'),
    setup: document.getElementById('step-setup'),
    recovery: document.getElementById('step-recovery'),
    on: document.getElementById('step-on')
}

function mostrarPasso(nome) {
    Object.entries(steps).forEach(([chave, el]) => el.classList.toggle('active', chave === nome))
}

function mostrarMensagem(texto, ok) {
    feedback.textContent = texto
    feedback.className = `feedback ${ok ? 'ok' : 'err'}`
}

function limparMensagem() {
    feedback.className = 'feedback'
}

function atualizarStatus(ativo) {
    statusPill.className = `status-pill ${ativo ? 'on' : 'off'}`
    statusPill.innerHTML = ativo
        ? '<i class="fa-solid fa-circle-check"></i> Ativada'
        : '<i class="fa-solid fa-circle-xmark"></i> Desativada'
    mostrarPasso(ativo ? 'on' : 'off')
}

async function chamar(caminho, metodo = 'GET', corpo) {
    const res = await fetch(`${API_URL}${caminho}`, {
        method: metodo,
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: corpo ? JSON.stringify(corpo) : undefined
    })
    const dados = await res.json()
    return { ok: res.ok, dados }
}

async function carregarStatus() {
    try {
        const { ok, dados } = await chamar('/2fa/status')
        if (!ok) throw new Error()
        atualizarStatus(dados.enabled)
    } catch {
        statusPill.textContent = 'Erro ao consultar'
        mostrarMensagem('Não foi possível consultar a situação da verificação em duas etapas.', false)
    }
}

document.getElementById('btn-start').addEventListener('click', async () => {
    limparMensagem()

    try {
        const { ok, dados } = await chamar('/2fa/setup', 'POST')
        if (!ok) return mostrarMensagem(dados.message || 'Erro ao iniciar', false)

        document.getElementById('qr-img').src = dados.qrCode
        document.getElementById('secret-text').textContent = dados.secret
        document.getElementById('enable-code').value = ''
        mostrarPasso('setup')
        document.getElementById('enable-code').focus()
    } catch {
        mostrarMensagem('Erro ao comunicar com o servidor.', false)
    }
})

document.getElementById('enable-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    limparMensagem()

    try {
        const { ok, dados } = await chamar('/2fa/enable', 'POST', { code: document.getElementById('enable-code').value })
        if (!ok) return mostrarMensagem(dados.message || 'Código inválido', false)

        document.getElementById('recovery-list').innerHTML = dados.recoveryCodes.map(c => `<code>${c}</code>`).join('')
        atualizarStatus(true)
        mostrarPasso('recovery')
    } catch {
        mostrarMensagem('Erro ao comunicar com o servidor.', false)
    }
})

document.getElementById('btn-done').addEventListener('click', () => {
    document.getElementById('recovery-list').innerHTML = ''
    mostrarPasso('on')
    mostrarMensagem('Verificação em duas etapas ativada. Da próxima vez que entrar, o código será pedido.', true)
})

document.getElementById('disable-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    limparMensagem()

    try {
        const { ok, dados } = await chamar('/2fa/disable', 'POST', {
            password: document.getElementById('disable-password').value,
            code: document.getElementById('disable-code').value
        })
        if (!ok) return mostrarMensagem(dados.message || 'Não foi possível desativar', false)

        document.getElementById('disable-form').reset()
        atualizarStatus(false)
        mostrarMensagem('Verificação em duas etapas desativada.', true)
    } catch {
        mostrarMensagem('Erro ao comunicar com o servidor.', false)
    }
})

async function carregarAcessos() {
    const tbody = document.getElementById('logins-tbody')
    const linhaVazia = (texto) => `<tr><td colspan="3" style="text-align:center;color:#999">${texto}</td></tr>`

    try {
        const { ok, dados } = await chamar('/my-logins')
        if (!ok) throw new Error()

        tbody.innerHTML = dados.data.length
            ? dados.data.map(a => `
                <tr>
                    <td>${new Date(a.created_at).toLocaleString('pt-BR')}</td>
                    <td class="${a.success ? 'ok' : 'falha'}">${a.success ? 'Entrou' : 'Recusado'}</td>
                    <td>${String(a.ip || '-').replace(/[^0-9a-fA-F.:, -]/g, '')}</td>
                </tr>
            `).join('')
            : linhaVazia('Nenhum acesso registrado.')
    } catch {
        tbody.innerHTML = linhaVazia('Não foi possível carregar os acessos.')
    }
}

document.addEventListener('DOMContentLoaded', () => {
    carregarStatus()
    carregarAcessos()
})
