var hideDrafts = false;

/* =========================================================
 * Настройки колонок (порядок + ширины) в localStorage
 * ========================================================= */
var tableColumnOrders = {};
var columnWidths = {};
var _suppressNextClick = false;

function loadTableSettings() {
    try {
        var o = localStorage.getItem('tableColumnOrders');
        if (o) {
            var parsed = JSON.parse(o);
            if (parsed && typeof parsed === 'object') tableColumnOrders = parsed;
        }
        var w = localStorage.getItem('columnWidths');
        if (w) {
            var parsedW = JSON.parse(w);
            if (parsedW && typeof parsedW === 'object') columnWidths = parsedW;
        }
    } catch (e) {
        console.warn('Не удалось загрузить настройки таблицы:', e);
    }
}

function saveTableSettings() {
    try {
        localStorage.setItem('tableColumnOrders', JSON.stringify(tableColumnOrders));
        localStorage.setItem('columnWidths', JSON.stringify(columnWidths));
    } catch (e) {
        console.warn('Не удалось сохранить настройки таблицы:', e);
    }
}

loadTableSettings();

/* =========================================================
 * Сайдбар
 * ========================================================= */
function toggleDraftsVisibility() {
    hideDrafts = document.getElementById('hideDraftsToggle').checked;
    applySearch();
}

function renderSidebar() {
    var sb = document.getElementById('sidebar');
    var html = '<p class="sidebar-label">Разделы</p><nav>';
    html += '<div class="nav-group"><button class="nav-group__title" onclick="toggleGroup(this)"><span>Задачи</span><span>−</span></button><div class="nav-group__items">';
    TASKS.forEach(function (t) {
        html += '<button class="nav-item" data-key="task:' + t.code + '" onclick="selectSection(\'task\',\'' + t.code + '\',this)">' + t.name + '</button>';
    });
    html += '</div></div>';

    html += '<div class="nav-group"><button class="nav-group__title" onclick="toggleGroup(this)"><span>Категории документов</span><span>−</span></button><div class="nav-group__items">';
    if (!CATEGORIES || CATEGORIES.length === 0) {
        html += '<div class="muted" style="padding: 8px 16px; font-size: 12px;">Нет активных категорий</div>';
    } else {
        CATEGORIES.forEach(function (d) {
            html += '<button class="nav-item" data-key="doc:' + d.code + '" onclick="selectSection(\'doc\',\'' + d.code + '\',this)">' + escapeHtml(d.name) + '</button>';
        });
    }
    html += '</div></div>';

    if (isAdmin) {
        html += '<div class="nav-group"><button class="nav-group__title" onclick="toggleGroup(this)"><span>Администрирование</span><span>−</span></button><div class="nav-group__items">';
        ADMIN_SECTIONS.forEach(function (a) {
            html += '<button class="nav-item" data-key="admin:' + a.code + '" onclick="selectSection(\'admin\',\'' + a.code + '\',this)">' + a.name + '</button>';
        });
        html += '</div></div>';
    }
    html += '</nav>';
    sb.innerHTML = html;
}

function toggleGroup(btn) {
    var items = btn.nextElementSibling;
    var icon = btn.querySelector('span:last-child');
    items.style.display = items.style.display === 'none' ? 'flex' : 'none';
    icon.textContent = items.style.display === 'none' ? '+' : '−';
}

function selectSection(type, code, btn) {
    document.getElementById('standardView').style.display = 'block';
    document.getElementById('dashboardView').style.display = 'none';
    document.getElementById('documentView').style.display = 'none';

    document.querySelectorAll('.nav-item').forEach(function (el) { el.classList.remove('nav-item--active'); });
    if (btn) btn.classList.add('nav-item--active');

    document.getElementById('tableSearch').value = '';
    activeFilters = {};
    sortConfig = { key: null, direction: 'asc' };
    currentPermissionUserId = null;
    currentPositionId = null;
    closeViewSidebar();
    closeFilterPopover();

    loadSection({ type: type, code: code });
}

async function loadSection(section) {
    currentSection = section;
    currentData = [];

    var name = '';
    if (section.type === 'task') name = (TASKS.find(x => x.code === section.code) || {}).name || '';
    else if (section.type === 'doc') name = (CATEGORIES.find(x => x.code === section.code) || {}).name || '';
    else name = (ADMIN_SECTIONS.find(x => x.code === section.code) || {}).name || '';

    document.getElementById('currentSectionTitle').textContent = name;
    document.getElementById('pageTitle').textContent = name;

    var refToolbar = document.getElementById('refToolbar');
    var taskStatusFilter = document.getElementById('taskStatusFilter');

    if (section.type === 'admin' && section.code === 'REFERENCE') {
        refToolbar.style.display = 'flex';
        taskStatusFilter.style.display = 'none';
        renderRefTypeSelector();
    } else if (section.type === 'admin' && section.code === 'PERMISSIONS') {
        refToolbar.style.display = 'flex';
        taskStatusFilter.style.display = 'none';
    } else if (section.type === 'task') {
        refToolbar.style.display = 'none';
        taskStatusFilter.style.display = 'block';
    } else {
        refToolbar.style.display = 'none';
        taskStatusFilter.style.display = 'none';
    }

    if (section.type === 'task') await loadTasks(section.code);
    else if (section.type === 'doc') await loadDocuments(section.code);
    else if (section.type === 'admin') {
        if (section.code === 'REFERENCE') await loadReferenceManagement();
        else await loadPermissionManagement();
    }
}

async function handleGlobalSearch(e) {
    if (e.key !== 'Enter') return;
    var query = e.target.value.trim();
    if (!query) return;
    document.getElementById('tableSearch').value = '';
    document.getElementById('refToolbar').style.display = 'none';
    document.getElementById('taskStatusFilter').style.display = 'none';

    document.getElementById('currentSectionTitle').textContent = 'Глобальный поиск';
    document.getElementById('pageTitle').textContent = 'Результаты: "' + query + '"';

    var container = document.getElementById('tableContainer');
    container.innerHTML = '<div class="muted" style="padding:32px;text-align:center;">Поиск...</div>';

    try {
        var resp = await fetch('/api/documents/search?q=' + encodeURIComponent(query), {
            headers: { 'Authorization': 'Bearer ' + token }
        });
        var data = await resp.json();
        data = data.map(function (d) {
            return Object.assign({}, d, {
                authorName: d.author ? d.author.lastName + ' ' + d.author.firstName.charAt(0) + '.' : '—'
            });
        });
        currentData = data;
        currentSection = { type: 'doc', code: 'SEARCH' };
        applySearch();
    } catch (error) {
        container.innerHTML = '<div class="muted" style="padding:32px;text-align:center;">' + error.message + '</div>';
    }
}

/* =========================================================
 * Рендер основной таблицы
 * ========================================================= */
function renderTable(containerId, data, columns, isClickable, extraActions) {
    var container = document.getElementById(containerId);
    var sectionKey = currentSection ? (currentSection.type + ':' + currentSection.code) : 'default';

    if (!tableColumnOrders[sectionKey]) {
        tableColumnOrders[sectionKey] = columns.map(function (c) { return c.key; });
    } else {
        columns.forEach(function (c) {
            if (tableColumnOrders[sectionKey].indexOf(c.key) === -1) {
                tableColumnOrders[sectionKey].push(c.key);
            }
        });
    }

    var orderedCols = columns.slice().sort(function (a, b) {
        return tableColumnOrders[sectionKey].indexOf(a.key) - tableColumnOrders[sectionKey].indexOf(b.key);
    });

    var visibleCols = orderedCols.filter(function (c) { return columnVisibility[c.key] !== false; });

    if (!data.length) {
        container.innerHTML = '<div class="muted" style="padding:32px;text-align:center;">Нет данных</div>';
        return;
    }

    var html = '<table><thead><tr>';
    visibleCols.forEach(function (col) {
        var isSorted = sortConfig.key === col.key;
        var sortIcon = isSorted ? (sortConfig.direction === 'asc' ? '↑' : '↓') : '⇅';
        var isFiltered = activeFilters[col.key] ? 'active' : '';

        var widthStyle = '';
        if (columnWidths[sectionKey] && columnWidths[sectionKey][col.key]) {
            widthStyle = 'style="width: ' + columnWidths[sectionKey][col.key] + 'px; min-width: ' + columnWidths[sectionKey][col.key] + 'px;"';
        }

        html += '<th data-key="' + col.key + '" ' + widthStyle + '>' +
            '<div class="th-content">' +
                '<div class="th-title" onclick="handleSort(\'' + col.key + '\')">' +
                    '<span>' + col.label + '</span>' +
                    '<span class="sort-icon ' + (isSorted ? 'active' : '') + '">' + sortIcon + '</span>' +
                '</div>' +
                '<span class="filter-icon ' + isFiltered + '" onclick="openFilterPopover(event, \'' + col.key + '\', \'' + col.label + '\')">⏷</span>' +
            '</div></th>';
    });
    if (extraActions) html += '<th class="actions-header">Действия</th>';
    html += '</tr></thead><tbody>';

    data.slice(0, pageSize).forEach(function (row) {
        var clickAttr = isClickable ? 'onclick="openDocumentView(' + row.documentId + ')"' : '';
        html += '<tr ' + clickAttr + '>';
        visibleCols.forEach(function (col) {
            var val = row;
            col.key.split('.').forEach(function (k) { if (val) val = val[k]; });
            if (col.fmt) val = col.fmt(val, row);

            var widthStyle = '';
            if (columnWidths[sectionKey] && columnWidths[sectionKey][col.key]) {
                widthStyle = 'style="width: ' + columnWidths[sectionKey][col.key] + 'px; min-width: ' + columnWidths[sectionKey][col.key] + 'px;"';
            }

            html += '<td ' + widthStyle + '>' + (val == null ? '—' : val) + '</td>';
        });
        if (extraActions) html += '<td class="actions-cell" onclick="event.stopPropagation()">' + extraActions(row) + '</td>';
        html += '</tr>';
    });
    html += '</tbody></table>';
    container.innerHTML = html;
    renderColumnToggles(columns);

    var tableEl = container.querySelector('table');
    if (tableEl) {
        makeTableResizableAndReorderable(tableEl);
    }
}

/* =========================================================
 * РЕСАЙЗ + ПЕРЕТАСКИВАНИЕ (Ручные mouse-события)
 * ========================================================= */
function makeTableResizableAndReorderable(table, customSectionKey) {
    if (!table) return;
    var sectionKey = customSectionKey || (currentSection ? (currentSection.type + ':' + currentSection.code) : 'default');
    var ths = Array.from(table.querySelectorAll('thead th'));
    var tbodyRows = Array.from(table.querySelectorAll('tbody tr'));

    ths.forEach(function (th) {
        if (th.classList.contains('actions-header')) return;

        var key = th.getAttribute('data-key');
        var isCustom = !key;
        if (isCustom) {
            var idx = th.cellIndex;
            key = '_col_' + idx;
            th.setAttribute('data-key', key);
        }

        /* ---------- Применяем сохранённую ширину ---------- */
        var savedWidth = columnWidths[sectionKey] && columnWidths[sectionKey][key];
        if (savedWidth) {
            th.style.width = savedWidth + 'px';
            th.style.minWidth = savedWidth + 'px';
            th.style.maxWidth = savedWidth + 'px';
            var thIdx = th.cellIndex;
            tbodyRows.forEach(function (tr) {
                var td = tr.cells[thIdx];
                if (td) {
                    td.style.width = savedWidth + 'px';
                    td.style.minWidth = savedWidth + 'px';
                    td.style.maxWidth = savedWidth + 'px';
                }
            });
        }

        /* ---------- RESIZER ---------- */
        var resizer = document.createElement('div');
        resizer.className = 'resizer';
        th.appendChild(resizer);

        resizer.addEventListener('mousedown', function (e) {
            if (e.button !== 0) return;
            e.stopPropagation();
            e.preventDefault();

            var startX = e.pageX;
            var startWidth = th.offsetWidth;
            var thIdx = th.cellIndex;

            document.body.classList.add('col-resizing');

            function onMouseMove(ev) {
                var newWidth = startWidth + (ev.pageX - startX);
                if (newWidth < 50) newWidth = 50;

                th.style.width = newWidth + 'px';
                th.style.minWidth = newWidth + 'px';
                th.style.maxWidth = newWidth + 'px';

                tbodyRows.forEach(function (tr) {
                    var td = tr.cells[thIdx];
                    if (td) {
                        td.style.width = newWidth + 'px';
                        td.style.minWidth = newWidth + 'px';
                        td.style.maxWidth = newWidth + 'px';
                    }
                });
            }

            function onMouseUp() {
                document.removeEventListener('mousemove', onMouseMove);
                document.removeEventListener('mouseup', onMouseUp);
                document.body.classList.remove('col-resizing');

                if (!columnWidths[sectionKey]) columnWidths[sectionKey] = {};
                columnWidths[sectionKey][key] = th.offsetWidth;
                saveTableSettings();
            }

            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        });

        if (isCustom) return;

        th.addEventListener('mousedown', function (e) {
            if (e.button !== 0) return;
            if (e.target.closest('.resizer, .filter-icon, .sort-icon')) return;
            if (!tableColumnOrders[sectionKey]) return;

            var startX = e.clientX;
            var startY = e.clientY;
            var hasMoved = false;
            var dragIndicator = null;
            var dropTarget = null;
            var sourceTh = th;

            function getOtherThs() {
                return ths.filter(function (t) {
                    return t !== sourceTh
                        && !t.classList.contains('actions-header')
                        && t.getAttribute('data-key')
                        && tableColumnOrders[sectionKey].indexOf(t.getAttribute('data-key')) !== -1;
                });
            }

            function updateIndicator(mouseX, mouseY) {
                var others = getOtherThs();
                var found = null;
                for (var i = 0; i < others.length; i++) {
                    var r = others[i].getBoundingClientRect();
                    if (mouseY >= r.top && mouseY <= r.bottom && mouseX >= r.left && mouseX <= r.right) {
                        found = { th: others[i], before: mouseX < r.left + r.width / 2 };
                        break;
                    }
                }
                dropTarget = found;

                if (!dragIndicator) {
                    dragIndicator = document.createElement('div');
                    dragIndicator.className = 'drag-indicator';
                    document.body.appendChild(dragIndicator);
                }

                if (found) {
                    var rr = found.th.getBoundingClientRect();
                    dragIndicator.style.left = (found.before ? rr.left : rr.right) + 'px';
                    dragIndicator.style.top = rr.top + 'px';
                    dragIndicator.style.height = rr.height + 'px';
                    dragIndicator.style.display = 'block';
                } else {
                    dragIndicator.style.display = 'none';
                }
            }

            function onMouseMove(ev) {
                if (!hasMoved) {
                    if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
                    hasMoved = true;
                    sourceTh.classList.add('dragging');
                    document.body.classList.add('col-dragging');
                    e.preventDefault();
                }
                updateIndicator(ev.clientX, ev.clientY);
            }

            function onMouseUp(ev) {
                document.removeEventListener('mousemove', onMouseMove);
                document.removeEventListener('mouseup', onMouseUp);

                if (dragIndicator && dragIndicator.parentNode) dragIndicator.remove();
                sourceTh.classList.remove('dragging');
                document.body.classList.remove('col-dragging');

                if (!hasMoved) return;

                _suppressNextClick = true;
                setTimeout(function () { _suppressNextClick = false; }, 50);

                if (!dropTarget || !dropTarget.th) return;

                var targetKey = dropTarget.th.getAttribute('data-key');
                if (!targetKey || targetKey === key) return;

                var arr = tableColumnOrders[sectionKey];
                var srcIdx = arr.indexOf(key);
                if (srcIdx === -1) return;
                arr.splice(srcIdx, 1);

                var tgtIdx = arr.indexOf(targetKey);
                if (tgtIdx === -1) tgtIdx = arr.length;
                if (!dropTarget.before) tgtIdx++;
                arr.splice(tgtIdx, 0, key);

                saveTableSettings();
                applySearch();
            }

            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        });
    });
}

/* =========================================================
 * Сортировка
 * ========================================================= */
function handleSort(key) {
    if (_suppressNextClick) return;
    if (sortConfig.key === key) {
        sortConfig.direction = sortConfig.direction === 'asc' ? 'desc' : 'asc';
    } else {
        sortConfig.key = key;
        sortConfig.direction = 'asc';
    }
    applySearch();
}

function sortData(data) {
    if (!sortConfig.key) return data;
    return data.slice().sort(function (a, b) {
        var valA = a, valB = b;
        sortConfig.key.split('.').forEach(function (k) { if (valA) valA = valA[k]; });
        sortConfig.key.split('.').forEach(function (k) { if (valB) valB = valB[k]; });
        if (valA == null) return 1;
        if (valB == null) return -1;
        var strA = String(valA).toLowerCase();
        var strB = String(valB).toLowerCase();
        if (strA < strB) return sortConfig.direction === 'asc' ? -1 : 1;
        if (strA > strB) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
    });
}

function getStatusMapFor(key) {
    if (key === 'status') return STATUS_MAP;
    if (key === 'routeStatus') return ROUTE_STATUS_MAP;
    return null;
}

/* =========================================================
 * ДИНАМИЧЕСКИЙ ФИЛЬТР (без кнопок, фильтрует на лету)
 * ========================================================= */
var currentFilterKey = null;

function openFilterPopover(event, key, label) {
    event.stopPropagation();
    currentFilterKey = key;
    var popover = document.getElementById('filterPopover');
    var body = document.getElementById('filterPopoverBody');
    document.getElementById('filterPopoverTitle').textContent = 'Фильтр: ' + label;

    var currentVal = activeFilters[key] || '';
    var statusMap = getStatusMapFor(key);

    var uniqueSet = new Set();
    if (statusMap) {
        Object.keys(statusMap).forEach(function (k) { uniqueSet.add(statusMap[k]); });
    }
    currentData.forEach(function (row) {
        if (hideDrafts && row.status === 'DRAFT') return;
        var v = row;
        key.split('.').forEach(function (k) { if (v != null) v = v[k]; });
        if (v == null) return;
        if (statusMap) v = statusMap[v] || v;
        var s = String(v).trim();
        if (s) uniqueSet.add(s);
    });
    var valuesArr = Array.from(uniqueSet).sort(function (a, b) {
        return String(a).localeCompare(String(b), 'ru');
    });

    var html = `
        <div style="position:relative; margin-bottom: 8px;">
            <input type="text" id="filterInput" value="${escapeHtml(currentVal)}" placeholder="Поиск..." style="width:100%; padding: 8px 30px 8px 12px; border-radius:8px; border:1px solid var(--border-pink); background:var(--bg-pink-light); color:var(--text-dark); outline:none; font-size:13px; box-sizing:border-box;">
            <span id="filterClear" style="position:absolute; right:10px; top:50%; transform:translateY(-50%); cursor:pointer; color:var(--text-muted); display:${currentVal ? 'block' : 'none'}; font-weight:bold;">✕</span>
        </div>
        <div id="filterOptionsList" style="max-height:200px; overflow-y:auto; display:flex; flex-direction:column; gap:4px;">
            ${valuesArr.map(v => `<div class="filter-option" data-value="${escapeHtml(v)}" style="padding:6px 12px; border-radius:6px; cursor:pointer; font-size:13px; color:var(--text-dark); transition:background 0.2s;">${escapeHtml(v)}</div>`).join('')}
        </div>
    `;
    body.innerHTML = html;

    var originalFooter = popover.querySelector('.filter-popover-footer');
    if (originalFooter) originalFooter.style.display = 'flex';

    var rect = event.currentTarget.getBoundingClientRect();
    popover.style.top = (rect.bottom + 8) + 'px';
    var leftPos = rect.left - 100;
    if (leftPos < 10) leftPos = 10;
    if (leftPos + 260 > window.innerWidth) leftPos = window.innerWidth - 270;
    popover.style.left = leftPos + 'px';
    popover.style.display = 'flex';

    setTimeout(function () {
        var inp = document.getElementById('filterInput');
        var clearBtn = document.getElementById('filterClear');
        var list = document.getElementById('filterOptionsList');

        if (!inp) return;
        inp.focus();
        inp.select();

        function applyDynamicFilter() {
            var val = inp.value.trim().toLowerCase();
            if (val) activeFilters[currentFilterKey] = val;
            else delete activeFilters[currentFilterKey];

            if (clearBtn) clearBtn.style.display = val ? 'block' : 'none';

            if (list) {
                var opts = list.querySelectorAll('.filter-option');
                opts.forEach(function (opt) {
                    var optVal = opt.getAttribute('data-value').toLowerCase();
                    opt.style.display = optVal.includes(val) ? 'block' : 'none';
                });
            }

            applySearch();
        }

        inp.addEventListener('input', applyDynamicFilter);

        if (clearBtn) {
            clearBtn.addEventListener('click', function () {
                inp.value = '';
                applyDynamicFilter();
                inp.focus();
            });
        }

        if (list) {
            list.addEventListener('click', function (e) {
                var opt = e.target.closest('.filter-option');
                if (opt) {
                    inp.value = opt.getAttribute('data-value');
                    applyDynamicFilter();
                    closeFilterPopover();
                }
            });
        }

        inp.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter' || ev.key === 'Escape') {
                ev.preventDefault();
                closeFilterPopover();
            }
        });
    }, 30);
}

function closeFilterPopover() {
    var popover = document.getElementById('filterPopover');
    if (popover) popover.style.display = 'none';
    currentFilterKey = null;
}

/* =========================================================
 * Применение фильтров и поиска
 * ========================================================= */
function applySearch() {
    var q = document.getElementById('tableSearch').value.toLowerCase();
    var filtered = currentData.filter(function (row) {
        if (hideDrafts && row.status === 'DRAFT') return false;

        if (q) {
            var hasMatch = Object.keys(row).some(function (k) {
                var v = row[k];
                return (typeof v === 'string' || typeof v === 'number')
                    && String(v).toLowerCase().includes(q);
            });
            if (!hasMatch) return false;
        }

        for (var key in activeFilters) {
            var rowVal = row;
            key.split('.').forEach(function (k) { if (rowVal) rowVal = rowVal[k]; });
            var statusMap = getStatusMapFor(key);
            if (statusMap) rowVal = statusMap[rowVal] || rowVal;
            if (!String(rowVal || '').toLowerCase().includes(activeFilters[key])) return false;
        }
        return true;
    });
    filtered = sortData(filtered);
    document.getElementById('docCount').textContent = filtered.length;

    if (currentSection.code === 'SEARCH') renderTable('tableContainer', filtered, ALL_DOC_COLUMNS, true, null);
    else if (currentSection.type === 'task') renderTable('tableContainer', filtered, ALL_TASK_COLUMNS, true, null);
    else if (currentSection.type === 'doc') renderTable('tableContainer', filtered, ALL_DOC_COLUMNS, true, null);
    else if (currentSection.type === 'admin' && currentSection.code === 'REFERENCE') renderRefTable(filtered);
    else if (currentSection.type === 'admin' && currentSection.code === 'PERMISSIONS') {
        if (currentPermissionMode === 'positions') {
            if (!currentPositionId) renderPositionsTable(filtered);
        } else {
            if (!currentPermissionUserId) renderUsersTable(filtered);
        }
    }
}

function toggleViewSidebar() { document.getElementById('viewSidebar').classList.toggle('open'); }
function closeViewSidebar() { document.getElementById('viewSidebar').classList.remove('open'); }

function updatePageSize() {
    pageSize = parseInt(document.getElementById('pageSizeInput').value) || 50;
    applySearch();
}

function renderColumnToggles(columns) {
    var container = document.getElementById('columnToggles');
    if (!container) return;
    container.innerHTML = '<h3 style="margin-top:16px; font-size:16px; color:var(--text-dark);">Отображаемые столбцы</h3>' +
        columns.map(function (c) {
            var checked = columnVisibility[c.key] !== false ? 'checked' : '';
            return '<label><input type="checkbox" ' + checked + ' onchange="toggleColumn(\'' + c.key + '\', this.checked)"> ' + c.label + '</label>';
        }).join('');
}

function toggleColumn(key, checked) {
    columnVisibility[key] = checked;
    applySearch();
}