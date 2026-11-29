const API_URL = '/api/team/audit-log'
const token = localStorage.getItem('token')
const LIMITE = 300

const ACOES = {
    invite: 'Convite enviado',
    role_change: 'Permissão alterada',
    remove: 'Acesso removido',
    registration_approved: 'Cadastro aprovado',
    registration_rejected: 'Cadastro rejeitado'
}

const els = {
    form: document.getElementById('filter-form'),
    dateStart: document.getElementById('date-start'),
    dateEnd: document.getElementById('date-end'),
    action: document.getElementById('action'),
    search: document.getElementById('search'),
    tbody: document.getElementById('audit-tbody'),
    info: document.getElementById('result-info')
}

function escapar(texto) {
    const div = document.createElement('div')
    div.textContent = texto ?? ''
    return div.innerHTML
}

function linhaVazia(mensagem) {
    els.tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:#999">${mensagem}</td></tr>`
}

async function carregar() {
    const params = new URLSearchParams({ limit: LIMITE })
    if (els.dateStart.value) params.set('dateStart', els.dateStart.value)
    if (els.dateEnd.value) params.set('dateEnd', els.dateEnd.value)
    if (els.action.value) params.set('action', els.action.value)
    if (els.search.value.trim()) params.set('q', els.search.value.trim())

    try {
        const res = await fetch(`${API_URL}?${params}`, { headers: { 'Authorization': `Bearer ${token}` } })
        const result = await res.json()

        if (!res.ok || result.status !== 'success') {
            linhaVazia('Erro ao carregar o histórico.')
            els.info.textContent = ''
            return
        }

        if (result.data.length === 0) {
            linhaVazia('Nenhuma ação encontrada para esses filtros.')
            els.info.textContent = ''
            return
        }

        els.tbody.innerHTML = result.data.map(a => `
            <tr>
                <td style="white-space:nowrap">${new Date(a.created_at).toLocaleString('pt-BR')}</td>
                <td>${escapar(a.actor_email)}</td>
                <td><span class="badge ${escapar(a.action)}">${escapar(ACOES[a.action] || a.action)}</span></td>
                <td>${escapar(a.target_email) || '-'}</td>
                <td>${escapar(a.details) || '-'}</td>
            </tr>
        `).join('')

        const limitado = result.data.length === LIMITE
        els.info.textContent = limitado
            ? `Mostrando as ${LIMITE} ações mais recentes. Use os filtros para refinar.`
            : `${result.data.length} ${result.data.length === 1 ? 'ação encontrada' : 'ações encontradas'}.`
    } catch {
        linhaVazia('Erro ao comunicar com o servidor.')
    }
}

els.form.addEventListener('submit', (e) => {
    e.preventDefault()
    carregar()
})

document.addEventListener('DOMContentLoaded', carregar)
