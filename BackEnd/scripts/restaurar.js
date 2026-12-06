const path = require('path')
require('dotenv').config({ path: path.join(__dirname, '..', '.env') })
const fs = require('fs')
const zlib = require('zlib')
const mysql = require('mysql2/promise')
const { listarBackups, BACKUP_DIR, CORTE } = require('../src/services/dbBackup')

const AJUDA = `
Uso: npm run restaurar -- --banco <nome> [--arquivo <caminho>] [--substituir]

  --banco       banco que vai receber os dados (obrigatório)
  --arquivo     backup a restaurar (padrão: o mais recente)
  --substituir  permite apagar e recriar tabelas que já existem

Para restaurar em outro servidor, defina RESTAURAR_HOST, RESTAURAR_PORT,
RESTAURAR_USER, RESTAURAR_PASSWORD e RESTAURAR_SSL antes de rodar.
`

function opcao(nome) {
    const posicao = process.argv.indexOf(`--${nome}`)
    return posicao > -1 ? process.argv[posicao + 1] : null
}

async function restaurar() {
    const banco = opcao('banco')
    if (!banco || !/^[A-Za-z0-9_]+$/.test(banco)) {
        console.log(AJUDA)
        process.exit(1)
    }

    const maisRecente = listarBackups()[0]
    const arquivo = opcao('arquivo') || (maisRecente && path.join(BACKUP_DIR, maisRecente.name))
    if (!arquivo || !fs.existsSync(arquivo)) throw new Error('nenhum arquivo de backup encontrado')

    const conteudo = zlib.gunzipSync(fs.readFileSync(arquivo)).toString()
    if (!/-- snef:fim tabelas=\d+ gatilhos=\d+\n$/.test(conteudo)) {
        throw new Error('backup incompleto ou de um formato antigo (sem os gatilhos)')
    }

    const outroServidor = !!process.env.RESTAURAR_HOST
    const prefixo = outroServidor ? 'RESTAURAR_' : 'DB_'
    const conexao = await mysql.createConnection({
        host: process.env[`${prefixo}HOST`],
        port: process.env[`${prefixo}PORT`] || 3306,
        user: process.env[`${prefixo}USER`],
        password: process.env[`${prefixo}PASSWORD`],
        ssl: process.env[`${prefixo}SSL`] === 'true' ? { rejectUnauthorized: false } : undefined,
        multipleStatements: true
    })

    try {
        await conexao.query(`CREATE DATABASE IF NOT EXISTS \`${banco}\``)
        await conexao.query(`USE \`${banco}\``)

        const [existentes] = await conexao.query('SHOW TABLES')
        if (existentes.length && !process.argv.includes('--substituir')) {
            throw new Error(`o banco "${banco}" já tem ${existentes.length} tabelas. Use --substituir se quiser mesmo sobrescrever.`)
        }

        console.log(`Restaurando ${path.basename(arquivo)} em "${banco}"...`)
        for (const comando of conteudo.split(CORTE)) {
            await conexao.query(comando)
        }

        const [tabelas] = await conexao.query('SHOW TABLES')
        const [gatilhos] = await conexao.query('SHOW TRIGGERS')
        console.log(`Pronto: ${tabelas.length} tabelas e ${gatilhos.length} gatilho(s) restaurados.`)
    } finally {
        await conexao.end()
    }
}

restaurar().then(() => process.exit(0)).catch(err => {
    console.error('Não foi possível restaurar:', err.message)
    process.exit(1)
})
