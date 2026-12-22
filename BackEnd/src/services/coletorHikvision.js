const fs = require('fs')
const path = require('path')
const cameraCrypto = require('../utils/cameraCrypto')
const hikvision = require('./hikvisionClient')
const gravador = require('./gravador')

const INTERVALO_MS = 10000
const SINAL_DE_VIDA_MS = 5 * 60000
const RECARREGAR_MS = 30000

const ARQUIVO_DE_ESTADO = path.join(gravador.PASTA, 'contagem.json')
const ARQUIVO_DE_PENDENTES = path.join(gravador.PASTA, 'pendentes.json')

const monitoradas = new Map()
let banco = null
let ultimaCarga = 0
let ultimosTotais = {}
let pendentesSalvos = {}
let ocupado = false

function lerEstado() {
    try {
        return JSON.parse(fs.readFileSync(ARQUIVO_DE_ESTADO, 'utf8'))
    } catch {
        return {}
    }
}

function salvarEstado() {
    fs.mkdirSync(path.dirname(ARQUIVO_DE_ESTADO), { recursive: true })
    fs.writeFileSync(ARQUIVO_DE_ESTADO, JSON.stringify(ultimosTotais))
}

function lerPendentes() {
    try {
        return JSON.parse(fs.readFileSync(ARQUIVO_DE_PENDENTES, 'utf8'))
    } catch {
        return {}
    }
}

// fica em disco pra não perder contagem se a internet cair ou o computador desligar
function salvarPendentes(item) {
    const id = item.camera.id
    if (item.pendentes.size) pendentesSalvos[id] = [...item.pendentes]
    else delete pendentesSalvos[id]

    fs.mkdirSync(path.dirname(ARQUIVO_DE_PENDENTES), { recursive: true })
    fs.writeFileSync(ARQUIVO_DE_PENDENTES + '.tmp', JSON.stringify(pendentesSalvos))
    fs.renameSync(ARQUIVO_DE_PENDENTES + '.tmp', ARQUIVO_DE_PENDENTES)
}

const diaDeHoje = () => new Date().toLocaleDateString('sv-SE')

const inicioDoMinuto = (agora) => agora - (agora % 60000)

// a câmera sempre manda o total acumulado, o que vai pro banco é só a diferença
function diferenca(anterior, atual) {
    if (!anterior) return { entradas: 0, saidas: 0 }

    const calcular = (antes, depois) => depois >= antes ? depois - antes : depois

    return {
        entradas: calcular(anterior.entradas, atual.entradas),
        saidas: calcular(anterior.saidas, atual.saidas)
    }
}

// ao trocar de fonte os dois contadores podem não bater, então só aceita um salto pequeno
function diferencaEntreFontes(anterior, atual) {
    const entradas = atual.entradas - anterior.entradas
    const saidas = atual.saidas - anterior.saidas
    const coerente = [entradas, saidas].every(n => n >= 0 && n <= 50)

    return coerente ? { entradas, saidas } : { entradas: 0, saidas: 0 }
}

function calcularNovos(anterior, fonte, total) {
    if (anterior && anterior.fonte !== fonte) return diferencaEntreFontes(anterior, total)
    if (anterior && fonte === 'consulta' && anterior.dia !== total.dia) return diferenca({ entradas: 0, saidas: 0 }, total)

    return diferenca(anterior, total)
}

function registrarTotal(item, fonte, total) {
    const id = item.camera.id
    const novo = calcularNovos(ultimosTotais[id], fonte, total)
    ultimosTotais[id] = { fonte, dia: total.dia || diaDeHoje(), entradas: total.entradas, saidas: total.saidas }
    salvarEstado()

    if (novo.entradas || novo.saidas) {
        const minuto = inicioDoMinuto(Date.now())
        const balde = item.pendentes.get(minuto) || { entradas: 0, saidas: 0 }
        balde.entradas += novo.entradas
        balde.saidas += novo.saidas
        item.pendentes.set(minuto, balde)
        salvarPendentes(item)
        item.ultimaPassagem = new Date()
    }
}

async function gravarLinha(item, momento, entradas, saidas) {
    const { camera } = item
    const payload = {
        Device_ID: camera.camera_id,
        Source: 'hikvision',
        Data: [{ RuleType: 'Counting', CountingInfo: [{ In: entradas, Out: saidas }] }]
    }

    await banco.query(
        'INSERT INTO raw_payloads (camera_id, tenant_id, raw_json, received_at) VALUES (?, ?, ?, ?)',
        [camera.id, camera.tenant_id, JSON.stringify(payload), new Date(momento)]
    )
    item.ultimaLinha = Date.now()

    const [avisada] = await banco.query(
        'UPDATE cameras SET last_alert_sent_at = NULL WHERE id = ? AND last_alert_sent_at IS NOT NULL',
        [camera.id]
    )

    if (avisada.affectedRows) {
        await banco.query(
            'INSERT INTO camera_alerts (tenant_id, camera_id, camera_name, type) VALUES (?, ?, ?, ?)',
            [camera.tenant_id, camera.id, camera.name, 'ONLINE']
        )
    }
}

async function descarregar(item, conectada) {
    const agora = Date.now()
    const minutoAtual = inicioDoMinuto(agora)

    for (const [minuto, balde] of item.pendentes) {
        if (minuto >= minutoAtual) continue
        await gravarLinha(item, minuto, balde.entradas, balde.saidas)
        item.pendentes.delete(minuto)
        salvarPendentes(item)
    }

    if (conectada && agora - item.ultimaLinha >= SINAL_DE_VIDA_MS) {
        await gravarLinha(item, minutoAtual - 60000, 0, 0)
    }
}

function ligarEventos(item) {
    if (item.pararEventos || item.semEventos || Date.now() < item.tentarEventosEm) return

    item.pararEventos = hikvision.acompanharEventos(item.camera, item.senha, {
        aoConectar: () => {
            item.eventosLigados = true
        },
        aoContar: (total) => {
            item.temTempoReal = true
            registrarTotal(item, 'tempo real', total)
        },
        aoCair: (falha) => {
            item.pararEventos = null
            item.eventosLigados = false
            item.semEventos = falha.status === 404
            item.tentarEventosEm = Date.now() + 15000
        }
    })
}

async function consultar(item) {
    if (item.temTempoReal) {
        await hikvision.dadosDoAparelho(item.camera, item.senha)
        return
    }

    if (!item.semConsulta) {
        try {
            registrarTotal(item, 'consulta', await hikvision.contagemDoDia(item.camera, item.senha))
            item.consultaOk = true
            return
        } catch (falha) {
            if (!falha.semSuporte) throw falha
            item.semConsulta = true
            item.consultaOk = false
        }
    }

    await hikvision.dadosDoAparelho(item.camera, item.senha)
}

function ligarGravacao(item) {
    const id = item.camera.id
    if (gravador.estaGravando(id) || Date.now() < item.tentarGravarEm) return

    if (!gravador.localizarFfmpeg()) {
        item.erroGravacao = 'FFmpeg não está instalado neste computador'
        return
    }

    const entrada = ['-rtsp_transport', 'tcp', '-i', hikvision.enderecoDeVideo(item.camera, item.senha, item.canal)]

    gravador.iniciar(id, entrada, {
        aoFalhar: (mensagens, duracao) => {
            if (/401|Unauthorized/i.test(mensagens)) hikvision.marcarSenhaRecusada(item.camera, item.senha)
            // câmera sem o fluxo secundário ligado: usa o principal
            else if (duracao < 20000) item.canal = item.canal === 102 ? 101 : 102

            item.erroGravacao = 'O vídeo da câmera parou, tentando de novo'
            item.tentarGravarEm = Date.now() + 15000
        }
    })
    item.erroGravacao = null
}

async function acompanhar(item) {
    if (item.rodando) return
    item.rodando = true

    let conectada = false
    try {
        await consultar(item)
        conectada = true
        item.erro = null
        ligarEventos(item)
        ligarGravacao(item)
    } catch (falha) {
        item.erro = falha.message
    }

    try {
        await descarregar(item, conectada)
    } catch (falha) {
        console.error(`Erro ao salvar a contagem da câmera ${item.camera.name}:`, falha.message)
    } finally {
        item.rodando = false
    }

    if (item.erro !== item.erroAvisado) {
        console.log(`Câmera ${item.camera.name}: ${item.erro || 'conectada'}`)
        item.erroAvisado = item.erro
    }
}

function desligar(id) {
    const item = monitoradas.get(id)
    if (!item) return

    item.pararEventos?.()
    gravador.parar(id)
    monitoradas.delete(id)
}

async function carregarCameras() {
    const [cameras] = await banco.query(
        `SELECT id, tenant_id, camera_id, name, location, camera_user, camera_password_enc
         FROM cameras
         WHERE brand = 'hikvision' AND enabled = TRUE
           AND location IS NOT NULL AND camera_user IS NOT NULL AND camera_password_enc IS NOT NULL`
    )

    const presentes = new Set(cameras.map(c => c.id))
    for (const id of monitoradas.keys()) {
        if (!presentes.has(id)) desligar(id)
    }

    for (const camera of cameras) {
        const assinatura = `${camera.location}|${camera.camera_user}|${camera.camera_password_enc}`
        const atual = monitoradas.get(camera.id)

        if (atual && atual.assinatura === assinatura) {
            atual.camera = camera
            continue
        }

        desligar(camera.id)

        let senha
        try {
            senha = cameraCrypto.decrypt(camera.camera_password_enc)
        } catch {
            console.error(`Não deu pra ler a senha da câmera ${camera.name}. O CAMERA_CRED_SECRET do .env mudou? Salve a senha de novo.`)
            continue
        }

        monitoradas.set(camera.id, {
            camera,
            senha,
            assinatura,
            canal: 102,
            pendentes: new Map(pendentesSalvos[camera.id] || []),
            ultimaLinha: 0,
            tentarEventosEm: 0,
            tentarGravarEm: 0
        })
    }
}

async function ciclo() {
    if (ocupado) return
    ocupado = true

    try {
        if (Date.now() - ultimaCarga >= RECARREGAR_MS) {
            try {
                await carregarCameras()
                ultimaCarga = Date.now()
            } catch (falha) {
                console.error('Sem acesso ao banco, a contagem segue guardada no computador:', falha.message)
            }
            gravador.organizar()
        }
        for (const item of monitoradas.values()) acompanhar(item)
    } catch (falha) {
        console.error('Erro no coletor das câmeras Hikvision:', falha.message)
    } finally {
        ocupado = false
    }
}

function recarregar() {
    ultimaCarga = 0
}

function situacao(cameraId) {
    const item = monitoradas.get(cameraId)
    if (!item) return null

    let contagem = 'Aguardando a primeira passagem'
    if (item.temTempoReal) contagem = 'Contando em tempo real'
    else if (item.consultaOk) contagem = 'Contando por consulta'
    else if (!item.eventosLigados && item.semConsulta) contagem = 'Sem contagem'

    return {
        online: !item.erro,
        mensagem: item.erro || contagem,
        gravando: gravador.estaGravando(cameraId),
        erroGravacao: item.erroGravacao || null,
        ultimaPassagem: item.ultimaPassagem || null
    }
}

function totais(cameraId) {
    const total = ultimosTotais[cameraId]
    return total && monitoradas.has(cameraId) ? { entradas: total.entradas, saidas: total.saidas } : null
}

function start(dbPromise) {
    banco = dbPromise
    ultimosTotais = lerEstado()
    pendentesSalvos = lerPendentes()

    if (process.env.CAMERAS_COLETA === 'false') return

    ciclo()
    setInterval(ciclo, INTERVALO_MS)
}

module.exports = { start, recarregar, situacao, totais, calcularNovos }
