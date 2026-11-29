const router = require('express').Router()
const tenantMiddleware = require('../tenantMiddleware')

const LIMITE_OFFLINE_MINUTOS = 15
const PERIODOS_VALIDOS = [1, 7, 30]

function formatarData(date) {
    return date.toISOString().slice(0, 10)
}

function dataComDeslocamento(dataISO, dias) {
    const data = new Date(`${dataISO}T00:00:00Z`)
    data.setUTCDate(data.getUTCDate() - dias)
    return formatarData(data)
}

function minutosEntre(inicio, fim) {
    return Math.max(0, (fim - inicio) / 60000)
}

module.exports = (dbPromise) => {

    router.get('/camera-health', tenantMiddleware, async (req, res) => {
        const dias = PERIODOS_VALIDOS.includes(Number(req.query.days)) ? Number(req.query.days) : 7

        try {
            const [[{ agora: agoraBanco }]] = await dbPromise.query('SELECT NOW() AS agora')
            const agora = new Date(agoraBanco).getTime()
            const inicioPeriodo = agora - dias * 86400000

            const [cameras] = await dbPromise.query(
                `SELECT c.id, c.name, c.location, c.created_at, z.name AS zone_name
                 FROM cameras c
                 LEFT JOIN zones z ON z.id = c.zone_id
                 WHERE c.enabled = TRUE AND c.tenant_id = ?
                 ORDER BY c.name`,
                [req.tenantId]
            )

            const [ultimos] = await dbPromise.query(
                'SELECT camera_id, MAX(received_at) AS last_seen FROM raw_payloads WHERE tenant_id = ? GROUP BY camera_id',
                [req.tenantId]
            )

            const [janela] = await dbPromise.query(
                `SELECT camera_id, MIN(received_at) AS primeiro, MAX(received_at) AS ultimo
                 FROM raw_payloads
                 WHERE tenant_id = ? AND received_at >= ?
                 GROUP BY camera_id`,
                [req.tenantId, new Date(inicioPeriodo)]
            )

            const [lacunas] = await dbPromise.query(
                `SELECT camera_id, anterior, received_at FROM (
                    SELECT camera_id, received_at,
                           LAG(received_at) OVER (PARTITION BY camera_id ORDER BY received_at) AS anterior
                    FROM raw_payloads
                    WHERE tenant_id = ? AND received_at >= ?
                 ) t
                 WHERE anterior IS NOT NULL AND TIMESTAMPDIFF(MINUTE, anterior, received_at) > ${LIMITE_OFFLINE_MINUTOS}`,
                [req.tenantId, new Date(inicioPeriodo)]
            )

            const ultimoPorCamera = new Map(ultimos.map(u => [u.camera_id, new Date(u.last_seen).getTime()]))
            const janelaPorCamera = new Map(janela.map(j => [j.camera_id, { primeiro: new Date(j.primeiro).getTime(), ultimo: new Date(j.ultimo).getTime() }]))
            const lacunasPorCamera = new Map()
            for (const l of lacunas) {
                if (!lacunasPorCamera.has(l.camera_id)) lacunasPorCamera.set(l.camera_id, [])
                lacunasPorCamera.get(l.camera_id).push(minutosEntre(new Date(l.anterior).getTime(), new Date(l.received_at).getTime()))
            }

            const resultado = []

            for (const camera of cameras) {
                const inicioCamera = Math.max(inicioPeriodo, new Date(camera.created_at).getTime())
                const periodo = minutosEntre(inicioCamera, agora)
                if (periodo <= 0) continue

                const quedas = [...(lacunasPorCamera.get(camera.id) || [])]
                const visto = janelaPorCamera.get(camera.id)

                if (!visto) {
                    quedas.push(periodo)
                } else {
                    const inicial = minutosEntre(inicioCamera, visto.primeiro)
                    if (inicial > LIMITE_OFFLINE_MINUTOS) quedas.push(inicial)

                    const final = minutosEntre(visto.ultimo, agora)
                    if (final > LIMITE_OFFLINE_MINUTOS) quedas.push(final)
                }

                const tempoOffline = Math.min(periodo, quedas.reduce((soma, q) => soma + q, 0))
                const ultimoSinal = ultimoPorCamera.get(camera.id) || null
                const online = ultimoSinal !== null && minutosEntre(ultimoSinal, agora) <= LIMITE_OFFLINE_MINUTOS

                resultado.push({
                    id: camera.id,
                    name: camera.name,
                    zone: camera.zone_name || 'Geral',
                    location: camera.location,
                    uptime: Math.round((1 - tempoOffline / periodo) * 1000) / 10,
                    outages: quedas.length,
                    downtime_minutes: Math.round(tempoOffline),
                    longest_outage_minutes: Math.round(Math.max(0, ...quedas)),
                    status: online ? 'online' : 'offline',
                    last_seen: ultimoSinal ? new Date(ultimoSinal).toISOString() : null
                })
            }

            const mediaUptime = resultado.length
                ? Math.round(resultado.reduce((soma, c) => soma + c.uptime, 0) / resultado.length * 10) / 10
                : null

            res.json({
                status: 'success',
                data: {
                    days: dias,
                    summary: {
                        average_uptime: mediaUptime,
                        total: resultado.length,
                        online_now: resultado.filter(c => c.status === 'online').length,
                        outages: resultado.reduce((soma, c) => soma + c.outages, 0)
                    },
                    cameras: resultado
                }
            })
        } catch (err) {
            console.error('Erro em /analytics/camera-health:', err.message)
            res.status(500).json({ status: 'error', message: 'Erro ao calcular a saúde das câmeras' })
        }
    })

    router.get('/compare', tenantMiddleware, async (req, res) => {
        const { date, zone, camera } = req.query
        const modo = req.query.mode === 'day' ? 'day' : 'week'

        if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
            return res.status(400).json({ status: 'error', message: 'Data inválida' })
        }

        const dataAnterior = dataComDeslocamento(date, modo === 'day' ? 1 : 7)

        try {
            const filtros = []
            const params = [req.tenantId, req.tenantId, date, dataAnterior]

            if (zone) {
                filtros.push('AND c.zone_id = ?')
                params.push(zone)
            }
            if (camera && camera !== 'all') {
                filtros.push('AND c.id = ?')
                params.push(camera)
            }

            const [linhas] = await dbPromise.query(
                `SELECT DATE_FORMAT(rp.received_at, '%Y-%m-%d') AS dia,
                        HOUR(rp.received_at) AS hora,
                        IFNULL(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED)), 0) AS total_in,
                        IFNULL(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED)), 0) AS total_out
                 FROM raw_payloads rp
                 INNER JOIN cameras c ON c.id = rp.camera_id AND c.tenant_id = ?
                 WHERE rp.tenant_id = ? AND DATE(rp.received_at) IN (?, ?)
                 ${filtros.join(' ')}
                 GROUP BY dia, hora`,
                params
            )

            const montar = (dia) => {
                const entradas = Array(24).fill(0)
                const saidas = Array(24).fill(0)
                for (const l of linhas.filter(x => x.dia === dia)) {
                    entradas[l.hora] = Number(l.total_in)
                    saidas[l.hora] = Number(l.total_out)
                }
                const movimento = entradas.map((v, i) => v + saidas[i])
                const total = movimento.reduce((a, b) => a + b, 0)
                const pico = total > 0 ? movimento.indexOf(Math.max(...movimento)) : null
                const topHoras = movimento
                    .map((valor, hora) => ({ hora, valor }))
                    .filter(h => h.valor > 0)
                    .sort((a, b) => b.valor - a.valor)
                    .slice(0, 3)

                return {
                    date: dia,
                    entradas,
                    saidas,
                    total_in: entradas.reduce((a, b) => a + b, 0),
                    total_out: saidas.reduce((a, b) => a + b, 0),
                    total,
                    peak_hour: pico,
                    top_hours: topHoras
                }
            }

            const atual = montar(date)
            const anterior = montar(dataAnterior)
            const variacao = anterior.total > 0
                ? Math.round(((atual.total - anterior.total) / anterior.total) * 1000) / 10
                : null

            res.json({ status: 'success', data: { mode: modo, current: atual, previous: anterior, variation: variacao } })
        } catch (err) {
            console.error('Erro em /analytics/compare:', err.message)
            res.status(500).json({ status: 'error', message: 'Erro ao gerar o comparativo' })
        }
    })

    router.get('/heatmap', tenantMiddleware, async (req, res) => {
        const semanas = [1, 4, 12].includes(Number(req.query.weeks)) ? Number(req.query.weeks) : 4
        const { zone, camera } = req.query

        try {
            const filtros = []
            const params = [req.tenantId, req.tenantId]

            if (zone) {
                filtros.push('AND c.zone_id = ?')
                params.push(zone)
            }
            if (camera && camera !== 'all') {
                filtros.push('AND c.id = ?')
                params.push(camera)
            }

            const origem = `FROM raw_payloads rp
                 INNER JOIN cameras c ON c.id = rp.camera_id AND c.tenant_id = ?
                 WHERE rp.tenant_id = ?
                 AND rp.received_at >= CURDATE() - INTERVAL ${semanas * 7} DAY
                 AND rp.received_at < CURDATE()
                 ${filtros.join(' ')}`

            const [somas] = await dbPromise.query(
                `SELECT DAYOFWEEK(rp.received_at) AS dia_semana,
                        HOUR(rp.received_at) AS hora,
                        IFNULL(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED)), 0)
                          + IFNULL(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED)), 0) AS total
                 ${origem}
                 GROUP BY dia_semana, hora`,
                params
            )

            const [dias] = await dbPromise.query(
                `SELECT DAYOFWEEK(dia) AS dia_semana, COUNT(*) AS quantidade
                 FROM (SELECT DISTINCT DATE(rp.received_at) AS dia ${origem}) d
                 GROUP BY DAYOFWEEK(dia)`,
                params
            )

            const diasPorSemana = new Map(dias.map(d => [d.dia_semana, Number(d.quantidade)]))
            const matriz = Array.from({ length: 7 }, () => Array(24).fill(0))

            for (const linha of somas) {
                const quantidade = diasPorSemana.get(linha.dia_semana) || 1
                matriz[linha.dia_semana - 1][linha.hora] = Math.round(Number(linha.total) / quantidade)
            }

            res.json({
                status: 'success',
                data: { weeks: semanas, matrix: matriz, max: Math.max(0, ...matriz.flat()) }
            })
        } catch (err) {
            console.error('Erro em /analytics/heatmap:', err.message)
            res.status(500).json({ status: 'error', message: 'Erro ao montar o mapa de calor' })
        }
    })

    router.get('/alert-history', tenantMiddleware, async (req, res) => {
        const dias = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30

        try {
            const [[{ agora }]] = await dbPromise.query('SELECT NOW() AS agora')
            const [eventos] = await dbPromise.query(
                `SELECT camera_id, camera_name, type, created_at
                 FROM camera_alerts
                 WHERE tenant_id = ? AND created_at >= NOW() - INTERVAL ${dias} DAY
                 ORDER BY created_at, id`,
                [req.tenantId]
            )

            const abertas = new Map()
            const quedas = []
            const duracao = (inicio, fim) => Math.max(0, Math.round((new Date(fim) - new Date(inicio)) / 60000))

            for (const evento of eventos) {
                const chave = evento.camera_id ?? evento.camera_name

                if (evento.type === 'OFFLINE') {
                    if (!abertas.has(chave)) abertas.set(chave, evento)
                } else if (abertas.has(chave)) {
                    const inicio = abertas.get(chave)
                    quedas.push({
                        camera: evento.camera_name || inicio.camera_name,
                        start: inicio.created_at,
                        end: evento.created_at,
                        minutes: duracao(inicio.created_at, evento.created_at)
                    })
                    abertas.delete(chave)
                }
            }

            for (const inicio of abertas.values()) {
                quedas.push({
                    camera: inicio.camera_name,
                    start: inicio.created_at,
                    end: null,
                    minutes: duracao(inicio.created_at, agora)
                })
            }

            quedas.sort((a, b) => new Date(b.start) - new Date(a.start))
            const resolvidas = quedas.filter(q => q.end)

            res.json({
                status: 'success',
                data: {
                    days: dias,
                    summary: {
                        total: quedas.length,
                        ongoing: quedas.length - resolvidas.length,
                        average_minutes: resolvidas.length
                            ? Math.round(resolvidas.reduce((soma, q) => soma + q.minutes, 0) / resolvidas.length)
                            : null
                    },
                    outages: quedas
                }
            })
        } catch (err) {
            console.error('Erro em /analytics/alert-history:', err.message)
            res.status(500).json({ status: 'error', message: 'Erro ao buscar o histórico de alertas' })
        }
    })

    const ENTRADAS = "IFNULL(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED)), 0)"
    const SAIDAS = "IFNULL(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED)), 0)"

    router.get('/forecast', tenantMiddleware, async (req, res) => {
        try {
            const [[relogio]] = await dbPromise.query('SELECT HOUR(NOW()) AS hora, DATE_FORMAT(CURDATE(), \'%Y-%m-%d\') AS hoje')

            const [linhas] = await dbPromise.query(
                `SELECT DATEDIFF(CURDATE(), DATE(rp.received_at)) AS dias_atras,
                        HOUR(rp.received_at) AS hora,
                        ${ENTRADAS} AS entradas,
                        ${SAIDAS} AS saidas
                 FROM raw_payloads rp
                 WHERE rp.tenant_id = ?
                 AND DATE(rp.received_at) IN (CURDATE(),
                     CURDATE() - INTERVAL 7 DAY, CURDATE() - INTERVAL 14 DAY,
                     CURDATE() - INTERVAL 21 DAY, CURDATE() - INTERVAL 28 DAY)
                 GROUP BY dias_atras, hora`,
                [req.tenantId]
            )

            const [tenant] = await dbPromise.query('SELECT capacity_alert_threshold FROM tenants WHERE id = ?', [req.tenantId])

            const semanas = new Set(linhas.filter(l => l.dias_atras > 0).map(l => l.dias_atras)).size
            const previstoEntradas = Array(24).fill(0)
            const previstoSaidas = Array(24).fill(0)
            const realEntradas = Array(24).fill(0)
            const realSaidas = Array(24).fill(0)

            for (const l of linhas) {
                if (Number(l.dias_atras) === 0) {
                    realEntradas[l.hora] = Number(l.entradas)
                    realSaidas[l.hora] = Number(l.saidas)
                } else {
                    previstoEntradas[l.hora] += Number(l.entradas) / semanas
                    previstoSaidas[l.hora] += Number(l.saidas) / semanas
                }
            }

            const previsto = previstoEntradas.map((v, h) => Math.round(v + previstoSaidas[h]))
            const realizado = realEntradas.map((v, h) => h <= relogio.hora ? v + realSaidas[h] : null)

            let acumulado = 0
            const lotacaoPrevista = previstoEntradas.map((v, h) => {
                acumulado = Math.max(0, acumulado + v - previstoSaidas[h])
                return Math.round(acumulado)
            })

            const somarAte = (lista) => lista.slice(0, relogio.hora).reduce((soma, v) => soma + (v || 0), 0)
            const esperadoAteAgora = somarAte(previsto)
            const feitoAteAgora = somarAte(realizado)
            const maiorLotacao = Math.max(...lotacaoPrevista)
            const maiorMovimento = Math.max(...previsto)

            res.json({
                status: 'success',
                data: {
                    date: relogio.hoje,
                    current_hour: relogio.hora,
                    weeks_used: semanas,
                    expected: previsto,
                    actual: realizado,
                    expected_occupancy: lotacaoPrevista,
                    expected_total: previsto.reduce((a, b) => a + b, 0),
                    actual_total: realizado.reduce((a, b) => a + (b || 0), 0),
                    deviation: esperadoAteAgora > 0
                        ? Math.round((feitoAteAgora - esperadoAteAgora) / esperadoAteAgora * 1000) / 10
                        : null,
                    peak_hour: maiorMovimento > 0 ? previsto.indexOf(maiorMovimento) : null,
                    max_occupancy: maiorLotacao,
                    max_occupancy_hour: maiorLotacao > 0 ? lotacaoPrevista.indexOf(maiorLotacao) : null,
                    capacity: tenant[0]?.capacity_alert_threshold || null
                }
            })
        } catch (err) {
            console.error('Erro em /analytics/forecast:', err.message)
            res.status(500).json({ status: 'error', message: 'Erro ao calcular a previsão' })
        }
    })

    router.get('/monthly', tenantMiddleware, async (req, res) => {
        const mes = req.query.month
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes || '')) {
            return res.status(400).json({ status: 'error', message: 'Mês inválido' })
        }

        const [ano, numero] = mes.split('-').map(Number)
        const inicio = `${mes}-01`
        const fim = formatarData(new Date(Date.UTC(ano, numero, 1)))
        const inicioAnterior = formatarData(new Date(Date.UTC(ano, numero - 2, 1)))

        try {
            const porDia = async (de, ate) => {
                const [linhas] = await dbPromise.query(
                    `SELECT DATE_FORMAT(rp.received_at, '%Y-%m-%d') AS dia, ${ENTRADAS} AS entradas, ${SAIDAS} AS saidas
                     FROM raw_payloads rp
                     WHERE rp.tenant_id = ? AND rp.received_at >= ? AND rp.received_at < ?
                     GROUP BY dia ORDER BY dia`,
                    [req.tenantId, de, ate]
                )
                return linhas.map(l => ({ day: l.dia, in: Number(l.entradas), out: Number(l.saidas) }))
            }

            const resumir = (dias) => {
                const entradas = dias.reduce((soma, d) => soma + d.in, 0)
                const saidas = dias.reduce((soma, d) => soma + d.out, 0)
                return {
                    total_in: entradas,
                    total_out: saidas,
                    days: dias.length,
                    daily_average: dias.length ? Math.round((entradas + saidas) / dias.length) : 0
                }
            }

            const diasDoMes = await porDia(inicio, fim)
            const diasAnteriores = await porDia(inicioAnterior, inicio)
            const atual = resumir(diasDoMes)
            const anterior = resumir(diasAnteriores)

            const [horas] = await dbPromise.query(
                `SELECT HOUR(rp.received_at) AS hora, ${ENTRADAS} + ${SAIDAS} AS total
                 FROM raw_payloads rp
                 WHERE rp.tenant_id = ? AND rp.received_at >= ? AND rp.received_at < ?
                 GROUP BY hora ORDER BY total DESC LIMIT 3`,
                [req.tenantId, inicio, fim]
            )

            const [eventos] = await dbPromise.query(
                `SELECT camera_id, camera_name, type, created_at
                 FROM camera_alerts
                 WHERE tenant_id = ? AND created_at >= ? AND created_at < ?
                 ORDER BY created_at, id`,
                [req.tenantId, inicio, fim]
            )

            const cameras = new Map()
            const abertas = new Map()
            for (const e of eventos) {
                const chave = e.camera_id ?? e.camera_name
                if (!cameras.has(chave)) cameras.set(chave, { name: e.camera_name, outages: 0, minutes: 0 })

                if (e.type === 'OFFLINE') {
                    if (!abertas.has(chave)) {
                        abertas.set(chave, new Date(e.created_at))
                        cameras.get(chave).outages += 1
                    }
                } else if (abertas.has(chave)) {
                    cameras.get(chave).minutes += Math.round((new Date(e.created_at) - abertas.get(chave)) / 60000)
                    abertas.delete(chave)
                }
            }

            const [tenant] = await dbPromise.query('SELECT name FROM tenants WHERE id = ?', [req.tenantId])
            const ordenados = [...diasDoMes].sort((a, b) => (b.in + b.out) - (a.in + a.out))

            res.json({
                status: 'success',
                data: {
                    month: mes,
                    station: tenant[0]?.name || 'SNEF',
                    current: atual,
                    previous: anterior,
                    variation: anterior.daily_average > 0
                        ? Math.round((atual.daily_average - anterior.daily_average) / anterior.daily_average * 1000) / 10
                        : null,
                    daily: diasDoMes,
                    busiest_days: ordenados.slice(0, 5),
                    peak_hours: horas.filter(h => Number(h.total) > 0).map(h => ({ hour: h.hora, total: Number(h.total) })),
                    cameras: [...cameras.values()].filter(c => c.outages > 0).sort((a, b) => b.minutes - a.minutes)
                }
            })
        } catch (err) {
            console.error('Erro em /analytics/monthly:', err.message)
            res.status(500).json({ status: 'error', message: 'Erro ao montar o relatório mensal' })
        }
    })

    return router
}
