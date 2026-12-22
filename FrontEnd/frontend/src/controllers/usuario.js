const API_BASE_URL = '/api/auth'

const userForm = document.getElementById('user-form')
const userNameEl = document.getElementById('user-name')
const userEmailEl = document.getElementById('user-email')
const userPasswordEl = document.getElementById('user-password')
const messageEl = document.getElementById('message')

async function carregarDadosUsuario() {
    const token = localStorage.getItem('token')
    
    if (!token) {
        window.location.href = 'index.html'
        return
    }

    try {
        const response = await fetch(`${API_BASE_URL}/me`, {
            method: 'GET',
            headers: { 
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            }
        })
        
        const result = await response.json()
        
        if (result.status === 'success') {
            userNameEl.value = result.data.name
            userEmailEl.value = result.data.email
        }
    } catch (err) {
        console.error('Erro ao processar JSON:', err)
    }
}

userForm.addEventListener('submit', async (e) => {
    e.preventDefault()
    const token = localStorage.getItem('token')
    
    const updateData = {
        name: userNameEl.value
    }

    if (userPasswordEl.value.trim() !== '') {
        updateData.password = userPasswordEl.value
    }

    try {
        const response = await fetch(`${API_BASE_URL}/update`, {
            method: 'PUT',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}` 
            },
            body: JSON.stringify(updateData)
        })

        const result = await response.json()
        
        if (result.status === 'success') {
            messageEl.style.color = '#368D6D'
            messageEl.textContent = 'Perfil atualizado com sucesso!'
            userPasswordEl.value = ''
        } else {
            messageEl.style.color = '#ff4444'
            messageEl.textContent = result.message || 'Erro ao atualizar.'
        }
    } catch (err) {
        messageEl.style.color = '#ff4444'
        messageEl.textContent = 'Erro de conexão.'
    }
})

document.addEventListener('DOMContentLoaded', carregarDadosUsuario)

const prefsForm = document.getElementById('prefs-form')
const prefsMessage = document.getElementById('prefs-message')
const PREFERENCIAS = ['notify_cameras', 'notify_daily', 'notify_weekly', 'notify_audit']

function mostrarAvisoDePreferencias(texto, ok) {
    prefsMessage.textContent = texto
    prefsMessage.style.color = ok ? '#1e7d34' : '#b3261e'
}

async function chamarPreferencias(opcoes = {}) {
    const response = await fetch(`${API_BASE_URL}/email-preferences`, {
        ...opcoes,
        headers: {
            'Authorization': `Bearer ${localStorage.getItem('token')}`,
            'Content-Type': 'application/json'
        }
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.message)
    return result
}

async function carregarPreferencias() {
    try {
        const result = await chamarPreferencias()
        PREFERENCIAS.forEach(p => { document.getElementById(p).checked = result.data[p] })
    } catch {
        mostrarAvisoDePreferencias('Não foi possível carregar as preferências.', false)
    }
}

prefsForm.addEventListener('submit', async (e) => {
    e.preventDefault()

    const corpo = Object.fromEntries(PREFERENCIAS.map(p => [p, document.getElementById(p).checked]))

    try {
        await chamarPreferencias({ method: 'PUT', body: JSON.stringify(corpo) })
        mostrarAvisoDePreferencias('Preferências salvas.', true)
    } catch {
        mostrarAvisoDePreferencias('Erro ao salvar as preferências.', false)
    }
})

carregarPreferencias()

document.getElementById('btn-resumo').addEventListener('click', async (e) => {
    const botao = e.currentTarget
    botao.disabled = true
    mostrarAvisoDePreferencias('Enviando...', true)
    try {
        const response = await fetch(`/api/resumo-diario/enviar`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.message)
        mostrarAvisoDePreferencias(`Resumo enviado para ${result.data.email}.`, true)
    } catch (err) {
        mostrarAvisoDePreferencias(err.message || 'Não foi possível enviar.', false)
    } finally {
        botao.disabled = false
    }
})

document.getElementById('btn-logout-all').addEventListener('click', async () => {
    if (!confirm('Isso encerra o seu acesso em todos os computadores e celulares, inclusive neste. Continuar?')) return

    try {
        const response = await fetch(`${API_BASE_URL}/logout-all`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
        if (!response.ok) throw new Error()

        localStorage.clear()
        window.location.href = 'login.html'
    } catch {
        messageEl.textContent = 'Não foi possível encerrar as sessões.'
        messageEl.style.color = '#b3261e'
    }
})
