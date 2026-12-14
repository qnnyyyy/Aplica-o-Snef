const { spawn, spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const PASTA = process.env.GRAVACAO_PASTA || path.resolve(__dirname, '..', '..', 'gravacoes')
const MINUTOS_GUARDADOS = Number(process.env.GRAVACAO_MINUTOS) || 60
const MINUTOS_POR_TRECHO = Number(process.env.GRAVACAO_TRECHO_MIN) || 5
const DIAS_NO_ARQUIVO = Number(process.env.GRAVACAO_ARQUIVO_DIAS) || 7
const NOME_DE_TRECHO = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(\.c)?\.mp4$/
const PASTAS = { recente: '', arquivada: 'arquivadas', guardada: 'guardadas' }

const gravacoes = new Map()
const naoCompactar = new Set()
let programa = null
let compactando = null

function instaladosPeloWinget() {
    const bases = [
        process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet'),
        process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'WinGet')
    ].filter(Boolean)

    return bases.flatMap(base => {
        const achados = [path.join(base, 'Links', 'ffmpeg.exe')]
        try {
            const pacotes = path.join(base, 'Packages')
            for (const pacote of fs.readdirSync(pacotes).filter(n => n.startsWith('Gyan.FFmpeg'))) {
                for (const versao of fs.readdirSync(path.join(pacotes, pacote))) {
                    achados.push(path.join(pacotes, pacote, versao, 'bin', 'ffmpeg.exe'))
                }
            }
        } catch {
            return achados
        }
        return achados
    })
}

function localizarFfmpeg() {
    if (programa) return programa

    const candidatos = [process.env.FFMPEG_PATH, 'ffmpeg', ...instaladosPeloWinget()].filter(Boolean)

    programa = candidatos.find(c => spawnSync(c, ['-version'], { windowsHide: true }).status === 0)
    return programa || null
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

function arquivosDaCamera(cameraId, estado = 'recente') {
    const pasta = path.join(pastaDaCamera(cameraId), PASTAS[estado])
    if (!fs.existsSync(pasta)) return []

    return fs.readdirSync(pasta)
        .map(nome => {
            const partes = nome.match(NOME_DE_TRECHO)
            if (!partes) return null
            const [ano, mes, dia, hora, minuto, segundo] = partes.slice(1, 7).map(Number)
            return { nome, estado, compactado: !!partes[7], caminho: path.join(pasta, nome), inicio: new Date(ano, mes - 1, dia, hora, minuto, segundo) }
        })
        .filter(Boolean)
        .sort((a, b) => a.inicio - b.inicio)
}

const todosOsArquivos = (cameraId) => Object.keys(PASTAS)
    .flatMap(estado => arquivosDaCamera(cameraId, estado))
    .sort((a, b) => a.inicio - b.inicio)

// um mp4 que ainda está sendo escrito não tem o índice no começo e não toca
function estaCompleto(caminho) {
    const inicio = Buffer.alloc(64)
    try {
        const arquivo = fs.openSync(caminho, 'r')
        try {
            fs.readSync(arquivo, inicio, 0, inicio.length, 0)
        } finally {
            fs.closeSync(arquivo)
        }
    } catch {
        return false
    }
    return inicio.includes('moov')
}

function listarTrechos(cameraId) {
    const arquivos = todosOsArquivos(cameraId)

    return arquivos
        .map((a, i) => {
            if (!estaCompleto(a.caminho)) return null
            const limite = a.inicio.getTime() + MINUTOS_POR_TRECHO * 60000
            const proximo = arquivos[i + 1]?.inicio.getTime()
            const fimPorArquivo = fs.statSync(a.caminho).mtime.getTime()
            const fim = new Date(Math.min(proximo || fimPorArquivo, fimPorArquivo, limite))
            return { arquivo: a.nome, estado: a.estado, caminho: a.caminho, inicio: a.inicio, fim }
        })
        .filter(Boolean)
}

function acharArquivo(cameraId, nome) {
    const partes = String(nome).match(NOME_DE_TRECHO)
    if (!partes) return null

    const base = nome.replace(/(\.c)?\.mp4$/, '')
    return todosOsArquivos(cameraId).find(a => a.nome === `${base}.mp4` || a.nome === `${base}.c.mp4`) || null
}

const caminhoDoTrecho = (cameraId, nome) => acharArquivo(cameraId, nome)?.caminho || null

function mover(arquivo, cameraId, estado) {
    const pasta = path.join(pastaDaCamera(cameraId), PASTAS[estado])
    fs.mkdirSync(pasta, { recursive: true })
    fs.renameSync(arquivo.caminho, path.join(pasta, arquivo.nome))
}

function guardar(cameraId, nome, sim) {
    const arquivo = acharArquivo(cameraId, nome)
    if (!arquivo) return false

    if (sim) mover(arquivo, cameraId, 'guardada')
    else if (arquivo.estado === 'guardada') mover(arquivo, cameraId, 'arquivada')
    return true
}

const camerasNoDisco = () => fs.existsSync(PASTA)
    ? fs.readdirSync(PASTA, { withFileTypes: true }).filter(i => i.isDirectory() && /^\d+$/.test(i.name)).map(i => i.name)
    : []

function organizar(agora = Date.now()) {
    const saiDaHora = agora - (MINUTOS_GUARDADOS + MINUTOS_POR_TRECHO) * 60000
    const venceu = agora - DIAS_NO_ARQUIVO * 86400000

    for (const cameraId of camerasNoDisco()) {
        for (const arquivo of arquivosDaCamera(cameraId)) {
            if (arquivo.inicio.getTime() >= saiDaHora) continue
            try {
                if (estaCompleto(arquivo.caminho)) mover(arquivo, cameraId, 'arquivada')
                else fs.unlinkSync(arquivo.caminho)
            } catch {
                // alguém assistindo segura o arquivo, sai na próxima volta
            }
        }

        for (const arquivo of arquivosDaCamera(cameraId, 'arquivada')) {
            if (arquivo.inicio.getTime() >= venceu) continue
            try {
                fs.unlinkSync(arquivo.caminho)
            } catch {
            }
        }
    }

    compactarProximo()
}

function compactarProximo() {
    const ffmpeg = localizarFfmpeg()
    if (compactando || !ffmpeg) return

    const arquivo = camerasNoDisco()
        .flatMap(id => arquivosDaCamera(id, 'arquivada'))
        .find(a => !a.compactado && !naoCompactar.has(a.caminho))
    if (!arquivo) return

    const temporario = arquivo.caminho + '.tmp'
    const final = arquivo.caminho.replace(/\.mp4$/, '.c.mp4')

    compactando = spawn(ffmpeg, [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-i', arquivo.caminho,
        '-an',
        '-vf', "fps=6,scale=w='min(640,iw)':h=-2",
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '32', '-pix_fmt', 'yuv420p', '-threads', '1',
        '-movflags', '+faststart', '-f', 'mp4', temporario
    ], { windowsHide: true, stdio: 'ignore' })

    compactando.on('error', () => {})
    compactando.on('close', (codigo) => {
        compactando = null
        try {
            const original = fs.statSync(arquivo.caminho)
            if (codigo === 0 && fs.statSync(temporario).size < original.size) {
                fs.utimesSync(temporario, original.atime, original.mtime)
                fs.unlinkSync(arquivo.caminho)
                fs.renameSync(temporario, final)
            } else {
                fs.renameSync(arquivo.caminho, final)
            }
        } catch {
            naoCompactar.add(arquivo.caminho)
        }
        fs.rmSync(temporario, { force: true })
        compactarProximo()
    })
}

process.on('exit', () => {
    for (const { processo } of gravacoes.values()) processo.kill()
    compactando?.kill()
})

module.exports = {
    PASTA,
    MINUTOS_GUARDADOS,
    MINUTOS_POR_TRECHO,
    DIAS_NO_ARQUIVO,
    localizarFfmpeg,
    iniciar,
    parar,
    estaGravando,
    listarTrechos,
    caminhoDoTrecho,
    guardar,
    organizar
}
