const SELETOR = '.metric-value, .kpi strong, .compare-kpi strong, .agora strong, .numeros strong, .contar strong, .stat-number, .valor'

function ajustar(el) {
    el.style.fontSize = ''
    el.style.maxWidth = '100%'
    el.style.overflow = 'hidden'
    el.style.whiteSpace = 'nowrap'
    let tamanho = parseFloat(getComputedStyle(el).fontSize)
    while (el.clientWidth && el.scrollWidth > el.clientWidth && tamanho > 12) {
        tamanho -= 2
        el.style.fontSize = `${tamanho}px`
    }
}

const ajustarTodos = () => document.querySelectorAll(SELETOR).forEach(ajustar)

function iniciar() {
    new MutationObserver(ajustarTodos).observe(document.body, { childList: true, characterData: true, subtree: true })
    window.addEventListener('resize', ajustarTodos)
    ajustarTodos()
}

if (document.body) iniciar()
else document.addEventListener('DOMContentLoaded', iniciar)
