const { spawn } = require('child_process')
const hikvision = require('./hikvisionClient')
const gravador = require('./gravador')

const PARADO_APOS_MS = 10000
const PRIMEIRA_IMAGEM_MS = 8000
const INICIO = Buffer.from([0xff, 0xd8])
const FIM = Buffer.from([0xff, 0xd9])

const leituras = new Map()
const canais = new Map()

function abrir(id, endereco, camera, senha) {
    const ffmpeg = gravador.localizarFfmpeg()
    if (!ffmpeg) return null

    const processo = spawn(ffmpeg, [
        '-hide_banner', '-loglevel', 'error', '-hwaccel', 'auto',
        '-fflags', 'nobuffer', '-flags', 'low_delay', '-rtsp_transport', 'tcp',
        '-i', endereco,
        '-an', '-vf', "fps=12,scale=w='min(640,iw)':h=-2", '-q:v', '6',
        '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1'
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })

    const leitura = { processo, endereco, quadro: null, numero: 0, quando: Date.now(), pedido: Date.now(), esperando: [] }
    let resto = Buffer.alloc(0)
    let mensagens = ''

    const entregar = () => leitura.esperando.splice(0).forEach(resolver => resolver())

    processo.stderr.on('data', pedaco => { mensagens = (mensagens + pedaco).slice(-2000) })
    processo.stdout.on('data', pedaco => {
        resto = Buffer.concat([resto, pedaco])
        let fim = resto.indexOf(FIM)
        while (fim !== -1) {
            const imagem = resto.subarray(0, fim + 2)
            const inicio = imagem.indexOf(INICIO)
            if (inicio !== -1) {
                leitura.quadro = imagem.subarray(inicio)
                leitura.numero++
                leitura.quando = Date.now()
            }
            resto = resto.subarray(fim + 2)
            fim = resto.indexOf(FIM)
        }
        entregar()
    })
    processo.on('error', () => {})
    processo.on('close', () => {
        if (!leitura.quadro) {
            if (/401|Unauthorized/i.test(mensagens)) hikvision.marcarSenhaRecusada(camera, senha)
            else canais.set(id, canais.get(id) === 101 ? 102 : 101)
        }
        leitura.quadro = null
        if (leituras.get(id) === leitura) leituras.delete(id)
        entregar()
    })

    leituras.set(id, leitura)
    return leitura
}

function fechar(id) {
    const leitura = leituras.get(id)
    if (!leitura) return
    leituras.delete(id)
    leitura.processo.kill()
}

function quadro(id, camera, senha, depois = 0) {
    if (hikvision.senhaBloqueada(camera, senha)) return Promise.resolve(null)

    const endereco = hikvision.enderecoDeVideo(camera, senha, canais.get(id) || 102)
    let leitura = leituras.get(id)

    if (leitura && (leitura.endereco !== endereco || (leitura.quadro && Date.now() - leitura.quando > 5000))) {
        fechar(id)
        leitura = null
    }

    leitura ||= abrir(id, endereco, camera, senha)
    if (!leitura) return Promise.resolve(null)

    leitura.pedido = Date.now()
    const pronto = () => leitura.quadro && leitura.numero !== depois
    const resposta = () => ({ imagem: leitura.quadro, numero: leitura.numero })
    if (pronto()) return Promise.resolve(resposta())

    return new Promise(resolver => {
        const limite = setTimeout(() => resolver(null), PRIMEIRA_IMAGEM_MS)
        const avisar = () => {
            if (!pronto() && leituras.get(id) === leitura) return leitura.esperando.push(avisar)
            clearTimeout(limite)
            resolver(pronto() ? resposta() : null)
        }
        leitura.esperando.push(avisar)
    })
}

setInterval(() => {
    for (const [id, leitura] of leituras) {
        const semUso = Date.now() - leitura.pedido > PARADO_APOS_MS
        const semImagem = !leitura.quadro && Date.now() - leitura.quando > 15000
        if (semUso || semImagem) leitura.processo.kill()
    }
}, 3000).unref()

process.on('exit', () => {
    for (const { processo } of leituras.values()) processo.kill()
})

const abertas = () => leituras.size

module.exports = { quadro, abertas }
