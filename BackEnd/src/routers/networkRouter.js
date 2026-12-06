const router = require('express').Router()
const tenantMiddleware = require('../tenantMiddleware')

const ENTRADAS = "IFNULL(SUM(CAST(raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED)), 0)"
const SAIDAS = "IFNULL(SUM(CAST(raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED)), 0)"
const ORDEM = { critico: 0, atencao: 1, ok: 2, sem_cameras: 3 }

function situacao(estacao) {
    if (estacao.cameras_total === 0) return 'sem_cameras'
    if ((estacao.capacity_percent ?? 0) >= 100 || estacao.cameras_online === 0) return 'critico'
    if ((estacao.capacity_percent ?? 0) >= 80 || estacao.cameras_online < estacao.cameras_total) return 'atencao'
    return 'ok'
}

module.exports = (dbPromise) => {
    router.get('/overview', tenantMiddleware, async (req, res) => {
        try {
            // só entram as estações em que o mesmo e-mail é dono ou admin
            const [contas] = await dbPromise.query(
                `SELECT u.id AS account_id, t.id, t.name, t.location, t.capacity_alert_threshold
                 FROM users atual
                 INNER JOIN users u ON u.email = atual.email AND u.active = TRUE AND u.role IN ('ADMIN', 'DONO')
                 INNER JOIN tenants t ON t.id = u.tenant_id
                 WHERE atual.id = ?
                 ORDER BY t.name`,
                [req.user.id]
            )

            if (contas.length === 0) {
                return res.status(403).json({ status: 'error', message: 'Apenas donos e administradores têm acesso à central' })
            }

            const ids = contas.map(c => c.id)

            const [horas] = await dbPromise.query(
                `SELECT tenant_id, HOUR(received_at) AS hora, ${ENTRADAS} AS entradas, ${SAIDAS} AS saidas
                 FROM raw_payloads
                 WHERE tenant_id IN (?) AND received_at >= CURDATE()
                 GROUP BY tenant_id, hora`,
                [ids]
            )

            const [semanaPassada] = await dbPromise.query(
                `SELECT tenant_id, ${ENTRADAS} + ${SAIDAS} AS total
                 FROM raw_payloads
                 WHERE tenant_id IN (?)
                 AND received_at >= CURDATE() - INTERVAL 7 DAY
                 AND received_at <= NOW() - INTERVAL 7 DAY
                 GROUP BY tenant_id`,
                [ids]
            )

            const [cameras] = await dbPromise.query(
                `SELECT c.tenant_id, c.id,
                        MAX(rp.received_at) >= NOW() - INTERVAL 15 MINUTE AS online
                 FROM cameras c
                 LEFT JOIN raw_payloads rp ON rp.camera_id = c.id AND rp.received_at >= NOW() - INTERVAL 1 DAY
                 WHERE c.enabled = TRUE AND c.tenant_id IN (?)
                 GROUP BY c.tenant_id, c.id`,
                [ids]
            )

            const estacoes = contas.map(conta => {
                const linhas = horas.filter(h => h.tenant_id === conta.id)
                const entradas = linhas.reduce((soma, l) => soma + Number(l.entradas), 0)
                const saidas = linhas.reduce((soma, l) => soma + Number(l.saidas), 0)
                const porHora = Array(24).fill(0)
                linhas.forEach(l => { porHora[l.hora] = Number(l.entradas) + Number(l.saidas) })

                const anterior = Number(semanaPassada.find(s => s.tenant_id === conta.id)?.total || 0)
                const daEstacao = cameras.filter(c => c.tenant_id === conta.id)
                const ocupacao = Math.max(0, entradas - saidas)
                const limite = conta.capacity_alert_threshold

                const estacao = {
                    account_id: conta.account_id,
                    name: conta.name,
                    location: conta.location,
                    current: conta.id === req.tenantId,
                    people_now: ocupacao,
                    total_in: entradas,
                    total_out: saidas,
                    capacity: limite,
                    capacity_percent: limite ? Math.round(ocupacao / limite * 100) : null,
                    versus_last_week: anterior > 0 ? Math.round((entradas + saidas - anterior) / anterior * 1000) / 10 : null,
                    cameras_total: daEstacao.length,
                    cameras_online: daEstacao.filter(c => Number(c.online) === 1).length,
                    hourly: porHora
                }
                estacao.status = situacao(estacao)
                return estacao
            })

            estacoes.sort((a, b) => ORDEM[a.status] - ORDEM[b.status] || b.people_now - a.people_now)

            const somar = campo => estacoes.reduce((soma, e) => soma + e[campo], 0)

            res.json({
                status: 'success',
                data: {
                    totals: {
                        stations: estacoes.length,
                        people_now: somar('people_now'),
                        total_in: somar('total_in'),
                        cameras_online: somar('cameras_online'),
                        cameras_total: somar('cameras_total'),
                        needing_attention: estacoes.filter(e => e.status === 'critico' || e.status === 'atencao').length
                    },
                    stations: estacoes
                }
            })
        } catch (err) {
            console.error('Erro em /network/overview:', err.message)
            res.status(500).json({ status: 'error', message: 'Erro ao montar a central da rede' })
        }
    })

    return router
}
