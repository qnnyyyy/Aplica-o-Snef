const router = require('express').Router()
const tenantMiddleware = require('../tenantMiddleware')
const coletor = require('../services/coletorHikvision')
const { calcular } = require('../services/precisao')

const GESTORES = ['admin', 'dono']

function soGestor(req, res, next) {
    if (GESTORES.includes(req.user.role)) return next()
    res.status(403).json({ status: 'error', message: 'Apenas administradores podem conferir a contagem' })
}

const contagemValida = (n) => Number.isInteger(n) && n >= 0 && n <= 100000

module.exports = (dbPromise) => {
    router.get('/', tenantMiddleware, soGestor, async (req, res) => {
        try {
            const [linhas] = await dbPromise.query(
                `SELECT k.id, c.name AS camera, k.inicio, k.fim, k.autor,
                        k.cam_entradas, k.cam_saidas, k.man_entradas, k.man_saidas
                 FROM conferencias k
                 INNER JOIN cameras c ON c.id = k.camera_id
                 WHERE k.tenant_id = ? AND k.fim IS NOT NULL
                 ORDER BY k.id DESC LIMIT 50`,
                [req.tenantId]
            )
            const data = linhas.map(l => ({
                ...l,
                acerto: calcular({ camEntradas: l.cam_entradas, camSaidas: l.cam_saidas, manEntradas: l.man_entradas, manSaidas: l.man_saidas })
            }))
            res.json({ status: 'success', data })
        } catch (err) {
            console.error('Erro ao listar conferências:', err.message)
            res.status(500).json({ status: 'error', message: 'Erro ao buscar as conferências' })
        }
    })

    router.post('/', tenantMiddleware, soGestor, async (req, res) => {
        try {
            const [[camera]] = await dbPromise.query(
                'SELECT id FROM cameras WHERE id = ? AND tenant_id = ? AND enabled = TRUE',
                [Number(req.body?.cameraId), req.tenantId]
            )
            if (!camera) return res.status(404).json({ status: 'error', message: 'Câmera não encontrada' })

            const totais = coletor.totais(camera.id)
            if (!totais) {
                return res.status(409).json({ status: 'error', message: 'Essa câmera ainda não mandou contagem. Passe na frente dela uma vez e tente de novo.' })
            }

            const [[usuario]] = await dbPromise.query('SELECT name FROM users WHERE id = ?', [req.user.id])
            const [criada] = await dbPromise.query(
                'INSERT INTO conferencias (tenant_id, camera_id, autor, inicio, base_entradas, base_saidas) VALUES (?, ?, ?, NOW(), ?, ?)',
                [req.tenantId, camera.id, usuario?.name || null, totais.entradas, totais.saidas]
            )
            res.json({ status: 'success', data: { id: criada.insertId } })
        } catch (err) {
            console.error('Erro ao iniciar conferência:', err.message)
            res.status(500).json({ status: 'error', message: 'Erro ao iniciar a conferência' })
        }
    })

    router.put('/:id', tenantMiddleware, soGestor, async (req, res) => {
        const manEntradas = req.body?.entradas
        const manSaidas = req.body?.saidas
        if (!contagemValida(manEntradas) || !contagemValida(manSaidas)) {
            return res.status(400).json({ status: 'error', message: 'Contagem inválida' })
        }

        try {
            const [[conferencia]] = await dbPromise.query(
                'SELECT id, camera_id, base_entradas, base_saidas FROM conferencias WHERE id = ? AND tenant_id = ? AND fim IS NULL',
                [Number(req.params.id), req.tenantId]
            )
            if (!conferencia) return res.status(404).json({ status: 'error', message: 'Conferência não encontrada' })

            const totais = coletor.totais(conferencia.camera_id)
            const camEntradas = totais ? totais.entradas - conferencia.base_entradas : -1
            const camSaidas = totais ? totais.saidas - conferencia.base_saidas : -1

            if (camEntradas < 0 || camSaidas < 0) {
                return res.status(409).json({ status: 'error', message: 'A câmera reiniciou o contador no meio da conferência. Comece outra.' })
            }

            await dbPromise.query(
                'UPDATE conferencias SET fim = NOW(), cam_entradas = ?, cam_saidas = ?, man_entradas = ?, man_saidas = ? WHERE id = ?',
                [camEntradas, camSaidas, manEntradas, manSaidas, conferencia.id]
            )
            res.json({
                status: 'success',
                data: { camEntradas, camSaidas, acerto: calcular({ camEntradas, camSaidas, manEntradas, manSaidas }) }
            })
        } catch (err) {
            console.error('Erro ao encerrar conferência:', err.message)
            res.status(500).json({ status: 'error', message: 'Erro ao encerrar a conferência' })
        }
    })

    return router
}
