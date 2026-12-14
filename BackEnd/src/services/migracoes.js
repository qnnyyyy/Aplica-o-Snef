async function garantirColunas(dbPromise) {
    const [colunas] = await dbPromise.query(
        "SELECT COLUMN_NAME AS nome FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'cameras'"
    )

    if (!colunas.some(c => c.nome === 'brand')) {
        await dbPromise.query("ALTER TABLE cameras ADD COLUMN brand VARCHAR(20) NOT NULL DEFAULT 'vivotek'")
        console.log('Banco atualizado: marca da câmera')
    }

    if (!colunas.some(c => c.nome === 'local_instalacao')) {
        await dbPromise.query('ALTER TABLE cameras ADD COLUMN local_instalacao VARCHAR(100) NULL')
        console.log('Banco atualizado: local da câmera')
    }
}

module.exports = { garantirColunas }
