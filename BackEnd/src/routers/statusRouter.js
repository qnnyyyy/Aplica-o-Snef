const router = require('express').Router()
const tenantMiddleware = require('../tenantMiddleware')
const adminMiddleware = require('../adminMiddleware')
const { transporter } = require('../utils/mailer')
const { listarBackups } = require('../services/dbBackup')

const LIMITE_OFFLINE_MINUTOS = 15
const HORAS_SEM_BACKUP = 24
const iniciadoEm = new Date()

let emailCache = { em: 0, valor: null }

async function situacaoDoEmail() {
    if (!process.env.MAIL_HOST || !process.env.MAIL_USER) return 'nao_configurado'
    if (Date.now() - emailCache.em < 60000) return emailCache.valor

    const verificacao = transporter.verify().then(() => 'ok').catch(() => 'falha')
    const limite = new Promise(resolve => setTimeout(() => resolve('falha'), 4000))
    emailCache = { em: Date.now(), valor: await Promise.race([verificacao, limite]) }
    return emailCache.valor
}

function backupDaPrincipal(req) {
    const principal = Number(process.env.PLATFORM_TENANT_ID || 1)
    if ((req.user.role || '').toLowerCase() !== 'dono' || req.tenantId !== principal) return null

    const [ultimo] = listarBackups()
    return {
        last: ultimo ? ultimo.date : null,
        late: !ultimo || Date.now() - ultimo.date.getTime() > HORAS_SEM_BACKUP * 3600000
    }
}

module.exports = (dbPromise) => {
    router.get('/', tenantMiddleware, adminMiddleware, async (req, res) => {
        try {
            const inicio = Date.now()
            await dbPromise.query('SELECT 1')
            const latencia = Date.now() - inicio

            const [cameras] = await dbPromise.query(
                `SELECT c.id,
                        MAX(rp.received_at) >= NOW() - INTERVAL ${LIMITE_OFFLINE_MINUTOS} MINUTE AS online,
                        MAX(rp.received_at) AS ultimo
                 FROM cameras c
                 LEFT JOIN raw_payloads rp ON rp.camera_id = c.id
                 WHERE c.enabled = TRUE AND c.tenant_id = ?
                 GROUP BY c.id`,
                [req.tenantId]
            )

            const [[alertas]] = await dbPromise.query(
                'SELECT COUNT(*) AS total FROM camera_alerts WHERE tenant_id = ? AND read_at IS NULL',
                [req.tenantId]
            )

            const ultimaLeitura = cameras.reduce((maior, c) => (c.ultimo && (!maior || c.ultimo > maior) ? c.ultimo : maior), null)
            const online = cameras.filter(c => Number(c.online) === 1).length
            const email = await situacaoDoEmail()
            const backup = backupDaPrincipal(req)

            const atencao = online < cameras.length || email !== 'ok' || (backup && backup.late)

            res.json({
                status: 'success',
                data: {
                    overall: atencao ? 'attention' : 'ok',
                    server: { started_at: iniciadoEm, uptime_seconds: Math.round(process.uptime()) },
                    database: { ok: true, latency_ms: latencia },
                    cameras: { total: cameras.length, online, offline: cameras.length - online, last_data_at: ultimaLeitura },
                    unread_alerts: alertas.total,
                    email,
                    backup
                }
            })
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'Erro ao consultar a situação do sistema' })
        }
    })

    return router
}
