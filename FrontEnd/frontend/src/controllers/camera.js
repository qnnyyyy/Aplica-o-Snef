import { ligarImagem } from '../aoVivo.js'

const editModal = document.getElementById('editModal')
const editForm = document.getElementById('editForm')
const videoModal = document.getElementById('videoModal')
const player = document.getElementById('player')
const token = localStorage.getItem('token')

let camerasCarregadas = []
let zonasCarregadas = []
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
                ${c.brand === 'hikvision' ? `<button class="btn-video" data-id="${c.id}"><i class="fa-solid fa-video"></i> Vídeos</button> <a class="btn-conferir" href="conferencia.html?camera=${c.id}"><i class="fa-solid fa-check-double"></i> Conferir</a>` : ''}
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
    campo('editPlace').value = camera?.local_instalacao || ''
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
        local_instalacao: campo('editPlace').value.trim(),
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

const ROTULOS = { recente: 'Última hora', arquivada: 'Arquivada', guardada: 'Guardada' }

const dataCurta = (dia) => dia.split('-').reverse().join('/')

let doDia = []
const pastasFechadas = new Set()

const horas = (primeiro) => Array.from({ length: 24 }, (_, h) =>
    `<option value="${h}" ${h === primeiro ? 'selected' : ''}>${String(h).padStart(2, '0')}h</option>`
).join('')

function filtrarTrechos() {
    const de = Number(campo('filtroDe').value)
    const ate = Number(campo('filtroAte').value)
    const estado = campo('filtroEstado').value
    const soMovimento = campo('filtroMovimento').checked

    return doDia.filter(t => {
        const hora = new Date(t.inicio).getHours()
        return hora >= de && hora <= ate && (!estado || t.estado === estado) && (!soMovimento || t.entradas + t.saidas > 0)
    })
}

const contagem = (lista) =>
    `${plural(lista.reduce((s, t) => s + t.entradas, 0), 'entrada', 'entradas')} · ${plural(lista.reduce((s, t) => s + t.saidas, 0), 'saída', 'saídas')}`

function linhaDoTrecho(t) {
    const chave = `${t.cameraId}|${t.inicio}`
    const botao = t.estado === 'recente' ? '' : `
        <button type="button" class="btn-guardar" data-camera="${t.cameraId}" data-arquivo="${t.arquivo}" data-guardar="${t.estado === 'arquivada'}">
            ${t.estado === 'arquivada' ? 'Restaurar' : 'Arquivar'}
        </button>`

    return `
        <div class="linha-trecho">
            <button type="button" class="trecho ${chave === trechoAtual ? 'atual' : ''}" data-chave="${chave}" data-url="${t.url}" data-titulo="${escapar(t.camera)}, ${hora(t.inicio)} às ${hora(t.fim)}">
                <strong>${hora(t.inicio)} – ${hora(t.fim)}</strong>
                <span>${contagem([t])}</span>
                <span class="etiqueta ${t.estado}">${ROTULOS[t.estado]}</span>
            </button>${botao}
        </div>`
}

function agruparPor(lista, chaveDe) {
    const grupos = new Map()
    for (const item of lista) {
        const chave = chaveDe(item)
        if (!grupos.has(chave)) grupos.set(chave, [])
        grupos.get(chave).push(item)
    }
    return [...grupos.entries()]
}

function desenharTrechos() {
    const visiveis = filtrarTrechos()
    const lista = campo('listaTrechos')
    const rolagem = lista.scrollTop

    campo('resumoTrechos').textContent = doDia.length
        ? visiveis.length ? `${plural(visiveis.length, 'trecho', 'trechos')} · ${contagem(visiveis)}` : 'Nenhum trecho com esses filtros.'
        : ''

    lista.innerHTML = agruparPor(visiveis, t => t.cameraId)
        .sort((a, b) => a[1][0].camera.localeCompare(b[1][0].camera))
        .map(([cameraId, trechos]) => `
            <details class="pasta" data-camera="${cameraId}" ${pastasFechadas.has(cameraId) ? '' : 'open'}>
                <summary><i class="fa-solid fa-folder-open"></i> ${escapar(trechos[0].camera)}<span>${plural(trechos.length, 'trecho', 'trechos')} · ${contagem(trechos)}</span></summary>
                ${agruparPor(trechos, t => new Date(t.inicio).getHours()).map(([h, daHora]) => `
                    <div class="fila">
                        <h4>${String(h).padStart(2, '0')}h · ${contagem(daHora)}</h4>
                        ${daHora.map(linhaDoTrecho).join('')}
                    </div>`).join('')}
            </details>`)
        .join('')

    lista.querySelectorAll('.pasta').forEach(pasta => pasta.addEventListener('toggle', () => {
        const id = Number(pasta.dataset.camera)
        if (pasta.open) pastasFechadas.delete(id)
        else pastasFechadas.add(id)
    }))

    lista.scrollTop = rolagem
}

async function carregarTrechos() {
    const filtro = new URLSearchParams({ camera: campo('filtroCamera').value, dia: campo('filtroDia').value })

    try {
        const resultado = await chamar(`/api/cameras/gravacoes?${filtro}`)
        const escolhida = campo('filtroCamera').value

        campo('filtroCamera').innerHTML = '<option value="">Todas as câmeras</option>' +
            resultado.cameras.map(c => `<option value="${c.id}">${escapar(c.name)}</option>`).join('')
        campo('filtroCamera').value = escolhida
        campo('filtroDia').innerHTML = resultado.dias.length
            ? resultado.dias.map(d => `<option value="${d}">${dataCurta(d)}</option>`).join('')
            : '<option value="">Sem gravações</option>'
        campo('filtroDia').value = resultado.dia || ''

        campo('avisoVideo').textContent = resultado.data.length
            ? `Depois de ${resultado.minutosGuardados === 60 ? '1 hora' : resultado.minutosGuardados + ' minutos'} o trecho vai para o arquivo, compactado, e some depois de ${resultado.diasNoArquivo} dias. Use "Restaurar" para guardar um trecho sem prazo.`
            : resultado.gravando
                ? `Gravando agora. O primeiro trecho aparece em até ${resultado.minutosPorTrecho} minutos.`
                : 'Nenhuma gravação disponível.'

        doDia = resultado.data
        desenharTrechos()
    } catch (err) {
        campo('avisoVideo').textContent = err.message
    }
}

let cameraAberta = null
let desligarImagem = null

function pararAoVivo() {
    desligarImagem?.()
    desligarImagem = null
}

function ligarAoVivo() {
    pararAoVivo()
    desligarImagem = ligarImagem(campo('aoVivo'), cameraAberta.id, texto => { campo('avisoAoVivo').textContent = texto })
}

function mostrarAba(aoVivo) {
    campo('painelAoVivo').style.display = aoVivo ? 'block' : 'none'
    campo('painelGravacoes').style.display = aoVivo ? 'none' : 'block'
    videoModal.querySelector('.modal-content').classList.toggle('cheia', !aoVivo)
    campo('abaAoVivo').classList.toggle('atual', aoVivo)
    campo('abaGravacoes').classList.toggle('atual', !aoVivo)
    clearInterval(timerVideos)

    if (aoVivo) {
        player.pause()
        ligarAoVivo()
    } else {
        pararAoVivo()
        carregarTrechos()
        timerVideos = setInterval(carregarTrechos, 30000)
    }
}

function abrirVideos(camera) {
    cameraAberta = camera || null
    trechoAtual = null
    campo('tituloVideo').textContent = camera ? camera.name : 'Todas as gravações'
    campo('abas').style.display = camera ? 'flex' : 'none'
    campo('filtroCamera').innerHTML = camera ? `<option value="${camera.id}">${escapar(camera.name)}</option>` : '<option value="">Todas as câmeras</option>'
    campo('filtroDia').innerHTML = '<option value=""></option>'
    campo('avisoVideo').textContent = 'Carregando...'
    campo('listaTrechos').innerHTML = ''
    campo('resumoTrechos').textContent = ''
    campo('tocando').textContent = 'Escolha um trecho ao lado para assistir.'
    campo('filtroDe').innerHTML = horas(0)
    campo('filtroAte').innerHTML = horas(23)
    campo('filtroEstado').value = ''
    campo('filtroMovimento').checked = false
    doDia = []
    videoModal.style.display = 'flex'

    mostrarAba(!!camera)
}

campo('abaAoVivo').addEventListener('click', () => mostrarAba(true))
campo('abaGravacoes').addEventListener('click', () => mostrarAba(false))
campo('btnGravacoes').addEventListener('click', () => abrirVideos())
campo('filtroCamera').addEventListener('change', carregarTrechos)
campo('filtroDia').addEventListener('change', carregarTrechos)
for (const id of ['filtroDe', 'filtroAte', 'filtroEstado', 'filtroMovimento']) campo(id).addEventListener('change', desenharTrechos)

campo('listaTrechos').addEventListener('click', async (e) => {
    const guardar = e.target.closest('.btn-guardar')

    if (guardar) {
        guardar.disabled = true
        try {
            await chamar(`/api/cameras/${guardar.dataset.camera}/videos/${guardar.dataset.arquivo}`, 'PUT', { guardar: guardar.dataset.guardar === 'true' })
        } catch (err) {
            alert(err.message)
        }
        return carregarTrechos()
    }

    const botao = e.target.closest('.trecho')
    if (!botao) return

    trechoAtual = botao.dataset.chave
    campo('tocando').textContent = botao.dataset.titulo
    document.querySelectorAll('.trecho').forEach(t => t.classList.toggle('atual', t === botao))
    player.src = botao.dataset.url
    player.play().catch(() => {})
})

campo('btnFecharVideo').addEventListener('click', () => {
    videoModal.style.display = 'none'
    clearInterval(timerVideos)
    pararAoVivo()
    player.pause()
    player.removeAttribute('src')
    player.load()
})

window.closeModal = closeModal
