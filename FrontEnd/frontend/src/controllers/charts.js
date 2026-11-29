const API_BASE_URL = '/api';
let lineChart, barChart, compareChart;
let lastFetchedData = [];

let allZones = [];
let allCameras = [];

const elements = {
    dateStart: document.getElementById('date-start'),
    dateEnd: document.getElementById('date-end'),
    zone: document.getElementById('zone-select'),
    camera: document.getElementById('camera-select'),
    btnUpdate: document.getElementById('btn-update'),
    rankType: document.getElementById('rank-type'),
    cmpDate: document.getElementById('cmp-date'),
    cmpMode: document.getElementById('cmp-mode'),
    btnCompare: document.getElementById('btn-compare'),
    cmpTotalCurrent: document.getElementById('cmp-total-current'),
    cmpTotalPrevious: document.getElementById('cmp-total-previous'),
    cmpLabelCurrent: document.getElementById('cmp-label-current'),
    cmpLabelPrevious: document.getElementById('cmp-label-previous'),
    cmpVariation: document.getElementById('cmp-variation'),
    cmpPeak: document.getElementById('cmp-peak'),
    peakHours: document.getElementById('peak-hours'),
    heatWeeks: document.getElementById('heat-weeks'),
    heatGrid: document.getElementById('heat-grid')
};

async function fetchChartData() {
    const filters = {
        dateStart: elements.dateStart.value,
        dateEnd: elements.dateEnd.value,
        camera: elements.camera.value,
        zone: elements.zone.value
    };

    const params = new URLSearchParams(filters);

    try {
        const response = await fetch(`${API_BASE_URL}/reports?${params}`, {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        });
        const result = await response.json();
        lastFetchedData = (result.data && result.data.details) ? result.data.details : [];
        return lastFetchedData;
    } catch (err) {
        console.error("Erro ao carregar dados dos gráficos:", err);
        return [];
    }
}

function updateZoneDropdown() {
    elements.zone.innerHTML = '<option value="">TODAS AS ZONAS</option>';
    elements.camera.innerHTML = '<option value="all">TODAS CÂMERAS</option>';

    allZones.forEach(z => {
        const opt = document.createElement('option');
        opt.value = z.id;
        opt.textContent = z.name.toUpperCase();
        elements.zone.appendChild(opt);
    });

    updateCameraDropdown();
}

function updateCameraDropdown() {
    const zoneId = elements.zone.value;
    elements.camera.innerHTML = '<option value="all">TODAS CÂMERAS</option>';

    const filteredCameras = zoneId
        ? allCameras.filter(c => c.zone_id == zoneId)
        : allCameras;

    filteredCameras.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.name.toUpperCase();
        elements.camera.appendChild(opt);
    });
}

function renderCharts(data) {
    if (lineChart) lineChart.destroy();
    if (barChart) barChart.destroy();

    const hourlyIn = Array(24).fill(0);
    const hourlyOut = Array(24).fill(0);
    const cameraMap = {};
    const rankType = elements.rankType.value;

    data.forEach(d => {
        const dateObj = new Date(d.event_time);
        if (!isNaN(dateObj)) {
            const hour = dateObj.getHours();
            hourlyIn[hour] += (Number(d.total_in) || 0);
            hourlyOut[hour] += (Number(d.total_out) || 0);
            
            const name = d.camera_friendly_name || "Câmera S/N";
            if (!cameraMap[name]) cameraMap[name] = { in: 0, out: 0 };
            cameraMap[name].in += (Number(d.total_in) || 0);
            cameraMap[name].out += (Number(d.total_out) || 0);
        }
    });

    const ctxLine = document.getElementById('lineChart').getContext('2d');
    lineChart = new Chart(ctxLine, {
        type: 'line',
        data: {
            labels: Array.from({length: 24}, (_, i) => `${i}h`),
            datasets: [
                { 
                    label: 'Entradas (IN)', 
                    data: hourlyIn, 
                    borderColor: '#368D6D', 
                    backgroundColor: '#368D6D22', 
                    fill: true, 
                    tension: 0.4,
                    pointRadius: 4,
                    pointBackgroundColor: '#368D6D'
                },
                { 
                    label: 'Saídas (OUT)', 
                    data: hourlyOut, 
                    borderColor: '#D9534F', 
                    backgroundColor: '#D9534F22', 
                    fill: true, 
                    tension: 0.4,
                    pointRadius: 4,
                    pointBackgroundColor: '#D9534F'
                }
            ]
        },
        options: { 
            responsive: true, 
            maintainAspectRatio: false, 
            plugins: { 
                legend: { position: 'top' },
                tooltip: { mode: 'index', intersect: false }
            },
            scales: { 
                y: { beginAtZero: true, grid: { color: '#eee' } },
                x: { grid: { display: false } }
            }
        }
    });

    const cameraLabels = Object.keys(cameraMap);
    const barValues = cameraLabels.map(name => rankType === 'in' ? cameraMap[name].in : cameraMap[name].out);

    const ctxBar = document.getElementById('barChart').getContext('2d');
    barChart = new Chart(ctxBar, {
        type: 'bar',
        data: {
            labels: cameraLabels,
            datasets: [{ 
                label: rankType === 'in' ? 'Total Entradas' : 'Total Saídas', 
                data: barValues, 
                backgroundColor: rankType === 'in' ? '#368D6D' : '#D9534F',
                borderRadius: 4
            }]
        },
        options: { 
            responsive: true, 
            maintainAspectRatio: false, 
            indexAxis: 'y',
            plugins: { 
                legend: { display: false },
                tooltip: { enabled: true }
            },
            scales: {
                x: { beginAtZero: true, grid: { color: '#eee' } },
                y: { grid: { display: false } }
            }
        }
    });
}

elements.btnUpdate.addEventListener('click', async () => {
    const data = await fetchChartData();
    renderCharts(data);
});

elements.rankType.addEventListener('change', () => {
    if (lastFetchedData.length > 0) renderCharts(lastFetchedData);
});

function formatarDia(iso) {
    const [ano, mes, dia] = iso.split('-');
    return `${dia}/${mes}/${ano}`;
}

function formatarHora(hora) {
    return `${String(hora).padStart(2, '0')}h`;
}

function renderizarComparativo(data) {
    const { current, previous, variation, mode } = data;

    elements.cmpLabelCurrent.textContent = formatarDia(current.date);
    elements.cmpLabelPrevious.textContent = `${formatarDia(previous.date)} (${mode === 'week' ? 'semana passada' : 'dia anterior'})`;
    elements.cmpTotalCurrent.textContent = current.total.toLocaleString('pt-BR');
    elements.cmpTotalPrevious.textContent = previous.total.toLocaleString('pt-BR');

    elements.cmpVariation.className = '';
    if (variation === null) {
        elements.cmpVariation.textContent = '-';
    } else {
        elements.cmpVariation.textContent = `${variation > 0 ? '+' : ''}${variation.toFixed(1).replace('.', ',')}%`;
        elements.cmpVariation.className = variation >= 0 ? 'up' : 'down';
    }

    elements.cmpPeak.textContent = current.peak_hour === null
        ? '-'
        : `${formatarHora(current.peak_hour)} às ${formatarHora(current.peak_hour + 1)}`;

    elements.peakHours.innerHTML = current.top_hours.length
        ? current.top_hours.map(h => `<li><span>${formatarHora(h.hora)} às ${formatarHora(h.hora + 1)}</span><strong>${h.valor.toLocaleString('pt-BR')} pessoas</strong></li>`).join('')
        : '<li class="peak-empty" style="background:none">Sem movimento registrado nesse dia.</li>';

    if (compareChart) compareChart.destroy();

    const movimento = (dia) => dia.entradas.map((v, i) => v + dia.saidas[i]);
    const ctx = document.getElementById('compareChart').getContext('2d');

    compareChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: Array.from({ length: 24 }, (_, i) => `${i}h`),
            datasets: [
                {
                    label: formatarDia(current.date),
                    data: movimento(current),
                    borderColor: '#368D6D',
                    backgroundColor: '#368D6D22',
                    fill: true,
                    tension: 0.4,
                    pointRadius: 3
                },
                {
                    label: formatarDia(previous.date),
                    data: movimento(previous),
                    borderColor: '#8a97a0',
                    borderDash: [6, 4],
                    fill: false,
                    tension: 0.4,
                    pointRadius: 2
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'top' },
                tooltip: { mode: 'index', intersect: false }
            },
            scales: {
                y: { beginAtZero: true, grid: { color: '#eee' }, title: { display: true, text: 'Pessoas (entradas + saídas)' } },
                x: { grid: { display: false } }
            }
        }
    });
}

async function carregarComparativo() {
    if (!elements.cmpDate.value) return;

    const params = new URLSearchParams({
        date: elements.cmpDate.value,
        mode: elements.cmpMode.value,
        zone: elements.zone.value,
        camera: elements.camera.value
    });

    try {
        const response = await fetch(`${API_BASE_URL}/analytics/compare?${params}`, {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        });
        const result = await response.json();

        if (result.status === 'success') renderizarComparativo(result.data);
    } catch (err) {
        console.error('Erro ao carregar comparativo:', err);
    }
}

elements.btnCompare.addEventListener('click', carregarComparativo);

const DIAS_DA_SEMANA = [
    { nome: 'Seg', indice: 1 },
    { nome: 'Ter', indice: 2 },
    { nome: 'Qua', indice: 3 },
    { nome: 'Qui', indice: 4 },
    { nome: 'Sex', indice: 5 },
    { nome: 'Sáb', indice: 6 },
    { nome: 'Dom', indice: 0 }
];

function renderizarMapaDeCalor({ matrix, max }) {
    const horas = Array.from({ length: 24 }, (_, i) => `<div class="heat-hour">${i}h</div>`).join('');

    const linhas = DIAS_DA_SEMANA.map(dia => {
        const celulas = matrix[dia.indice].map((valor, hora) => {
            const forca = max ? valor / max : 0;
            const fundo = valor ? `rgba(54, 141, 109, ${0.12 + forca * 0.88})` : '#eef2f1';
            const texto = forca > 0.5 ? '#fff' : '#333';
            return `<div style="background:${fundo};color:${texto}" title="${dia.nome} ${hora}h: ${valor} pessoas em média">${valor || ''}</div>`;
        }).join('');

        return `<div class="heat-day">${dia.nome}</div>${celulas}`;
    }).join('');

    elements.heatGrid.innerHTML = `<div></div>${horas}${linhas}`;
}

async function carregarMapaDeCalor() {
    const params = new URLSearchParams({
        weeks: elements.heatWeeks.value,
        zone: elements.zone.value,
        camera: elements.camera.value
    });

    try {
        const response = await fetch(`${API_BASE_URL}/analytics/heatmap?${params}`, {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        });
        const result = await response.json();

        if (result.status === 'success') renderizarMapaDeCalor(result.data);
    } catch (err) {
        console.error('Erro ao carregar mapa de calor:', err);
    }
}

elements.heatWeeks.addEventListener('change', carregarMapaDeCalor);
elements.btnUpdate.addEventListener('click', carregarMapaDeCalor);

elements.zone.addEventListener('change', updateCameraDropdown);

async function init() {
    const hoje = new Date().toISOString().split('T')[0];
    elements.dateStart.value = hoje;
    elements.dateEnd.value = hoje;
    elements.cmpDate.value = hoje;

    try {
        const resp = await fetch(`${API_BASE_URL}/reports/filters`, {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        });
        const result = await resp.json();
        
        if (result.status === 'success') {
            allZones = result.data.zones || [];
            allCameras = result.data.cameras || [];

            updateZoneDropdown();
        }
    } catch (e) {
        console.error("Erro ao carregar filtros iniciais", e);
    }

    const data = await fetchChartData();
    renderCharts(data);
    carregarComparativo();
    carregarMapaDeCalor();
}

init();