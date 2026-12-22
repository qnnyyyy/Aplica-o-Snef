const PADRAO = { horas: 3, de: 6, ate: 22 }

const ENTRADAS = "IFNULL(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED), 0)"
const SAIDAS = "IFNULL(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED), 0)"

async function ajustes(dbPromise, tenantId) {
    const [linhas] = await dbPromise.query(
        'SELECT silencio_horas AS horas, silencio_de AS de, silencio_ate AS ate FROM tenants WHERE id = ?',
        [tenantId]
    )
    return linhas[0] || PADRAO
}

async function situacaoDasCameras(dbPromise, tenantId) {
    const config = await ajustes(dbPromise, tenantId)
    if (!config.horas) return { config, paradas: [], retomadas: [] }

    const [[relogio]] = await dbPromise.query('SELECT HOUR(NOW()) AS hora')
    const inicio = `${String(config.de).padStart(2, '0')}:00:00`

    const [cameras] = await dbPromise.query(
        `SELECT c.id, c.name, c.silencio_desde,
                MAX(rp.received_at) >= NOW() - INTERVAL 15 MINUTE AS online,
                MAX(CASE WHEN ${ENTRADAS} + ${SAIDAS} > 0 THEN rp.received_at END) AS ultima,
                TIMESTAMPDIFF(MINUTE, GREATEST(
                    IFNULL(MAX(CASE WHEN ${ENTRADAS} + ${SAIDAS} > 0 THEN rp.received_at END), '2000-01-01'),
                    CONCAT(CURDATE(), ' ', ?)
                ), NOW()) AS minutos
         FROM cameras c
         LEFT JOIN raw_payloads rp ON rp.camera_id = c.id AND rp.received_at >= NOW() - INTERVAL 7 DAY
         WHERE c.tenant_id = ? AND c.enabled = TRUE AND LOWER(c.camera_id) NOT LIKE 'demo-%'
         GROUP BY c.id, c.name, c.silencio_desde`,
        [inicio, tenantId]
    )

    const noHorario = relogio.hora >= config.de && relogio.hora < config.ate
    const paradas = []
    const retomadas = []

    for (const camera of cameras) {
        if (camera.silencio_desde && camera.ultima && new Date(camera.ultima) > new Date(camera.silencio_desde)) {
            retomadas.push(camera)
            continue
        }

        if (noHorario && Number(camera.online) === 1 && camera.minutos >= config.horas * 60) {
            paradas.push({
                id: camera.id,
                name: camera.name,
                horas: Math.floor(camera.minutos / 60),
                jaAvisada: !!camera.silencio_desde
            })
        }
    }

    return { config, paradas, retomadas }
}

module.exports = { PADRAO, ajustes, situacaoDasCameras }
