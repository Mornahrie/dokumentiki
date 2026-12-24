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

(function ensureTableFilterStyles() {
    if (document.getElementById('tableFilterFixStyle')) return;
    var style = document.createElement('style');
    style.id = 'tableFilterFixStyle';
    style.textContent = `
        #tableContainer th { position: relative; }
        #tableContainer th .th-title {
            display: inline-flex !important;
            align-items: center !important;
            gap: 4px !important;
            max-width: calc(100% - 30px) !important;
            vertical-align: middle !important;
            overflow: hidden !important;
        }
        #tableContainer th .th-title > .th-title-text {
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            white-space: nowrap !important;
        }
        #tableContainer th .sort-icon {
            font-size: 11px !important;
            color: #d91169 !important;
            flex-shrink: 0 !important;
            line-height: 1 !important;
        }
        #tableContainer th .filter-icon {
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            width: 22px !important;
            height: 22px !important;
            min-width: 22px !important;
            max-width: 22px !important;
            padding: 0 !important;
            margin: 0 8px 0 2px !important;
            border: 1px solid transparent !important;
            border-radius: 6px !important;
            background: transparent !important;
            color: #6b7280 !important;
            cursor: pointer !important;
            opacity: 0.75 !important;
            flex-shrink: 0 !important;
            position: relative !important;
            z-index: 10 !important;
            pointer-events: auto !important;
            vertical-align: middle !important;
            text-overflow: clip !important;
            overflow: visible !important;
            box-sizing: border-box !important;
        }
        #tableContainer th .filter-icon svg {
            display: block !important;
            width: 13px !important;
            height: 13px !important;
            pointer-events: none !important;
        }
        #tableContainer th .filter-icon:hover,
        #tableContainer th .filter-icon:focus {
            opacity: 1 !important;
            color: #d91169 !important;
            background: rgba(217,17,105,0.10) !important;
            border-color: rgba(217,17,105,0.25) !important;
            outline: none !important;
        }
        #tableContainer th .filter-icon.is-active {
            opacity: 1 !important;
            color: #d91169 !important;
            border-color: rgba(217,17,105,0.45) !important;
            background: rgba(217,17,105,0.12) !important;
        }
        #tableContainer th .resizer { z-index: 5 !important; }
    `;
    document.head.appendChild(style);
})();

function handleSortClick(event, key) {
    if (event && event.target && event.target.closest) {
        if (event.target.closest('.filter-icon, .resizer')) {
            event.stopPropagation();
            return;
        }
    }
    handleSort(key);
}
/* =========================================================
 * ГЛОБАЛЬНЫЙ ПОИСК
 * ========================================================= */
async function handleGlobalSearch(e) {
    if (e.key !== 'Enter') return;
    var query = e.target.value.trim();
    if (!query) return;

    var tableSearchEl = document.getElementById('tableSearch');
    if (tableSearchEl) tableSearchEl.value = '';
    var refTb = document.getElementById('refToolbar');
    if (refTb) refTb.style.display = 'none';
    var tsFilter = document.getElementById('taskStatusFilter');
    if (tsFilter) tsFilter.style.display = 'none';
    var docCountEl = document.getElementById('docCount');
    if (docCountEl) docCountEl.style.display = 'block';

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
        activeFilters = {};
        // Сброс сортировки — applySearch автоматически включит сортировку по дате (новые первыми)
        sortConfig = { key: null, direction: 'desc' };
        applySearch();
    } catch (error) {
        container.innerHTML = '<div class="muted" style="padding:32px;text-align:center;color:#b00020;">'
            + escapeHtml(error.message) + '</div>';
    }
}

/* =========================================================
 * АВТОСОРТИРОВКА ПО ДАТЕ (ПРОБЛЕМА 3)
 * Если пользователь не выбрал сортировку — ищем первое
 * поле-дату в данных и сортируем по убыванию (новые первыми).
 * ========================================================= */
function ensureDefaultDateSort(data) {
    // Если сортировка уже выбрана пользователем — не трогаем
    if (sortConfig && sortConfig.key) return;
    if (!data || !data.length) return;

    // Список вероятных полей с датами. Порядок — приоритет поиска.
    var directFields = ['createdAt', 'updatedAt', 'deadline', 'registrationDate', 'uploadedAt', 'sentAt', 'completedAt'];

    for (var i = 0; i < directFields.length; i++) {
        var f = directFields[i];
        if (Object.prototype.hasOwnProperty.call(data[0], f) && data[0][f] != null) {
            sortConfig = { key: f, direction: 'desc' };
            return;
        }
    }

    // Вложенные поля (route.createdAt, document.createdAt и т.п.)
    var nestedFields = ['route.createdAt', 'route.deadline', 'document.createdAt', 'document.registrationDate'];
    for (var j = 0; j < nestedFields.length; j++) {
        var nf = nestedFields[j];
        var val = data[0];
        var found = true;
        nf.split('.').forEach(function (k) {
            if (val == null) { found = false; return; }
            val = val[k];
        });
        if (found && val != null) {
            sortConfig = { key: nf, direction: 'desc' };
            return;
        }
    }
}

/* =========================================================
 * Рендер основной таблицы
 * ========================================================= */

function renderTable(containerId, data, cols, withCheckbox, actionsRenderer) {
    var container = document.getElementById(containerId);
    if (!container) return;

    var rows = Array.isArray(data) ? data : [];
    var visibleCols = (cols || []).filter(function (c) {
        return columnVisibility[c.key] !== false;
    });

    var colCount = visibleCols.length
        + (withCheckbox ? 1 : 0)
        + (actionsRenderer ? 1 : 0);

    var html = '<table class="data-table">';

    // ----- THEAD -----
    html += '<thead><tr>';

    if (withCheckbox) {
        html += '<th class="col-checkbox">' +
                '<input type="checkbox" onclick="toggleAllRows(this)">' +
                '</th>';
    }

    visibleCols.forEach(function (c) {
        var sortIndicator = '';
        if (sortConfig && sortConfig.key === c.key) {
            sortIndicator = sortConfig.direction === 'asc' ? '▲' : '▼';
        }
        var sortable = c.sortable !== false && c.noSort !== true;
        var filterable = c.filterable !== false && c.noFilter !== true;
        var thClass = sortable ? 'sortable' : '';
        var onclick = sortable
            ? ' onclick="handleSortClick(event, \'' + escapeHtml(c.key) + '\')"'
            : '';

        var safeLabelAttr = escapeHtml(c.label || c.key);

        var thInner = '<span class="th-title">' +
            '<span class="th-title-text">' + escapeHtml(c.label || c.key) + '</span>' +
            (sortIndicator
                ? '<span class="sort-icon">' + sortIndicator + '</span>'
                : '') +
            '</span>';

        if (filterable) {
            var isFilterActive = activeFilters && activeFilters[c.key] != null && activeFilters[c.key] !== '';
            var filterTitle = isFilterActive
                ? 'Фильтр: ' + activeFilters[c.key]
                : 'Фильтр';
            thInner +=
                '<button type="button" class="filter-icon' + (isFilterActive ? ' is-active' : '') + '"' +
                ' data-label="' + safeLabelAttr + '"' +
                ' title="' + escapeHtml(filterTitle) + '"' +
                ' aria-label="Фильтр по колонке ' + safeLabelAttr + '"' +
                ' onmousedown="event.stopPropagation();"' +
                ' onpointerdown="event.stopPropagation();"' +
                ' onclick="event.stopPropagation(); openFilterPopover(event, \'' +
                    escapeHtml(c.key) + '\', this.getAttribute(\'data-label\'));">' +
                    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
                    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
                    '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>' +
                    '</svg>' +
                '</button>';
        }

        html += '<th class="' + thClass + '" data-key="' + escapeHtml(c.key) + '"' + onclick + '>' +
                thInner +
                '</th>';
    });

    if (actionsRenderer) {
        html += '<th class="col-actions">Действия</th>';
    }

    html += '</tr></thead>';

    // ----- TBODY -----
    html += '<tbody>';

    if (rows.length === 0) {
        html += '<tr class="empty-row"><td colspan="' + colCount + '" ' +
                'style="text-align:center; padding:32px; color:#888; font-style:italic;">' +
                'Нет данных' +
                '</td></tr>';
    } else {
        rows.forEach(function (row) {
            html += '<tr>';

            if (withCheckbox) {
                html += '<td class="col-checkbox">' +
                        '<input type="checkbox" class="row-checkbox" ' +
                        'value="' + escapeHtml(row.id != null ? row.id : '') + '">' +
                        '</td>';
            }

            visibleCols.forEach(function (c) {
                var val;
                if (typeof c.fmt === 'function') {
                    val = c.fmt(row[c.key], row);
                } else if (row[c.key] == null) {
                    val = '—';
                } else {
                    val = escapeHtml(row[c.key]);
                }
                html += '<td>' + val + '</td>';
            });

            if (actionsRenderer) {
                html += '<td class="col-actions">' + actionsRenderer(row) + '</td>';
            }

            html += '</tr>';
        });
    }

    html += '</tbody></table>';

    container.innerHTML = html;
}

/* =========================================================
 * РЕСАЙЗ + ПЕРЕТАСКИВАНИЕ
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
    if (!sortConfig || !sortConfig.key) return data;
    return data.slice().sort(function (a, b) {
        var valA = a, valB = b;
        sortConfig.key.split('.').forEach(function (k) { if (valA) valA = valA[k]; });
        sortConfig.key.split('.').forEach(function (k) { if (valB) valB = valB[k]; });

        if (valA == null && valB == null) return 0;
        if (valA == null) return 1;
        if (valB == null) return -1;

        // Проверяем, являются ли значения ISO-датами (YYYY-MM-DD...)
        var isIsoDateA = (typeof valA === 'string') && /^\d{4}-\d{2}-\d{2}/.test(valA);
        var isIsoDateB = (typeof valB === 'string') && /^\d{4}-\d{2}-\d{2}/.test(valB);
        if (isIsoDateA && isIsoDateB) {
            var ta = Date.parse(valA);
            var tb = Date.parse(valB);
            if (!isNaN(ta) && !isNaN(tb)) {
                return sortConfig.direction === 'asc' ? ta - tb : tb - ta;
            }
        }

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
 * ДИНАМИЧЕСКИЙ ФИЛЬТР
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
 * Применение фильтров и поиска (для ВСЕХ разделов)
 * ========================================================= */
function applySearch() {
    if (!currentSection) return;

    // Уведомления рендерятся отдельно (в core.js loadSection) — не трогаем
    if (currentSection.type === 'notifications') return;

    var searchInput = document.getElementById('tableSearch');
    var q = searchInput ? searchInput.value.toLowerCase() : '';

    var filtered = currentData.filter(function (row) {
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

    // ====== ПРОБЛЕМА 3: автосортировка по дате (новые первыми) ======
    // Если пользователь не выбрал сортировку — включаем по createdAt/updatedAt desc
    ensureDefaultDateSort(filtered);
    // ================================================================

    filtered = sortData(filtered);
    var countEl = document.getElementById('docCount');
    if (countEl) countEl.textContent = filtered.length;

    if (currentSection.code === 'SEARCH') {
        renderTable('tableContainer', filtered, ALL_DOC_COLUMNS, false, row => getDocActions(row));
    } else if (currentSection.type === 'incoming') {
        renderTable('tableContainer', filtered, ALL_TASK_COLUMNS, false, row => getTaskActions(row));
    } else if (currentSection.type === 'outgoing') {
        if (currentSection.code === 'DOCUMENTS') {
            renderTable('tableContainer', filtered, ALL_DOC_COLUMNS, false, row => getDocActions(row));
        } else {
            renderTable('tableContainer', filtered, ALL_TASK_COLUMNS, false, row => getTaskActions(row));
        }
    } else if (currentSection.type === 'favorite') {
        if (currentSection.code === 'DOCUMENTS') {
            renderTable('tableContainer', filtered, ALL_DOC_COLUMNS, false, row => getDocActions(row));
        } else {
            renderTable('tableContainer', filtered, ALL_TASK_COLUMNS, false, row => getTaskActions(row));
        }
    } else if (currentSection.type === 'task') {
        renderTable('tableContainer', filtered, ALL_TASK_COLUMNS, false, row => getTaskActions(row));
    } else if (currentSection.type === 'doc') {
        renderTable('tableContainer', filtered, ALL_DOC_COLUMNS, false, row => getDocActions(row));
    } else if (currentSection.type === 'admin' && currentSection.code === 'REFERENCE') {
        renderRefTable(filtered);
    } else if (currentSection.type === 'admin' && currentSection.code === 'PERMISSIONS') {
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