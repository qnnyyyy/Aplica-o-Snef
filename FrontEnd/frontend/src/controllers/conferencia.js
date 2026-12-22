import { ligarImagem } from '../aoVivo.js'

const campo = (id) => document.getElementById(id)

const escapar = (texto) => String(texto ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]))

const porcento = (n) => n === null ? '-' : `${n.toLocaleString('pt-BR')}%`

let desligarImagem = null
let conferencia = null
let relogio = null
const contado = { entradas: 0, saidas: 0 }

async function chamar(caminho, metodo = 'GET', corpo) {
    const resposta = await fetch(caminho, {
        method: metodo,
        headers: {
            'Authorization': `Bearer ${localStorage.getItem('token')}`,
            ...(corpo ? { 'Content-Type': 'application/json' } : {})
        },
        body: corpo ? JSON.stringify(corpo) : undefined
    })
    const dados = await resposta.json()
    if (!resposta.ok) throw new Error(dados.message || 'Erro no servidor')
    return dados.data
}

function mostrarContagem() {
    campo('n-entrada').textContent = contado.entradas
    campo('n-saida').textContent = contado.saidas
}

function somar(tipo, quanto) {
    if (!conferencia) return
    contado[tipo] = Math.max(0, contado[tipo] + quanto)
    mostrarContagem()
}

function contando(sim) {
    for (const id of ['mais-entrada', 'mais-saida', 'menos-entrada', 'menos-saida']) campo(id).disabled = !sim
    campo('iniciar').hidden = sim
    campo('encerrar').hidden = !sim
    campo('cancelar').hidden = !sim
    campo('camera').disabled = sim
    clearInterval(relogio)
    campo('tempo').textContent = ''

    if (!sim) return

    const comecou = Date.now()
    const atualizar = () => {
        const segundos = Math.floor((Date.now() - comecou) / 1000)
        campo('tempo').textContent = `${String(Math.floor(segundos / 60)).padStart(2, '0')}:${String(segundos % 60).padStart(2, '0')}`
    }
    atualizar()
    relogio = setInterval(atualizar, 1000)
}

function verCamera() {
    desligarImagem?.()
    const id = campo('camera').value
    desligarImagem = id ? ligarImagem(campo('imagem'), id, texto => { campo('aviso').textContent = texto }) : null
}

async function carregarCameras() {
    const cameras = (await chamar('/api/cameras')).filter(c => c.enabled && c.brand === 'hikvision')

    campo('camera').innerHTML = cameras.map(c => `<option value="${c.id}">${escapar(c.name)}</option>`).join('')
    campo('iniciar').disabled = !cameras.length

    if (!cameras.length) {
        campo('aviso').textContent = 'Nenhuma câmera Hikvision cadastrada para conferir.'
        return
    }

    const pedida = new URLSearchParams(location.search).get('camera')
    if (cameras.some(c => String(c.id) === pedida)) campo('camera').value = pedida
    verCamera()
}

async function carregarHistorico() {
    const lista = await chamar('/api/conferencias')

    campo('historico').innerHTML = lista.length ? lista.map(c => {
        const minutos = Math.max(1, Math.round((new Date(c.fim) - new Date(c.inicio)) / 60000))
        return `<tr>
            <td>${new Date(c.inicio).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
            <td>${escapar(c.camera)}</td>
            <td>${minutos} min</td>
            <td>${c.cam_entradas} / ${c.man_entradas}</td>
            <td>${c.cam_saidas} / ${c.man_saidas}</td>
            <td><strong>${porcento(c.acerto.geral)}</strong></td>
            <td>${escapar(c.autor || '-')}</td>
        </tr>`
    }).join('') : '<tr><td colspan="7">Nenhuma conferência feita ainda</td></tr>'
}

campo('camera').addEventListener('change', verCamera)

campo('iniciar').addEventListener('click', async () => {
    campo('iniciar').disabled = true
    try {
        conferencia = await chamar('/api/conferencias', 'POST', { cameraId: Number(campo('camera').value) })
        contado.entradas = 0
        contado.saidas = 0
        mostrarContagem()
        campo('resultado').style.display = 'none'
        contando(true)
    } catch (err) {
        alert(err.message)
    } finally {
        campo('iniciar').disabled = false
    }
})

campo('encerrar').addEventListener('click', async () => {
    campo('encerrar').disabled = true
    try {
        const resultado = await chamar(`/api/conferencias/${conferencia.id}`, 'PUT', contado)
        const { acerto, camEntradas, camSaidas } = resultado

        campo('nota').textContent = porcento(acerto.geral)
        campo('detalhe').textContent = acerto.geral === null
            ? 'Ninguém passou durante a conferência. Tente num horário com movimento.'
            : `Entradas: a câmera contou ${camEntradas} e você ${contado.entradas}. Saídas: a câmera contou ${camSaidas} e você ${contado.saidas}.`
        campo('resultado').style.display = 'block'
        conferencia = null
        contando(false)
        await carregarHistorico()
    } catch (err) {
        alert(err.message)
    } finally {
        campo('encerrar').disabled = false
    }
})

campo('cancelar').addEventListener('click', () => {
    conferencia = null
    contando(false)
})

campo('mais-entrada').addEventListener('click', () => somar('entradas', 1))
campo('mais-saida').addEventListener('click', () => somar('saidas', 1))
campo('menos-entrada').addEventListener('click', () => somar('entradas', -1))
campo('menos-saida').addEventListener('click', () => somar('saidas', -1))

document.addEventListener('keydown', (e) => {
    if (e.repeat) return
    const tecla = e.key.toLowerCase()
    if (tecla === 'e') somar('entradas', 1)
    if (tecla === 's') somar('saidas', 1)
})

carregarCameras().catch(err => { campo('aviso').textContent = err.message })
carregarHistorico().catch(() => {})
