const editModal = document.getElementById('editModal')
const editForm = document.getElementById('editForm')
const videoModal = document.getElementById('videoModal')
const player = document.getElementById('player')
const token = localStorage.getItem('token')

let camerasCarregadas = []
let zonasCarregadas = []
let cameraDoVideo = null
let trechoAtual = null
let timerVideos = null

const campo = (id) => document.getElementById(id)

const escapar = (texto) => String(texto ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]))

async function chamar(caminho, metodo = 'GET', corpo) {
    const resposta = await fetch(caminho, {
        method: metodo,
        headers: {
            'Authorization': `Bearer ${token}`,
            ...(corpo ? { 'Content-Type': 'application/json' } : {})
        },
        body: corpo ? JSON.stringify(corpo) : undefined
    })
    const dados = await resposta.json()
    if (!resposta.ok) throw new Error(dados.message || 'Erro no servidor')
    return dados
}

document.addEventListener('DOMContentLoaded', () => {
    loadCameras()
    setInterval(() => {
        if (editModal.style.display !== 'flex') loadCameras(true)
    }, 10000)
})

async function loadCameras(silencioso = false) {
    try {
        const resultado = await chamar('/api/cameras')
        renderTable(resultado.data)
    } catch (err) {
        if (!silencioso) alert('Erro ao carregar câmeras')
    }
}

function situacaoDa(camera) {
    const ativa = `<span style="color:${camera.enabled ? '#28a745' : '#dc3545'};font-weight:bold">${camera.enabled ? 'Ativa' : 'Inativa'}</span>`
    const integracao = camera.integracao
    if (!integracao || !camera.enabled) return ativa

    const gravacao = integracao.gravando
        ? '<span class="detalhe gravando">● Gravando</span>'
        : integracao.erroGravacao ? `<span class="detalhe falha">${escapar(integracao.erroGravacao)}</span>` : ''

    return `${ativa}<span class="detalhe ${integracao.online ? '' : 'falha'}">${escapar(integracao.mensagem)}</span>${gravacao}`
}

function renderTable(cameras) {
    const tbody = campo('cameraTbody')
    if (!tbody) return

    camerasCarregadas = cameras

    tbody.innerHTML = cameras.map(c => `
        <tr>
            <td>${escapar(c.camera_id)}</td>
            <td><strong>${escapar(c.name)}</strong></td>
            <td>${escapar(c.zone_name || 'Geral (Sem Zona)')}</td>
            <td>${situacaoDa(c)}</td>
            <td>
                <button class="btn-edit" data-id="${c.id}">Editar</button>
                ${c.brand === 'hikvision' ? `<button class="btn-video" data-id="${c.id}"><i class="fa-solid fa-video"></i> Vídeos</button>` : ''}
            </td>
        </tr>
    `).join('')
}

campo('cameraTbody').addEventListener('click', (e) => {
    const botao = e.target.closest('button[data-id]')
    if (!botao) return

    const camera = camerasCarregadas.find(c => String(c.id) === botao.dataset.id)
    if (!camera) return

    if (botao.classList.contains('btn-video')) abrirVideos(camera)
    else prepareModal(camera)
})

async function carregarZonas(selecionada) {
    const lista = campo('editZone')
    lista.innerHTML = '<option value="">Carregando zonas...</option>'

    try {
        zonasCarregadas = (await chamar('/api/zones')).data
        lista.innerHTML = '<option value="">-- Câmera Sem Zona (Geral) --</option>' +
            zonasCarregadas.map(z => `<option value="${z.id}">${escapar(z.name)}</option>`).join('')
        lista.value = selecionada || ''
    } catch (err) {
        lista.innerHTML = '<option value="">Erro ao carregar zonas</option>'
    }
}

function mostrarTeste(passos) {
    campo('resultadoTeste').innerHTML = passos.map(p =>
        `<li class="${p.ok ? 'ok' : 'falha'}"><strong>${escapar(p.nome)}:</strong> ${escapar(p.texto)}</li>`
    ).join('')
}

function ajustarPorMarca() {
    campo('btnTestar').style.display = campo('editBrand').value === 'hikvision' ? 'block' : 'none'
    campo('resultadoTeste').innerHTML = ''
}

async function prepareModal(camera) {
    const nova = !camera

    campo('tituloModal').textContent = nova ? 'Adicionar câmera' : 'Configurações da Câmera'
    campo('editId').value = camera?.id || ''
    campo('editCameraId').value = camera?.camera_id || ''
    campo('editBrand').value = camera?.brand || 'hikvision'
    campo('editName').value = camera?.name || ''
    campo('editLocation').value = camera?.location || ''
    campo('editUser').value = camera?.camera_user || (nova ? 'admin' : '')
    campo('editPassword').value = ''
    campo('editPassword').placeholder = nova ? '' : 'Deixe em branco para manter a atual'
    campo('editModel').value = camera?.model || ''
    campo('editEnabled').value = !camera || camera.enabled ? '1' : '0'
    campo('grupoIdentificacao').style.display = nova ? 'none' : 'block'
    campo('grupoStatus').style.display = nova ? 'none' : 'block'
    ajustarPorMarca()

    editModal.style.display = 'flex'
    await carregarZonas(camera?.zone_id)
}

campo('btnNova').addEventListener('click', () => prepareModal())
campo('editBrand').addEventListener('change', ajustarPorMarca)

campo('btnTestar').addEventListener('click', async () => {
    const botao = campo('btnTestar')
    botao.disabled = true
    campo('resultadoTeste').innerHTML = '<li>Testando, pode levar alguns segundos...</li>'

    try {
        const resultado = await chamar('/api/cameras/testar', 'POST', {
            id: campo('editId').value || undefined,
            location: campo('editLocation').value.trim(),
            camera_user: campo('editUser').value.trim(),
            camera_password: campo('editPassword').value
        })
        mostrarTeste(resultado.data)
    } catch (err) {
        mostrarTeste([{ nome: 'Teste', ok: false, texto: err.message }])
    } finally {
        botao.disabled = false
    }
})

editForm.onsubmit = async (e) => {
    e.preventDefault()

    const id = campo('editId').value
    const dados = {
        brand: campo('editBrand').value,
        name: campo('editName').value.trim(),
        location: campo('editLocation').value.trim(),
        camera_user: campo('editUser').value.trim(),
        camera_password: campo('editPassword').value,
        model: campo('editModel').value.trim(),
        enabled: campo('editEnabled').value === '1',
        zone_id: campo('editZone').value || null
    }

    try {
        await chamar(id ? `/api/cameras/${id}` : '/api/cameras', id ? 'PUT' : 'POST', dados)
        closeModal()
        loadCameras()
    } catch (err) {
        alert(err.message)
    }
}

function closeModal() {
    editModal.style.display = 'none'
}

const hora = (data) => new Date(data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`

async function carregarTrechos() {
    if (!cameraDoVideo) return

    try {
        const resultado = await chamar(`/api/cameras/${cameraDoVideo.id}/videos`)

        campo('avisoVideo').textContent = resultado.data.length
            ? `Fica guardada a última ${resultado.minutosGuardados === 60 ? 'hora' : resultado.minutosGuardados + ' minutos'}, em trechos de ${resultado.minutosPorTrecho} minutos. O mais antigo é apagado sozinho.`
            : resultado.gravando
                ? `Gravando agora. O primeiro trecho aparece em até ${resultado.minutosPorTrecho} minutos.`
                : 'Nenhuma gravação disponível para essa câmera.'

        campo('listaTrechos').innerHTML = resultado.data.map(t => `
            <button type="button" class="trecho ${t.inicio === trechoAtual ? 'atual' : ''}" data-inicio="${t.inicio}" data-url="${t.url}">
                <strong>${hora(t.inicio)} às ${hora(t.fim)}</strong>
                <span>${plural(t.entradas, 'entrada', 'entradas')} · ${plural(t.saidas, 'saída', 'saídas')}</span>
            </button>
        `).join('')
    } catch (err) {
        campo('avisoVideo').textContent = err.message
    }
}

function abrirVideos(camera) {
    cameraDoVideo = camera
    trechoAtual = null
    campo('tituloVideo').textContent = `Gravações — ${camera.name}`
    campo('avisoVideo').textContent = 'Carregando...'
    campo('listaTrechos').innerHTML = ''
    videoModal.style.display = 'flex'

    carregarTrechos()
    clearInterval(timerVideos)
    timerVideos = setInterval(carregarTrechos, 30000)
}

campo('listaTrechos').addEventListener('click', (e) => {
    const botao = e.target.closest('.trecho')
    if (!botao) return

    trechoAtual = botao.dataset.inicio
    document.querySelectorAll('.trecho').forEach(t => t.classList.toggle('atual', t === botao))
    player.src = botao.dataset.url
    player.play().catch(() => {})
})

campo('btnFecharVideo').addEventListener('click', () => {
    videoModal.style.display = 'none'
    clearInterval(timerVideos)
    cameraDoVideo = null
    player.pause()
    player.removeAttribute('src')
    player.load()
})

window.closeModal = closeModal
