const { spawn, spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const PASTA = process.env.GRAVACAO_PASTA || path.resolve(__dirname, '..', '..', 'gravacoes')
const MINUTOS_GUARDADOS = Number(process.env.GRAVACAO_MINUTOS) || 60
const MINUTOS_POR_TRECHO = Number(process.env.GRAVACAO_TRECHO_MIN) || 5
const NOME_DE_TRECHO = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.mp4$/

const gravacoes = new Map()
let programa

function localizarFfmpeg() {
    if (programa !== undefined) return programa

    const candidatos = [
        process.env.FFMPEG_PATH,
        'ffmpeg',
        process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe')
    ].filter(Boolean)

    programa = candidatos.find(c => spawnSync(c, ['-version'], { windowsHide: true }).status === 0) || null
    return programa
}

const pastaDaCamera = (cameraId) => path.join(PASTA, String(Number(cameraId)))

function argumentos(entrada, pasta, segundos) {
    return [
        '-hide_banner', '-loglevel', 'error',
        ...entrada,
        '-an',
        '-vf', "fps=12,scale=w='min(960,iw)':h=-2",
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p',
        '-force_key_frames', 'expr:gte(t,n_forced*5)',
        '-f', 'segment',
        '-segment_time', String(segundos),
        '-segment_atclocktime', '1',
        '-reset_timestamps', '1',
        '-strftime', '1',
        '-segment_format', 'mp4',
        '-segment_format_options', 'movflags=+faststart',
        path.join(pasta, '%Y%m%d-%H%M%S.mp4')
    ]
}

function iniciar(cameraId, entrada, { aoFalhar, segundos = MINUTOS_POR_TRECHO * 60 } = {}) {
    const ffmpeg = localizarFfmpeg()
    if (!ffmpeg) return false

    const pasta = pastaDaCamera(cameraId)
    fs.mkdirSync(pasta, { recursive: true })

    const processo = spawn(ffmpeg, argumentos(entrada, pasta, segundos), { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] })
    const gravacao = { processo, inicio: Date.now(), mensagens: '' }
    gravacoes.set(cameraId, gravacao)

    processo.stderr.on('data', pedaco => {
        gravacao.mensagens = (gravacao.mensagens + pedaco).slice(-2000)
    })
    processo.stdin.on('error', () => {})
    processo.on('error', () => {})
    processo.on('close', () => {
        if (gravacoes.get(cameraId) !== gravacao) return
        gravacoes.delete(cameraId)
        if (aoFalhar) aoFalhar(gravacao.mensagens, Date.now() - gravacao.inicio)
    })

    return true
}

function parar(cameraId) {
    const gravacao = gravacoes.get(cameraId)
    if (!gravacao) return

    gravacoes.delete(cameraId)
    // o "q" deixa o ffmpeg fechar o arquivo direito
    gravacao.processo.stdin.write('q')
    setTimeout(() => gravacao.processo.kill(), 3000).unref()
}

const estaGravando = (cameraId) => gravacoes.has(cameraId)

function arquivosDaCamera(cameraId) {
    const pasta = pastaDaCamera(cameraId)
    if (!fs.existsSync(pasta)) return []

    return fs.readdirSync(pasta)
        .map(nome => {
            const partes = nome.match(NOME_DE_TRECHO)
            if (!partes) return null
            const [, ano, mes, dia, hora, minuto, segundo] = partes.map(Number)
            return { nome, caminho: path.join(pasta, nome), inicio: new Date(ano, mes - 1, dia, hora, minuto, segundo) }
        })
        .filter(Boolean)
        .sort((a, b) => a.inicio - b.inicio)
}

// um mp4 que ainda está sendo escrito não tem o índice no começo e não toca
function estaCompleto(caminho) {
    const inicio = Buffer.alloc(64)
    const arquivo = fs.openSync(caminho, 'r')
    try {
        fs.readSync(arquivo, inicio, 0, inicio.length, 0)
    } finally {
        fs.closeSync(arquivo)
    }
    return inicio.includes('moov')
}

function listarTrechos(cameraId) {
    const arquivos = arquivosDaCamera(cameraId)

    return arquivos
        .map((a, i) => {
            const limite = a.inicio.getTime() + MINUTOS_POR_TRECHO * 60000
            const proximo = arquivos[i + 1]?.inicio.getTime()
            const fimPorArquivo = fs.statSync(a.caminho).mtime.getTime()
            const fim = new Date(Math.min(proximo || fimPorArquivo, limite))
            return { arquivo: a.nome, caminho: a.caminho, inicio: a.inicio, fim }
        })
        .filter(t => estaCompleto(t.caminho))
}

function caminhoDoTrecho(cameraId, nome) {
    if (!NOME_DE_TRECHO.test(nome)) return null

    const caminho = path.join(pastaDaCamera(cameraId), nome)
    return fs.existsSync(caminho) ? caminho : null
}

function apagarAntigos(agora = Date.now()) {
    if (!fs.existsSync(PASTA)) return

    const corte = agora - (MINUTOS_GUARDADOS + MINUTOS_POR_TRECHO) * 60000

    for (const item of fs.readdirSync(PASTA, { withFileTypes: true })) {
        if (!item.isDirectory() || !/^\d+$/.test(item.name)) continue

        for (const arquivo of arquivosDaCamera(item.name)) {
            if (arquivo.inicio.getTime() >= corte) continue
            try {
                fs.unlinkSync(arquivo.caminho)
            } catch {
                // alguém assistindo segura o arquivo, sai na próxima volta
            }
        }
    }
}

process.on('exit', () => {
    for (const { processo } of gravacoes.values()) processo.kill()
})

module.exports = {
    PASTA,
    MINUTOS_GUARDADOS,
    MINUTOS_POR_TRECHO,
    localizarFfmpeg,
    iniciar,
    parar,
    estaGravando,
    listarTrechos,
    caminhoDoTrecho,
    apagarAntigos
}
