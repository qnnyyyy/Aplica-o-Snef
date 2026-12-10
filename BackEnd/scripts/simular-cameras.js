const path = require('path')
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true })
const mysql = require('mysql2/promise')

const ESTACOES = [
    { nome: 'Linha 11 Prata', entradas: 1495, saidas: 889, limite: 750, escala: 1 },
    { nome: 'Linha 12 Marrom', entradas: 980, saidas: 525, limite: 700, escala: 0.65 }
]

const CAMERAS = [
    { codigo: 'ENT-A', nome: 'Catraca Entrada A', zona: 'Catracas Entrada', in: 0.45, out: 0.05, ritmoIn: 1, ritmoOut: 0.1 },
    { codigo: 'SAI-A', nome: 'Catraca Saída A', zona: 'Catracas Saída', in: 0.05, out: 0.7, ritmoIn: 0.1, ritmoOut: 0.9 },
    { codigo: 'PLAT-1', nome: 'Plataforma 1', zona: 'Plataforma', in: 0.2, out: 0.2, ritmoIn: 0.6, ritmoOut: 0.5 },
    { codigo: 'ENT-B', nome: 'Catraca Entrada B', zona: 'Catracas Entrada', in: 0.3, out: 0.05, ritmoIn: 0.9, ritmoOut: 0.1, falha: true }
]

const MARCA = 'demonstracao'
const AUTOR = 'demonstracao@demo.example'
const DIAS_DE_HISTORICO = 40
const MIN = 60000

const url = opcao('url', 'http://localhost:3000')
const rodadas = Number(opcao('rodadas', Infinity))

function opcao(nome, padrao) {
    const posicao = process.argv.indexOf(`--${nome}`)
    return posicao > -1 ? process.argv[posicao + 1] : padrao
}

const tem = (nome) => process.argv.includes(`--${nome}`)
const esperar = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const ruido = () => 0.8 + Math.random() * 0.4

function curva(hora) {
    if (hora >= 7 && hora <= 9) return 1
    if (hora >= 17 && hora <= 19) return 0.95
    if (hora === 12 || hora === 13) return 0.55
    if (hora >= 6 && hora <= 21) return 0.3
    return 0.06
}

function repartir(total, pesos) {
    const soma = pesos.reduce((a, b) => a + b, 0)
    let acumulado = 0
    let entregue = 0
    return pesos.map(peso => {
        acumulado += peso
        const parte = Math.round(total * acumulado / soma) - entregue
        entregue += parte
        return parte
    })
}

async function conectar() {
    const conexao = await mysql.createConnection({
        host: process.env.DB_HOST,
        port: process.env.DB_PORT || 3306,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
        ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
        timezone: '-03:00'
    })
    await conexao.query("SET time_zone = '-03:00'")
    return conexao
}

async function buscarEstacoes(db) {
    const encontradas = []
    for (const estacao of ESTACOES) {
        const [linhas] = await db.query('SELECT id, api_key, capacity_alert_threshold FROM tenants WHERE name = ?', [estacao.nome])
        if (linhas.length !== 1) throw new Error(`não achei a estação "${estacao.nome}"`)
        encontradas.push({ ...estacao, id: linhas[0].id, chave: linhas[0].api_key, limiteAtual: linhas[0].capacity_alert_threshold })
    }
    return encontradas
}

async function limpar(db, estacao) {
    const [cameras] = await db.query("SELECT id FROM cameras WHERE tenant_id = ? AND camera_id LIKE 'DEMO-%'", [estacao.id])
    const ids = cameras.map(c => c.id)

    if (ids.length) {
        for (const tabela of ['daily_counts', 'hourly_counts', 'people_count_events', 'raw_payloads', 'camera_alerts']) {
            await db.query(`DELETE FROM ${tabela} WHERE camera_id IN (?)`, [ids])
        }
        await db.query('DELETE FROM cameras WHERE id IN (?)', [ids])
        await db.query('UPDATE tenants SET capacity_alert_threshold = NULL, capacity_alert_sent_at = NULL WHERE id = ? AND capacity_alert_threshold = ?', [estacao.id, estacao.limite])
    }

    await db.query('DELETE FROM zones WHERE tenant_id = ? AND description = ?', [estacao.id, MARCA])
    await db.query('DELETE FROM audit_log WHERE tenant_id = ? AND actor_email = ?', [estacao.id, AUTOR])
    return ids.length
}

function gerarLeituras(estacao, camera, agora) {
    const meiaNoite = new Date(agora).setHours(0, 0, 0, 0)
    const decorrido = agora - meiaNoite
    const atraso = camera.falha ? 50 * MIN : 0
    const leituras = []

    const horarios = []
    for (let t = 0; t < decorrido - atraso - MIN; t += 10 * MIN) horarios.push(t)
    horarios.push(Math.max(0, decorrido - atraso - MIN))

    const entradasDaCamera = repartir(estacao.entradas, CAMERAS.map(c => c.in))[CAMERAS.indexOf(camera)]
    const saidasDaCamera = repartir(estacao.saidas, CAMERAS.map(c => c.out))[CAMERAS.indexOf(camera)]

    function diaNoMesmoRitmo(dia, variacao) {
        const pesos = horarios.map(t => curva(new Date(meiaNoite + t).getHours()))
        const entradas = repartir(Math.round(entradasDaCamera * variacao), pesos)
        const saidas = repartir(Math.round(saidasDaCamera * variacao), pesos)
        horarios.forEach((t, i) => leituras.push([dia + t, entradas[i], saidas[i]]))
    }

    function periodoComum(dia, aPartirDe) {
        for (let t = aPartirDe; t < 1440 * MIN; t += 10 * MIN) {
            const data = new Date(dia + t)
            const semana = data.getDay()
            const fator = curva(data.getHours()) * ([0, 6].includes(semana) ? 0.45 : semana === 5 ? 1.15 : 1) * estacao.escala
            leituras.push([dia + t, Math.round(22 * fator * camera.ritmoIn * ruido()), Math.round(22 * fator * camera.ritmoOut * ruido())])
        }
    }

    for (let d = DIAS_DE_HISTORICO; d >= 1; d--) {
        const dia = meiaNoite - d * 1440 * MIN
        if (d % 7 === 0 && d <= 28) {
            diaNoMesmoRitmo(dia, 0.98 + Math.random() * 0.04)
            periodoComum(dia, Math.ceil(decorrido / (10 * MIN)) * 10 * MIN)
        } else {
            periodoComum(dia, 0)
        }
    }

    diaNoMesmoRitmo(meiaNoite, 1)
    return leituras
}

async function carregar(db, estacao) {
    const [reais] = await db.query("SELECT COUNT(*) AS total FROM cameras WHERE tenant_id = ? AND camera_id NOT LIKE 'DEMO-%'", [estacao.id])
    if (reais[0].total > 0) throw new Error(`"${estacao.nome}" já tem câmeras de verdade, não vou misturar`)

    await limpar(db, estacao)
    const [[{ agora: agoraBanco }]] = await db.query('SELECT NOW() AS agora')
    const agora = new Date(agoraBanco).getTime()

    const zonas = {}
    for (const nome of [...new Set(CAMERAS.map(c => c.zona))]) {
        const [z] = await db.query('INSERT INTO zones (tenant_id, name, description) VALUES (?, ?, ?)', [estacao.id, nome, MARCA])
        zonas[nome] = z.insertId
    }

    const cameras = []
    for (const camera of CAMERAS) {
        const [criada] = await db.query(
            'INSERT INTO cameras (tenant_id, camera_id, name, location, enabled, zone_id, created_at) VALUES (?, ?, ?, ?, TRUE, ?, ?)',
            [estacao.id, `DEMO-${camera.codigo}-T${estacao.id}`, camera.nome, `demo-${estacao.id}-${camera.codigo}`, zonas[camera.zona], new Date(agora - 45 * 1440 * MIN)]
        )
        cameras.push({ ...camera, id: criada.insertId })

        if (camera.falha) {
            await db.query('UPDATE cameras SET last_alert_sent_at = NOW() WHERE id = ?', [criada.insertId])
        }

        const linhas = gerarLeituras(estacao, camera, agora).map(([quando, entradas, saidas]) => [
            criada.insertId,
            estacao.id,
            JSON.stringify({ Device_ID: `DEMO-${camera.codigo}-T${estacao.id}`, Data: [{ CountingInfo: [{ In: entradas, Out: saidas }] }] }),
            new Date(quando)
        ])
        for (let i = 0; i < linhas.length; i += 600) {
            await db.query('INSERT INTO raw_payloads (camera_id, tenant_id, raw_json, received_at) VALUES ?', [linhas.slice(i, i + 600)])
        }
        console.log(`  ${camera.nome}: ${linhas.length} leituras`)
    }

    const quedas = [[1, 1640, 45], [2, 4410, 150], [0, 8670, 25], [2, 13260, 360], [1, 20220, 40], [3, 26400, 80], [2, 33320, 20], [3, 50, null]]
    for (const [indice, haMinutos, duracao] of quedas) {
        const camera = cameras[indice]
        const inicio = agora - haMinutos * MIN
        await db.query("INSERT INTO camera_alerts (tenant_id, camera_id, camera_name, type, created_at) VALUES (?, ?, ?, 'OFFLINE', ?)",
            [estacao.id, camera.id, camera.nome, new Date(inicio)])
        if (duracao !== null) {
            await db.query("INSERT INTO camera_alerts (tenant_id, camera_id, camera_name, type, read_at, created_at) VALUES (?, ?, ?, 'ONLINE', NOW(), ?)",
                [estacao.id, camera.id, camera.nome, new Date(inicio + duracao * MIN)])
        }
    }

    const acoes = [
        ['invite', 'joao.silva@demo.example', 'Convite como Admin', 18],
        ['registration_approved', 'ana.souza@demo.example', 'Cadastro aprovado como Operador', 12],
        ['role_change', 'joao.silva@demo.example', 'Permissão alterada de Admin para Operador', 8],
        ['registration_rejected', 'pedro.santos@demo.example', 'Cadastro rejeitado', 5],
        ['remove', 'ana.souza@demo.example', 'Acesso removido', 2]
    ]
    for (const [acao, alvo, detalhes, diasAtras] of acoes) {
        await db.query('INSERT INTO audit_log (tenant_id, actor_email, action, target_email, details, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [estacao.id, AUTOR, acao, alvo, detalhes, new Date(agora - diasAtras * 1440 * MIN)])
    }

    if (estacao.limiteAtual === null) {
        await db.query('UPDATE tenants SET capacity_alert_threshold = ? WHERE id = ?', [estacao.limite, estacao.id])
    }
}

async function enviarLeitura(estacao, camera, entradas, saidas) {
    const resposta = await fetch(`${url}/vivotek/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': estacao.chave },
        body: JSON.stringify({
            Device_ID: `DEMO-${camera.codigo}-T${estacao.id}`,
            Data: [{ CountingInfo: [{ In: entradas, Out: saidas }] }]
        })
    })
    if (!resposta.ok) throw new Error(`resposta ${resposta.status}`)
}

const sortear = (maximo) => Math.floor(Math.random() * (Math.round(maximo) + 1))

async function manterOnline(estacoes) {
    console.log('Câmeras enviando por POST a cada minuto. Deixe esta janela aberta durante a demonstração (Ctrl+C para parar).')

    for (let i = 0; i < rodadas; i++) {
        const hora = new Date().toLocaleTimeString('pt-BR')

        for (const estacao of estacoes) {
            try {
                let entraram = 0
                let sairam = 0
                const ativas = CAMERAS.filter(c => !c.falha)

                for (const camera of ativas) {
                    const entradas = tem('parado') ? 0 : sortear(5 * camera.ritmoIn * estacao.escala)
                    const saidas = tem('parado') ? 0 : sortear(3 * camera.ritmoOut * estacao.escala)
                    await enviarLeitura(estacao, camera, entradas, saidas)
                    entraram += entradas
                    sairam += saidas
                }
                console.log(`${hora}  ${estacao.nome}: ${ativas.length} câmeras enviaram (+${entraram} entradas, +${sairam} saídas)`)
            } catch (err) {
                console.log(`${hora}  falhou (${err.message}). O sistema está ligado em ${url}?`)
            }
        }
        if (i + 1 < rodadas) await esperar(MIN)
    }
}

async function trazerDeVolta(estacoes) {
    for (const estacao of estacoes) {
        for (const camera of CAMERAS.filter(c => c.falha)) {
            await enviarLeitura(estacao, camera, 2, 1)
            console.log(`${estacao.nome}: ${camera.nome} voltou a enviar. Veja no sino e no histórico de alertas.`)
        }
    }
}

async function principal() {
    const db = await conectar()
    const estacoes = await buscarEstacoes(db)

    if (tem('limpar')) {
        for (const estacao of estacoes) {
            console.log(`${estacao.nome}: ${await limpar(db, estacao)} câmeras de demonstração removidas`)
        }
        await db.end()
        return
    }

    if (tem('voltar')) {
        await db.end()
        await trazerDeVolta(estacoes)
        return
    }

    if (!tem('sem-carga')) {
        for (const estacao of estacoes) {
            console.log(`Preparando ${estacao.nome}...`)
            await carregar(db, estacao)
        }
    }
    await db.end()

    if (!tem('so-carga')) await manterOnline(estacoes)
}

if (require.main === module) {
    principal().catch(err => {
        console.error('Não deu certo:', err.message)
        process.exit(1)
    })
}

module.exports = { ESTACOES, CAMERAS, gerarLeituras }
