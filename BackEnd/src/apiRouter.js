const express = require('express');
const router = express.Router();
const crypto = require('crypto');

const { autenticar: simpleAuthMiddleware } = require('./sessao');
const { ajustes, situacaoDasCameras } = require('./services/silencio');
const resumoDiario = require('./services/resumoDiario');

// o sinal de vida das Hikvision é uma linha zerada, que não precisa aparecer nas listas
const SEM_SINAL_VAZIO = "NOT (IFNULL(rp.raw_json->>'$.Source', '') = 'hikvision' AND rp.raw_json->>'$.Data[0].CountingInfo[0].In' = '0' AND rp.raw_json->>'$.Data[0].CountingInfo[0].Out' = '0')";

module.exports = (dbPromise) => {
    global.dbPromise = dbPromise;

    router.get('/dashboard', simpleAuthMiddleware, async (req, res) => {
        try {
            const { camera_id } = req.query;
            let params = [req.tenantId];
            let filter = "";
            
            if (camera_id && camera_id !== 'all' && camera_id !== '') {
                filter = " AND rp.camera_id = ?";
                params.push(camera_id);
            }

            const [cameras] = await dbPromise.query(
                'SELECT id, name FROM cameras WHERE enabled = TRUE AND tenant_id = ? ORDER BY name',
                [req.tenantId]
            );

            const [totais] = await dbPromise.query(`
                SELECT 
                    IFNULL(SUM(CAST(raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED)), 0) AS totalIn,
                    IFNULL(SUM(CAST(raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED)), 0) AS totalOut
                FROM raw_payloads rp
                WHERE DATE(rp.received_at) = CURDATE()
                AND rp.tenant_id = ?
                ${filter}`, params);

            const [eventos] = await dbPromise.query(`
                SELECT 
                    rp.received_at AS event_time,
                    c.name AS camera,
                    CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED) AS total_in,
                    CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED) AS total_out
                FROM raw_payloads rp
                INNER JOIN cameras c ON rp.camera_id = c.id AND c.tenant_id = ?
                WHERE DATE(rp.received_at) = CURDATE() 
                AND rp.tenant_id = ?
                ${filter}
                AND ${SEM_SINAL_VAZIO}
                ORDER BY rp.received_at DESC LIMIT 100`, [req.tenantId, req.tenantId, ...(filter ? [camera_id] : [])]);

            const [status] = await dbPromise.query(`
                SELECT
                    c.id,
                    c.name,
                    MAX(rp.received_at) as last_seen,
                    CASE
                        WHEN MAX(rp.received_at) >= NOW() - INTERVAL 15 MINUTE THEN 'online'
                        ELSE 'offline'
                    END as status
                FROM cameras c
                LEFT JOIN raw_payloads rp ON c.id = rp.camera_id AND rp.tenant_id = c.tenant_id
                WHERE c.enabled = TRUE
                AND c.tenant_id = ?
                GROUP BY c.id, c.name`, [req.tenantId]);

            const [hourly] = await dbPromise.query(`
                SELECT
                    HOUR(rp.received_at) AS hora,
                    IFNULL(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED)), 0) AS totalIn,
                    IFNULL(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED)), 0) AS totalOut
                FROM raw_payloads rp
                WHERE DATE(rp.received_at) = CURDATE()
                AND rp.tenant_id = ?
                ${filter}
                GROUP BY HOUR(rp.received_at)
                ORDER BY hora`, params);

            const { paradas } = await situacaoDasCameras(dbPromise, req.tenantId);
            const [ocorrencias] = await dbPromise.query(
                'SELECT tipo, texto FROM ocorrencias WHERE tenant_id = ? AND dia = CURDATE() ORDER BY id DESC',
                [req.tenantId]
            );

            res.json({
                status: 'success',
                data: {
                    totalIn: totais[0].totalIn || 0,
                    totalOut: totais[0].totalOut || 0,
                    latestEvents: eventos,
                    cameraStatus: status,
                    availableCameras: cameras,
                    hourlySeries: hourly,
                    semContagem: paradas,
                    ocorrenciasHoje: ocorrencias
                }
            });
        } catch (err) { 
            console.error('Erro no Dashboard:', err);
            res.status(500).json({ status: 'error', message: err.message }); 
        }
    });

    router.get('/reports', simpleAuthMiddleware, async (req, res) => {
        const { dateStart, dateEnd, timeStart, timeEnd, zone, camera } = req.query;

        try {
            let conditions = [];
            let params = [];

            conditions.push('rp.tenant_id = ?');
            params.push(req.tenantId);

            if (dateStart && dateStart.trim() !== '') {
                conditions.push('rp.received_at >= ?');
                params.push(`${dateStart} 00:00:00`);
            }

            if (dateEnd && dateEnd.trim() !== '') {
                conditions.push('rp.received_at <= ?');
                params.push(`${dateEnd} 23:59:59`);
            }

            const de = timeStart && timeStart.trim() !== '' ? `${timeStart}:00` : null;
            const ate = timeEnd && timeEnd.trim() !== '' ? `${timeEnd}:59` : null;

            if (de && ate && timeStart > timeEnd) {
                conditions.push('(TIME(rp.received_at) >= ? OR TIME(rp.received_at) <= ?)');
                params.push(de, ate);
            } else {
                if (de) {
                    conditions.push('TIME(rp.received_at) >= ?');
                    params.push(de);
                }
                if (ate) {
                    conditions.push('TIME(rp.received_at) <= ?');
                    params.push(ate);
                }
            }

            if (zone && zone !== "") {
                conditions.push('c.zone_id = ?');
                params.push(zone);
            }

            if (camera && camera !== "" && camera !== "all") {
                conditions.push('c.id = ?');
                params.push(camera);
            }

            conditions.push(SEM_SINAL_VAZIO);

            const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : 'WHERE 1=1';

            const query = `
                SELECT
                    CAST(DATE_FORMAT(rp.received_at, '%Y-%m-%d %H:00:00') AS DATETIME) AS event_time,
                    c.name AS camera_friendly_name,
                    c.camera_id AS camera_serial,
                    IFNULL(z.name, 'Geral') AS zone,
                    c.local_instalacao AS local,
                    CAST(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED)) AS UNSIGNED) AS total_in,
                    CAST(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED)) AS UNSIGNED) AS total_out
                FROM raw_payloads rp
                INNER JOIN cameras c ON rp.camera_id = c.id AND c.tenant_id = ?
                LEFT JOIN zones z ON c.zone_id = z.id AND z.tenant_id = ?
                ${whereClause}
                GROUP BY event_time, c.id, c.name, c.camera_id, z.name, c.local_instalacao
                HAVING total_in + total_out > 0
                ORDER BY event_time DESC, c.name
            `;

            const queryParams = [req.tenantId, req.tenantId, ...params];

            const [rows] = await dbPromise.query(query, queryParams);
            res.json({ status: 'success', data: { details: rows } });
        } catch (err) {
            console.error("Erro SQL no Relatório:", err.message);
            res.status(500).json({ status: 'error', message: 'Erro ao gerar relatório: ' + err.message });
        }
    });

    router.get('/reports/filters', simpleAuthMiddleware, async (req, res) => {
        try {
            const [zones] = await dbPromise.query(
                'SELECT id, name FROM zones WHERE tenant_id = ? ORDER BY name',
                [req.tenantId]
            );
            const [cameras] = await dbPromise.query(
                'SELECT id, name, camera_id, zone_id FROM cameras WHERE enabled = TRUE AND tenant_id = ? ORDER BY name', 
                [req.tenantId]
            );
            res.json({ status: 'success', data: { zones, cameras } });
        } catch (err) {
            console.error('Erro em /reports/filters:', err);
            res.status(500).json({ status: 'error', message: err.message });
        }
    });

    router.get('/tenant-info', simpleAuthMiddleware, async (req, res) => {
        try {
            const role = (req.user.role || '').toLowerCase();
            const isAdmin = role === 'admin' || role === 'dono';

            const [tenant] = await dbPromise.query(
                `SELECT id, name, location${isAdmin ? ', api_key' : ''} FROM tenants WHERE id = ?`,
                [req.tenantId]
            );

            const [stats] = await dbPromise.query(`
                SELECT
                    (SELECT COUNT(*) FROM cameras WHERE tenant_id = ?) as total_cameras,
                    (SELECT COUNT(*) FROM users WHERE tenant_id = ? AND active = TRUE) as total_users,
                    (SELECT COUNT(*) FROM zones WHERE tenant_id = ?) as total_zones
            `, [req.tenantId, req.tenantId, req.tenantId]);

            res.json({
                status: 'success',
                data: {
                    silencio: await ajustes(dbPromise, req.tenantId),
                    tenant: tenant[0] || { id: req.tenantId, name: 'Cliente Padrão' },
                    stats: stats[0]
                }
            });
        } catch (err) {
            console.error('Erro em /tenant-info:', err);
            res.status(500).json({ status: 'error', message: err.message });
        }
    });

    router.post('/tenant-info/regenerate-key', simpleAuthMiddleware, async (req, res) => {
        const role = (req.user.role || '').toLowerCase();
        if (role !== 'admin' && role !== 'dono') {
            return res.status(403).json({ status: 'error', message: 'Apenas admins podem gerar uma nova chave' });
        }

        try {
            const newKey = crypto.randomBytes(20).toString('hex');
            await dbPromise.query('UPDATE tenants SET api_key = ? WHERE id = ?', [newKey, req.tenantId]);
            res.json({ status: 'success', data: { api_key: newKey } });
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'Erro ao gerar nova chave' });
        }
    });

    router.put('/tenant-info/silencio', simpleAuthMiddleware, async (req, res) => {
        if (!['admin', 'dono'].includes(req.user.role)) {
            return res.status(403).json({ status: 'error', message: 'Apenas admins podem alterar essas configurações' });
        }

        const { horas, de, ate } = req.body;
        const inteiro = (n, minimo, maximo) => Number.isInteger(n) && n >= minimo && n <= maximo;

        if (!inteiro(horas, 0, 24) || !inteiro(de, 0, 23) || !inteiro(ate, 1, 24) || de >= ate) {
            return res.status(400).json({ status: 'error', message: 'Confira as horas: o início precisa ser antes do fim' });
        }

        try {
            await dbPromise.query(
                'UPDATE tenants SET silencio_horas = ?, silencio_de = ?, silencio_ate = ? WHERE id = ?',
                [horas, de, ate, req.tenantId]
            );
            res.json({ status: 'success' });
        } catch {
            res.status(500).json({ status: 'error', message: 'Erro ao salvar configurações' });
        }
    });

    router.post('/resumo-diario/enviar', simpleAuthMiddleware, async (req, res) => {
        try {
            const [[usuario]] = await dbPromise.query('SELECT name, email FROM users WHERE id = ?', [req.user.id]);
            await resumoDiario.enviar(dbPromise, req.tenantId, [usuario]);
            res.json({ status: 'success', data: { email: usuario.email } });
        } catch (err) {
            console.error('Erro ao enviar o resumo do dia:', err.message);
            res.status(500).json({ status: 'error', message: 'Não foi possível enviar o e-mail' });
        }
    });

    router.get('/notifications', simpleAuthMiddleware, async (req, res) => {
        try {
            const [rows] = await dbPromise.query(
                `SELECT id, camera_name, type, created_at
                 FROM camera_alerts
                 WHERE tenant_id = ? AND read_at IS NULL
                 ORDER BY created_at DESC
                 LIMIT 20`,
                [req.tenantId]
            );
            res.json({ status: 'success', data: rows });
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'Erro ao buscar notificações' });
        }
    });

    router.post('/notifications/mark-read', simpleAuthMiddleware, async (req, res) => {
        try {
            await dbPromise.query(
                'UPDATE camera_alerts SET read_at = NOW() WHERE tenant_id = ? AND read_at IS NULL',
                [req.tenantId]
            );
            res.json({ status: 'success' });
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'Erro ao marcar notificações como lidas' });
        }
    });

    return router;
};