import { mapearLinha, resumir, indicadores, faixa } from '../relatorio/dados.js'
import { imagens, porHora, porCamera } from '../relatorio/graficos.js'
import { gerarExcel } from '../relatorio/excel.js'
import { gerarPdf } from '../relatorio/pdf.js'
import logoUrl from '../assets/snef_fr.jpg'

const API_BASE_URL = '/api';
const POR_VEZ = 500;

const escapar = (texto) => String(texto ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]))

const elements = {
    btnApply: document.getElementById('btn-apply-filters'),
    tbody: document.getElementById('report-tbody'),
    zone: document.getElementById('zone-select'),
    camera: document.getElementById('camera-select'),
    table: document.getElementById('results-table'),
    exportToolbar: document.getElementById('export-toolbar'),
    btnExport: document.getElementById('btn-export-full-report'),
    btnExportSelected: document.getElementById('btn-export-selected'),
    btnExportPdf: document.getElementById('btn-export-pdf'),
    selectedCount: document.getElementById('selected-count'),
    checkAll: document.getElementById('check-all'),
    loading: document.getElementById('loading-message')
};

let allZones = [];
let allCameras = [];
let currentReportData = [];
let selectedRows = new Set();
let consulta = null;
let anterior = null;
let estacao = 'SNEF';
const graficosDaTela = [];

async function carregarFiltros() {
    const token = localStorage.getItem('token');
    fetch(`${API_BASE_URL}/tenant-info`, { headers: { 'Authorization': `Bearer ${token}` } })
        .then(r => r.json())
        .then(r => { estacao = r.data?.tenant?.name || estacao })
        .catch(() => {});

    try {
        const response = await fetch(`${API_BASE_URL}/reports/filters`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const result = await response.json();
        
        if (result.status === 'success') {
            allZones = result.data.zones || [];
            allCameras = result.data.cameras || [];

            atualizarDropdowns(true);

            elements.loading.style.display = 'none';
            elements.btnApply.disabled = false;
        }
    } catch (err) {
        console.error('Erro ao carregar filtros:', err);
        elements.loading.textContent = 'Erro ao carregar filtros';
    }
}

function atualizarDropdowns(resetSelection = false) {
    const currentZone = elements.zone.value;
    const currentCam = elements.camera.value;

    elements.zone.innerHTML = '<option value="">Todas as Zonas</option>' +
        allZones.map(z => `<option value="${z.id}">${z.name}</option>`).join('');

    if (!resetSelection && currentZone) elements.zone.value = currentZone;

    const selectedZone = elements.zone.value;
    const filteredCameras = selectedZone
        ? allCameras.filter(c => c.zone_id == selectedZone)
        : allCameras;

    elements.camera.innerHTML = '<option value="">Todas as Câmeras</option>' +
        filteredCameras.map(c => `<option value="${c.id}">${c.name} (${c.camera_id || 'N/A'})</option>`).join('');

    if (!resetSelection && currentCam) elements.camera.value = currentCam;
}

const valorDe = (id) => document.getElementById(id).value || ''

const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const somarDias = (iso, dias) => {
    const data = new Date(iso + 'T12:00:00')
    data.setDate(data.getDate() + dias)
    return isoLocal(data)
}

function lerFiltros() {
    return {
        dateStart: valorDe('date-start'),
        dateEnd: valorDe('date-end'),
        timeStart: valorDe('time-start'),
        timeEnd: valorDe('time-end'),
        zone: elements.zone.value || '',
        camera: elements.camera.value || ''
    }
}

async function consultar(filtros) {
    const response = await fetch(`${API_BASE_URL}/reports?${new URLSearchParams(filtros)}`, {
        headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);

    const result = await response.json();
    if (result.status !== 'success') throw new Error(result.message || 'Erro na resposta do servidor');
    return result.data.details || [];
}

async function totaisDoPeriodoAnterior(filtros) {
    const { dateStart, dateEnd } = filtros
    if (!dateStart || !dateEnd || dateEnd < dateStart) return null

    const duracao = Math.round((new Date(dateEnd) - new Date(dateStart)) / 86400000) + 1
    const linhas = await consultar({ ...filtros, dateStart: somarDias(dateStart, -duracao), dateEnd: somarDias(dateStart, -1) })
    const { entradas, saidas } = resumir(linhas.map(mapearLinha))
    return { entradas, saidas }
}

function descrever(filtros) {
    const br = (iso) => iso.split('-').reverse().join('/')
    const { dateStart, dateEnd, timeStart, timeEnd } = filtros

    let periodo = 'Todo o período'
    if (dateStart && dateEnd) periodo = dateStart === dateEnd ? br(dateStart) : `${br(dateStart)} a ${br(dateEnd)}`
    else if (dateStart) periodo = `A partir de ${br(dateStart)}`
    else if (dateEnd) periodo = `Até ${br(dateEnd)}`

    const horario = timeStart || timeEnd ? `das ${timeStart || '00:00'} às ${timeEnd || '23:59'}, em cada dia` : 'O dia todo'

    return {
        periodo,
        horario,
        zona: elements.zone.selectedOptions[0]?.textContent || 'Todas as Zonas',
        camera: elements.camera.selectedOptions[0]?.textContent || 'Todas as Câmeras'
    }
}

let ocorrencias = []
const gestor = ['admin', 'dono'].includes((localStorage.getItem('role') || '').toLowerCase())

async function chamarOcorrencias(caminho = '', opcoes = {}) {
    const response = await fetch(`${API_BASE_URL}/ocorrencias${caminho}`, {
        ...opcoes,
        headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}`, 'Content-Type': 'application/json' }
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message);
    return result.data;
}

async function carregarOcorrencias() {
    const { dateStart, dateEnd } = lerFiltros()
    ocorrencias = await chamarOcorrencias(`?${new URLSearchParams({ dateStart, dateEnd })}`).catch(() => [])

    document.getElementById('ocorrencias-total').textContent = ocorrencias.length ? `(${ocorrencias.length})` : ''
    document.getElementById('lista-ocorrencias').innerHTML = ocorrencias.length
        ? ocorrencias.map(o => `
            <li>
                <strong>${o.dia.split('-').reverse().join('/')}</strong>
                <span>${escapar(o.tipo)}: ${escapar(o.texto)}</span>
                ${gestor ? `<button type="button" data-id="${o.id}" title="Apagar"><i class="fa-solid fa-trash"></i></button>` : ''}
            </li>`).join('')
        : '<li>Nada anotado neste período</li>'
}

async function buscarRelatorio() {
    elements.btnApply.disabled = true;
    elements.btnApply.textContent = "Buscando...";

    const filtros = lerFiltros()
    const descricao = descrever(filtros)

    try {
        const [dados, totais] = await Promise.all([consultar(filtros), totaisDoPeriodoAnterior(filtros).catch(() => null)])
        currentReportData = dados;
        anterior = totais;
        await carregarOcorrencias();
        consulta = descricao;
        renderizarTabela(currentReportData);
        renderizarResumo(currentReportData);
    } catch (err) {
        console.error('Erro na busca:', err);
        alert("Erro ao buscar dados: " + err.message);
        elements.tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:red;">Erro: ${escapar(err.message)}</td></tr>`;
    } finally {
        elements.btnApply.disabled = false;
        elements.btnApply.textContent = "Gerar Relatório";
    }
}

function renderizarResumo(dados) {
    const area = document.getElementById('resumo')
    graficosDaTela.splice(0).forEach(g => g.destroy())
    area.style.display = dados.length ? 'block' : 'none'
    if (!dados.length) return

    const resumo = resumir(dados.map(mapearLinha))
    document.getElementById('cartoes').innerHTML = indicadores(resumo, anterior).map(i => `
        <div class="cartao ${i.cor || ''}">
            <small>${escapar(i.rotulo)}</small>
            <strong>${escapar(i.valor)}</strong>
            <span>${escapar(i.detalhe)}</span>
        </div>`).join('')

    for (const [id, montar] of [['grafico-hora', porHora], ['grafico-camera', porCamera]]) {
        const configuracao = montar(resumo)
        configuracao.options.maintainAspectRatio = false
        graficosDaTela.push(new window.Chart(document.getElementById(id), configuracao))
    }
}

function renderizarTabela(dados) {
    elements.table.style.display = dados.length ? 'table' : 'none';
    elements.exportToolbar.style.display = dados.length ? 'flex' : 'none';

    selectedRows.clear();
    atualizarBarraSelecao();
    elements.tbody.innerHTML = '';
    mostradas = 0;

    if (dados.length === 0) {
        elements.tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:#999;">Nenhum registro encontrado</td></tr>';
        atualizarBotaoMais();
        return;
    }

    mostrarMais();
}

let mostradas = 0;

function linhaDaTabela(row, index) {
    const marcada = selectedRows.has(index);

    return `
        <tr data-index="${index}" class="${marcada ? 'row-selected' : ''}">
            <td><input type="checkbox" class="row-check" data-index="${index}" ${marcada ? 'checked' : ''}></td>
            <td>${new Date(row.event_time).toLocaleDateString('pt-BR')} · ${faixa(new Date(row.event_time).getHours())}</td>
            <td>${escapar(row.camera_friendly_name)} (${escapar(row.camera_serial || 'S/N')})</td>
            <td>${escapar(row.zone)}</td>
            <td class="direction-IN">${(parseInt(row.total_in) || 0).toLocaleString('pt-BR')}</td>
            <td class="direction-OUT">${(parseInt(row.total_out) || 0).toLocaleString('pt-BR')}</td>
            <td><button class="btn-export-row" onclick="exportarLinha(${index})">Exportar</button></td>
        </tr>
    `;
}

function mostrarMais() {
    const lote = currentReportData.slice(mostradas, mostradas + POR_VEZ);
    elements.tbody.insertAdjacentHTML('beforeend', lote.map((row, i) => linhaDaTabela(row, mostradas + i)).join(''));
    mostradas += lote.length;
    atualizarBotaoMais();
}

function atualizarBotaoMais() {
    const botao = document.getElementById('btn-mais');
    const faltam = currentReportData.length - mostradas;
    botao.style.display = faltam > 0 ? 'block' : 'none';
    botao.textContent = `Mostrar mais (${mostradas.toLocaleString('pt-BR')} de ${currentReportData.length.toLocaleString('pt-BR')})`;
}

function atualizarBarraSelecao() {
    const total = currentReportData.length;
    const selecionados = selectedRows.size;

    elements.selectedCount.textContent = selecionados;
    elements.btnExportSelected.disabled = selecionados === 0;

    if (elements.checkAll) {
        elements.checkAll.checked = total > 0 && selecionados === total;
        elements.checkAll.indeterminate = selecionados > 0 && selecionados < total;
    }
}

elements.tbody.addEventListener('change', (e) => {
    if (!e.target.classList.contains('row-check')) return;

    const indice = Number(e.target.dataset.index);
    if (e.target.checked) selectedRows.add(indice);
    else selectedRows.delete(indice);
    e.target.closest('tr').classList.toggle('row-selected', e.target.checked);
    atualizarBarraSelecao();
});

document.getElementById('btn-mais').addEventListener('click', mostrarMais);

elements.checkAll.addEventListener('change', () => {
    const marcar = elements.checkAll.checked;
    selectedRows.clear();
    if (marcar) currentReportData.forEach((_, i) => selectedRows.add(i));

    elements.tbody.querySelectorAll('.row-check').forEach(chk => {
        chk.checked = marcar;
        chk.closest('tr').classList.toggle('row-selected', marcar);
    });

    atualizarBarraSelecao();
});

elements.zone.addEventListener('change', () => atualizarDropdowns(false));
elements.btnApply.addEventListener('click', buscarRelatorio);

const linhasSelecionadas = () => [...selectedRows].sort((a, b) => a - b).map(i => currentReportData[i])

let logo = null

async function carregarLogo() {
    if (logo) return logo
    try {
        const arquivo = await (await fetch(logoUrl)).blob()
        logo = await new Promise(resolve => {
            const leitor = new FileReader()
            leitor.onload = () => resolve(leitor.result)
            leitor.readAsDataURL(arquivo)
        })
    } catch {
        logo = null
    }
    return logo
}

async function prepararRelatorio(dados, completo) {
    const linhas = dados.map(mapearLinha).sort((a, b) => a.momento - b.momento)
    const resumo = resumir(linhas)

    return {
        linhas,
        resumo,
        graficos: imagens(resumo),
        logo: await carregarLogo(),
        contexto: {
            ...consulta,
            estacao,
            geradoEm: new Date().toLocaleString('pt-BR'),
            anterior: completo ? anterior : null,
            ocorrencias
        }
    }
}

const nomeDoArquivo = (extensao) => {
    const limpo = (texto) => texto.normalize('NFD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-')
    return `SNEF_${limpo(estacao)}_${limpo(consulta.periodo.replace(/\//g, '-'))}.${extensao}`
}

async function exportar(formato, dados, botao, completo) {
    const biblioteca = formato === 'xlsx' ? window.ExcelJS : window.jspdf
    if (!biblioteca || !window.Chart) {
        alert('Biblioteca de exportação não carregada. Verifique sua conexão e tente novamente.')
        return
    }
    if (!dados.length) {
        alert('Nenhum dado para exportar.')
        return
    }

    if (botao) botao.disabled = true
    try {
        const relatorio = await prepararRelatorio(dados, completo)

        if (formato === 'pdf') {
            gerarPdf(relatorio).save(nomeDoArquivo('pdf'))
            return
        }

        const blob = new Blob([await gerarExcel(relatorio)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = nomeDoArquivo('xlsx')
        document.body.appendChild(a)
        a.click()
        a.remove()
        URL.revokeObjectURL(url)
    } catch (err) {
        console.error('Erro ao exportar:', err)
        alert('Não foi possível gerar o arquivo: ' + err.message)
    } finally {
        if (botao) botao.disabled = false
        atualizarBarraSelecao()
    }
}

window.exportarLinha = (index) => exportar('xlsx', [currentReportData[index]], null, false)

elements.btnExport.addEventListener('click', () => exportar('xlsx', currentReportData, elements.btnExport, true))
elements.btnExportSelected.addEventListener('click', () => exportar('xlsx', linhasSelecionadas(), elements.btnExportSelected, false))
elements.btnExportPdf.addEventListener('click', () => {
    const marcadas = selectedRows.size > 0
    exportar('pdf', marcadas ? linhasSelecionadas() : currentReportData, elements.btnExportPdf, !marcadas)
})

const ATALHOS = {
    hoje: (hoje) => [hoje, hoje],
    ontem: (hoje) => [somarDias(hoje, -1), somarDias(hoje, -1)],
    semana: (hoje) => [somarDias(hoje, -6), hoje],
    trinta: (hoje) => [somarDias(hoje, -29), hoje],
    mes: (hoje) => [hoje.slice(0, 8) + '01', hoje],
    tudo: () => ['', '']
}

function marcarAtalho(botao) {
    document.querySelectorAll('.atalho').forEach(a => a.classList.toggle('atual', a === botao))
}

document.getElementById('atalhos').addEventListener('click', (e) => {
    const botao = e.target.closest('.atalho')
    if (!botao || elements.btnApply.disabled) return

    const [inicio, fim] = ATALHOS[botao.dataset.periodo](isoLocal(new Date()))
    document.getElementById('date-start').value = inicio
    document.getElementById('date-end').value = fim
    marcarAtalho(botao)
    buscarRelatorio()
})

for (const id of ['date-start', 'date-end']) document.getElementById(id).addEventListener('change', () => marcarAtalho(null))

document.getElementById('btn-limpar').addEventListener('click', () => {
    for (const id of ['date-start', 'date-end', 'time-start', 'time-end']) document.getElementById(id).value = ''
    elements.zone.value = ''
    atualizarDropdowns(true)
    marcarAtalho(null)
})

const formulario = document.getElementById('form-ocorrencia')
formulario.hidden = !gestor
document.getElementById('oc-dia').value = isoLocal(new Date())

formulario.addEventListener('submit', async (e) => {
    e.preventDefault()
    try {
        await chamarOcorrencias('', {
            method: 'POST',
            body: JSON.stringify({ dia: valorDe('oc-dia'), tipo: valorDe('oc-tipo'), texto: valorDe('oc-texto') })
        })
        document.getElementById('oc-texto').value = ''
        await carregarOcorrencias()
    } catch (err) {
        alert(err.message)
    }
})

document.getElementById('lista-ocorrencias').addEventListener('click', async (e) => {
    const botao = e.target.closest('button[data-id]')
    if (!botao || !confirm('Apagar esta anotação?')) return
    try {
        await chamarOcorrencias(`/${botao.dataset.id}`, { method: 'DELETE' })
        await carregarOcorrencias()
    } catch (err) {
        alert(err.message)
    }
})

document.getElementById('ocorrencias').addEventListener('toggle', (e) => { if (e.target.open) carregarOcorrencias() })

document.addEventListener('DOMContentLoaded', carregarFiltros);