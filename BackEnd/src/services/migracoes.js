const COLUNAS = [
    ['cameras', 'silencio_desde', 'DATETIME NULL'],
    ['tenants', 'silencio_horas', 'INT NULL DEFAULT 3'],
    ['tenants', 'silencio_de', 'TINYINT NOT NULL DEFAULT 6'],
    ['tenants', 'silencio_ate', 'TINYINT NOT NULL DEFAULT 22'],
    ['users', 'notify_daily', 'BOOLEAN NOT NULL DEFAULT FALSE'],
    ['users', 'token_version', 'INT NOT NULL DEFAULT 0']
]

const TABELAS = [
    `CREATE TABLE IF NOT EXISTS ocorrencias (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        tenant_id BIGINT NOT NULL,
        dia DATE NOT NULL,
        tipo VARCHAR(30) NOT NULL,
        texto VARCHAR(200) NOT NULL,
        autor VARCHAR(150) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_ocorrencias_dia (tenant_id, dia)
    )`,
    `CREATE TABLE IF NOT EXISTS conferencias (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        tenant_id BIGINT NOT NULL,
        camera_id BIGINT NOT NULL,
        autor VARCHAR(150) NULL,
        inicio DATETIME NOT NULL,
        fim DATETIME NULL,
        base_entradas INT NOT NULL,
        base_saidas INT NOT NULL,
        cam_entradas INT NULL,
        cam_saidas INT NULL,
        man_entradas INT NULL,
        man_saidas INT NULL,
        INDEX idx_conferencias_tenant (tenant_id)
    )`
]

async function garantirNovidades(dbPromise) {
    for (const [tabela, coluna, tipo] of COLUNAS) {
        const [existe] = await dbPromise.query(
            'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
            [tabela, coluna]
        )
        if (!existe.length) {
            await dbPromise.query(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`)
            console.log(`Banco atualizado: ${tabela}.${coluna}`)
        }
    }

    for (const sql of TABELAS) await dbPromise.query(sql)
}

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

    await garantirNovidades(dbPromise)
}

module.exports = { garantirColunas }
