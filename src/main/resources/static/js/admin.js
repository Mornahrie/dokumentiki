// ВЫБОР ТИПА СПРАВОЧНИКА
function renderRefTypeSelector() {
    document.getElementById('refToolbar').innerHTML =
        '<select id="refTypeSelect" onchange="onRefTypeChange()">' +
            REF_TYPES.map(function (r) { return '<option value="' + r.code + '">' + r.name + '</option>'; }).join('') +
        '</select>' +
        '<button class="button button--primary" onclick="openRefModal()">+ Добавить</button>';
    document.getElementById('refTypeSelect').value = currentRefType;
}

async function onRefTypeChange() {
    currentRefType = document.getElementById('refTypeSelect').value;
    try { localStorage.setItem('currentRefType', currentRefType); } catch (e) {}

    document.getElementById('tableSearch').value = '';
    activeFilters = {};
    sortConfig = { key: null, direction: 'asc' };
    closeFilterPopover();
    await loadReferenceManagement();
}

async function loadReferenceManagement() {
    document.getElementById('tableSearch').style.display = 'block';

    renderRefTypeSelector();

    document.getElementById('tableContainer').innerHTML = '<div style="padding:32px;text-align:center;">Загрузка...</div>';
    try {
        var resp = await fetch('/api/admin/' + currentRefType, { headers: { 'Authorization': 'Bearer ' + token } });
        currentData = await resp.json();
        applySearch();
    } catch (e) {
        showAlert('Ошибка', e.message);
    }
}

// ТАБЛИЦА СПРАВОЧНИКА
function renderRefTable(data) {
    var configs = {
        'departments':    { cols: [{ key: 'code', label: 'Код', fmt: function (v, r) { return (r && r.codeLocked) ? '' : v; } }, { key: 'name', label: 'Название' }, { key: 'isActive', label: 'Активно', fmt: function (v) { return (v === true || v === 'true' || v === 1 || v === 'Да') ? 'Да' : 'Нет'; } }], idKey: 'departmentId' },
        'sectors':        { cols: [{ key: 'code', label: 'Код', fmt: function (v, r) { return (r && r.codeLocked) ? '' : v; } }, { key: 'name', label: 'Название' }, { key: 'department.name', label: 'Подразделение' }, { key: 'isActive', label: 'Активно', fmt: function (v) { return (v === true || v === 'true' || v === 1 || v === 'Да') ? 'Да' : 'Нет'; } }], idKey: 'sectorId' },
        'nomenclatures':  { cols: [
            { key: 'caseCode', label: 'Шифр' },
            { key: 'title', label: 'Заголовок' },
            { key: 'department.name', label: 'Подразделение' },
            { key: 'category.name', label: 'Категория', fmt: function (v) { return v || '—'; } },
            { key: 'type.name', label: 'Тип', fmt: function (v) { return v || '—'; } },
            { key: 'retentionPeriod', label: 'Срок (лет)' },
            { key: 'isActive', label: 'Активно', fmt: function (v) { return (v === true || v === 'true' || v === 1 || v === 'Да') ? 'Да' : 'Нет'; } }
        ], idKey: 'nomenclatureId' },
        'doc-categories': { cols: [
            { key: 'code', label: 'Код', fmt: function (v, r) { return (r && r.codeLocked) ? '' : v; } },
            { key: 'name', label: 'Название категории' },
            { key: 'isActive', label: 'Активно', fmt: function (v) { return (v === true || v === 'true' || v === 1 || v === 'Да') ? 'Да' : 'Нет'; } }
        ], idKey: 'categoryId' },
        'doc-types':      { cols: [
            { key: 'code', label: 'Код', fmt: function (v, r) { return (r && r.codeLocked) ? '' : v; } },
            { key: 'name', label: 'Название типа' },
            { key: 'category.name', label: 'Категория' },
            { key: 'isActive', label: 'Активно', fmt: function (v) { return (v === true || v === 'true' || v === 1 || v === 'Да') ? 'Да' : 'Нет'; } }
        ], idKey: 'documentTypeId' },
        'doc-actions':    { cols: [{ key: 'code', label: 'Код', fmt: function (v, r) { return (r && r.codeLocked) ? '' : v; } }, { key: 'name', label: 'Название' }, { key: 'description', label: 'Описание' }], idKey: 'actionId' },
        'route-stages':   { cols: [{ key: 'code', label: 'Код', fmt: function (v, r) { return (r && r.codeLocked) ? '' : v; } }, { key: 'name', label: 'Название' }, { key: 'description', label: 'Описание' }], idKey: 'stageId' },
        'base-roles':     { cols: [{ key: 'code', label: 'Код', fmt: function (v, r) { return (r && r.codeLocked) ? '' : v; } }, { key: 'name', label: 'Название' }], idKey: 'baseRoleId' },
        'positions':      { cols: [{ key: 'code', label: 'Код', fmt: function (v, r) { return (r && r.codeLocked) ? '' : v; } }, { key: 'name', label: 'Название' }], idKey: 'positionId' },
        'permissions':    { cols: [{ key: 'code', label: 'Код', fmt: function (v, r) { return (r && r.codeLocked) ? '' : v; } }, { key: 'name', label: 'Название' }, { key: 'description', label: 'Описание' }], idKey: 'permissionId' },
        'users':          { cols: [{ key: 'tabNumber', label: 'Табельный' }, { key: 'lastName', label: 'Фамилия' }, { key: 'firstName', label: 'Имя' }, { key: 'isActive', label: 'Активно', fmt: function (v) { return (v === true || v === 'true' || v === 1 || v === 'Да') ? 'Да' : 'Нет'; } }], idKey: 'userId' }
    };

    var cfg = configs[currentRefType];

    if (Array.isArray(data) && data.length > 0 && data.every(function (r) { return r && r.codeLocked === true; })) {
        if (cfg.cols.some(function (c) { return c.key === 'code'; })) {
            cfg = Object.assign({}, cfg, {
                cols: cfg.cols.filter(function (c) { return c.key !== 'code'; })
            });
        }
    }

    cfg.cols.forEach(function (c) { if (columnVisibility[c.key] === undefined) columnVisibility[c.key] = true; });

    var actions = function (row) {
        var html = '<div style="display: inline-flex; align-items: center; gap: 6px; justify-content: center;">';
        html += '<button class="icon-btn" title="Изменить" aria-label="Изменить" onclick="openRefModal(' + row[cfg.idKey] + ')">✏️</button>';
        if (!row.codeLocked) {
            html += '<button class="icon-btn icon-btn--danger" title="Удалить" aria-label="Удалить" onclick="confirmDeleteRef(' + row[cfg.idKey] + ', \'' + currentRefType + '\')">🗑️</button>';
        }
        if (currentRefType === 'users') {
            html += '<button class="icon-btn" title="Сбросить пароль" aria-label="Сбросить пароль" onclick="openResetPasswordModal(' + row.userId + ')">🔑</button>';
        }
        html += '</div>';
        return html;
    };

    renderTable('tableContainer', data, cfg.cols, false, actions);
}

// УНИВЕРСАЛЬНАЯ МОДАЛКА
var pendingFormSubmit = null;

function showModal(title, fieldsHtml, onSubmit) {
    if (typeof closeFilterIfOpen === 'function') {
        closeFilterIfOpen();
    }
    document.getElementById('formModalTitle').textContent = title;
    document.getElementById('formFieldsContainer').innerHTML = fieldsHtml;
    pendingFormSubmit = onSubmit;
    document.getElementById('formModal').classList.add('open');
}

function submitFormModal(event) {
    event.preventDefault();
    if (!pendingFormSubmit) return;
    var formData = {};
    new FormData(event.target).forEach(function (value, key) { formData[key] = value; });
    pendingFormSubmit(formData);
}

function closeFormModal() {
    document.getElementById('formModal').classList.remove('open');
    pendingFormSubmit = null;
}

// Хелпер: HTML для поля "Код" (readonly для системных записей)
function buildCodeInput(value, locked) {
    if (locked) {
        return '';
    }
    var val = escapeHtml(value == null ? '' : String(value));
    return '<div class="form-group"><label>Код</label>' +
               '<input name="code" value="' + val + '" required>' +
           '</div>';
}

// ФОРМА ДОБАВЛЕНИЯ / РЕДАКТИРОВАНИЯ СПРАВОЧНИКА
async function openRefModal(id) {
    var isEdit = (id !== undefined && id !== null);
    var idMap = {
        'departments': 'departmentId', 'sectors': 'sectorId', 'nomenclatures': 'nomenclatureId',
        'doc-types': 'documentTypeId', 'doc-categories': 'categoryId', 'doc-actions': 'actionId',
        'route-stages': 'stageId', 'base-roles': 'baseRoleId', 'positions': 'positionId',
        'permissions': 'permissionId', 'users': 'userId'
    };

    var data = isEdit ? currentData.find(function (x) { return x[idMap[currentRefType]] === id; }) : {};
    var locked = isEdit && data && data.codeLocked === true;

    var title = isEdit ? 'Редактирование' : 'Добавление';
    var v = function (key) { return data[key] == null ? '' : data[key]; };
    var fields = '';

    var deptOptions = '', categoryOptions = '', posOptions = '', roleOptions = '', typeOptionsForNom = '';

    if (['sectors', 'nomenclatures', 'users'].indexOf(currentRefType) !== -1) {
        var res = await fetch('/api/admin/departments', { headers: { 'Authorization': 'Bearer ' + token } });
        var list = await res.json();
        deptOptions = list.map(function (d) {
            var sel = data.department && data.department.departmentId === d.departmentId ? 'selected' : '';
            return '<option value="' + d.departmentId + '" ' + sel + '>' + d.name + '</option>';
        }).join('');
    }

    if (currentRefType === 'doc-types') {
        var resC = await fetch('/api/admin/doc-categories', { headers: { 'Authorization': 'Bearer ' + token } });
        var listC = await resC.json();
        categoryOptions = listC.map(function (c) {
            var sel = data.category && data.category.categoryId === c.categoryId ? 'selected' : '';
            return '<option value="' + c.categoryId + '" ' + sel + '>' + c.name + '</option>';
        }).join('');
    }

    if (currentRefType === 'users') {
        var resP = await fetch('/api/admin/positions', { headers: { 'Authorization': 'Bearer ' + token } });
        var listP = await resP.json();
        posOptions = listP.map(function (p) {
            var sel = data.position && data.position.positionId === p.positionId ? 'selected' : '';
            return '<option value="' + p.positionId + '" ' + sel + '>' + p.name + '</option>';
        }).join('');

        var resR = await fetch('/api/admin/base-roles', { headers: { 'Authorization': 'Bearer ' + token } });
        var listR = await resR.json();
        roleOptions = listR.map(function (r) {
            var sel = data.baseRole && data.baseRole.code === r.code ? 'selected' : '';
            return '<option value="' + r.code + '" ' + sel + '>' + r.name + '</option>';
        }).join('');
    }

    if (currentRefType === 'nomenclatures') {
        var resCat = await fetch('/api/admin/doc-categories', { headers: { 'Authorization': 'Bearer ' + token } });
        var listCat = await resCat.json();

        var selectedCatId  = data.category ? data.category.categoryId : null;
        var selectedTypeId = data.type ? data.type.documentTypeId : null;

        categoryOptions = '<option value="">— Выберите категорию —</option>' + listCat.map(function (c) {
            var sel = selectedCatId === c.categoryId ? 'selected' : '';
            return '<option value="' + c.categoryId + '" ' + sel + '>' + c.name + '</option>';
        }).join('');

        typeOptionsForNom = '<option value="">— Сначала выберите категорию —</option>';
        if (selectedCatId) {
            var resT = await fetch('/api/admin/doc-types', { headers: { 'Authorization': 'Bearer ' + token } });
            var listT = await resT.json();
            var filteredTypes = listT.filter(t => t.category && t.category.categoryId === selectedCatId);
            typeOptionsForNom = '<option value="">— Выберите тип —</option>' + filteredTypes.map(function (t) {
                var sel = selectedTypeId === t.documentTypeId ? 'selected' : '';
                return '<option value="' + t.documentTypeId + '" ' + sel + '>' + t.name + '</option>';
            }).join('');
        }
    }

    var HAS_ACTIVE = ['departments', 'sectors', 'nomenclatures', 'doc-categories', 'doc-types', 'users'];
    var isActiveField = '';
    if (isEdit && HAS_ACTIVE.indexOf(currentRefType) !== -1) {
        var active = (data.isActive === true || data.isActive === 'true' || data.isActive === 1);
        isActiveField = '<div class="form-group"><label>Активно</label><select name="isActive">' +
            '<option value="true"' + (active ? ' selected' : '') + '>Да</option>' +
            '<option value="false"' + (!active ? ' selected' : '') + '>Нет</option>' +
            '</select></div>';
    }

    switch (currentRefType) {
        case 'departments':
            fields = buildCodeInput(v('code'), false) +
                     '<div class="form-group"><label>Название</label><input name="name" value="' + escapeHtml(v('name')) + '" required></div>' +
                     isActiveField;
            break;

        case 'base-roles':
        case 'positions':
            fields = buildCodeInput(v('code'), locked) +
                     '<div class="form-group"><label>Название</label><input name="name" value="' + escapeHtml(v('name')) + '" required></div>';
            break;

        case 'sectors':
            fields = '<div class="form-group"><label>Подразделение</label><select name="departmentId" required>' + deptOptions + '</select></div>' +
                     buildCodeInput(v('code'), false) +
                     '<div class="form-group"><label>Название</label><input name="name" value="' + escapeHtml(v('name')) + '" required></div>' +
                     isActiveField;
            break;

        case 'nomenclatures':
            fields =
                '<div class="form-group"><label>Подразделение</label><select name="departmentId" required>' + deptOptions + '</select></div>' +
                '<div class="form-group"><label>Шифр дела</label><input name="caseCode" value="' + escapeHtml(v('caseCode')) + '" required></div>' +
                '<div class="form-group"><label>Заголовок</label><input name="title" value="' + escapeHtml(v('title')) + '" required></div>' +
                '<div class="form-group"><label>Срок хранения (лет)</label><input type="number" name="retentionPeriod" value="' + escapeHtml(v('retentionPeriod')) + '" required></div>' +
                '<div class="form-group"><label>Категория *</label>' +
                    '<select name="categoryId" id="nomCategorySelect" onchange="onNomCategoryChange()" required>' + categoryOptions + '</select>' +
                '</div>' +
                '<div class="form-group"><label>Тип документа *</label>' +
                    '<select name="typeId" id="nomTypeSelect" required>' + typeOptionsForNom + '</select>' +
                '</div>' +
                isActiveField;
            break;

        case 'doc-categories':
            fields = buildCodeInput(v('code'), locked) +
                     '<div class="form-group"><label>Название категории</label><input name="name" value="' + escapeHtml(v('name')) + '" required></div>' +
                     isActiveField;
            break;

        case 'doc-types':
            fields = '<div class="form-group"><label>Категория</label><select name="categoryId" required>' + categoryOptions + '</select></div>' +
                     buildCodeInput(v('code'), locked) +
                     '<div class="form-group"><label>Название типа</label><input name="name" value="' + escapeHtml(v('name')) + '" required></div>' +
                     isActiveField;
            break;

        case 'doc-actions':
        case 'route-stages':
        case 'permissions':
            fields = buildCodeInput(v('code'), locked) +
                     '<div class="form-group"><label>Название</label><input name="name" value="' + escapeHtml(v('name')) + '" required></div>' +
                     '<div class="form-group"><label>Описание</label><textarea name="description" rows="3">' + escapeHtml(v('description')) + '</textarea></div>';
            break;

        case 'users':
            fields = '<div class="form-group"><label>Табельный номер</label><input name="tabNumber" value="' + escapeHtml(v('tabNumber')) + '" required ' + (isEdit ? 'readonly' : '') + '></div>' +
                     '<div class="form-group"><label>Фамилия</label><input name="lastName" value="' + escapeHtml(v('lastName')) + '" required></div>' +
                     '<div class="form-group"><label>Имя</label><input name="firstName" value="' + escapeHtml(v('firstName')) + '" required></div>' +
                     '<div class="form-group"><label>Отчество</label><input name="middleName" value="' + escapeHtml(v('middleName')) + '"></div>' +
                     '<div class="form-group"><label>Подразделение</label><select name="departmentId" required>' + deptOptions + '</select></div>' +
                     '<div class="form-group"><label>Должность</label><select name="positionId" required>' + posOptions + '</select></div>' +
                     '<div class="form-group"><label>Роль</label><select name="roleCode">' + roleOptions + '</select></div>' +
                     (!isEdit ? '<div class="form-group"><label>Пароль (по умолч. 12345678)</label><input name="password" placeholder="Оставьте пустым для стандартного"></div>' : '') +
                     isActiveField;
            break;
    }

    showModal(title + ' (' + REF_TYPES.find(function (r) { return r.code === currentRefType; }).name + ')', fields, async function (formData) {

        if (locked) {
            delete formData.code;
        }

        if (formData.isActive === 'true') formData.isActive = true;
        else if (formData.isActive === 'false') formData.isActive = false;

        var url = '/api/admin/' + currentRefType + (isEdit ? '/' + id : '');
        var method = isEdit ? 'PUT' : 'POST';
        var submitUrl = (currentRefType === 'permissions' && !isEdit) ? '/api/admin/permissions/create' : url;

        try {
            var res = await fetch(submitUrl, {
                method: method,
                headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
                body: JSON.stringify(formData)
            });
            if (!res.ok) {
                var err = await res.json().catch(function () { return {}; });
                throw new Error(err.error || 'Ошибка сохранения');
            }
            closeFormModal();
            await loadReferenceManagement();
        } catch (e) { showAlert('Ошибка', e.message); }
    });
}

async function onNomCategoryChange() {
    var catSelect = document.getElementById('nomCategorySelect');
    var typeSelect = document.getElementById('nomTypeSelect');
    if (!catSelect || !typeSelect) return;

    var catId = parseInt(catSelect.value);
    if (!catId) {
        typeSelect.innerHTML = '<option value="">— Сначала выберите категорию —</option>';
        return;
    }

    try {
        var res = await fetch('/api/admin/doc-types', { headers: { 'Authorization': 'Bearer ' + token } });
        var list = await res.json();
        var filtered = list.filter(t => t.category && t.category.categoryId === catId);

        if (!filtered.length) {
            typeSelect.innerHTML = '<option value="">— Нет типов для этой категории —</option>';
            return;
        }

        typeSelect.innerHTML = '<option value="">— Выберите тип —</option>' + filtered.map(function (t) {
            return '<option value="' + t.documentTypeId + '">' + t.name + '</option>';
        }).join('');
    } catch (e) {
        typeSelect.innerHTML = '<option value="">— Ошибка загрузки —</option>';
    }
}

// УДАЛЕНИЕ СПРАВОЧНИКА
function confirmDeleteRef(id, type) {
    var idKeys = {
        'departments': 'departmentId', 'sectors': 'sectorId', 'nomenclatures': 'nomenclatureId',
        'doc-types': 'documentTypeId', 'doc-categories': 'categoryId', 'doc-actions': 'actionId',
        'route-stages': 'stageId', 'base-roles': 'baseRoleId', 'positions': 'positionId',
        'permissions': 'permissionId', 'users': 'userId'
    };
    var key = idKeys[type];
    var row = (key && Array.isArray(currentData))
        ? currentData.find(function (x) { return x[key] === id; })
        : null;
    if (row && row.codeLocked) {
        showAlert('Ошибка', 'Системную запись удалять нельзя');
        return;
    }

    showConfirm(
        'Удаление записи',
        'Вы уверены? Если у записи есть связанные данные — статус изменится на «Не активно». Если связанных данных нет — запись будет удалена полностью.',
        async function () {
            try {
                var res = await fetch('/api/admin/' + type + '/' + id, {
                    method: 'DELETE',
                    headers: { 'Authorization': 'Bearer ' + token }
                });
                var data = await res.json().catch(function () { return {}; });
                if (!res.ok) {
                    showAlert('Ошибка', data.error || 'Ошибка удаления');
                    return;
                }
                if (data.message) showAlert('Успех', data.message);
                await loadReferenceManagement();
            } catch (e) { showAlert('Ошибка', 'Ошибка удаления: ' + e.message); }
        }
    );
}

// УПРАВЛЕНИЕ ПОЛНОМОЧИЯМИ
async function loadPermissionManagement() {
    currentPermissionUserId = null;
    currentPositionId = null;
    // Сбрасываем контекст, чтобы не тянуть старое
    window._permContextUser = null;
    window._permContextPosition = null;

    document.getElementById('tableSearch').style.display = 'block';
    document.getElementById('tableContainer').innerHTML = '<div style="padding:32px;text-align:center;">Загрузка...</div>';

    var refToolbar = document.getElementById('refToolbar');
    refToolbar.style.display = 'flex';
    refToolbar.innerHTML =
        '<select id="permModeSelect" onchange="onPermModeChange()">' +
            '<option value="users"' + (currentPermissionMode === 'users' ? ' selected' : '') + '>Пользователи</option>' +
            '<option value="positions"' + (currentPermissionMode === 'positions' ? ' selected' : '') + '>Должности</option>' +
        '</select>';

    try {
        var url = (currentPermissionMode === 'positions') ? '/api/admin/positions' : '/api/admin/users';
        var resp = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token } });
        currentData = await resp.json();
        applySearch();
    } catch (e) { showAlert('Ошибка', e.message); }
}

async function onPermModeChange() {
    currentPermissionMode = document.getElementById('permModeSelect').value;
    try { localStorage.setItem('currentPermissionMode', currentPermissionMode); } catch (e) {}

    currentPermissionUserId = null;
    currentPositionId = null;
    window._permContextUser = null;
    window._permContextPosition = null;
    document.getElementById('tableSearch').value = '';
    activeFilters = {};
    sortConfig = { key: null, direction: 'asc' };
    closeFilterPopover();
    await loadPermissionManagement();
}

function renderUsersTable(data) {
    var cols = [
        { key: 'fullName', label: 'ФИО', fmt: function (_, r) { return r.lastName + ' ' + r.firstName + ' ' + (r.middleName || ''); } },
        { key: 'tabNumber', label: 'Табельный' },
        {
            key: 'roleName',
            label: 'Роль',
            fmt: function (v, r) {
                if (v != null && v !== '') return v;
                if (r && r.baseRole && r.baseRole.name) return r.baseRole.name;
                if (r && r.role) return r.role;
                if (r && r.roleCode) return r.roleCode;
                return '—';
            }
        },
        {
            key: 'positionName',
            label: 'Должность',
            fmt: function (v, r) {
                if (v != null && v !== '') return v;
                if (r && r.position && r.position.name) return r.position.name;
                if (r && r.positionCode) return r.positionCode;
                return '—';
            }
        }
    ];
    cols.forEach(function (c) { if (columnVisibility[c.key] === undefined) columnVisibility[c.key] = true; });
    var actions = function (row) { return '<button class="action-link" onclick="openUserPermissions(' + row.userId + ')">Полномочия →</button>'; };
    renderTable('tableContainer', data, cols, false, actions);
}

function renderPositionsTable(data) {
    var cols = [
        { key: 'code', label: 'Код' },
        { key: 'name', label: 'Название должности' }
    ];
    cols.forEach(function (c) { if (columnVisibility[c.key] === undefined) columnVisibility[c.key] = true; });
    var actions = function (row) {
        return '<button class="action-link" onclick="openPositionPermissions(' + row.positionId + ')">Полномочия →</button>';
    };
    renderTable('tableContainer', data, cols, false, actions);
}

async function openUserPermissions(userId) {
    if (!userId) {
        showAlert('Ошибка', 'Не удалось определить пользователя');
        return;
    }

    // 🔧 ИСПРАВЛЕНИЕ (проблема 2):
    // Сохраняем контекст пользователя ДО того, как currentData будет перезаписан списком полномочий.
    // Если пользователь уже был открыт (window._permContextUser совпадает по userId) — берём его,
    // иначе ищем в текущем списке пользователей (первое открытие из таблицы).
    var user = (window._permContextUser && window._permContextUser.userId === userId)
        ? window._permContextUser
        : (Array.isArray(currentData)
            ? currentData.find(function (u) { return u.userId === userId; })
            : null);

    currentPermissionUserId = userId;
    currentPositionId = null;
    document.getElementById('tableSearch').style.display = 'none';
    var container = document.getElementById('tableContainer');
    container.innerHTML = '<div class="muted" style="padding:32px;text-align:center;">Загрузка...</div>';

    try {
        var results = await Promise.all([
            fetch('/api/admin/users/' + userId + '/permissions', { headers: { 'Authorization': 'Bearer ' + token } })
        ]);
        var userPerms = await results[0].json();
        // Сохраняем актуальный контекст пользователя (не затираем undefined'ом!)
        window._permContextUser = user;
        window._permContextPosition = null;

        currentData = Array.isArray(userPerms) ? userPerms : [];
        activeFilters = {};
        sortConfig = { key: null, direction: 'asc' };
        var ts = document.getElementById('tableSearch');
        if (ts) ts.value = '';

        renderUserPermissions(user, currentData);
    } catch (e) {
        container.innerHTML = '<div class="muted" style="padding:32px;text-align:center;">Ошибка: ' + e.message + '</div>';
    }
}

function renderUserPermissions(user, perms) {
    var fio = user ? ((user.lastName || '') + ' ' + (user.firstName || '')).trim() : 'Пользователь';
    var docCountEl = document.getElementById('docCount');
    if (docCountEl) docCountEl.textContent = perms.length + ' полномочий';

    var cols = [
        { key: 'permissionName', label: 'Полномочие', fmt: function (v, r) { return escapeHtml(v || r.permissionCode || ''); } },
        { key: 'documentTypeName', label: 'Тип', fmt: function (v) { return escapeHtml(v || 'Все'); } },
        { key: 'categoryName', label: 'Категория', fmt: function (v) { return escapeHtml(v || 'Все'); } },
        { key: 'departmentName', label: 'Подразделение', fmt: function (v) { return escapeHtml(v || 'Все'); } },
        { key: 'sectorName', label: 'Сектор', fmt: function (v) { return escapeHtml(v || 'Все'); } },
        { key: 'expiresAt', label: 'Срок по', fmt: function (v) { return v ? new Date(v).toLocaleString('ru-RU') : 'Бессрочно'; } }
    ];
    cols.forEach(function (c) { if (columnVisibility[c.key] === undefined) columnVisibility[c.key] = true; });

    var actions = function (row) {
        return '<button class="action-link" style="color:#b00020;" onclick="confirmRevokePermission(' + (user ? user.userId : '') + ',' + row.userPermissionId + ')">Отозвать</button>';
    };

    renderTable('tableContainer', perms, cols, false, actions);
    prependPermBanner(
        '<div style="display:flex; align-items:center; justify-content:space-between; background:var(--bg-pink-light); padding: 16px 24px; border-bottom: 1px solid var(--border-pink); flex-wrap: wrap; gap: 16px;">' +
            '<div style="display:flex; align-items:center; gap:16px;">' +
                '<button class="button button--secondary" onclick="loadPermissionManagement()">← Назад</button>' +
                '<strong style="font-size:18px; color:var(--text-dark);">' + escapeHtml(fio) + '</strong>' +
            '</div>' +
            '<button class="button button--primary" onclick="openGrantPermissionModal(' + (user ? user.userId : '') + ')">+ Выдать полномочие</button>' +
        '</div>'
    );
}

async function openPositionPermissions(positionId) {
    if (!positionId) {
        showAlert('Ошибка', 'Не удалось определить должность');
        return;
    }

    // 🔧 ИСПРАВЛЕНИЕ (проблема 2, аналогично для должностей)
    var position = (window._permContextPosition && window._permContextPosition.positionId === positionId)
        ? window._permContextPosition
        : (Array.isArray(currentData)
            ? currentData.find(function (p) { return p.positionId === positionId; })
            : null);

    currentPositionId = positionId;
    currentPermissionUserId = null;
    document.getElementById('tableSearch').style.display = 'none';
    var container = document.getElementById('tableContainer');
    container.innerHTML = '<div class="muted" style="padding:32px;text-align:center;">Загрузка...</div>';

    try {
        var results = await Promise.all([
            fetch('/api/admin/positions/' + positionId + '/permissions', {
                headers: { 'Authorization': 'Bearer ' + token }
            })
        ]);
        var posPerms = await results[0].json();
        window._permContextPosition = position;
        window._permContextUser = null;

        currentData = Array.isArray(posPerms) ? posPerms : [];
        activeFilters = {};
        sortConfig = { key: null, direction: 'asc' };
        var ts = document.getElementById('tableSearch');
        if (ts) ts.value = '';

        renderPositionPermissions(position, currentData);
    } catch (e) {
        container.innerHTML = '<div class="muted" style="padding:32px;text-align:center;">Ошибка: ' + e.message + '</div>';
    }
}

function renderPositionPermissions(position, perms) {
    var title = position ? (position.name || 'Должность') : 'Должность';
    var docCountEl = document.getElementById('docCount');
    if (docCountEl) docCountEl.textContent = perms.length + ' полномочий';

    var cols = [
        { key: 'permissionName', label: 'Полномочие', fmt: function (v, r) { return escapeHtml(v || r.permissionCode || ''); } },
        { key: 'documentTypeName', label: 'Тип', fmt: function (v) { return escapeHtml(v || 'Все'); } },
        { key: 'categoryName', label: 'Категория', fmt: function (v) { return escapeHtml(v || 'Все'); } },
        { key: 'departmentName', label: 'Подразделение', fmt: function (v) { return escapeHtml(v || 'Все'); } },
        { key: 'sectorName', label: 'Сектор', fmt: function (v) { return escapeHtml(v || 'Все'); } }
    ];
    cols.forEach(function (c) { if (columnVisibility[c.key] === undefined) columnVisibility[c.key] = true; });

    var actions = function (row) {
        return '<button class="action-link" style="color:#b00020;" onclick="confirmRevokePositionPermission(' + (position ? position.positionId : '') + ',' + row.positionPermissionId + ')">Отозвать</button>';
    };

    renderTable('tableContainer', perms, cols, false, actions);
    prependPermBanner(
        '<div style="display:flex; align-items:center; justify-content:space-between; background:var(--bg-pink-light); padding: 16px 24px; border-bottom: 1px solid var(--border-pink); flex-wrap: wrap; gap: 16px;">' +
            '<div style="display:flex; align-items:center; gap:16px;">' +
                '<button class="button button--secondary" onclick="loadPermissionManagement()">← Назад</button>' +
                '<strong style="font-size:18px; color:var(--text-dark);">' + escapeHtml(title) + '</strong>' +
            '</div>' +
            '<button class="button button--primary" onclick="openGrantPositionPermissionModal(' + (position ? position.positionId : '') + ')">+ Выдать полномочие</button>' +
        '</div>'
    );
}

function prependPermBanner(innerHtml) {
    var tc = document.getElementById('tableContainer');
    if (!tc) return;
    var old = tc.querySelector('.perm-banner');
    if (old) old.remove();
    var wrap = document.createElement('div');
    wrap.className = 'perm-banner';
    wrap.innerHTML = innerHtml;
    tc.insertBefore(wrap, tc.firstChild);
}

async function openGrantPermissionModal(userId) {
    // 🔧 Защита: если по какой-то причине userId пустой — не отправляем запрос на битый URL
    if (!userId) {
        showAlert('Ошибка', 'Не удалось определить пользователя. Обновите страницу (F5) и попробуйте снова.');
        return;
    }

    try {
        var results = await Promise.all([
            fetch('/api/admin/permissions',    { headers: { 'Authorization': 'Bearer ' + token } }),
            fetch('/api/admin/doc-categories', { headers: { 'Authorization': 'Bearer ' + token } }),
            fetch('/api/admin/doc-types',      { headers: { 'Authorization': 'Bearer ' + token } }),
            fetch('/api/admin/departments',    { headers: { 'Authorization': 'Bearer ' + token } }),
            fetch('/api/admin/sectors',        { headers: { 'Authorization': 'Bearer ' + token } })
        ]);
        var allPerms   = await results[0].json();
        var allCats    = await results[1].json();
        var allTypes   = await results[2].json();
        var allDepts   = await results[3].json();
        var allSectors = await results[4].json();

        var permOptions = allPerms.map(function(p) { return '<option value="' + p.code + '">' + p.name + '</option>'; }).join('');
        var catOptions  = '<option value="">Все категории</option>' + allCats.map(function(c) { return '<option value="' + c.categoryId + '">' + c.name + '</option>'; }).join('');
        var typeOptions = '<option value="">Все типы</option>' + allTypes.map(function(t) { return '<option value="' + t.documentTypeId + '">' + t.name + '</option>'; }).join('');
        var deptOptions = '<option value="">Все подразделения</option>' + allDepts.map(function(d) { return '<option value="' + d.departmentId + '">' + d.name + '</option>'; }).join('');
        var sectOptions = '<option value="">Все секторы</option>' + allSectors.map(function(s) { return '<option value="' + s.sectorId + '">' + s.name + '</option>'; }).join('');

        var fields =
            '<div class="form-group"><label>Полномочие *</label><select name="permissionCode" required>' + permOptions + '</select></div>' +
            '<div class="form-group"><label>Категория</label><select name="categoryId">' + catOptions + '</select></div>' +
            '<div class="form-group"><label>Тип документа</label><select name="documentTypeId">' + typeOptions + '</select></div>' +
            '<div class="form-group"><label>Подразделение</label><select name="departmentId">' + deptOptions + '</select></div>' +
            '<div class="form-group"><label>Сектор</label><select name="sectorId">' + sectOptions + '</select></div>' +
            '<div class="form-group"><label>Действует до (необязательно)</label><input type="datetime-local" name="expiresAt"></div>';

        showModal('Выдача полномочия пользователю', fields, async function(formData) {
            Object.keys(formData).forEach(function(key) {
                if (formData[key] === '') delete formData[key];
            });

            try {
                var res = await fetch('/api/admin/users/' + userId + '/permissions', {
                    method: 'POST',
                    headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
                    body: JSON.stringify(formData)
                });
                if (!res.ok) {
                    var err = await res.json().catch(function() { return {}; });
                    throw new Error(err.error || 'Ошибка выдачи полномочия');
                }
                closeFormModal();
                await openUserPermissions(userId);
            } catch (e) {
                showAlert('Ошибка', e.message);
            }
        });
    } catch (e) {
        showAlert('Ошибка', 'Ошибка загрузки справочников для модалки: ' + e.message);
    }
}

async function openGrantPositionPermissionModal(positionId) {
    // 🔧 Защита (аналогично)
    if (!positionId) {
        showAlert('Ошибка', 'Не удалось определить должность. Обновите страницу (F5) и попробуйте снова.');
        return;
    }

    try {
        var results = await Promise.all([
            fetch('/api/admin/permissions',    { headers: { 'Authorization': 'Bearer ' + token } }),
            fetch('/api/admin/doc-categories', { headers: { 'Authorization': 'Bearer ' + token } }),
            fetch('/api/admin/doc-types',      { headers: { 'Authorization': 'Bearer ' + token } }),
            fetch('/api/admin/departments',    { headers: { 'Authorization': 'Bearer ' + token } }),
            fetch('/api/admin/sectors',        { headers: { 'Authorization': 'Bearer ' + token } })
        ]);
        var allPerms   = await results[0].json();
        var allCats    = await results[1].json();
        var allTypes   = await results[2].json();
        var allDepts   = await results[3].json();
        var allSectors = await results[4].json();

        var permOptions = allPerms.map(function(p) { return '<option value="' + p.code + '">' + p.name + '</option>'; }).join('');
        var catOptions  = '<option value="">Все категории</option>' + allCats.map(function(c) { return '<option value="' + c.categoryId + '">' + c.name + '</option>'; }).join('');
        var typeOptions = '<option value="">Все типы</option>' + allTypes.map(function(t) { return '<option value="' + t.documentTypeId + '">' + t.name + '</option>'; }).join('');
        var deptOptions = '<option value="">Все подразделения</option>' + allDepts.map(function(d) { return '<option value="' + d.departmentId + '">' + d.name + '</option>'; }).join('');
        var sectOptions = '<option value="">Все секторы</option>' + allSectors.map(function(s) { return '<option value="' + s.sectorId + '">' + s.name + '</option>'; }).join('');

        var fields =
            '<div class="form-group"><label>Полномочие *</label><select name="permissionCode" required>' + permOptions + '</select></div>' +
            '<div class="form-group"><label>Категория</label><select name="categoryId">' + catOptions + '</select></div>' +
            '<div class="form-group"><label>Тип документа</label><select name="documentTypeId">' + typeOptions + '</select></div>' +
            '<div class="form-group"><label>Подразделение</label><select name="departmentId">' + deptOptions + '</select></div>' +
            '<div class="form-group"><label>Сектор</label><select name="sectorId">' + sectOptions + '</select></div>';

        showModal('Выдача полномочия должности', fields, async function(formData) {
            Object.keys(formData).forEach(function(key) {
                if (formData[key] === '') delete formData[key];
            });

            try {
                var res = await fetch('/api/admin/positions/' + positionId + '/permissions', {
                    method: 'POST',
                    headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
                    body: JSON.stringify(formData)
                });
                if (!res.ok) {
                    var err = await res.json().catch(function() { return {}; });
                    throw new Error(err.error || 'Ошибка выдачи полномочия');
                }
                closeFormModal();
                await openPositionPermissions(positionId);
            } catch (e) {
                showAlert('Ошибка', e.message);
            }
        });
    } catch (e) {
        showAlert('Ошибка', 'Ошибка загрузки справочников для модалки: ' + e.message);
    }
}

function confirmRevokePermission(userId, permId) {
    showConfirm(
        'Отзыв полномочия',
        'Вы уверены, что хотите отозвать это полномочие у пользователя?',
        async function () {
            try {
                await fetch('/api/admin/users/' + userId + '/permissions/' + permId, {
                    method: 'DELETE',
                    headers: { 'Authorization': 'Bearer ' + token }
                });
                await openUserPermissions(userId);
            } catch (e) { showAlert('Ошибка', 'Ошибка удаления'); }
        }
    );
}

function confirmRevokePositionPermission(positionId, permId) {
    showConfirm(
        'Отзыв полномочия',
        'Вы уверены, что хотите отозвать это полномочие у должности?',
        async function () {
            try {
                await fetch('/api/admin/positions/' + positionId + '/permissions/' + permId, {
                    method: 'DELETE',
                    headers: { 'Authorization': 'Bearer ' + token }
                });
                await openPositionPermissions(positionId);
            } catch (e) { showAlert('Ошибка', 'Ошибка удаления'); }
        }
    );
}

async function openResetPasswordModal(userId) {
    var data = currentData.find(function (x) { return x.userId === userId; });
    var fio = data ? ((data.lastName || '') + ' ' + (data.firstName || '')).trim() : 'Пользователь';

    var fields =
        '<div class="form-group"><label>Пользователь</label><input value="' + escapeHtml(fio) + '" readonly style="background:#f3f4f6;"></div>' +
        '<div class="form-group"><label>Новый пароль (мин. 8 символов)</label><input name="newPassword" type="text" value="12345678" required minlength="8"></div>';

    showModal('Сброс пароля', fields, async function (formData) {
        try {
            var res = await fetch('/api/admin/users/' + userId + '/reset-password', {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
                body: JSON.stringify({ newPassword: formData.newPassword })
            });
            if (!res.ok) {
                var err = await res.json().catch(function () { return {}; });
                throw new Error(err.error || 'Ошибка сброса пароля');
            }
            closeFormModal();
            showAlert('Успех', 'Пароль успешно изменён. Новый пароль: ' + formData.newPassword);
        } catch (e) { showAlert('Ошибка', e.message); }
    });
}