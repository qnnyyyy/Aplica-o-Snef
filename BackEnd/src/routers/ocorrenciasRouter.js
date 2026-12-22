const router = require('express').Router()
const tenantMiddleware = require('../tenantMiddleware')

const TIPOS = ['Evento', 'Manutenção', 'Paralisação', 'Clima', 'Outro']
const DATA = /^\d{4}-\d{2}-\d{2}$/
const GESTORES = ['admin', 'dono']

module.exports = (dbPromise) => {
    router.get('/', tenantMiddleware, async (req, res) => {
        const { dateStart, dateEnd } = req.query
        const condicoes = ['tenant_id = ?']
        const valores = [req.tenantId]

        if (DATA.test(dateStart || '')) {
            condicoes.push('dia >= ?')
            valores.push(dateStart)
        }
        if (DATA.test(dateEnd || '')) {
            condicoes.push('dia <= ?')
            valores.push(dateEnd)
        }

        try {
            const [linhas] = await dbPromise.query(
                `SELECT id, DATE_FORMAT(dia, '%Y-%m-%d') AS dia, tipo, texto, autor
                 FROM ocorrencias WHERE ${condicoes.join(' AND ')}
                 ORDER BY dia DESC, id DESC LIMIT 500`,
                valores
            )
            res.json({ status: 'success', data: linhas })
        } catch (err) {
            console.error('Erro ao listar ocorrências:', err.message)
            res.status(500).json({ status: 'error', message: 'Erro ao buscar as ocorrências' })
        }
    })

    router.post('/', tenantMiddleware, async (req, res) => {
        if (!GESTORES.includes(req.user.role)) {
            return res.status(403).json({ status: 'error', message: 'Apenas administradores podem registrar ocorrências' })
        }

        const dia = String(req.body?.dia || '')
        const tipo = String(req.body?.tipo || '')
        const texto = String(req.body?.texto || '').trim()

        if (!DATA.test(dia) || Number.isNaN(Date.parse(dia)) || !TIPOS.includes(tipo) || !texto || texto.length > 200) {
            return res.status(400).json({ status: 'error', message: 'Informe o dia, o tipo e uma descrição de até 200 letras' })
        }

        try {
            const [[usuario]] = await dbPromise.query('SELECT name FROM users WHERE id = ?', [req.user.id])
            const [criada] = await dbPromise.query(
                'INSERT INTO ocorrencias (tenant_id, dia, tipo, texto, autor) VALUES (?, ?, ?, ?, ?)',
                [req.tenantId, dia, tipo, texto, usuario?.name || null]
            )
            res.json({ status: 'success', data: { id: criada.insertId } })
        } catch (err) {
            console.error('Erro ao salvar ocorrência:', err.message)
            res.status(500).json({ status: 'error', message: 'Erro ao salvar a ocorrência' })
        }
    })

    router.delete('/:id', tenantMiddleware, async (req, res) => {
        if (!GESTORES.includes(req.user.role)) {
            return res.status(403).json({ status: 'error', message: 'Apenas administradores podem apagar ocorrências' })
        }

        try {
            const [resultado] = await dbPromise.query(
                'DELETE FROM ocorrencias WHERE id = ? AND tenant_id = ?',
                [Number(req.params.id), req.tenantId]
            )
            if (!resultado.affectedRows) return res.status(404).json({ status: 'error', message: 'Ocorrência não encontrada' })
            res.json({ status: 'success' })
        } catch {
            res.status(500).json({ status: 'error', message: 'Erro ao apagar a ocorrência' })
        }
    })

    return router
}
