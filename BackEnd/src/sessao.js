const jwt = require('jsonwebtoken')

let banco = null

function configurar(dbPromise) {
    banco = dbPromise
}

function recusar(res, mensagem) {
    return res.status(401).json({ status: 'error', message: mensagem })
}

async function autenticar(req, res, next) {
    const cabecalho = req.headers['authorization']
    const token = cabecalho && cabecalho.split(' ')[1]

    if (!token) return recusar(res, 'Token não fornecido.')

    let dados
    try {
        dados = jwt.verify(token, process.env.JWT_SECRET)
    } catch {
        return recusar(res, 'Token inválido.')
    }

    // os passes de seleção de conta e de verificação em duas etapas não abrem o sistema
    if (dados.purpose || !dados.id) return recusar(res, 'Token inválido.')

    try {
        const [linhas] = await banco.query(
            'SELECT tenant_id, role, active, token_version FROM users WHERE id = ?',
            [dados.id]
        )
        const usuario = linhas[0]

        if (!usuario || !usuario.active || usuario.tenant_id !== dados.tenant_id || (usuario.token_version || 0) !== (dados.tv || 0)) {
            return recusar(res, 'Sessão encerrada. Entre novamente.')
        }

        req.user = { ...dados, role: String(usuario.role || 'viewer').toLowerCase() }
        req.tenantId = usuario.tenant_id
        next()
    } catch {
        res.status(500).json({ status: 'error', message: 'Erro ao validar a sessão.' })
    }
}

module.exports = { configurar, autenticar }
