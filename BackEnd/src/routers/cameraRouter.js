const express = require('express')
const router = express.Router()
const tenantMiddleware = require('../tenantMiddleware')
const adminMiddleware = require('../adminMiddleware')
const cameraCrypto = require('../utils/cameraCrypto')
const vivotekClient = require('../services/vivotekClient')
const hikvisionClient = require('../services/hikvisionClient')
const coletor = require('../services/coletorHikvision')
const gravador = require('../services/gravador')
const aoVivo = require('../services/aoVivo')
const jwt = require('jsonwebtoken')
const { spawn } = require('child_process')
const cameraApiKeyMiddleware = require('../cameraApiKeyMiddleware')

const ENDERECO_VALIDO = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/

const MARCAS = ['hikvision', 'vivotek']

const cliente = (camera) => camera.brand === 'hikvision' ? hikvisionClient : vivotekClient

function testarVideo(camera, senha) {
    const ffmpeg = gravador.localizarFfmpeg()
    if (!ffmpeg) return Promise.resolve({ ok: false, texto: 'FFmpeg não está instalado neste computador' })

    const tentar = (canal) => new Promise((resolver) => {
        const processo = spawn(ffmpeg, [
            '-hide_banner', '-loglevel', 'error', '-rtsp_transport', 'tcp',
            '-i', hikvisionClient.enderecoDeVideo(camera, senha, canal),
            '-t', '2', '-an', '-f', 'null', '-'
        ], { windowsHide: true, stdio: 'ignore' })
        const limite = setTimeout(() => processo.kill(), 15000)
        processo.on('error', () => resolver(false))
        processo.on('close', (codigo) => {
            clearTimeout(limite)
            resolver(codigo === 0)
        })
    })

    return tentar(102)
        .then(ok => ok || tentar(101))
        .then(ok => ok
            ? { ok: true, texto: 'Vídeo recebido, a gravação vai funcionar' }
            : { ok: false, texto: 'Não veio vídeo pela porta 554 (RTSP)' })
}

module.exports = (db) => {
    const verifyCameraApiKey = cameraApiKeyMiddleware(db)

    router.get('/', tenantMiddleware, async (req, res) => {
        try {
            const [rows] = await db.query(`
                SELECT
                    c.id,
                    c.camera_id,
                    c.name,
                    c.osd_text,
                    c.model,
                    c.brand,
                    c.camera_user,
                    c.location,
                    c.local_instalacao,
                    c.enabled,
                    c.zone_id,
                    z.name AS zone_name
                FROM cameras c
                LEFT JOIN zones z ON c.zone_id = z.id AND z.tenant_id = ?
                WHERE c.tenant_id = ?
                ORDER BY c.created_at DESC
            `, [req.tenantId, req.tenantId])
            res.json({ status: 'success', data: rows.map(c => ({ ...c, integracao: coletor.situacao(c.id) })) })
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'Erro ao buscar câmeras' })
        }
    })

    // passa pelo servidor pra não expor a senha da câmera no navegador
    router.get('/:id/snapshot', tenantMiddleware, async (req, res) => {
        try {
            const [rows] = await db.query(
                'SELECT id, brand, location, camera_user, camera_password_enc FROM cameras WHERE id = ? AND tenant_id = ?',
                [req.params.id, req.tenantId]
            )

            if (rows.length === 0) {
                return res.status(404).json({ status: 'error', message: 'Câmera não encontrada' })
            }

            const camera = rows[0]

            if (!camera.location) {
                return res.status(400).json({ status: 'error', message: 'Câmera sem IP configurado' })
            }

            const password = cameraCrypto.decrypt(camera.camera_password_enc)
            const { buffer, contentType } = await cliente(camera).fetchSnapshot(camera, password)

            res.set('Content-Type', contentType)
            res.set('Cache-Control', 'no-store')
            res.send(buffer)
        } catch (err) {
            res.status(502).json({ status: 'error', message: 'Câmera offline ou inacessível: ' + err.message })
        }
    })

    router.post('/testar', tenantMiddleware, adminMiddleware, async (req, res) => {
        const { id, location, camera_user, camera_password } = req.body

        if (!ENDERECO_VALIDO.test(location || '')) {
            return res.status(400).json({ status: 'error', message: 'IP inválido' })
        }

        try {
            let senha = camera_password

            if (!senha && id) {
                const [rows] = await db.query(
                    'SELECT camera_password_enc FROM cameras WHERE id = ? AND tenant_id = ? AND location = ?',
                    [id, req.tenantId, location]
                )
                senha = cameraCrypto.decrypt(rows[0]?.camera_password_enc)
            }

            const camera = { location, camera_user }
            const passos = []
            const verificar = async (nome, acao) => {
                try {
                    passos.push({ nome, ok: true, texto: await acao() })
                    return true
                } catch (err) {
                    passos.push({ nome, ok: false, texto: err.message })
                    return false
                }
            }

            const conectou = await verificar('Conexão', async () => {
                const aparelho = await hikvisionClient.dadosDoAparelho(camera, senha)
                return `Câmera ${aparelho.modelo} respondeu`
            })

            if (conectou) {
                await verificar('Imagem', async () => {
                    await hikvisionClient.fetchSnapshot(camera, senha)
                    return 'Imagem recebida'
                })

                try {
                    const total = await hikvisionClient.contagemDoDia(camera, senha)
                    passos.push({ nome: 'Contagem', ok: true, texto: `Hoje a câmera marca ${total.entradas} entradas e ${total.saidas} saídas` })
                } catch (err) {
                    passos.push({
                        nome: 'Contagem',
                        ok: !!err.semSuporte,
                        texto: err.semSuporte
                            ? 'Sem consulta do dia. A contagem chega em tempo real quando alguém cruzar a linha'
                            : err.message
                    })
                }

                passos.push({ nome: 'Gravação', ...await testarVideo(camera, senha) })
            }

            res.json({ status: 'success', data: passos })
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'Erro ao testar a câmera' })
        }
    })

    const diaDe = (data) => data.toLocaleDateString('sv-SE')

    router.get('/gravacoes', tenantMiddleware, adminMiddleware, async (req, res) => {
        try {
            const [cameras] = await db.query(
                "SELECT id, name FROM cameras WHERE tenant_id = ? AND brand = 'hikvision' ORDER BY name",
                [req.tenantId]
            )
            const escolhidas = cameras.filter(c => !req.query.camera || String(c.id) === req.query.camera)
            const trechos = escolhidas.flatMap(camera => gravador.listarTrechos(camera.id).map(t => ({ ...t, camera })))
            const dias = [...new Set(trechos.map(t => diaDe(t.inicio)))].sort().reverse()
            const dia = dias.includes(req.query.dia) ? req.query.dia : dias[0]
            const doDia = trechos.filter(t => diaDe(t.inicio) === dia).sort((a, b) => b.inicio - a.inicio)
            let contagens = []

            if (doDia.length) {
                const [linhas] = await db.query(
                    `SELECT camera_id, received_at,
                            CAST(raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED) AS entradas,
                            CAST(raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED) AS saidas
                     FROM raw_payloads
                     WHERE camera_id IN (?) AND tenant_id = ? AND received_at >= ? AND received_at < ?`,
                    [
                        escolhidas.map(c => c.id), req.tenantId,
                        new Date(doDia.at(-1).inicio.getTime() - 120000),
                        new Date(doDia[0].fim.getTime() + 60000)
                    ]
                )
                contagens = linhas
            }

            const passes = new Map(escolhidas.map(c => [c.id, jwt.sign({ purpose: 'video', camera: c.id }, process.env.JWT_SECRET, { expiresIn: '1h' })]))

            const data = doDia.map(t => {
                // a contagem é salva por minuto, então soma os minutos que começam dentro do trecho
                const desde = Math.floor((t.inicio.getTime() + 5000) / 60000) * 60000
                const doTrecho = contagens.filter(c => {
                    const quando = new Date(c.received_at).getTime()
                    return c.camera_id === t.camera.id && quando >= desde && quando < t.fim.getTime() - 30000
                })

                return {
                    cameraId: t.camera.id,
                    camera: t.camera.name,
                    arquivo: t.arquivo,
                    estado: t.estado,
                    inicio: t.inicio,
                    fim: t.fim,
                    entradas: doTrecho.reduce((s, c) => s + Number(c.entradas || 0), 0),
                    saidas: doTrecho.reduce((s, c) => s + Number(c.saidas || 0), 0),
                    url: `/api/cameras/videos/${t.camera.id}/${t.arquivo}?passe=${passes.get(t.camera.id)}`
                }
            })

            res.json({
                status: 'success',
                data,
                dias,
                dia: dia || null,
                cameras,
                gravando: escolhidas.some(c => gravador.estaGravando(c.id)),
                minutosGuardados: gravador.MINUTOS_GUARDADOS,
                minutosPorTrecho: gravador.MINUTOS_POR_TRECHO,
                diasNoArquivo: gravador.DIAS_NO_ARQUIVO
            })
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'Erro ao listar as gravações' })
        }
    })

    router.put('/:id/videos/:arquivo', tenantMiddleware, adminMiddleware, async (req, res) => {
        try {
            const [rows] = await db.query(
                'SELECT id FROM cameras WHERE id = ? AND tenant_id = ?',
                [req.params.id, req.tenantId]
            )

            if (rows.length === 0 || !gravador.guardar(rows[0].id, req.params.arquivo, req.body.guardar === true)) {
                return res.status(404).json({ status: 'error', message: 'Gravação não encontrada' })
            }

            res.json({ status: 'success' })
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'O vídeo está em uso, feche e tente de novo' })
        }
    })

    router.get('/mosaico', tenantMiddleware, async (req, res) => {
        try {
            const [cameras] = await db.query(
                `SELECT c.id, c.name, c.local_instalacao AS local, c.zone_id, z.name AS zone_name
                 FROM cameras c
                 LEFT JOIN zones z ON c.zone_id = z.id AND z.tenant_id = c.tenant_id
                 WHERE c.tenant_id = ? AND c.enabled = 1 AND c.location IS NOT NULL AND c.camera_password_enc IS NOT NULL
                 ORDER BY c.name`,
                [req.tenantId]
            )
            const [totais] = await db.query(
                `SELECT camera_id,
                        SUM(CAST(raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED)) AS entradas,
                        SUM(CAST(raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED)) AS saidas
                 FROM raw_payloads
                 WHERE tenant_id = ? AND received_at >= CURDATE()
                 GROUP BY camera_id`,
                [req.tenantId]
            )
            const porCamera = new Map(totais.map(x => [x.camera_id, x]))

            res.json({
                status: 'success',
                data: cameras.map(c => ({
                    ...c,
                    entradas: Number(porCamera.get(c.id)?.entradas || 0),
                    saidas: Number(porCamera.get(c.id)?.saidas || 0)
                }))
            })
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'Erro ao montar o mosaico' })
        }
    })

    router.get('/:id/quadro', tenantMiddleware, async (req, res) => {
        try {
            const [rows] = await db.query(
                'SELECT id, brand, location, camera_user, camera_password_enc FROM cameras WHERE id = ? AND tenant_id = ?',
                [req.params.id, req.tenantId]
            )
            const camera = rows[0]
            const senha = camera?.brand === 'hikvision' && cameraCrypto.decrypt(camera.camera_password_enc)
            const quadro = senha && camera.location ? await aoVivo.quadro(camera.id, camera, senha, Number(req.query.depois) || 0) : null

            if (!quadro) return res.status(404).json({ status: 'error', message: 'Sem vídeo ao vivo' })

            res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Quadro': String(quadro.numero) })
            res.send(quadro.imagem)
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'Erro ao abrir o vídeo ao vivo' })
        }
    })

    // a tag de vídeo não manda o cabeçalho de login, por isso o passe curto na própria url
    router.get('/videos/:id/:arquivo', (req, res) => {
        try {
            const passe = jwt.verify(req.query.passe, process.env.JWT_SECRET)
            if (passe.purpose !== 'video' || String(passe.camera) !== req.params.id) throw new Error('passe')
        } catch {
            return res.status(401).json({ status: 'error', message: 'Acesso ao vídeo expirado' })
        }

        const caminho = gravador.caminhoDoTrecho(req.params.id, req.params.arquivo)

        if (!caminho) {
            return res.status(404).json({ status: 'error', message: 'Esse trecho não existe mais' })
        }

        res.sendFile(caminho)
    })

    router.put('/:id/live-settings', tenantMiddleware, adminMiddleware, async (req, res) => {
        const { id } = req.params
        const { name, osd_text, location, camera_user, camera_password } = req.body

        if (!name || !location) {
            return res.status(400).json({ status: 'error', message: 'Nome e IP são obrigatórios' })
        }

        if (!ENDERECO_VALIDO.test(location)) {
            return res.status(400).json({ status: 'error', message: 'IP inválido' })
        }

        try {
            const [existingRows] = await db.query(
                'SELECT id, brand, camera_id, location, camera_user, camera_password_enc FROM cameras WHERE id = ? AND tenant_id = ?',
                [id, req.tenantId]
            )

            if (existingRows.length === 0) {
                return res.status(404).json({ status: 'error', message: 'Câmera não encontrada' })
            }

            const current = existingRows[0]

            const finalUser = camera_user !== undefined ? camera_user : current.camera_user
            const finalPasswordEnc = camera_password
                ? cameraCrypto.encrypt(camera_password)
                : current.camera_password_enc

            const [result] = await db.query(
                'UPDATE cameras SET camera_id = ?, name = ?, osd_text = ?, location = ?, camera_user = ?, camera_password_enc = ? WHERE id = ? AND tenant_id = ?',
                [current.camera_id === current.location ? location : current.camera_id, name, osd_text || null, location, finalUser || null, finalPasswordEnc, id, req.tenantId]
            )

            if (result.affectedRows === 0) {
                return res.status(404).json({ status: 'error', message: 'Câmera não encontrada' })
            }

            let cameraSync = false
            let syncMessage = 'Alterações salvas no sistema.'

            coletor.recarregar()

            if (osd_text && finalUser && current.brand !== 'hikvision') {
                try {
                    const camera = { location, camera_user: finalUser }
                    const password = camera_password || cameraCrypto.decrypt(finalPasswordEnc)
                    await vivotekClient.setOsdText(camera, password, osd_text)
                    cameraSync = true
                    syncMessage = 'Alterações salvas e aplicadas na câmera.'
                } catch (err) {
                    syncMessage = 'Alterações salvas no sistema, mas a câmera não respondeu (' + err.message + ').'
                }
            }

            res.json({ status: 'success', message: syncMessage, cameraSync })
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'Erro ao salvar configurações da câmera' })
        }
    })

    router.post('/:id/sync-time', tenantMiddleware, adminMiddleware, async (req, res) => {
        const { id } = req.params
        const { datetime } = req.body

        try {
            const [rows] = await db.query(
                'SELECT id, brand, location, camera_user, camera_password_enc FROM cameras WHERE id = ? AND tenant_id = ?',
                [id, req.tenantId]
            )

            if (rows.length === 0) {
                return res.status(404).json({ status: 'error', message: 'Câmera não encontrada' })
            }

            const camera = rows[0]
            const password = cameraCrypto.decrypt(camera.camera_password_enc)
            const targetDate = datetime ? new Date(datetime) : new Date()

            await cliente(camera).syncDateTime(camera, password, targetDate)

            res.json({ status: 'success', synced: true, message: 'Data/hora sincronizada com a câmera.' })
        } catch (err) {
            res.json({ status: 'success', synced: false, message: 'Câmera não respondeu: ' + err.message })
        }
    })

    router.put('/:id', tenantMiddleware, adminMiddleware, async (req, res) => {
        const { id } = req.params
        const { name, model, location, enabled, zone_id, brand, camera_user, camera_password, local_instalacao } = req.body

        if (!name || !ENDERECO_VALIDO.test(location || '')) {
            return res.status(400).json({ status: 'error', message: 'Informe o nome e um IP válido' })
        }

        try {
            const [rows] = await db.query(
                'SELECT camera_id, location, brand, camera_user, camera_password_enc FROM cameras WHERE id = ? AND tenant_id = ?',
                [id, req.tenantId]
            )

            if (rows.length === 0) {
                return res.status(404).json({ status: 'error', message: 'Câmera não encontrada' })
            }

            const atual = rows[0]
            const novaIdentificacao = atual.camera_id === atual.location ? location : atual.camera_id

            const [repetida] = await db.query(
                'SELECT id FROM cameras WHERE (camera_id = ? OR location = ?) AND id != ?',
                [novaIdentificacao, location, id]
            )

            if (repetida.length > 0) {
                return res.status(409).json({ status: 'error', message: 'Já existe uma câmera cadastrada com este IP' })
            }

            const ativa = (enabled === true || enabled === '1' || enabled === 1) ? 1 : 0
            const zona = (!zone_id || zone_id === 'null') ? null : zone_id

            await db.query(
                `UPDATE cameras SET camera_id = ?, name = ?, model = ?, location = ?, enabled = ?, zone_id = ?,
                        brand = ?, camera_user = ?, camera_password_enc = ?, local_instalacao = COALESCE(?, local_instalacao)
                 WHERE id = ? AND tenant_id = ?`,
                [
                    novaIdentificacao, name, model || null, location, ativa, zona,
                    MARCAS.includes(brand) ? brand : atual.brand,
                    camera_user !== undefined ? camera_user || null : atual.camera_user,
                    camera_password ? cameraCrypto.encrypt(camera_password) : atual.camera_password_enc,
                    typeof local_instalacao === 'string' ? local_instalacao.trim().slice(0, 100) : null,
                    id, req.tenantId
                ]
            )

            coletor.recarregar()
            res.json({ status: 'success', message: 'Câmera atualizada com sucesso' })
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'Erro ao salvar alterações' })
        }
    })

    router.post('/', tenantMiddleware, adminMiddleware, async (req, res) => {
        const { name, model, zone_id, camera_user, camera_password, local_instalacao } = req.body
        const location = (req.body.location || '').trim()
        const camera_id = req.body.camera_id || location
        const brand = MARCAS.includes(req.body.brand) ? req.body.brand : 'vivotek'

        if (!name || !camera_id || (location && !ENDERECO_VALIDO.test(location))) {
            return res.status(400).json({ status: 'error', message: 'Informe o nome e um IP válido' })
        }

        if (brand === 'hikvision' && (!location || !camera_user || !camera_password)) {
            return res.status(400).json({ status: 'error', message: 'Para a Hikvision informe IP, usuário e senha' })
        }

        try {
            const [existing] = await db.query(
                'SELECT id FROM cameras WHERE camera_id = ? OR location = ?',
                [camera_id, location || camera_id]
            )

            if (existing.length > 0) {
                return res.status(409).json({ status: 'error', message: 'Já existe uma câmera cadastrada com este IP' })
            }

            const [result] = await db.query(
                `INSERT INTO cameras (camera_id, name, model, location, enabled, tenant_id, zone_id, brand, camera_user, camera_password_enc, local_instalacao)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    camera_id, name, model || null, location || null, true, req.tenantId, zone_id || null,
                    brand, camera_user || null, camera_password ? cameraCrypto.encrypt(camera_password) : null,
                    String(local_instalacao || '').trim().slice(0, 100) || null
                ]
            )

            coletor.recarregar()
            res.json({ status: 'success', message: 'Câmera cadastrada com sucesso', data: { id: result.insertId } })
        } catch (err) {
            res.status(500).json({ status: 'error', message: 'Erro ao cadastrar câmera' })
        }
    })

    router.post('/vivotek/push', verifyCameraApiKey, async (req, res) => {
        try {
            const payload = req.body
            const cameraIp = payload.Device?.IP || req.ip.replace('::ffff:', '')

            const tenantId = req.tenantId

            let inCount = 0
            let outCount = 0

            const counting = payload.Data?.find(d => d.RuleType === 'Counting')

            if (counting && Array.isArray(counting.CountingInfo)) {
                for (const info of counting.CountingInfo) {
                    inCount += Number(info.In || 0)
                    outCount += Number(info.Out || 0)
                }
            }

            const [camera] = await db.query(
                'SELECT id FROM cameras WHERE camera_id = ? AND tenant_id = ?',
                [cameraIp, tenantId]
            )

            let cameraId

            if (camera.length === 0) {
                const [insert] = await db.query(
                    'INSERT INTO cameras (camera_id, name, enabled, tenant_id) VALUES (?, ?, ?, ?)',
                    [cameraIp, `Camera ${cameraIp}`, true, tenantId]
                )
                cameraId = insert.insertId
            } else {
                cameraId = camera[0].id
            }

            await db.query(
                `
                INSERT INTO camera_counts
                (camera_id, tenant_id, entries, exits, created_at)
                VALUES (?, ?, ?, ?, NOW())
                `,
                [cameraId, tenantId, inCount, outCount]
            )

            res.sendStatus(200)
        } catch (err) {
            res.sendStatus(500)
        }
    })

    router.delete('/:id', tenantMiddleware, adminMiddleware, async (req, res) => {
        const { id } = req.params

        try {
            const [result] = await db.query(
                'DELETE FROM cameras WHERE id = ? AND tenant_id = ?',
                [id, req.tenantId]
            )

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    status: 'error',
                    message: 'Câmera não encontrada'
                })
            }

            coletor.recarregar()
            res.json({
                status: 'success',
                message: 'Câmera removida'
            })
        } catch (err) {
            res.status(500).json({
                status: 'error',
                message: 'Erro ao excluir câmera'
            })
        }
    })

    return router
}
