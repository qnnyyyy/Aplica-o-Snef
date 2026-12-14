import { faixa, numero } from './dados.js'

export const CORES = { marca: '#368D6D', escuro: '#1F5C46', entradas: '#2E8B57', saidas: '#C0392B', texto: '#333333', suave: '#777777' }

const fundoBranco = {
    id: 'fundoBranco',
    beforeDraw: (grafico) => {
        const { ctx, width, height } = grafico
        ctx.save()
        ctx.globalCompositeOperation = 'destination-over'
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, width, height)
        ctx.restore()
    }
}

const valoresNasBarras = {
    id: 'valoresNasBarras',
    afterDatasetsDraw: (grafico) => {
        const { ctx } = grafico
        const deitado = grafico.options.indexAxis === 'y'
        const soPico = grafico.data.labels.length > 8

        ctx.save()
        ctx.font = 'bold 12px Arial'
        ctx.textAlign = deitado ? 'left' : 'center'
        ctx.textBaseline = deitado ? 'middle' : 'bottom'
        grafico.data.datasets.forEach((serie, i) => {
            const pico = Math.max(...serie.data)
            ctx.fillStyle = serie.backgroundColor
            grafico.getDatasetMeta(i).data.forEach((barra, j) => {
                const valor = serie.data[j]
                if (!valor || (soPico && j !== serie.data.indexOf(pico))) return
                ctx.fillText(numero(valor), barra.x + (deitado ? 4 : 0), barra.y - (deitado ? 0 : 3))
            })
        })
        ctx.restore()
    }
}

export function configurar(titulo, rotulos, itens, { deitado = false } = {}) {
    return {
        type: 'bar',
        data: {
            labels: rotulos,
            datasets: [
                { label: 'Entradas', data: itens.map(i => i.entradas), backgroundColor: CORES.entradas, borderRadius: 3 },
                { label: 'Saídas', data: itens.map(i => i.saidas), backgroundColor: CORES.saidas, borderRadius: 3 }
            ]
        },
        options: {
            indexAxis: deitado ? 'y' : 'x',
            animation: false,
            interaction: { mode: 'index', intersect: false, axis: deitado ? 'y' : 'x' },
            layout: { padding: { top: 6, right: deitado ? 48 : 12 } },
            plugins: {
                title: { display: true, text: titulo, color: CORES.escuro, font: { size: 15, weight: 'bold' }, align: 'start' },
                legend: { position: 'top', align: 'end', labels: { boxWidth: 12 } }
            },
            scales: {
                x: { beginAtZero: true, grid: { display: deitado }, ...(deitado ? { grace: '8%' } : {}) },
                y: { beginAtZero: true, grid: { display: !deitado }, ...(deitado ? {} : { grace: '12%' }) }
            }
        },
        plugins: [fundoBranco, valoresNasBarras]
    }
}

function desenhar(configuracao, largura, altura) {
    const canvas = document.createElement('canvas')
    canvas.width = largura
    canvas.height = altura
    configuracao.options.responsive = false
    configuracao.options.devicePixelRatio = 2

    const grafico = new window.Chart(canvas.getContext('2d'), configuracao)
    const imagem = canvas.toDataURL('image/png')
    grafico.destroy()

    return { imagem, largura, altura }
}

export const porHora = (resumo) => configurar('Movimento por hora do dia', resumo.horas.map(h => faixa(h.hora)), resumo.horas)

export const porDia = (resumo) => configurar('Movimento por dia', resumo.dias.map(d => d.diaBr.slice(0, 5)), resumo.dias)

export const porCamera = (resumo) => configurar('Movimento por câmera', resumo.cameras.map(c => c.camera), resumo.cameras, { deitado: true })

export function imagens(resumo) {
    return {
        hora: desenhar(porHora(resumo), 1000, 320),
        dia: desenhar(porDia(resumo), 1000, 300),
        camera: desenhar(porCamera(resumo), 1000, Math.max(220, 90 + resumo.cameras.length * 54))
    }
}
