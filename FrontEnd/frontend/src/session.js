import './numeros.js'
(function () {
    const fetchOriginal = window.fetch

    window.fetch = async function (...argumentos) {
        const resposta = await fetchOriginal.apply(this, argumentos)
        const endereco = String(argumentos[0] && argumentos[0].url || argumentos[0])

        if (resposta.status === 401 && endereco.includes('/api/') && localStorage.getItem('token')) {
            localStorage.clear()
            window.location.href = 'login.html?sessao=encerrada'
        }
        return resposta
    }
})()
