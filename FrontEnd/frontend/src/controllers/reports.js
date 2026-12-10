const API_BASE_URL = '/api';

const elements = {
    btnApply: document.getElementById('btn-apply-filters'),
    tbody: document.getElementById('report-tbody'),
    zone: document.getElementById('zone-select'),
    camera: document.getElementById('camera-select'),
    table: document.getElementById('results-table'),
    totalIn: document.getElementById('report-total-in'),
    totalOut: document.getElementById('report-total-out'),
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

const CORES = { primaria: '368D6D', entradas: '28a745', saidas: 'dc3545' };

async function carregarFiltros() {
    const token = localStorage.getItem('token');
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

async function buscarRelatorio() {
    const token = localStorage.getItem('token');
    
    elements.btnApply.disabled = true;
    elements.btnApply.textContent = "Buscando...";

    const params = new URLSearchParams({
        dateStart: document.getElementById('date-start').value || '',
        dateEnd: document.getElementById('date-end').value || '',
        timeStart: document.getElementById('time-start').value || '',
        timeEnd: document.getElementById('time-end').value || '',
        zone: elements.zone.value || '',
        camera: elements.camera.value || ''
    });

    try {
        const response = await fetch(`${API_BASE_URL}/reports?${params}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        
        const result = await response.json();
        
        if (result.status === 'success') {
            currentReportData = result.data.details || [];
            renderizarTabela(currentReportData);
        } else {
            throw new Error(result.message || 'Erro na resposta do servidor');
        }
    } catch (err) {
        console.error('Erro na busca:', err);
        alert("Erro ao buscar dados: " + err.message);
        elements.tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:red;">Erro: ${err.message}</td></tr>`;
    } finally {
        elements.btnApply.disabled = false;
        elements.btnApply.textContent = "Gerar Relatório";
    }
}

function renderizarTabela(dados) {
    elements.table.style.display = dados.length ? 'table' : 'none';
    elements.exportToolbar.style.display = dados.length ? 'flex' : 'none';

    selectedRows.clear();
    atualizarBarraSelecao();

    let somaIn = 0, somaOut = 0;

    if (dados.length === 0) {
        elements.tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:#999;">Nenhum registro encontrado</td></tr>';
        elements.totalIn.textContent = '0';
        elements.totalOut.textContent = '0';
        return;
    }

    elements.tbody.innerHTML = dados.map((row, index) => {
        const valIn = parseInt(row.total_in) || 0;
        const valOut = parseInt(row.total_out) || 0;
        somaIn += valIn;
        somaOut += valOut;

        const dataFmt = new Date(row.event_time).toLocaleString('pt-BR');

        return `
            <tr data-index="${index}">
                <td><input type="checkbox" class="row-check" data-index="${index}"></td>
                <td>${dataFmt}</td>
                <td>${row.camera_friendly_name} (${row.camera_serial || 'S/N'})</td>
                <td>${row.zone}</td>
                <td class="direction-IN">${valIn}</td>
                <td class="direction-OUT">${valOut}</td>
                <td><button class="btn-export-row" onclick="exportarLinha(${index})">Exportar</button></td>
            </tr>
        `;
    }).join('');

    elements.totalIn.textContent = somaIn;
    elements.totalOut.textContent = somaOut;

    elements.checkAll.checked = false;
    elements.checkAll.indeterminate = false;

    elements.tbody.querySelectorAll('.row-check').forEach(chk => {
        chk.addEventListener('change', () => {
            const idx = Number(chk.dataset.index);
            if (chk.checked) selectedRows.add(idx);
            else selectedRows.delete(idx);
            chk.closest('tr').classList.toggle('row-selected', chk.checked);
            atualizarBarraSelecao();
        });
    });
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

elements.checkAll.addEventListener('change', () => {
    const marcar = elements.checkAll.checked;
    selectedRows.clear();

    elements.tbody.querySelectorAll('.row-check').forEach(chk => {
        chk.checked = marcar;
        chk.closest('tr').classList.toggle('row-selected', marcar);
        if (marcar) selectedRows.add(Number(chk.dataset.index));
    });

    atualizarBarraSelecao();
});

elements.zone.addEventListener('change', () => atualizarDropdowns(false));
elements.btnApply.addEventListener('click', buscarRelatorio);

function mapearLinha(row) {
    const momento = new Date(row.event_time);

    return {
        momento,
        dataHora: momento.toLocaleString('pt-BR'),
        data: momento.toLocaleDateString('pt-BR'),
        hora: `${String(momento.getHours()).padStart(2, '0')}:00`,
        camera: row.camera_friendly_name,
        serial: row.camera_serial || 'S/N',
        zona: row.zone,
        entradas: parseInt(row.total_in) || 0,
        saidas: parseInt(row.total_out) || 0
    };
}

window.exportarLinha = (index) => {
    exportarExcel([mapearLinha(currentReportData[index])], 'Individual');
};

elements.btnExport.addEventListener('click', () => {
    exportarExcel(currentReportData.map(mapearLinha), 'Completo');
});

elements.btnExportSelected.addEventListener('click', () => {
    const linhas = [...selectedRows].sort((a, b) => a - b).map(i => mapearLinha(currentReportData[i]));
    exportarExcel(linhas, 'Selecionados');
});

function agruparPorHora(linhas) {
    const grupos = new Map();

    [...linhas].sort((a, b) => a.momento - b.momento).forEach(linha => {
        const chave = [linha.data, linha.hora, linha.camera, linha.serial].join('|');
        const grupo = grupos.get(chave) || { ...linha, entradas: 0, saidas: 0 };
        grupo.entradas += linha.entradas;
        grupo.saidas += linha.saidas;
        grupos.set(chave, grupo);
    });

    return [...grupos.values()];
}

function montarAba(wb, nome, colunas, linhas) {
    const todas = [...colunas, { titulo: 'Entradas', chave: 'entradas', largura: 12 }, { titulo: 'Saídas', chave: 'saidas', largura: 12 }];
    const ws = wb.addWorksheet(nome, { views: [{ state: 'frozen', ySplit: 3 }] });
    const borda = { style: 'thin', color: { argb: 'FFE0E0E0' } };
    const primeira = 4;
    const ultima = primeira + linhas.length - 1;

    todas.forEach((coluna, i) => { ws.getColumn(i + 1).width = coluna.largura; });

    ws.getCell('A1').value = 'TOTAL';
    ws.getCell('A1').font = { bold: true, size: 12 };
    ws.getCell('C1').value = 'Filtre pela seta de cada coluna (ex: Hora). O total acompanha o filtro.';
    ws.getCell('C1').font = { italic: true, color: { argb: 'FF777777' } };

    // SUBTOTAL só soma o que está aparecendo, então o total muda junto com o filtro
    ['entradas', 'saidas'].forEach((chave, i) => {
        const coluna = colunas.length + 1 + i;
        const letra = ws.getColumn(coluna).letter;
        const celula = ws.getCell(1, coluna);
        celula.value = {
            formula: `SUBTOTAL(109,${letra}${primeira}:${letra}${ultima})`,
            result: linhas.reduce((soma, l) => soma + l[chave], 0)
        };
        celula.font = { bold: true, size: 12, color: { argb: `FF${CORES[chave]}` } };
        celula.alignment = { horizontal: 'center' };
    });

    const cabecalho = ws.getRow(3);
    cabecalho.height = 24;
    todas.forEach((coluna, i) => {
        const celula = cabecalho.getCell(i + 1);
        celula.value = coluna.titulo;
        celula.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        celula.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${CORES.primaria}` } };
        celula.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    linhas.forEach((linha, indice) => {
        const row = ws.getRow(primeira + indice);

        todas.forEach((coluna, i) => {
            const celula = row.getCell(i + 1);
            celula.value = linha[coluna.chave];
            celula.border = { top: borda, left: borda, bottom: borda, right: borda };
            if (indice % 2) celula.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F7F9' } };
            if (coluna.chave === 'entradas' || coluna.chave === 'saidas') {
                celula.font = { bold: true, color: { argb: `FF${CORES[coluna.chave]}` } };
                celula.alignment = { horizontal: 'center' };
            }
        });
    });

    ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: ultima, column: todas.length } };

    return ws;
}

function descreverFiltros() {
    const dataInicio = document.getElementById('date-start').value;
    const dataFim = document.getElementById('date-end').value;
    const horaInicio = document.getElementById('time-start').value;
    const horaFim = document.getElementById('time-end').value;
    const formatar = (iso) => iso ? iso.split('-').reverse().join('/') : '';

    let periodo = 'Todo o período';
    if (dataInicio || dataFim) {
        periodo = `${formatar(dataInicio) || 'início'}${horaInicio ? ' ' + horaInicio : ''} a ${formatar(dataFim) || 'hoje'}${horaFim ? ' ' + horaFim : ''}`;
    }

    const zona = elements.zone.selectedOptions[0]?.textContent || 'Todas as Zonas';
    const camera = elements.camera.selectedOptions[0]?.textContent || 'Todas as Câmeras';

    return { periodo, zona, camera };
}

function exportarPdf() {
    if (!window.jspdf) {
        alert('Biblioteca de PDF não carregada. Verifique sua conexão e tente novamente.');
        return;
    }

    const linhas = selectedRows.size
        ? [...selectedRows].sort((a, b) => a - b).map(i => mapearLinha(currentReportData[i]))
        : currentReportData.map(mapearLinha);

    if (!linhas.length) {
        alert('Nenhum dado para exportar.');
        return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const { periodo, zona, camera } = descreverFiltros();
    const totalEntradas = linhas.reduce((soma, l) => soma + l.entradas, 0);
    const totalSaidas = linhas.reduce((soma, l) => soma + l.saidas, 0);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(54, 141, 109);
    doc.text('SNEF', 14, 18);

    doc.setFontSize(13);
    doc.setTextColor(51, 51, 51);
    doc.text('Relatório de contagem de pessoas', 14, 26);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 100, 100);
    doc.text(`Período: ${periodo}`, 14, 33);
    doc.text(`Zona: ${zona}   |   Câmera: ${camera}`, 14, 38);
    doc.text(`Gerado em ${new Date().toLocaleString('pt-BR')}`, 14, 43);

    doc.autoTable({
        startY: 49,
        head: [['Data/Hora', 'Câmera', 'Serial', 'Zona', { content: 'Entradas', styles: { halign: 'right' } }, { content: 'Saídas', styles: { halign: 'right' } }]],
        body: linhas.map(l => [l.dataHora, l.camera, l.serial, l.zona, l.entradas, l.saidas]),
        foot: [['', '', '', 'Total', { content: String(totalEntradas), styles: { halign: 'right' } }, { content: String(totalSaidas), styles: { halign: 'right' } }]],
        styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2 },
        headStyles: { fillColor: [54, 141, 109], textColor: 255 },
        footStyles: { fillColor: [241, 244, 246], textColor: [51, 51, 51], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [247, 250, 249] },
        columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' } },
        didDrawPage: () => {
            const pagina = doc.internal.getNumberOfPages();
            doc.setFontSize(8);
            doc.setTextColor(150, 150, 150);
            doc.text(`Página ${pagina}`, doc.internal.pageSize.getWidth() - 14, doc.internal.pageSize.getHeight() - 8, { align: 'right' });
        }
    });

    doc.save(`Relatorio_SNEF_${new Date().toISOString().slice(0, 10)}.pdf`);
}

elements.btnExportPdf.addEventListener('click', exportarPdf);

async function gerarGraficoBuffer(json) {
    const porCamera = new Map();
    json.forEach(row => {
        const atual = porCamera.get(row.camera) || { entradas: 0, saidas: 0 };
        atual.entradas += row.entradas;
        atual.saidas += row.saidas;
        porCamera.set(row.camera, atual);
    });

    const labels = [...porCamera.keys()];
    const canvas = document.createElement('canvas');
    canvas.width = 760;
    canvas.height = 380;

    const chart = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels,
            datasets: [
                { label: 'Entradas', data: labels.map(l => porCamera.get(l).entradas), backgroundColor: `#${CORES.entradas}` },
                { label: 'Saídas', data: labels.map(l => porCamera.get(l).saidas), backgroundColor: `#${CORES.saidas}` }
            ]
        },
        options: {
            responsive: false,
            animation: false,
            plugins: { title: { display: true, text: 'Entradas x Saídas por Câmera' } },
            scales: { y: { beginAtZero: true } }
        }
    });

    await new Promise(resolve => setTimeout(resolve, 50));
    const dataUrl = canvas.toDataURL('image/png');
    chart.destroy();

    return dataUrl;
}

async function exportarExcel(json, prefixo) {
    if (typeof ExcelJS === 'undefined') {
        alert('Biblioteca de exportação não carregada. Verifique sua conexão e tente novamente.');
        return;
    }

    if (!json.length) {
        alert('Nenhum dado para exportar.');
        return;
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SNEF';
    wb.created = new Date();

    montarAba(wb, 'Por hora', [
        { titulo: 'Data', chave: 'data', largura: 14 },
        { titulo: 'Hora', chave: 'hora', largura: 10 },
        { titulo: 'Câmera', chave: 'camera', largura: 28 },
        { titulo: 'Zona', chave: 'zona', largura: 20 }
    ], agruparPorHora(json));

    const ws = montarAba(wb, 'Registros', [
        { titulo: 'Data', chave: 'data', largura: 14 },
        { titulo: 'Hora', chave: 'hora', largura: 10 },
        { titulo: 'Data/Hora', chave: 'dataHora', largura: 21 },
        { titulo: 'Câmera', chave: 'camera', largura: 28 },
        { titulo: 'Serial', chave: 'serial', largura: 18 },
        { titulo: 'Zona', chave: 'zona', largura: 20 }
    ], json);

    try {
        const imageBase64 = await gerarGraficoBuffer(json);
        const imageId = wb.addImage({ base64: imageBase64, extension: 'png' });
        ws.addImage(imageId, {
            tl: { col: 9, row: 2 },
            ext: { width: 500, height: 250 }
        });
    } catch (err) {
        console.warn('Não foi possível gerar o gráfico no Excel:', err);
    }

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `SNEF_${prefixo}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

document.addEventListener('DOMContentLoaded', carregarFiltros);