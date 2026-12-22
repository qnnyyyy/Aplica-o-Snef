function acerto(camera, contado) {
    if (!contado) return camera ? 0 : null
    return Math.round(Math.max(0, 1 - Math.abs(camera - contado) / contado) * 1000) / 10
}

function calcular({ camEntradas, camSaidas, manEntradas, manSaidas }) {
    const contado = manEntradas + manSaidas
    const erro = Math.abs(camEntradas - manEntradas) + Math.abs(camSaidas - manSaidas)

    return {
        entradas: acerto(camEntradas, manEntradas),
        saidas: acerto(camSaidas, manSaidas),
        geral: contado ? Math.round(Math.max(0, 1 - erro / contado) * 1000) / 10 : (erro ? 0 : null)
    }
}

module.exports = { calcular }
