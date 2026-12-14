const DIAS_DA_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

const dois = (n) => String(n).padStart(2, '0')

export const numero = (n) => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })

export const faixa = (hora) => `${dois(hora)}h`

export function mapearLinha(row) {
    const momento = new Date(row.event_time)

    return {
        momento,
        dia: `${momento.getFullYear()}-${dois(momento.getMonth() + 1)}-${dois(momento.getDate())}`,
        diaBr: momento.toLocaleDateString('pt-BR'),
        hora: momento.getHours(),
        camera: row.camera_friendly_name,
        serial: row.camera_serial || 'S/N',
        zona: row.zone,
        local: row.local || '',
        entradas: parseInt(row.total_in) || 0,
        saidas: parseInt(row.total_out) || 0
    }
}

function agrupar(linhas, chaveDe, inicial) {
    const grupos = new Map()

    for (const linha of linhas) {
        const chave = chaveDe(linha)
        const grupo = grupos.get(chave) || { ...inicial(linha), entradas: 0, saidas: 0 }
        grupo.entradas += linha.entradas
        grupo.saidas += linha.saidas
        grupos.set(chave, grupo)
    }

    return [...grupos.values()]
}

const maior = (lista) => lista.reduce((melhor, item) => (!melhor || item.entradas > melhor.entradas ? item : melhor), null)

export function resumir(linhas) {
    const entradas = linhas.reduce((s, l) => s + l.entradas, 0)
    const saidas = linhas.reduce((s, l) => s + l.saidas, 0)
    const parte = (valor) => entradas ? valor / entradas : 0

    const dias = agrupar(linhas, l => l.dia, l => ({ dia: l.dia, diaBr: l.diaBr, semana: DIAS_DA_SEMANA[l.momento.getDay()] }))
        .sort((a, b) => a.dia.localeCompare(b.dia))

    const horas = Array.from({ length: 24 }, (_, hora) => ({ hora, entradas: 0, saidas: 0 }))
    for (const linha of linhas) {
        horas[linha.hora].entradas += linha.entradas
        horas[linha.hora].saidas += linha.saidas
    }

    const cameras = agrupar(linhas, l => l.camera + '|' + l.serial, l => ({ camera: l.camera, serial: l.serial, zona: l.zona, local: l.local }))
        .map(c => ({ ...c, parte: parte(c.entradas) }))
        .sort((a, b) => b.entradas - a.entradas)

    const zonas = agrupar(linhas, l => l.zona, l => ({ zona: l.zona }))
        .map(z => ({ ...z, parte: parte(z.entradas) }))
        .sort((a, b) => b.entradas - a.entradas)

    const porHora = agrupar(linhas, l => [l.dia, l.hora, l.camera, l.serial].join('|'), l => ({
        momento: l.momento, dia: l.dia, diaBr: l.diaBr, hora: l.hora, camera: l.camera, serial: l.serial, zona: l.zona, local: l.local
    })).sort((a, b) => a.dia.localeCompare(b.dia) || a.hora - b.hora || a.camera.localeCompare(b.camera))

    const momentos = agrupar(linhas, l => l.dia + '|' + l.hora, l => ({ dia: l.dia, diaBr: l.diaBr, hora: l.hora }))

    const calor = dias.map(d => ({ ...d, horas: Array(24).fill(0) }))
    const posicao = new Map(calor.map((d, i) => [d.dia, i]))
    for (const momento of momentos) calor[posicao.get(momento.dia)].horas[momento.hora] = momento.entradas

    return {
        entradas,
        saidas,
        dias,
        horas,
        cameras,
        zonas,
        porHora,
        calor,
        horasComDados: momentos.length,
        mediaPorHora: momentos.length ? entradas / momentos.length : 0,
        mediaPorDia: dias.length ? entradas / dias.length : 0,
        pico: maior(momentos),
        horaForte: entradas ? maior(horas) : null,
        diaForte: maior(dias)
    }
}

export function variacao(atual, anterior) {
    if (anterior === null || anterior === undefined) return ''
    if (!anterior) return 'sem dados no período anterior'
    const pct = (atual - anterior) / anterior * 100
    return `${pct >= 0 ? '+' : ''}${numero(pct)}% que o período anterior`
}

export function indicadores(resumo, anterior) {
    const { pico, horaForte, diaForte, cameras } = resumo

    return [
        { rotulo: 'Entradas', valor: numero(resumo.entradas), detalhe: variacao(resumo.entradas, anterior?.entradas), cor: 'entradas' },
        { rotulo: 'Saídas', valor: numero(resumo.saidas), detalhe: variacao(resumo.saidas, anterior?.saidas), cor: 'saidas' },
        { rotulo: 'Média por dia', valor: numero(resumo.mediaPorDia), detalhe: `${numero(resumo.dias.length)} ${resumo.dias.length === 1 ? 'dia' : 'dias'} com movimento` },
        { rotulo: 'Média por hora', valor: numero(resumo.mediaPorHora), detalhe: `${numero(resumo.horasComDados)} horas com registro` },
        { rotulo: 'Pico', valor: pico ? numero(pico.entradas) : '0', detalhe: pico ? `${pico.diaBr} às ${faixa(pico.hora)}` : '' },
        { rotulo: 'Horário mais forte', valor: horaForte ? faixa(horaForte.hora) : '-', detalhe: horaForte ? `${numero(horaForte.entradas)} entradas somadas` : '' },
        { rotulo: 'Dia mais forte', valor: diaForte ? diaForte.diaBr.slice(0, 5) : '-', detalhe: diaForte ? `${numero(diaForte.entradas)} entradas (${diaForte.semana})` : '' },
        { rotulo: 'Câmera líder', valor: cameras[0]?.camera || '-', detalhe: cameras[0] ? `${numero(cameras[0].parte * 100)}% das entradas` : '' }
    ]
}
