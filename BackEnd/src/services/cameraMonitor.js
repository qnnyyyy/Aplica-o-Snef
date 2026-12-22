const cron = require('node-cron')
const { transporter, logoAttachment } = require('../utils/mailer')
const { situacaoDasCameras } = require('./silencio')

const OFFLINE_THRESHOLD_MINUTES = 15
const ALERT_COOLDOWN_HOURS = 6

function start(dbPromise) {
    cron.schedule('*/20 * * * *', async () => {
        try {
            // o SELECT 1 também evita que o banco do plano free desligue por inatividade
            await dbPromise.query('SELECT 1')
            await verificarCamerasOffline(dbPromise)
            await verificarCamerasSemContagem(dbPromise)
        } catch (err) {
            console.error('Erro no monitor de câmeras:', err.message)
        }
    })
}

async function verificarCamerasOffline(dbPromise) {
    const [offline] = await dbPromise.query(`
        SELECT c.id, c.name, c.tenant_id, c.last_alert_sent_at, MAX(rp.received_at) as last_seen
        FROM cameras c
        LEFT JOIN raw_payloads rp ON rp.camera_id = c.id
        WHERE c.enabled = TRUE AND c.camera_id NOT LIKE 'DEMO-%'
        GROUP BY c.id, c.name, c.tenant_id, c.last_alert_sent_at
        HAVING last_seen IS NULL OR last_seen < NOW() - INTERVAL ${OFFLINE_THRESHOLD_MINUTES} MINUTE
    `)

    const paraAlertar = offline.filter(c =>
        !c.last_alert_sent_at || (Date.now() - new Date(c.last_alert_sent_at).getTime()) > ALERT_COOLDOWN_HOURS * 3600000
    )

    if (paraAlertar.length === 0) return

    const porTenant = new Map()
    paraAlertar.forEach(c => {
        if (!porTenant.has(c.tenant_id)) porTenant.set(c.tenant_id, [])
        porTenant.get(c.tenant_id).push(c)
    })

    for (const [tenantId, cameras] of porTenant) {
        const [admins] = await dbPromise.query(
            "SELECT email, name FROM users WHERE tenant_id = ? AND role IN ('ADMIN', 'DONO') AND active = TRUE AND notify_cameras = TRUE",
            [tenantId]
        )

        if (admins.length > 0) {
            await enviarAlertaOffline(admins, cameras)
        }

        for (const camera of cameras) {
            await dbPromise.query(
                'INSERT INTO camera_alerts (tenant_id, camera_id, camera_name, type) VALUES (?, ?, ?, ?)',
                [tenantId, camera.id, camera.name || `Câmera #${camera.id}`, 'OFFLINE']
            )
        }

        await dbPromise.query(
            `UPDATE cameras SET last_alert_sent_at = NOW() WHERE id IN (${cameras.map(() => '?').join(',')})`,
            cameras.map(c => c.id)
        )
    }
}

async function verificarCamerasSemContagem(dbPromise) {
    const [tenants] = await dbPromise.query('SELECT id, name FROM tenants')

    for (const tenant of tenants) {
        const { paradas, retomadas } = await situacaoDasCameras(dbPromise, tenant.id)

        for (const camera of retomadas) {
            await dbPromise.query('UPDATE cameras SET silencio_desde = NULL WHERE id = ?', [camera.id])
        }

        const novas = paradas.filter(c => !c.jaAvisada)
        if (!novas.length) continue

        const [admins] = await dbPromise.query(
            "SELECT email, name FROM users WHERE tenant_id = ? AND role IN ('ADMIN', 'DONO') AND active = TRUE AND notify_cameras = TRUE",
            [tenant.id]
        )

        for (const admin of admins) {
            transporter.sendMail({
                from: process.env.MAIL_FROM,
                to: admin.email,
                subject: `Câmera sem contagem | ${tenant.name} | SNEF`,
                html: `
                <div style="background:#f4f7f9;padding:30px;font-family:Arial;text-align:center">
                    <div style="max-width:440px;background:#fff;border-radius:14px;padding:28px;margin:auto">
                        <img src="cid:snef-logo" alt="Groupe SNEF" style="max-width:130px;margin-bottom:16px">
                        <h2 style="color:#b36b00">Câmera ligada, mas sem contar</h2>
                        <p>Olá ${admin.name}, estas câmeras respondem normalmente, mas não registram passagens há várias horas:</p>
                        <ul style="text-align:left">${novas.map(c => `<li><strong>${c.name}</strong>: ${c.horas}h sem contar</li>`).join('')}</ul>
                        <p style="font-size:12px;color:#666">Vale conferir se algo está tapando a visão ou se a linha de contagem foi alterada.</p>
                    </div>
                </div>`,
                attachments: [logoAttachment()]
            }).catch(err => console.error('Erro ao avisar câmera sem contagem:', err.message))
        }

        for (const camera of novas) {
            await dbPromise.query('UPDATE cameras SET silencio_desde = NOW() WHERE id = ?', [camera.id])
        }
    }
}

async function enviarAlertaOffline(admins, cameras) {
    const lista = cameras.map(c => `<li>${c.name || `Câmera #${c.id}`}</li>`).join('')

    for (const admin of admins) {
        await transporter.sendMail({
            from: process.env.MAIL_FROM,
            to: admin.email,
            subject: 'Câmera(s) offline | SNEF',
            html: `
            <div style="background:#f4f2f8;padding:40px;font-family:Arial;text-align:center">
                <div style="max-width:420px;background:#fff;border-radius:14px;padding:30px;margin:auto">
                    <img src="cid:snef-logo" alt="Groupe SNEF" style="max-width:140px;margin-bottom:20px">
                    <h2 style="color:#b3261e">Câmera(s) sem sinal</h2>
                    <p>As câmeras abaixo não enviam dados há mais de ${OFFLINE_THRESHOLD_MINUTES} minutos:</p>
                    <ul style="text-align:left">${lista}</ul>
                </div>
            </div>`,
            attachments: [logoAttachment()]
        }).catch(err => console.error('Erro ao enviar alerta de câmera offline:', err.message))
    }
}

module.exports = { start }
