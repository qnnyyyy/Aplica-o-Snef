require('dotenv').config()
const express = require('express')
const mysql = require('mysql2')
const cors = require('cors')
const helmet = require('helmet')
const { criarLimitador } = require('./limitador')
const path = require('path')
const fs = require('fs')
const os = require('os')

const app = express()

const FUSO_BRASILIA = '-03:00'

const db = mysql.createPool({
    timezone: FUSO_BRASILIA,
    host: process.env.DB_HOST,
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
})

db.on('connection', (conexao) => {
    conexao.query(`SET time_zone = '${FUSO_BRASILIA}'`)
})

const dbPromise = db.promise()
require('./sessao').configurar(dbPromise)

app.use(helmet({ contentSecurityPolicy: false }))

app.use(cors({
    origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map(o => o.trim()) : false,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization']
}))

app.use(express.json({ limit: '1mb' }))

app.use('/api', criarLimitador({ janelaMs: 60000, maximo: 600, mensagem: 'Muitas requisições em pouco tempo. Aguarde um instante.' }))
app.use('/api/auth/login', criarLimitador({ janelaMs: 15 * 60000, maximo: 60, mensagem: 'Muitas tentativas de login deste endereço. Tente novamente em alguns minutos.' }))
app.use('/api/auth/forgot-password', criarLimitador({ janelaMs: 10 * 60000, maximo: 5, mensagem: 'Muitos pedidos de nova senha. Tente novamente em alguns minutos.' }))
app.use(
    ['/api/auth/register', '/api/auth/request-registration', '/api/auth/register-owner-location'],
    criarLimitador({ janelaMs: 60 * 60000, maximo: 10, mensagem: 'Muitos cadastros deste endereço. Tente novamente mais tarde.' })
)

const pastaFrontend = path.resolve(__dirname, '..', '..', 'FrontEnd', 'frontend')
const frontendPath = fs.existsSync(path.join(pastaFrontend, 'dist')) ? path.join(pastaFrontend, 'dist') : pastaFrontend
app.use(express.static(frontendPath, { index: false }))

const apiRouter = require('./apiRouter')
app.use('/api', apiRouter(dbPromise))

const authRouter = require('./routers/authRouter')
app.use('/api/auth', authRouter(dbPromise))

const cameraRouter = require('./routers/cameraRouter')
app.use('/api/cameras', cameraRouter(dbPromise))

const zonaRouter = require('./routers/zonaRouter')
app.use('/api/zones', zonaRouter(dbPromise))

const stationRouter = require('./routers/stationRouter')
app.use('/api/stations', stationRouter(dbPromise))

const teamRouter = require('./routers/teamRouter')
app.use('/api/team', teamRouter(dbPromise))

const analyticsRouter = require('./routers/analyticsRouter')
app.use('/api/analytics', analyticsRouter(dbPromise))

const backupRouter = require('./routers/backupRouter')
app.use('/api/system/backups', backupRouter(dbPromise))

const statusRouter = require('./routers/statusRouter')
app.use('/api/system/status', statusRouter(dbPromise))

const ocorrenciasRouter = require('./routers/ocorrenciasRouter')
app.use('/api/ocorrencias', ocorrenciasRouter(dbPromise))

const conferenciasRouter = require('./routers/conferenciasRouter')
app.use('/api/conferencias', conferenciasRouter(dbPromise))

const networkRouter = require('./routers/networkRouter')
app.use('/api/network', networkRouter(dbPromise))

const cameraApiKeyMiddleware = require('./cameraApiKeyMiddleware')
const verifyCameraApiKey = cameraApiKeyMiddleware(dbPromise)

app.post('/vivotek/push', verifyCameraApiKey, async (req, res) => {
    const payload = req.body
    let tenantId = req.tenantId

    const cameraSerial =
        payload.Device_ID ||
        payload?.Source?.IPAddress ||
        'Desconhecido'

    try {
        const [rows] = await dbPromise.query(
            'SELECT id, zone_id, name, last_alert_sent_at FROM cameras WHERE camera_id = ? AND tenant_id = ?',
            [cameraSerial, tenantId]
        )

        let internalId
        let zoneId = null
        let wasAlerting = false
        let cameraName = null

        if (rows.length > 0) {
            internalId = rows[0].id
            zoneId = rows[0].zone_id
            wasAlerting = !!rows[0].last_alert_sent_at
            cameraName = rows[0].name
        } else {
            try {
                const [result] = await dbPromise.query(
                    'INSERT INTO cameras (camera_id, name, enabled, tenant_id) VALUES (?, ?, ?, ?)',
                    [cameraSerial, `Câmera ${cameraSerial}`, true, tenantId]
                )
                internalId = result.insertId
            } catch (err) {
                if (err.code === 'ER_DUP_ENTRY') {
                    const [existing] = await dbPromise.query(
                        'SELECT id, zone_id, tenant_id FROM cameras WHERE camera_id = ? AND tenant_id = ?',
                        [cameraSerial, tenantId]
                    )
                    internalId = existing[0].id
                    zoneId = existing[0].zone_id
                    tenantId = existing[0].tenant_id
                } else {
                    throw err
                }
            }
        }

        await dbPromise.query(
            'INSERT INTO raw_payloads (camera_id, tenant_id, raw_json) VALUES (?, ?, ?)',
            [internalId, tenantId, JSON.stringify(payload)]
        )

        if (wasAlerting) {
            await dbPromise.query('UPDATE cameras SET last_alert_sent_at = NULL WHERE id = ?', [internalId])
            await dbPromise.query(
                'INSERT INTO camera_alerts (tenant_id, camera_id, camera_name, type) VALUES (?, ?, ?, ?)',
                [tenantId, internalId, cameraName || `Câmera ${cameraSerial}`, 'ONLINE']
            )
        }

        const analyticData = payload.Analytic_Data

        if (Array.isArray(analyticData)) {
            for (const event of analyticData) {
                const eventTime = event.Timestamp || new Date()

                if (event.Direction_IN !== undefined) {
                    await dbPromise.query(
                        "INSERT INTO people_count_events (camera_id, zone_id, direction, count, event_time, tenant_id) VALUES (?, ?, 'IN', ?, ?, ?)",
                        [internalId, zoneId, event.Direction_IN, eventTime, tenantId]
                    )
                }

                if (event.Direction_OUT !== undefined) {
                    await dbPromise.query(
                        "INSERT INTO people_count_events (camera_id, zone_id, direction, count, event_time, tenant_id) VALUES (?, ?, 'OUT', ?, ?, ?)",
                        [internalId, zoneId, event.Direction_OUT, eventTime, tenantId]
                    )
                }
            }
        }

        res.sendStatus(200)
    } catch (err) {
        console.error('Erro ao processar push Vivotek:', err.message)
        res.status(500).send(err.message)
    }
})

app.get('/', (req, res) => {
    res.sendFile(path.join(frontendPath, 'home.html'))
})

const PORT = Number(process.env.PORT) || 3000

function enderecosDaRede() {
    return Object.values(os.networkInterfaces())
        .flat()
        .filter(i => i.family === 'IPv4' && !i.internal)
        .map(i => i.address)
}
app.listen(PORT, '0.0.0.0', async () => {
    try {
        await dbPromise.query('SELECT 1')
        await require('./services/migracoes').garantirColunas(dbPromise)
        console.log(`Servidor rodando em http://localhost:${PORT}`)
        enderecosDaRede().forEach(endereco => console.log(`Na rede, acesse: http://${endereco}:${PORT}`))
        console.log(`Banco de dados conectado com sucesso`)

        require('./services/cameraMonitor').start(dbPromise)
        require('./services/reportScheduler').start(dbPromise)
        require('./services/auditDigest').start(dbPromise)
        require('./services/dataRetention').start(dbPromise)
        require('./services/cameraActivityReport').start(dbPromise)
        require('./services/dbBackup').start(dbPromise)
        require('./services/resumoDiario').start(dbPromise)
        require('./services/coletorHikvision').start(dbPromise)
    } catch (e) {
        if (!process.env.DB_HOST) console.error('Arquivo .env não encontrado na pasta BackEnd.')
        console.error('Erro crítico ao iniciar:', e.message || e.code)
        process.exit(1)
    }
})
