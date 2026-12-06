const router = require('express').Router()
const tenantMiddleware = require('../tenantMiddleware')
const path = require('path')
const { executarBackup, listarBackups, situacaoDaCopiaExtra, BACKUP_DIR, MINIMO_DE_COPIAS } = require('../services/dbBackup')

// o backup tem os dados de todas as estações, então só o dono da estação principal enxerga
function somenteDonoPrincipal(req, res, next) {
    const principal = Number(process.env.PLATFORM_TENANT_ID || 1)

    if ((req.user.role || '').toLowerCase() !== 'dono' || req.tenantId !== principal) {
        return res.status(403).json({ status: 'error', message: 'Acesso restrito ao dono da conta principal' })
    }
    next()
}

function resumo() {
    const copias = listarBackups()
    return {
        last: copias[0] || null,
        total: copias.length,
        minimum_kept: MINIMO_DE_COPIAS,
        extra: situacaoDaCopiaExtra()
    }
}

module.exports = (dbPromise) => {
    router.get('/', tenantMiddleware, somenteDonoPrincipal, (req, res) => {
        res.json({ status: 'success', data: resumo() })
    })

    router.get('/latest', tenantMiddleware, somenteDonoPrincipal, (req, res) => {
        const [ultimo] = listarBackups()
        if (!ultimo) return res.status(404).json({ status: 'error', message: 'Ainda não há cópia para baixar' })

        res.download(path.join(BACKUP_DIR, ultimo.name), ultimo.name)
    })

    router.post('/', tenantMiddleware, somenteDonoPrincipal, async (req, res) => {
        const resultado = await executarBackup(dbPromise)

        if (!resultado.ok) {
            return res.status(500).json({ status: 'error', message: 'Não foi possível gerar o backup' })
        }
        res.json({ status: 'success', data: { ...resumo(), tables: resultado.tables, triggers: resultado.triggers } })
    })

    return router
}
