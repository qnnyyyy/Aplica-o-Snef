import { ligarImagem } from '../aoVivo.js'

const MAXIMO = 6
const CHAVE = 'mosaico'
const campo = (id) => document.getElementById(id)
const quadros = new Map()

let cameras = []
let escolhidas = JSON.parse(localStorage.getItem(CHAVE) || 'null')

const escapar = (texto) => String(texto ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]))

function preencherFiltro(id, todos, opcoes) {
    const lista = campo(id)
    const atual = lista.value
    lista.innerHTML = `<option value="">${todos}</option>` +
        opcoes.map(([valor, texto]) => `<option value="${escapar(valor)}">${escapar(texto)}</option>`).join('')
    lista.value = opcoes.some(([valor]) => String(valor) === atual) ? atual : ''
}

function montarFiltros() {
    const unicos = (pares) => [...new Map(pares).entries()].sort((a, b) => a[1].localeCompare(b[1]))

    preencherFiltro('filtroCamera', 'Todas as câmeras', cameras.map(c => [c.id, c.name]))
    preencherFiltro('filtroLocal', 'Todos os locais', unicos(cameras.filter(c => c.local).map(c => [c.local, c.local])))
    preencherFiltro('filtroZona', 'Todas as zonas', unicos(cameras.filter(c => c.zone_id).map(c => [String(c.zone_id), c.zone_name || 'Zona'])))
}

function filtradas() {
    const camera = campo('filtroCamera').value
    const local = campo('filtroLocal').value
    const zona = campo('filtroZona').value

    return cameras.filter(c =>
        (!camera || String(c.id) === camera) &&
        (!local || c.local === local) &&
        (!zona || String(c.zone_id) === zona)
    )
}

function criarQuadro(camera) {
    const elemento = document.createElement('figure')
    elemento.className = 'caixa quadro'
    elemento.innerHTML = `
        <h2>${escapar(camera.name)}<span>${escapar([camera.local, camera.zone_name].filter(Boolean).join(' · '))}</span></h2>
        <div class="corpo">
            <div class="video"><img alt="${escapar(camera.name)} ao vivo"><p></p></div>
            <div class="contagem">
                <div><strong class="entradas">0</strong><small>entradas hoje</small></div>
                <div><strong class="saidas">0</strong><small>saídas hoje</small></div>
            </div>
        </div>`
    campo('grade').appendChild(elemento)

    const aviso = elemento.querySelector('p')
    const parar = ligarImagem(elemento.querySelector('img'), camera.id, texto => { aviso.textContent = texto })

    return { elemento, parar }
}

function desenhar() {
    const disponiveis = filtradas()
    const visiveis = disponiveis.filter(c => escolhidas.includes(c.id))

    campo('escolhas').innerHTML = disponiveis.map(c =>
        `<button type="button" class="escolha ${escolhidas.includes(c.id) ? 'dentro' : ''}" data-id="${c.id}">${escapar(c.name)}</button>`
    ).join('') + `<span id="total">${escolhidas.length} de ${MAXIMO} no mosaico</span>`

    for (const [id, quadro] of quadros) {
        if (visiveis.some(c => c.id === id)) continue
        quadro.parar()
        quadro.elemento.remove()
        quadros.delete(id)
    }

    for (const camera of visiveis) {
        if (!quadros.has(camera.id)) quadros.set(camera.id, criarQuadro(camera))

        const { elemento } = quadros.get(camera.id)
        elemento.querySelector('.entradas').textContent = camera.entradas
        elemento.querySelector('.saidas').textContent = camera.saidas
    }

    campo('vazio').textContent = !cameras.length
        ? 'Nenhuma câmera com IP cadastrada nesta estação.'
        : visiveis.length ? '' : 'Clique no nome de uma câmera para colocar no mosaico.'
}

async function carregar() {
    try {
        const resposta = await fetch('/api/cameras/mosaico', { headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` } })
        const resultado = await resposta.json()
        if (!resposta.ok) throw new Error(resultado.message)

        const mudou = resultado.data.map(c => c.id).join() !== cameras.map(c => c.id).join()
        cameras = resultado.data

        const existentes = (escolhidas || []).filter(id => cameras.some(c => c.id === id))
        escolhidas = existentes.length || escolhidas?.length === 0 ? existentes : cameras.slice(0, MAXIMO).map(c => c.id)

        if (mudou) montarFiltros()
        desenhar()
    } catch (err) {
        campo('vazio').textContent = err.message
    }
}

campo('escolhas').addEventListener('click', (e) => {
    const botao = e.target.closest('.escolha')
    if (!botao) return

    const id = Number(botao.dataset.id)

    if (escolhidas.includes(id)) escolhidas = escolhidas.filter(x => x !== id)
    else if (escolhidas.length < MAXIMO) escolhidas.push(id)
    else return alert(`O mosaico comporta até ${MAXIMO} câmeras. Tire uma para colocar outra.`)

    localStorage.setItem(CHAVE, JSON.stringify(escolhidas))
    desenhar()
})

for (const id of ['filtroCamera', 'filtroLocal', 'filtroZona']) campo(id).addEventListener('change', desenhar)

carregar()
setInterval(carregar, 10000)
