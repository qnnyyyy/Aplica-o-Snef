const crypto = require('crypto')

const TEMPO_LIMITE = 8000
const BLOQUEIO_SENHA_MS = 15 * 60000

const senhasRecusadas = new Map()

const md5 = (texto) => crypto.createHash('md5').update(texto).digest('hex')
const sha256 = (texto) => crypto.createHash('sha256').update(texto).digest('hex')

const chaveDeAcesso = (camera, senha) => md5(`${camera.location}|${camera.camera_user}|${senha}`)

function erro(mensagem, extras = {}) {
    return Object.assign(new Error(mensagem), extras)
}

const erroDeSenha = () => erro('Usuário ou senha da câmera incorretos', { senhaRecusada: true })

function marcarSenhaRecusada(camera, senha) {
    senhasRecusadas.set(chaveDeAcesso(camera, senha), Date.now() + BLOQUEIO_SENHA_MS)
}

// a Hikvision trava o usuário depois de poucas senhas erradas, então não fica insistindo
function senhaBloqueada(camera, senha) {
    const ate = senhasRecusadas.get(chaveDeAcesso(camera, senha))
    return !!ate && ate > Date.now()
}

function cabecalhoDigest(desafioBruto, usuario, senha, metodo, caminho) {
    const inicio = desafioBruto.indexOf('Digest ')
    const trecho = desafioBruto.slice(inicio + 7).split(/,\s*Basic\s/)[0]

    const desafio = {}
    for (const [, nome, comAspas, semAspas] of trecho.matchAll(/(\w+)=(?:"([^"]*)"|([^\s,]+))/g)) {
        desafio[nome.toLowerCase()] = comAspas ?? semAspas
    }

    const algoritmo = desafio.algorithm || 'MD5'
    const resumir = algoritmo.toUpperCase().startsWith('SHA-256') ? sha256 : md5
    const cnonce = crypto.randomBytes(8).toString('hex')
    const nc = '00000001'
    const qop = desafio.qop ? 'auth' : null

    let a1 = resumir(`${usuario}:${desafio.realm}:${senha}`)
    if (algoritmo.toLowerCase().endsWith('-sess')) a1 = resumir(`${a1}:${desafio.nonce}:${cnonce}`)

    const a2 = resumir(`${metodo}:${caminho}`)
    const resposta = qop
        ? resumir(`${a1}:${desafio.nonce}:${nc}:${cnonce}:${qop}:${a2}`)
        : resumir(`${a1}:${desafio.nonce}:${a2}`)

    const partes = [
        `username="${usuario}"`,
        `realm="${desafio.realm}"`,
        `nonce="${desafio.nonce}"`,
        `uri="${caminho}"`,
        `algorithm=${algoritmo}`,
        `response="${resposta}"`
    ]

    if (desafio.opaque) partes.push(`opaque="${desafio.opaque}"`)
    if (qop) partes.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`)

    return `Digest ${partes.join(', ')}`
}

async function pedir(camera, senha, caminho, { metodo = 'GET', corpo, sinal } = {}) {
    if (!camera.location) throw erro('Câmera sem IP configurado')
    if (!camera.camera_user || !senha) throw erro('Informe o usuário e a senha da câmera')
    if (senhaBloqueada(camera, senha)) throw erroDeSenha()

    const url = `http://${camera.location}${caminho}`
    const opcoes = {
        method: metodo,
        body: corpo,
        headers: corpo ? { 'Content-Type': 'application/xml' } : {},
        signal: sinal || AbortSignal.timeout(TEMPO_LIMITE)
    }

    let resposta
    try {
        resposta = await fetch(url, opcoes)

        if (resposta.status === 401) {
            const desafio = resposta.headers.get('www-authenticate') || ''
            await resposta.arrayBuffer()

            const autorizacao = desafio.includes('Digest ')
                ? cabecalhoDigest(desafio, camera.camera_user, senha, metodo, caminho)
                : `Basic ${Buffer.from(`${camera.camera_user}:${senha}`).toString('base64')}`

            resposta = await fetch(url, { ...opcoes, headers: { ...opcoes.headers, Authorization: autorizacao } })
        }
    } catch {
        throw erro(`A câmera não respondeu no IP ${camera.location}`, { semResposta: true })
    }

    if (resposta.status === 401) {
        marcarSenhaRecusada(camera, senha)
        throw erroDeSenha()
    }

    return resposta
}

async function pedirTexto(camera, senha, caminho, opcoes) {
    const resposta = await pedir(camera, senha, caminho, opcoes)
    const texto = await resposta.text()

    if (!resposta.ok) throw erro(`Câmera respondeu HTTP ${resposta.status}`, { status: resposta.status })

    return texto
}

const campo = (xml, nome) => xml.match(new RegExp(`<${nome}>\\s*([^<]*?)\\s*</${nome}>`))?.[1]

async function dadosDoAparelho(camera, senha) {
    const xml = await pedirTexto(camera, senha, '/ISAPI/System/deviceInfo')
    return { modelo: campo(xml, 'model') || 'Hikvision', serie: campo(xml, 'serialNumber') || '' }
}

async function fetchSnapshot(camera, senha) {
    const resposta = await pedir(camera, senha, '/ISAPI/Streaming/channels/101/picture')
    if (!resposta.ok) throw erro(`Câmera respondeu HTTP ${resposta.status}`)

    return {
        buffer: Buffer.from(await resposta.arrayBuffer()),
        contentType: resposta.headers.get('content-type') || 'image/jpeg'
    }
}

async function diaDaCamera(camera, senha) {
    const xml = await pedirTexto(camera, senha, '/ISAPI/System/time')
    const dia = campo(xml, 'localTime')?.slice(0, 10)
    if (!dia) throw erro('A câmera não informou a data')
    return dia
}

async function contagemDoDia(camera, senha) {
    const dia = await diaDaCamera(camera, senha)
    const corpo = `<?xml version="1.0" encoding="utf-8"?>
<countingStatisticsDescription version="2.0" xmlns="http://www.hikvision.com/ver20/XMLSchema">
<statisticType>all</statisticType>
<reportType>daily</reportType>
<timeSpanList><timeSpan><startTime>${dia}T00:00:00</startTime><endTime>${dia}T23:59:59</endTime></timeSpan></timeSpanList>
</countingStatisticsDescription>`

    const resposta = await pedir(camera, senha, '/ISAPI/System/Video/inputs/channels/1/counting/search', { metodo: 'POST', corpo })
    const xml = await resposta.text()

    if (!resposta.ok || !xml.includes('countingStatisticsResult')) {
        throw erro('Essa câmera não tem consulta de contagem', { semSuporte: true })
    }

    const somar = (nome) => [...xml.matchAll(new RegExp(`<${nome}>\\s*(\\d+)\\s*</${nome}>`, 'g'))]
        .reduce((total, achado) => total + Number(achado[1]), 0)

    return { dia, entradas: somar('enterCount'), saidas: somar('exitCount') }
}

function lerEventoDeContagem(xml) {
    if (!/<peopleCounting\b/.test(xml)) return null
    if (/<statisticalMethods>\s*timeRange/i.test(xml)) return null

    const entradas = campo(xml, 'enter')
    const saidas = campo(xml, 'exit')
    if (entradas === undefined && saidas === undefined) return null

    return { entradas: Number(entradas || 0), saidas: Number(saidas || 0) }
}

function acompanharEventos(camera, senha, { aoConectar, aoContar, aoCair }) {
    const controle = new AbortController()
    let vigia = null

    const rearmar = (limite) => {
        clearTimeout(vigia)
        vigia = setTimeout(() => controle.abort(), limite)
    }

    const ler = async () => {
        rearmar(TEMPO_LIMITE)

        const resposta = await pedir(camera, senha, '/ISAPI/Event/notification/alertStream', { sinal: controle.signal })
        if (!resposta.ok) throw erro(`Câmera respondeu HTTP ${resposta.status}`, { status: resposta.status })

        aoConectar()
        rearmar(90000)

        let acumulado = ''
        const decodificador = new TextDecoder()

        for await (const pedaco of resposta.body) {
            rearmar(90000)
            acumulado += decodificador.decode(pedaco, { stream: true })

            let fim
            while ((fim = acumulado.indexOf('</EventNotificationAlert>')) >= 0) {
                const inicio = acumulado.lastIndexOf('<EventNotificationAlert', fim)
                if (inicio >= 0) {
                    const contagem = lerEventoDeContagem(acumulado.slice(inicio, fim))
                    if (contagem) aoContar(contagem)
                }
                acumulado = acumulado.slice(fim + 25)
            }

            if (acumulado.length > 200000) acumulado = acumulado.slice(-50000)
        }
    }

    ler()
        .then(() => aoCair(erro('A câmera encerrou a conexão')))
        .catch(aoCair)
        .finally(() => clearTimeout(vigia))

    return () => controle.abort()
}

async function syncDateTime(camera, senha, data = new Date()) {
    const local = new Date(data.getTime() - 3 * 3600000).toISOString().slice(0, 19)
    const corpo = `<?xml version="1.0" encoding="utf-8"?>
<Time version="2.0" xmlns="http://www.hikvision.com/ver20/XMLSchema">
<timeMode>manual</timeMode>
<localTime>${local}-03:00</localTime>
<timeZone>CST+3:00:00</timeZone>
</Time>`

    await pedirTexto(camera, senha, '/ISAPI/System/time', { metodo: 'PUT', corpo })
    return true
}

function enderecoDeVideo(camera, senha, canal) {
    const ip = camera.location.split(':')[0]
    const acesso = `${encodeURIComponent(camera.camera_user)}:${encodeURIComponent(senha)}`
    return `rtsp://${acesso}@${ip}:554/Streaming/Channels/${canal}`
}

module.exports = {
    dadosDoAparelho,
    fetchSnapshot,
    contagemDoDia,
    acompanharEventos,
    lerEventoDeContagem,
    syncDateTime,
    enderecoDeVideo,
    senhaBloqueada,
    marcarSenhaRecusada
}
