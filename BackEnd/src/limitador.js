function criarLimitador({ janelaMs, maximo, mensagem }) {
    const acessos = new Map()

    setInterval(() => {
        const agora = Date.now()
        for (const [chave, item] of acessos) {
            if (item.fim <= agora) acessos.delete(chave)
        }
    }, 60000).unref()

    return (req, res, next) => {
        const agora = Date.now()
        let item = acessos.get(req.ip)

        if (!item || item.fim <= agora) {
            item = { total: 0, fim: agora + janelaMs }
            acessos.set(req.ip, item)
        }

        item.total += 1

        if (item.total > maximo) {
            res.set('Retry-After', String(Math.ceil((item.fim - agora) / 1000)))
            return res.status(429).json({ status: 'error', message: mensagem })
        }
        next()
    }
}

module.exports = { criarLimitador }
