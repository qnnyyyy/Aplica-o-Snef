const cron = require('node-cron')
const path = require('path')
const { pathToFileURL } = require('url')
const ExcelJS = require('exceljs')
const { transporter, logoAttachment } = require('../utils/mailer')

const modulo = (nome) => import(pathToFileURL(path.join(__dirname, '../../../FrontEnd/frontend/src/relatorio', nome)).href)

function start(dbPromise) {
    cron.schedule('0 8 * * 1', async () => {
        try {
            await enviarRelatoriosSemanais(dbPromise)
        } catch (err) {
            console.error('Erro no relatório agendado:', err.message)
        }
    }, { timezone: 'America/Sao_Paulo' })
}

async function enviarRelatoriosSemanais(dbPromise) {
    const [tenants] = await dbPromise.query('SELECT id, name FROM tenants')

    for (const tenant of tenants) {
        const [admins] = await dbPromise.query(
            "SELECT email, name FROM users WHERE tenant_id = ? AND role IN ('ADMIN', 'DONO') AND active = TRUE AND notify_weekly = TRUE",
            [tenant.id]
        )
        if (admins.length === 0) continue

        const [rows] = await dbPromise.query(`
            SELECT
                CAST(DATE_FORMAT(rp.received_at, '%Y-%m-%d %H:00:00') AS DATETIME) AS event_time,
                c.name AS camera_friendly_name,
                c.camera_id AS camera_serial,
                c.local_instalacao AS local,
                IFNULL(z.name, 'Geral') AS zone,
                CAST(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED)) AS UNSIGNED) AS total_in,
                CAST(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED)) AS UNSIGNED) AS total_out
            FROM raw_payloads rp
            INNER JOIN cameras c ON rp.camera_id = c.id AND c.tenant_id = ?
            LEFT JOIN zones z ON c.zone_id = z.id AND z.tenant_id = ?
            WHERE rp.tenant_id = ? AND rp.received_at >= NOW() - INTERVAL 7 DAY
            GROUP BY event_time, c.id, c.name, c.camera_id, z.name, c.local_instalacao
            HAVING total_in + total_out > 0
            ORDER BY event_time DESC, c.name
        `, [tenant.id, tenant.id, tenant.id])

        if (rows.length === 0) continue

        const [[anterior]] = await dbPromise.query(`
            SELECT
                IFNULL(SUM(CAST(raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED)), 0) AS entradas,
                IFNULL(SUM(CAST(raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED)), 0) AS saidas
            FROM raw_payloads
            WHERE tenant_id = ? AND received_at >= NOW() - INTERVAL 14 DAY AND received_at < NOW() - INTERVAL 7 DAY
        `, [tenant.id])

        const buffer = await gerarExcel(rows, tenant.name, { entradas: Number(anterior.entradas), saidas: Number(anterior.saidas) })

        for (const admin of admins) {
            await transporter.sendMail({
                from: process.env.MAIL_FROM,
                to: admin.email,
                subject: `Relatório semanal | ${tenant.name} | SNEF`,
                html: `
                <div style="background:#f4f2f8;padding:40px;font-family:Arial;text-align:center">
                    <div style="max-width:420px;background:#fff;border-radius:14px;padding:30px;margin:auto">
                        <img src="cid:snef-logo" alt="Groupe SNEF" style="max-width:140px;margin-bottom:20px">
                        <h2 style="color:#2b2142">Relatório semanal — ${tenant.name}</h2>
                        <p>Segue em anexo o resumo de entradas e saídas dos últimos 7 dias.</p>
                    </div>
                </div>`,
                attachments: [
                    logoAttachment(),
                    {
                        filename: `SNEF_Relatorio_Semanal_${tenant.name}.xlsx`,
                        content: buffer,
                        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                    }
                ]
            }).catch(err => console.error('Erro ao enviar relatório semanal:', err.message))
        }
    }
}

async function montarCompleto(rows, estacao, anterior) {
    const { mapearLinha, resumir } = await modulo('dados.js')
    const { montarLivro } = await modulo('excel.js')

    const linhas = rows.map(mapearLinha).sort((a, b) => a.momento - b.momento)

    if (!linhas.length) return new ExcelJS.Workbook()

    const agora = new Date()
    const inicio = new Date(agora.getTime() - 7 * 86400000)

    return montarLivro({
        linhas,
        resumo: resumir(linhas),
        contexto: {
            estacao,
            periodo: `${inicio.toLocaleDateString('pt-BR')} a ${agora.toLocaleDateString('pt-BR')}`,
            horario: 'O dia todo',
            zona: 'Todas as Zonas',
            camera: 'Todas as Câmeras',
            geradoEm: agora.toLocaleString('pt-BR'),
            anterior
        }
    }, ExcelJS)
}

async function gerarExcel(rows, estacao, anterior) {
    const wb = await montarCompleto(rows, estacao, anterior)
    wb.creator = 'SNEF'
    const ws = wb.addWorksheet('Relatório Semanal')

    ws.columns = [
        { header: 'Data/Hora', key: 'dataHora', width: 20 },
        { header: 'Câmera', key: 'camera', width: 26 },
        { header: 'Zona', key: 'zona', width: 18 },
        { header: 'Entradas', key: 'entradas', width: 12 },
        { header: 'Saídas', key: 'saidas', width: 12 }
    ]

    ws.getRow(1).eachCell(cell => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF368D6D' } }
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
    })

    let somaIn = 0, somaOut = 0

    rows.forEach(row => {
        const valIn = parseInt(row.total_in) || 0
        const valOut = parseInt(row.total_out) || 0
        somaIn += valIn
        somaOut += valOut

        ws.addRow({
            dataHora: new Date(row.event_time).toLocaleString('pt-BR'),
            camera: row.camera_friendly_name,
            zona: row.zone,
            entradas: valIn,
            saidas: valOut
        })
    })

    const totalRow = ws.addRow({ dataHora: '', camera: '', zona: 'TOTAL', entradas: somaIn, saidas: somaOut })
    totalRow.eachCell(cell => { cell.font = { bold: true } })

    return wb.xlsx.writeBuffer()
}

module.exports = { start, gerarExcel }
