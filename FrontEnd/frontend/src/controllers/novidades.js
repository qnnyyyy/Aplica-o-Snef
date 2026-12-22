const NOVIDADES = [
    {
        id: 'sem-contagem',
        titulo: 'Aviso de câmera sem contar',
        frase: 'A câmera responde, mas não conta ninguém: o sistema avisa.',
        itens: [
            'Faixa de alerta na tela inicial e e-mail para os administradores',
            'O tempo e o horário do aviso são ajustáveis em Permissões'
        ],
        figuras: [],
        telas: [['permissoes.html', 'Ajustar o aviso', true]]
    },
    {
        id: 'conferencia',
        titulo: 'Conferência de contagem',
        frase: 'Saiba quanto a câmera está acertando.',
        itens: [
            'Conte as passagens olhando a imagem ao vivo',
            'O sistema compara com a câmera e guarda a taxa de acerto'
        ],
        figuras: [],
        telas: [['conferencia.html', 'Conferir uma câmera', true]]
    },
    {
        id: 'ocorrencias',
        titulo: 'Ocorrências do dia',
        frase: 'O motivo de um dia fora do normal fica anotado junto dos números.',
        itens: [
            'Jogo, greve, chuva ou manutenção, anotados na tela de relatórios',
            'Aparecem na tela inicial, no Excel e no PDF'
        ],
        figuras: [],
        telas: [['reports.html', 'Abrir os relatórios']]
    },
    {
        id: 'resumo-diario',
        titulo: 'Resumo do dia por e-mail',
        frase: 'O movimento de ontem na caixa de entrada, sem abrir o sistema.',
        itens: [
            'Entradas, saídas, horário mais forte e comparação com a semana anterior',
            'Cada pessoa liga ou desliga no próprio perfil'
        ],
        figuras: [],
        telas: [['usuario.html', 'Abrir o perfil']]
    },
    {
        id: 'central',
        titulo: 'Central da Rede',
        frase: 'Todas as estações em uma tela, com prioridade para quem precisa de ação.',
        itens: [
            'Entradas, saídas e câmeras da rede inteira, ao vivo',
            'Estações em situação crítica ou de atenção aparecem primeiro',
            'Um clique abre a estação escolhida'
        ],
        figuras: [['central', 'Central da Rede']],
        telas: [['central.html', 'Abrir a Central', true]]
    },
    {
        id: 'painel',
        titulo: 'Modo Painel',
        frase: 'Uma tela cheia para a TV da sala de operação.',
        itens: [
            'Entradas e saídas do dia em números grandes',
            'Câmeras sem sinal em destaque, com atualização automática'
        ],
        figuras: [['painel', 'Modo Painel']],
        telas: [['painel.html', 'Abrir o Painel']]
    },
    {
        id: 'cameras',
        titulo: 'Câmeras sob controle',
        frase: 'Sabemos quais falham, quando e por quanto tempo.',
        itens: [
            'Porcentagem de tempo no ar de cada câmera',
            'Cada queda, quando voltou e o tempo médio para resolver',
            'Base para cobrar prazo da manutenção'
        ],
        figuras: [['saude', 'Saúde das câmeras'], ['alertas', 'Histórico de alertas']],
        telas: [['saude.html', 'Saúde das câmeras', true], ['alertas.html', 'Histórico de alertas']]
    },
    {
        id: 'previsao',
        titulo: 'Previsão do dia',
        frase: 'O horário de pico esperado antes de acontecer.',
        itens: [
            'Usa o mesmo dia da semana das últimas quatro semanas',
            'Mostra o movimento previsto e o horário de pico',
            'A precisão depende do histórico de cada estação'
        ],
        figuras: [['previsao', 'Previsto e realizado']],
        telas: [['previsao.html', 'Ver a previsão']]
    },
    {
        id: 'calor',
        titulo: 'Mapa de calor e comparativo',
        frase: 'Os dias e horários mais cheios, e como hoje se compara.',
        itens: [
            'Cada quadrado é a média de um dia da semana em uma hora',
            'Comparação com o dia anterior ou com a semana passada',
            'Os três horários mais movimentados'
        ],
        figuras: [['calor', 'Mapa de calor'], ['comparativo', 'Comparativo e pico']],
        telas: [['graficos.html', 'Abrir os gráficos']]
    },
    {
        id: 'relatorios',
        titulo: 'Relatórios prontos',
        frase: 'Resumo do mês em PDF, pronto para a diretoria.',
        itens: [
            'Totais, média por dia e comparação com o mês anterior',
            'Dias mais movimentados e quedas de câmeras',
            'Os relatórios comuns também saem em PDF, além do Excel'
        ],
        figuras: [['mensal', 'Na tela'], ['mensal-pdf', 'Em PDF', true]],
        telas: [['mensal.html', 'Relatório mensal'], ['reports.html', 'Relatórios']]
    },
    {
        id: 'acessos',
        titulo: 'Acessos protegidos',
        frase: 'Quem entra, o que fez e corte imediato quando preciso.',
        itens: [
            'Login em duas etapas, com código no celular',
            'Quem é removido ou rebaixado perde o acesso na hora',
            'Auditoria de convites, aprovações e remoções',
            'Limite de tentativas contra ataques'
        ],
        figuras: [['login-codigo', 'Código no celular'], ['sessao', 'Acesso cortado', true], ['auditoria', 'Quem fez o quê']],
        telas: [['seguranca.html', 'Segurança', true], ['auditoria.html', 'Auditoria', true]]
    },
    {
        id: 'dados',
        titulo: 'Dados protegidos',
        frase: 'Backup automático, conferido e com possibilidade de segunda cópia.',
        itens: [
            'Cópia todo dia e ao ligar o sistema, com restauração testada',
            'A segunda cópia pode ficar em outro disco ou na nuvem, após escolher a pasta',
            'Visível apenas para o dono da conta principal'
        ],
        figuras: [['backup', 'Cópia de segurança']],
        telas: [['seguranca.html', 'Ver a cópia de segurança', true]]
    },
    {
        id: 'lugar',
        titulo: 'Em qualquer lugar',
        frase: 'No computador, no celular e com a saúde do sistema à vista.',
        itens: [
            'Abre de qualquer aparelho da rede, sem instalar nada',
            'Banco, câmeras, e-mails e cópia de segurança em uma só tela'
        ],
        figuras: [['situacao', 'Situação do sistema'], ['celular', 'No celular', true]],
        telas: [['situacao.html', 'Situação do sistema', true]]
    }
]

const gestor = ['admin', 'dono'].includes((localStorage.getItem('role') || '').toLowerCase())

function figura([arquivo, legenda, estreita]) {
    return `<figure class="${estreita ? 'estreita' : ''}">
        <img src="./novidades/${arquivo}.webp" alt="${legenda}">
        <figcaption>${legenda}</figcaption>
    </figure>`
}

function botoes(telas) {
    const permitidas = telas.filter(([, , somenteGestor]) => gestor || !somenteGestor)
    if (!permitidas.length) return ''

    return `<div class="acoes">${permitidas.map(([pagina, texto]) =>
        `<a href="${pagina}"><button class="animated-button"><i class="fa-solid fa-arrow-right"></i> ${texto}</button></a>`
    ).join('')}</div>`
}

document.getElementById('atalhos').innerHTML = NOVIDADES
    .map(n => `<a href="#${n.id}">${n.titulo}</a>`)
    .join('')

document.getElementById('novidades').innerHTML = NOVIDADES.map(n => `
    <article id="${n.id}">
        <h3>${n.titulo}</h3>
        <p class="frase">${n.frase}</p>
        <ul>${n.itens.map(i => `<li>${i}</li>`).join('')}</ul>
        <div class="figuras">${n.figuras.map(figura).join('')}</div>
        ${botoes(n.telas)}
    </article>
`).join('')

const ampliada = document.getElementById('ampliada')

document.getElementById('novidades').addEventListener('click', (e) => {
    if (e.target.tagName !== 'IMG') return
    ampliada.querySelector('img').src = e.target.src
    ampliada.hidden = false
})

ampliada.addEventListener('click', () => { ampliada.hidden = true })
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ampliada.hidden = true })
