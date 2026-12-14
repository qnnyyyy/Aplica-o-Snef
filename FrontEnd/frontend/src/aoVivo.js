export function ligarImagem(imagem, cameraId, avisar) {
    const cabecalho = { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
    let parado = false
    let atual = null
    let numero = 0

    const buscar = (tipo) => fetch(`/api/cameras/${cameraId}/${tipo}`, { headers: cabecalho })

    async function proxima() {
        if (parado || !imagem.isConnected) return

        const comecou = Date.now()
        let intervalo = 40
        let aviso = ''

        try {
            let resposta = await buscar(`quadro?depois=${numero}`)
            if (resposta.ok) {
                numero = Number(resposta.headers.get('X-Quadro'))
            } else {
                resposta = await buscar('snapshot')
                intervalo = 1000
                aviso = 'Sem vídeo ao vivo, mostrando foto'
            }
            if (!resposta.ok) throw new Error((await resposta.json()).message)

            const foto = await resposta.blob()
            if (parado) return

            if (atual) URL.revokeObjectURL(atual)
            atual = URL.createObjectURL(foto)
            imagem.src = atual
            avisar(aviso)
        } catch (err) {
            if (parado) return
            avisar(err.message)
            intervalo = 3000
        }

        setTimeout(proxima, Math.max(0, intervalo - (Date.now() - comecou)))
    }

    avisar('Conectando na câmera...')
    proxima()

    return () => {
        parado = true
        imagem.removeAttribute('src')
        if (atual) URL.revokeObjectURL(atual)
    }
}
