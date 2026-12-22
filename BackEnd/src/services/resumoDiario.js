const cron = require('node-cron')
const { transporter, logoAttachment } = require('../utils/mailer')
const { situacaoDasCameras } = require('./silencio')

const ENTRADAS = "IFNULL(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].In' AS UNSIGNED)), 0)"
const SAIDAS = "IFNULL(SUM(CAST(rp.raw_json->>'$.Data[0].CountingInfo[0].Out' AS UNSIGNED)), 0)"

const escapar = (texto) => String(texto ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]))

const numero = (n) => Number(n || 0).toLocaleString('pt-BR')
const dataBr = (dia) => dia.split('-').reverse().join('/')

async function montar(dbPromise, tenantId) {
    const [[dias]] = await dbPromise.query(
        `SELECT DATE_FORMAT(CURDATE() - INTERVAL 1 DAY, '%Y-%m-%d') AS ontem,
                DATE_FORMAT(CURDATE() - INTERVAL 8 DAY, '%Y-%m-%d') AS antes`
    )

    const doDia = async (dia) => {
        const [linhas] = await dbPromise.query(
            `SELECT c.name, HOUR(rp.received_at) AS hora, ${ENTRADAS} AS entradas, ${SAIDAS} AS saidas
             FROM raw_payloads rp
             INNER JOIN cameras c ON c.id = rp.camera_id AND c.tenant_id = rp.tenant_id
             WHERE rp.tenant_id = ? AND rp.received_at >= ? AND rp.received_at < ? + INTERVAL 1 DAY
             GROUP BY c.id, c.name, hora`,
            [tenantId, dia, dia]
        )
        return linhas
    }

    const linhas = await doDia(dias.ontem)
    const anteriores = await doDia(dias.antes)
    const somar = (lista, campo) => lista.reduce((soma, l) => soma + Number(l[campo]), 0)

    const porCamera = new Map()
    const porHora = Array(24).fill(0)
    for (const l of linhas) {
        const camera = porCamera.get(l.name) || { nome: l.name, entradas: 0, saidas: 0 }
        camera.entradas += Number(l.entradas)
        camera.saidas += Number(l.saidas)
        porCamera.set(l.name, camera)
        porHora[l.hora] += Number(l.entradas) + Number(l.saidas)
    }

    const [ocorrencias] = await dbPromise.query(
        'SELECT tipo, texto FROM ocorrencias WHERE tenant_id = ? AND dia = ? ORDER BY id',
        [tenantId, dias.ontem]
    )

    const maior = Math.max(...porHora)

    return {
        dia: dias.ontem,
        entradas: somar(linhas, 'entradas'),
        saidas: somar(linhas, 'saidas'),
        entradasAntes: somar(anteriores, 'entradas'),
        saidasAntes: somar(anteriores, 'saidas'),
        horaForte: maior > 0 ? porHora.indexOf(maior) : null,
        cameras: [...porCamera.values()].sort((a, b) => b.entradas - a.entradas),
        ocorrencias,
        paradas: (await situacaoDasCameras(dbPromise, tenantId)).paradas
    }
}

function comparar(atual, antes) {
    if (!antes) return 'sem dados há uma semana'
    const pct = (atual - antes) / antes * 100
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')}% em relação ao mesmo dia da semana anterior`
}

function html(resumo, estacao, nome) {
    const celula = 'padding:8px;border-bottom:1px solid #eee'

    const cameras = resumo.cameras.map(c =>
        `<tr><td style="${celula}">${escapar(c.nome)}</td><td style="${celula};color:#1e7d34">${numero(c.entradas)}</td><td style="${celula};color:#b3261e">${numero(c.saidas)}</td></tr>`
    ).join('') || `<tr><td style="${celula}" colspan="3">Nenhum registro no dia</td></tr>`

    const lista = (titulo, itens) => itens.length
        ? `<h3 style="color:#1F5C46;text-align:left;font-size:15px">${titulo}</h3><ul style="text-align:left;font-size:13px">${itens.map(i => `<li>${i}</li>`).join('')}</ul>`
        : ''

    return `
    <div style="background:#f4f7f9;padding:30px;font-family:Arial;text-align:center">
        <div style="max-width:520px;background:#fff;border-radius:14px;padding:28px;margin:auto">
            <img src="cid:snef-logo" alt="Groupe SNEF" style="max-width:120px;margin-bottom:12px">
            <h2 style="color:#1F5C46;margin:6px 0">${escapar(estacao)}: resumo de ${dataBr(resumo.dia)}</h2>
            <p>Olá ${escapar(nome)}, este é o movimento de ontem.</p>
            <p style="font-size:26px;margin:8px 0"><strong style="color:#1e7d34">${numero(resumo.entradas)}</strong> entradas &nbsp; <strong style="color:#b3261e">${numero(resumo.saidas)}</strong> saídas</p>
            <p style="font-size:12px;color:#666">Entradas: ${comparar(resumo.entradas, resumo.entradasAntes)}<br>Saídas: ${comparar(resumo.saidas, resumo.saidasAntes)}</p>
            ${resumo.horaForte === null ? '' : `<p>Horário de maior movimento: <strong>${String(resumo.horaForte).padStart(2, '0')}h</strong></p>`}
            <table style="width:100%;border-collapse:collapse;text-align:left;font-size:13px">
                <tr><th style="${celula}">Câmera</th><th style="${celula}">Entradas</th><th style="${celula}">Saídas</th></tr>
                ${cameras}
            </table>
            ${lista('Ocorrências registradas', resumo.ocorrencias.map(o => `${escapar(o.tipo)}: ${escapar(o.texto)}`))}
            ${lista('Câmeras que precisam de atenção', resumo.paradas.map(c => `${escapar(c.name)} está há ${c.horas}h sem contar`))}
        </div>
    </div>`
}

async function enviar(dbPromise, tenantId, destinatarios) {
    const [[tenant]] = await dbPromise.query('SELECT name FROM tenants WHERE id = ?', [tenantId])
    const resumo = await montar(dbPromise, tenantId)

    for (const destinatario of destinatarios) {
        await transporter.sendMail({
            from: process.env.MAIL_FROM,
            to: destinatario.email,
            subject: `Resumo do dia ${dataBr(resumo.dia)} | ${tenant.name} | SNEF`,
            html: html(resumo, tenant.name, destinatario.name),
            attachments: [logoAttachment()]
        })
    }
}

async function enviarATodos(dbPromise) {
    const [usuarios] = await dbPromise.query(
        'SELECT tenant_id, email, name FROM users WHERE active = TRUE AND notify_daily = TRUE'
    )

    for (const usuario of usuarios) {
        await enviar(dbPromise, usuario.tenant_id, [usuario])
            .catch(err => console.error('Erro ao enviar o resumo do dia:', err.message))
    }
}

function start(dbPromise) {
    cron.schedule('0 7 * * *', () => {
        enviarATodos(dbPromise).catch(err => console.error('Erro no resumo do dia:', err.message))
    }, { timezone: 'America/Sao_Paulo' })
}

module.exports = { start, enviar, montar }
