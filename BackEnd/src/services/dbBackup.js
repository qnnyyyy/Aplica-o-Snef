const cron = require('node-cron')
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const { transporter, logoAttachment } = require('../utils/mailer')

const BACKUP_DIR = path.join(__dirname, '..', '..', 'backups')
const RETENTION_DIAS = 14
const MINIMO_DE_COPIAS = 7
const HORAS_SEM_BACKUP = 24
const LINHAS_POR_INSERT = 500
const CORTE = '\n-- snef:corte\n'

let emAndamento = null

function start(dbPromise) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true })

    cron.schedule('0 3 * * *', () => executarBackup(dbPromise), { timezone: 'America/Sao_Paulo' })

    // nem sempre o servidor está ligado às 3h, então confere também na hora que sobe
    if (backupAtrasado()) {
        setTimeout(() => executarBackup(dbPromise), 10000)
    }
}

function listarBackups(pasta = BACKUP_DIR) {
    if (!fs.existsSync(pasta)) return []

    return fs.readdirSync(pasta)
        .filter(nome => /^snef-backup-.*\.sql\.gz$/.test(nome))
        .map(nome => {
            const info = fs.statSync(path.join(pasta, nome))
            return { name: nome, size: info.size, date: info.mtime }
        })
        .sort((a, b) => b.date - a.date)
}

function backupAtrasado() {
    const [ultimo] = listarBackups()
    return !ultimo || Date.now() - ultimo.date.getTime() > HORAS_SEM_BACKUP * 3600000
}

function executarBackup(dbPromise) {
    if (!emAndamento) {
        emAndamento = fazerBackup(dbPromise).finally(() => { emAndamento = null })
    }
    return emAndamento
}

async function fazerBackup(dbPromise) {
    try {
        fs.mkdirSync(BACKUP_DIR, { recursive: true })

        const { sql, tabelas, gatilhos } = await gerarDump(dbPromise)
        const nomeArquivo = `snef-backup-${carimboData()}.sql.gz`
        const caminho = path.join(BACKUP_DIR, nomeArquivo)
        const temporario = `${caminho}.tmp`

        fs.writeFileSync(temporario, zlib.gzipSync(sql))
        conferirArquivo(temporario, tabelas, gatilhos)
        fs.renameSync(temporario, caminho)
        copiarParaPastaExtra(caminho, nomeArquivo)
        limparBackupsAntigos()

        console.log(`[Backup] Concluído: ${nomeArquivo} (${tabelas} tabelas, ${gatilhos} gatilhos)`)
        return { ok: true, name: nomeArquivo, tables: tabelas, triggers: gatilhos }
    } catch (err) {
        console.error('[Backup] Erro ao gerar backup do banco:', err.message)
        await avisarFalha(dbPromise, err.message)
        return { ok: false, message: err.message }
    }
}

function conferirArquivo(caminho, tabelas, gatilhos) {
    const conteudo = zlib.gunzipSync(fs.readFileSync(caminho)).toString()

    if (!conteudo.endsWith(`-- snef:fim tabelas=${tabelas} gatilhos=${gatilhos}\n`)) {
        throw new Error('o arquivo gravado está incompleto')
    }
}

function escaparValor(conexao, valor) {
    if (valor !== null && typeof valor === 'object' && !(valor instanceof Date) && !Buffer.isBuffer(valor)) {
        return conexao.escape(JSON.stringify(valor))
    }
    return conexao.escape(valor)
}

function carimboData() {
    const d = new Date()
    const pad = n => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
}

async function gerarDump(dbPromise) {
    const conexao = await dbPromise.getConnection()

    try {
        // todas as tabelas são lidas como estavam no mesmo instante
        await conexao.query('START TRANSACTION WITH CONSISTENT SNAPSHOT')

        const [[{ mode, fuso }]] = await conexao.query('SELECT @@sql_mode AS mode, @@session.time_zone AS fuso')
        const [lista] = await conexao.query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")
        const nomeColuna = Object.keys(lista[0])[0]

        const comandos = [
            `-- Backup SNEF gerado em ${new Date().toISOString()}\nSET FOREIGN_KEY_CHECKS=0`,
            `SET SESSION sql_mode='${mode}'`,
            `SET SESSION time_zone='${fuso}'`
        ]

        for (const linha of lista) {
            const tabela = linha[nomeColuna]
            const [[criacao]] = await conexao.query(`SHOW CREATE TABLE \`${tabela}\``)
            comandos.push(`DROP TABLE IF EXISTS \`${tabela}\``, criacao['Create Table'])

            const [colunasInfo] = await conexao.query(
                `SELECT COLUMN_NAME FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND EXTRA NOT LIKE '%VIRTUAL GENERATED%' AND EXTRA NOT LIKE '%STORED GENERATED%'
                 ORDER BY ORDINAL_POSITION`,
                [tabela]
            )
            const colunas = colunasInfo.map(c => c.COLUMN_NAME)
            const [registros] = await conexao.query(`SELECT * FROM \`${tabela}\``)

            for (let i = 0; i < registros.length; i += LINHAS_POR_INSERT) {
                const valores = registros.slice(i, i + LINHAS_POR_INSERT).map(registro =>
                    `(${colunas.map(c => escaparValor(conexao, registro[c])).join(', ')})`
                )
                comandos.push(`INSERT INTO \`${tabela}\` (${colunas.map(c => `\`${c}\``).join(', ')}) VALUES\n${valores.join(',\n')}`)
            }
        }

        // os gatilhos vão depois dos dados pra não somar tudo de novo na restauração
        const [gatilhos] = await conexao.query('SHOW TRIGGERS')
        for (const gatilho of gatilhos) {
            const [[criacao]] = await conexao.query(`SHOW CREATE TRIGGER \`${gatilho.Trigger}\``)
            comandos.push(
                `DROP TRIGGER IF EXISTS \`${gatilho.Trigger}\``,
                criacao['SQL Original Statement'].replace(/\sDEFINER\s*=\s*\S+@\S+/i, '')
            )
        }

        comandos.push('SET FOREIGN_KEY_CHECKS=1')
        await conexao.query('COMMIT')

        const sql = comandos.map(c => `${c};`).join(CORTE)
            + `\n-- snef:fim tabelas=${lista.length} gatilhos=${gatilhos.length}\n`

        return { sql, tabelas: lista.length, gatilhos: gatilhos.length }
    } finally {
        conexao.release()
    }
}

function limparBackupsAntigos(pasta = BACKUP_DIR) {
    const limite = Date.now() - RETENTION_DIAS * 24 * 3600000

    listarBackups(pasta)
        .slice(MINIMO_DE_COPIAS)
        .filter(b => b.date.getTime() < limite)
        .forEach(b => fs.unlinkSync(path.join(pasta, b.name)))
}

let ultimaCopiaExtra = null

function copiarParaPastaExtra(caminho, nomeArquivo) {
    const pasta = process.env.BACKUP_PASTA_EXTRA
    if (!pasta) return

    try {
        fs.mkdirSync(pasta, { recursive: true })
        fs.copyFileSync(caminho, path.join(pasta, nomeArquivo))
        limparBackupsAntigos(pasta)
        ultimaCopiaExtra = { ok: true, em: new Date() }
    } catch (err) {
        ultimaCopiaExtra = { ok: false, em: new Date(), message: err.message }
        console.error('[Backup] Não foi possível copiar para a pasta extra:', err.message)
    }
}

function situacaoDaCopiaExtra() {
    const pasta = process.env.BACKUP_PASTA_EXTRA
    return {
        configured: !!pasta,
        folder: pasta ? path.basename(pasta) : null,
        last: ultimaCopiaExtra
    }
}

async function avisarFalha(dbPromise, mensagemErro) {
    try {
        const [donos] = await dbPromise.query(
            "SELECT DISTINCT email, name FROM users WHERE role = 'DONO' AND active = TRUE"
        )

        for (const dono of donos) {
            await transporter.sendMail({
                from: process.env.MAIL_FROM,
                to: dono.email,
                subject: 'Falha no backup do banco de dados | SNEF',
                html: `
                <div style="background:#f4f2f8;padding:40px;font-family:Arial;text-align:center">
                    <div style="max-width:420px;background:#fff;border-radius:14px;padding:30px;margin:auto">
                        <img src="cid:snef-logo" alt="Groupe SNEF" style="max-width:140px;margin-bottom:20px">
                        <h2 style="color:#b3261e">O backup automático do banco falhou</h2>
                        <p>Motivo: ${mensagemErro}</p>
                        <p style="color:#888;font-size:13px">O sistema vai tentar de novo no próximo horário agendado.</p>
                    </div>
                </div>`,
                attachments: [logoAttachment()]
            }).catch(err => console.error('[Backup] Erro ao enviar e-mail de falha:', err.message))
        }
    } catch (err) {
        console.error('[Backup] Erro ao buscar destinatários do aviso de falha:', err.message)
    }
}

module.exports = { start, executarBackup, listarBackups, situacaoDaCopiaExtra, BACKUP_DIR, CORTE, MINIMO_DE_COPIAS }
