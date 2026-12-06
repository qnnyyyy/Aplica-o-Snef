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

function mostrarBackup({ last, total, extra }) {
    document.getElementById('backup-card').hidden = false

    const horas = last ? (Date.now() - new Date(last.date).getTime()) / 3600000 : null
    const emDia = horas !== null && horas <= 24
    const pill = document.getElementById('backup-status')

    pill.className = `status-pill ${emDia ? 'on' : 'off'}`
    pill.innerHTML = emDia
        ? '<i class="fa-solid fa-circle-check"></i> Em dia'
        : '<i class="fa-solid fa-triangle-exclamation"></i> Atrasada'

    document.getElementById('backup-data').textContent = last ? new Date(last.date).toLocaleString('pt-BR') : 'Nenhuma'
    document.getElementById('backup-tamanho').textContent = last ? `${(last.size / 1024).toFixed(0)} KB` : '-'
    document.getElementById('backup-total').textContent = total

    const aviso = document.getElementById('backup-extra')
    if (!extra.configured) {
        aviso.innerHTML = '<i class="fa-solid fa-circle-info"></i> Cópia extra: não configurada. Informe uma pasta em outro disco ou na nuvem para guardar uma segunda cópia.'
    } else if (extra.last && !extra.last.ok) {
        aviso.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Cópia extra em "${extra.folder}": falhou na última vez.`
    } else {
        aviso.innerHTML = `<i class="fa-solid fa-circle-check"></i> Cópia extra ativa na pasta "${extra.folder}".`
    }
}

async function chamarBackup(metodo = 'GET') {
    const res = await fetch('/api/system/backups', {
        method: metodo,
        headers: { 'Authorization': `Bearer ${token}` }
    })
    return { ok: res.ok, dados: await res.json() }
}

async function carregarBackup() {
    try {
        const { ok, dados } = await chamarBackup()
        if (ok) mostrarBackup(dados.data)
    } catch {
        document.getElementById('backup-card').hidden = true
    }
}

document.getElementById('btn-baixar').addEventListener('click', async () => {
    const aviso = document.getElementById('backup-feedback')

    try {
        const res = await fetch('/api/system/backups/latest', { headers: { 'Authorization': `Bearer ${token}` } })
        if (!res.ok) throw new Error((await res.json()).message)

        const link = document.createElement('a')
        link.href = URL.createObjectURL(await res.blob())
        link.download = (res.headers.get('content-disposition') || '').match(/filename="?([^";]+)"?/)?.[1] || 'backup-snef.sql.gz'
        link.click()
        URL.revokeObjectURL(link.href)
    } catch (err) {
        aviso.textContent = err.message || 'Não foi possível baixar a cópia.'
        aviso.className = 'feedback err'
    }
})

document.getElementById('btn-backup').addEventListener('click', async (e) => {
    const botao = e.currentTarget
    const aviso = document.getElementById('backup-feedback')
    botao.disabled = true
    aviso.className = 'feedback'

    try {
        const { ok, dados } = await chamarBackup('POST')
        if (!ok) throw new Error(dados.message)

        mostrarBackup(dados.data)
        aviso.textContent = `Cópia criada e conferida: ${dados.data.tables} tabelas.`
        aviso.className = 'feedback ok'
    } catch (err) {
        aviso.textContent = err.message || 'Erro ao gerar a cópia.'
        aviso.className = 'feedback err'
    } finally {
        botao.disabled = false
    }
})

document.addEventListener('DOMContentLoaded', () => {
    carregarStatus()
    carregarBackup()
    carregarAcessos()
})
