const token = localStorage.getItem('token')

function duracao(segundos) {
    const dias = Math.floor(segundos / 86400)
    const horas = Math.floor((segundos % 86400) / 3600)
    const minutos = Math.floor((segundos % 3600) / 60)
    if (dias) return `${dias}d ${horas}h`
    return horas ? `${horas}h ${minutos}min` : `${minutos} min`
}

function quando(data) {
    if (!data) return 'Nunca'
    const minutos = Math.round((Date.now() - new Date(data).getTime()) / 60000)
    if (minutos < 1) return 'agora mesmo'
    if (minutos < 60) return `há ${minutos} min`
    if (minutos < 1440) return `há ${Math.floor(minutos / 60)}h`
    return `há ${Math.floor(minutos / 1440)} dias`
}

const pill = (classe, icone, texto) => `<span class="pill ${classe}"><i class="fa-solid ${icone}"></i> ${texto}</span>`

function cartao(titulo, valor, estado, detalhe) {
    return `<div class="card item"><h4>${titulo}</h4><strong>${valor}</strong>${estado}<small>${detalhe}</small></div>`
}

function montar(d) {
    const resumo = document.getElementById('resumo')
    const tudoCerto = d.overall === 'ok'
    resumo.className = `card resumo ${tudoCerto ? 'ok' : 'atencao'}`
    resumo.innerHTML = tudoCerto
        ? '<i class="fa-solid fa-circle-check"></i><div><h3>Tudo funcionando</h3><p>Nenhum ponto de atenção no momento.</p></div>'
        : '<i class="fa-solid fa-triangle-exclamation"></i><div><h3>Há pontos de atenção</h3><p>Veja abaixo o que precisa de cuidado.</p></div>'

    const cameras = d.cameras
    const emails = {
        ok: ['ok', 'fa-circle-check', 'Funcionando', 'Avisos ativos'],
        falha: ['atencao', 'fa-triangle-exclamation', 'Sem conexão', 'Avisos podem não chegar'],
        nao_configurado: ['atencao', 'fa-triangle-exclamation', 'Não configurado', 'Avisos não serão enviados']
    }
    const [classeEmail, iconeEmail, tituloEmail, textoEmail] = emails[d.email]

    const itens = [
        cartao('Banco de dados', `${d.database.latency_ms} ms`, pill('ok', 'fa-circle-check', 'Conectado'), 'Tempo de resposta'),
        cartao('Câmeras', `${cameras.online} de ${cameras.total}`,
            cameras.offline ? pill('atencao', 'fa-triangle-exclamation', `${cameras.offline} sem sinal`) : pill('ok', 'fa-circle-check', 'Todas online'),
            `Último dado recebido: ${quando(cameras.last_data_at)}`),
        cartao('Envio de e-mails', tituloEmail, pill(classeEmail, iconeEmail, textoEmail), 'Usado nos alertas e relatórios'),
        cartao('Servidor', duracao(d.server.uptime_seconds), pill('ok', 'fa-circle-check', 'No ar'), `Ligado em ${new Date(d.server.started_at).toLocaleString('pt-BR')}`),
        cartao('Alertas não lidos', d.unread_alerts, d.unread_alerts ? pill('atencao', 'fa-bell', 'Veja no sino') : pill('ok', 'fa-circle-check', 'Nenhum'), 'Quedas e retornos de câmeras')
    ]

    if (d.backup) {
        itens.push(cartao('Cópia de segurança', quando(d.backup.last),
            d.backup.late ? pill('atencao', 'fa-triangle-exclamation', 'Atrasada') : pill('ok', 'fa-circle-check', 'Em dia'),
            'Última cópia completa dos dados'))
    }

    document.getElementById('grade').innerHTML = itens.join('')
    document.getElementById('atualizado').textContent = `Atualizado às ${new Date().toLocaleTimeString('pt-BR')}`
}

function mostrarFalha() {
    const resumo = document.getElementById('resumo')
    resumo.className = 'card resumo'
    resumo.innerHTML = '<i class="fa-solid fa-circle-xmark" style="color:#D9534F"></i><div><h3>Sem resposta do servidor</h3><p>Tentando de novo em instantes.</p></div>'
}

async function carregar() {
    try {
        const res = await fetch('/api/system/status', { headers: { 'Authorization': `Bearer ${token}` } })
        const dados = await res.json()
        if (!res.ok) throw new Error()
        montar(dados.data)
    } catch {
        mostrarFalha()
    }
}

carregar()
setInterval(carregar, 30000)
