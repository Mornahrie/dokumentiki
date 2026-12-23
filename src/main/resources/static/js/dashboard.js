var donutChartInstance = null;
var barChartInstance = null;
var bottleneckChartInstance = null;
var deptLoadChartInstance = null;
var dynamicsChartInstance = null;
var docTypesChartInstance = null;
var funnelChartInstance = null;
var dashboardSortable = null;

var currentDynamicsPeriod = 'month';

var DASHBOARD_WIDGETS = [
    { key: 'stats',       label: 'Карточки статистики' },
    { key: 'mainCharts',  label: 'Основные диаграммы' },
    { key: 'bottlenecks', label: 'Узкие места (этапы)' },
    { key: 'deptLoad',    label: 'Нагрузка на подразделения' },
    { key: 'dynamics',    label: 'Динамика документооборота' },
    { key: 'docTypes',    label: 'Типы документов' },
    { key: 'funnel',      label: 'Воронка исполнения' },
    { key: 'employees',   label: 'Статистика сотрудников' }
];

function loadDashboardVisibility() {
    var saved = {};
    try {
        saved = JSON.parse(localStorage.getItem('dashboardVisibility') || '{}');
    } catch (e) { saved = {}; }
    var result = {};
    DASHBOARD_WIDGETS.forEach(function (w) {
        result[w.key] = saved[w.key] !== undefined ? saved[w.key] : true;
    });
    return result;
}

function saveDashboardVisibility(vis) {
    localStorage.setItem('dashboardVisibility', JSON.stringify(vis));
}

function applyDashboardVisibility() {
    var vis = loadDashboardVisibility();
    document.querySelectorAll('[data-widget]').forEach(function (el) {
        var key = el.getAttribute('data-widget');
        if (vis[key]) {
            el.style.display = '';
        } else {
            el.style.display = 'none';
        }
    });
    var emp = document.getElementById('employeesTableContainer');
    if (emp && vis['employees'] && emp.dataset.hasData === 'true') {
        emp.style.display = 'block';
    } else if (emp && !vis['employees']) {
        emp.style.display = 'none';
    }
}

function applyDashboardOrder() {
    var container = document.getElementById('dashboardWidgetsContainer');
    if (!container) return;
    var savedOrder = [];
    try {
        savedOrder = JSON.parse(localStorage.getItem('dashboardOrder') || '[]');
    } catch (e) { savedOrder = []; }
    if (!savedOrder.length) return;

    var elements = {};
    container.querySelectorAll('[data-widget]').forEach(function (el) {
        elements[el.getAttribute('data-widget')] = el;
    });

    savedOrder.forEach(function (key) {
        if (key === 'employees') return;
        if (elements[key]) {
            container.appendChild(elements[key]);
        }
    });
}

function initDashboardSortable() {
    var container = document.getElementById('dashboardWidgetsContainer');
    if (!container || !window.Sortable) return;
    if (dashboardSortable) {
        dashboardSortable.destroy();
    }
    dashboardSortable = Sortable.create(container, {
        animation: 180,
        draggable: '[data-widget]',
        filter: 'canvas, button, input, select, a, textarea',
        preventOnFilter: false,
        ghostClass: 'sortable-ghost',
        onEnd: function () {
            var order = Array.from(container.querySelectorAll('[data-widget]')).map(function (el) {
                return el.getAttribute('data-widget');
            });
            localStorage.setItem('dashboardOrder', JSON.stringify(order));
        }
    });
}

function toggleDashboardSettings() {
    var modal = document.getElementById('dashboardSettingsModal');
    if (!modal) return;
    if (modal.classList.contains('open')) {
        closeDashboardSettings();
    } else {
        renderDashboardToggles();
        modal.classList.add('open');
    }
}

function closeDashboardSettings() {
    var modal = document.getElementById('dashboardSettingsModal');
    if (modal) modal.classList.remove('open');
}

function renderDashboardToggles() {
    var container = document.getElementById('dashboardSettingsList');
    if (!container) return;
    var vis = loadDashboardVisibility();
    container.innerHTML = DASHBOARD_WIDGETS.map(function (w) {
        var checked = vis[w.key] ? 'checked' : '';
        return '<label style="display: flex; align-items: center; justify-content: space-between; cursor: pointer; padding: 12px 16px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 10px; transition: background 0.15s;">' +
            '<span style="font-size: 14px; font-weight: 500; color: #374151;">' + w.label + '</span>' +
            '<input type="checkbox" ' + checked + ' style="width: 18px; height: 18px; accent-color: #4e79a7; cursor: pointer;" onchange="toggleDashboardWidget(\'' + w.key + '\', this.checked)">' +
            '</label>';
    }).join('');
}

function toggleDashboardWidget(key, visible) {
    var vis = loadDashboardVisibility();
    vis[key] = visible;
    saveDashboardVisibility(vis);
    applyDashboardVisibility();
}

async function showDashboard() {
    document.getElementById('standardView').style.display = 'none';
    document.getElementById('dashboardView').style.display = 'block';
    document.getElementById('documentView').style.display = 'none';

    document.querySelectorAll('.nav-item').forEach(function (el) { el.classList.remove('nav-item--active'); });
    closeViewSidebar();
    closeFilterPopover();

    var empContainer = document.getElementById('employeesTableContainer');
    var dashboardView = document.getElementById('dashboardView');
    var widgetsContainer = document.getElementById('dashboardWidgetsContainer');
    if (empContainer && dashboardView && widgetsContainer) {
        if (empContainer.parentNode !== dashboardView) {
            dashboardView.appendChild(empContainer);
        }
        empContainer.style.marginTop = '24px';
        empContainer.style.width = '100%';
        empContainer.style.gridColumn = '1 / -1';
    }

    applyDashboardOrder();
    applyDashboardVisibility();
    initDashboardSortable();
    highlightDynamicsPeriod();

    try {
        var headers = { 'Authorization': 'Bearer ' + token };
        var results = await Promise.all([
            fetch('/api/analytics/discipline', { headers }).then(function (r) { return r.json(); }),
            fetch('/api/analytics/bottlenecks', { headers }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; }),
            fetch('/api/analytics/departments-load', { headers }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; }),
            fetch('/api/analytics/dynamics?period=' + currentDynamicsPeriod, { headers }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
            fetch('/api/analytics/doc-types', { headers }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; }),
            fetch('/api/analytics/funnel', { headers }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; })
        ]);

        var data = results[0] || {};
        var bottlenecks = results[1] || [];
        var deptLoad = results[2] || [];
        var dynamics = results[3];
        var docTypes = results[4] || [];
        var funnel = results[5] || [];

        document.getElementById('dashboardScope').textContent =
            data.isAdmin ? 'Аналитика по всей организации'
                : (data.isManager ? 'Аналитика по подразделению' : 'Ваша личная аналитика');

        document.getElementById('statActive').textContent = data.totalActive || 0;
        document.getElementById('statOnTimePercent').textContent = (data.onTimePercent || 0) + '%';
        document.getElementById('statOnTimeCount').textContent = data.completedOnTime || 0;
        document.getElementById('statOverduePercent').textContent = (data.overduePercent || 0) + '%';
        document.getElementById('statOverdueCount').textContent = data.overdue || 0;

        renderCharts(data.onTimePercent || 0, data.overduePercent || 0, data.monthlyStats || []);
        renderBottleneckChart(bottlenecks);
        renderDeptLoadChart(deptLoad);
        if (dynamics) renderDynamicsChart(dynamics);
        renderDocTypesChart(docTypes);
        renderFunnelChart(funnel);

        var empContainer = document.getElementById('employeesTableContainer');
        if (data.employeeStats && data.employeeStats.length) {
            empContainer.dataset.hasData = 'true';
            document.querySelector('#employeesTable tbody').innerHTML = data.employeeStats.map(function (s) {
                return '<tr>' +
                    '<td><strong>' + s.name + '</strong></td>' +
                    '<td>' + s.total + '</td>' +
                    '<td>' + s.onTime + '</td>' +
                    '<td style="color:#e15759;">' + s.overdue + '</td>' +
                    '<td><strong>' + s.efficiency + '%</strong></td>' +
                    '</tr>';
            }).join('');
            empContainer.style.display = loadDashboardVisibility()['employees'] ? 'block' : 'none';
        } else {
            empContainer.dataset.hasData = 'false';
            empContainer.style.display = 'none';
        }
    } catch (e) {
        showAlert('Ошибка', 'Не удалось загрузить аналитику:\n' + e.message, 'error');
    }
}

function renderCharts(onTimePercent, overduePercent, monthlyStats) {
    var donutEl = document.getElementById('donutChart');
    var barEl = document.getElementById('barChart');
    if (!donutEl || !barEl) return;

    if (donutChartInstance) { donutChartInstance.destroy(); donutChartInstance = null; }
    if (barChartInstance) { barChartInstance.destroy(); barChartInstance = null; }

    donutChartInstance = new Chart(donutEl.getContext('2d'), {
        type: 'doughnut',
        data: {
            labels: ['Выполнено в срок', 'Просрочено'],
            datasets: [{
                data: [onTimePercent, overduePercent],
                backgroundColor: ['#59a14f', '#e15759'],
                borderWidth: 0,
                cutout: '75%'
            }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
    });

    var hasStats = monthlyStats && monthlyStats.length > 0;
    barChartInstance = new Chart(barEl.getContext('2d'), {
        type: 'bar',
        data: {
            labels: hasStats ? monthlyStats.map(function (m) { return m.month; }) : ['Нет данных'],
            datasets: [
                { label: 'Поступило', data: hasStats ? monthlyStats.map(function (m) { return m.received; }) : [0], backgroundColor: '#4e79a7', borderRadius: 4, barPercentage: 0.6 },
                { label: 'Выполнено', data: hasStats ? monthlyStats.map(function (m) { return m.completed; }) : [0], backgroundColor: '#59a14f', borderRadius: 4, barPercentage: 0.6 }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom' } },
            scales: { y: { beginAtZero: true, grid: { color: '#e5e7eb' } }, x: { grid: { display: false } } }
        }
    });
}

function renderBottleneckChart(data) {
    var el = document.getElementById('bottleneckChart');
    if (!el) return;
    if (bottleneckChartInstance) { bottleneckChartInstance.destroy(); bottleneckChartInstance = null; }

    var hasData = data && data.length > 0;
    var labels = hasData ? data.map(function (d) { return d.stage; }) : ['Нет данных'];
    var values = hasData ? data.map(function (d) { return d.avgHours; }) : [0];
    var counts = hasData ? data.map(function (d) { return d.count; }) : [0];
    var maxVal = hasData ? Math.max.apply(null, values) : 1;
    var shades = ['#c6dbef', '#9ecae1', '#6baed6', '#3182bd', '#08519c'];

    bottleneckChartInstance = new Chart(el.getContext('2d'), {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Среднее время (часы)',
                data: values,
                backgroundColor: hasData ? values.map(function (v) {
                    var ratio = maxVal > 0 ? v / maxVal : 0;
                    var idx = Math.min(4, Math.floor(ratio * 5));
                    return shades[idx];
                }) : ['rgba(200, 200, 200, 0.3)'],
                borderRadius: 6,
                barPercentage: 0.7
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: function (ctx) {
                            if (!hasData) return 'Нет данных';
                            return 'Среднее: ' + ctx.parsed.x + ' ч (задач: ' + counts[ctx.dataIndex] + ')';
                        }
                    }
                }
            },
            scales: {
                x: { beginAtZero: true, title: { display: true, text: 'Часы' }, grid: { color: '#e5e7eb' } },
                y: { grid: { display: false } }
            }
        }
    });
}

function renderDeptLoadChart(data) {
    var el = document.getElementById('deptLoadChart');
    if (!el) return;
    if (deptLoadChartInstance) { deptLoadChartInstance.destroy(); deptLoadChartInstance = null; }

    var hasData = data && data.length > 0;
    var labels = hasData ? data.map(function (d) { return d.department; }) : ['Нет данных'];
    var inProg = hasData ? data.map(function (d) { return d.inProgress; }) : [0];
    var compl = hasData ? data.map(function (d) { return d.completed; }) : [0];
    var over = hasData ? data.map(function (d) { return d.overdue; }) : [0];

    deptLoadChartInstance = new Chart(el.getContext('2d'), {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                { label: 'В процессе', data: inProg, backgroundColor: hasData ? '#4e79a7' : 'rgba(200, 200, 200, 0.3)', borderRadius: 4 },
                { label: 'Выполнено', data: compl, backgroundColor: hasData ? '#59a14f' : 'rgba(200, 200, 200, 0.3)', borderRadius: 4 },
                { label: 'Просрочено', data: over, backgroundColor: hasData ? '#e15759' : 'rgba(200, 200, 200, 0.3)', borderRadius: 4 }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom' } },
            scales: {
                x: { stacked: true, grid: { display: false } },
                y: { stacked: true, beginAtZero: true, grid: { color: '#e5e7eb' } }
            }
        }
    });
}

function highlightDynamicsPeriod() {
    document.querySelectorAll('.dyn-period-btn').forEach(function (btn) {
        var p = btn.getAttribute('data-period');
        if (p === currentDynamicsPeriod) {
            btn.style.background = '#4e79a7';
            btn.style.color = '#ffffff';
            btn.style.borderColor = '#4e79a7';
        } else {
            btn.style.background = '';
            btn.style.color = '';
            btn.style.borderColor = '';
        }
    });
}

async function setDynamicsPeriod(period) {
    currentDynamicsPeriod = period;
    highlightDynamicsPeriod();
    try {
        var resp = await fetch('/api/analytics/dynamics?period=' + period, {
            headers: { 'Authorization': 'Bearer ' + token }
        });
        if (!resp.ok) return;
        var data = await resp.json();
        renderDynamicsChart(data);
    } catch (e) {
        console.error('Ошибка динамики:', e);
    }
}

function renderDynamicsChart(data) {
    var el = document.getElementById('dynamicsChart');
    if (!el) return;
    if (dynamicsChartInstance) { dynamicsChartInstance.destroy(); dynamicsChartInstance = null; }

    var hasData = data && data.labels && data.labels.length > 0;
    var labels = hasData ? data.labels : ['Нет данных'];
    var received = hasData ? data.received : [0];
    var completed = hasData ? data.completed : [0];

    dynamicsChartInstance = new Chart(el.getContext('2d'), {
        type: 'line',
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'Поступило',
                    data: received,
                    borderColor: '#4e79a7',
                    backgroundColor: 'rgba(78, 121, 167, 0.15)',
                    fill: true,
                    tension: 0.35,
                    pointRadius: 4,
                    pointBackgroundColor: '#4e79a7'
                },
                {
                    label: 'Завершено',
                    data: completed,
                    borderColor: '#59a14f',
                    backgroundColor: 'rgba(89, 161, 79, 0.15)',
                    fill: true,
                    tension: 0.35,
                    pointRadius: 4,
                    pointBackgroundColor: '#59a14f'
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom' } },
            scales: {
                y: { beginAtZero: true, grid: { color: '#e5e7eb' } },
                x: { grid: { display: false } }
            }
        }
    });
}

function renderDocTypesChart(data) {
    var el = document.getElementById('docTypesChart');
    if (!el) return;
    if (docTypesChartInstance) { docTypesChartInstance.destroy(); docTypesChartInstance = null; }

    var hasData = data && data.length > 0;
    var labels, values, colors;

    if (hasData) {
        var categories = [];
        data.forEach(function (d) {
            if (categories.indexOf(d.category) === -1) categories.push(d.category);
        });
        var palette = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'];
        var colorByCategory = {};
        categories.forEach(function (c, i) { colorByCategory[c] = palette[i % palette.length]; });

        labels = data.map(function (d) { return d.category + ' · ' + d.type; });
        values = data.map(function (d) { return d.count; });
        colors = data.map(function (d) { return colorByCategory[d.category]; });
    } else {
        labels = ['Нет данных'];
        values = [0];
        colors = ['rgba(200, 200, 200, 0.3)'];
    }

    docTypesChartInstance = new Chart(el.getContext('2d'), {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Количество документов',
                data: values,
                backgroundColor: colors,
                borderRadius: 5,
                barPercentage: 0.75
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        title: function (ctx) {
                            if (!hasData) return 'Нет данных';
                            var d = data[ctx[0].dataIndex];
                            return d.category + ' → ' + d.type;
                        }
                    }
                }
            },
            scales: {
                x: { beginAtZero: true, grid: { color: '#e5e7eb' } },
                y: { grid: { display: false }, ticks: { autoSkip: false, font: { size: 11 } } }
            }
        }
    });
}

function renderFunnelChart(data) {
    var el = document.getElementById('funnelChart');
    if (!el) return;
    if (funnelChartInstance) { funnelChartInstance.destroy(); funnelChartInstance = null; }

    var hasData = data && data.length > 0;
    var labels = hasData ? data.map(function (d) { return d.stage; }) : ['Нет данных'];
    var values = hasData ? data.map(function (d) { return d.count; }) : [0];
    var maxVal = Math.max.apply(null, values.concat([1]));

    var gradColors = ['#08519c', '#3182bd', '#6baed6', '#9ecae1', '#c6dbef'];

    funnelChartInstance = new Chart(el.getContext('2d'), {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Документов',
                data: values,
                backgroundColor: hasData ? data.map(function (_, i) { return gradColors[i % gradColors.length]; }) : ['rgba(200, 200, 200, 0.3)'],
                borderRadius: 6,
                barPercentage: 0.7
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: function (ctx) {
                            if (!hasData) return 'Нет данных';
                            var v = ctx.parsed.x;
                            var pct = maxVal > 0 ? Math.round(v / maxVal * 100) : 0;
                            return v + ' документов (' + pct + '% от созданных)';
                        }
                    }
                }
            },
            scales: {
                x: { beginAtZero: true, grid: { color: '#e5e7eb' } },
                y: { grid: { display: false } }
            }
        }
    });
}