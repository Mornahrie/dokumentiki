console.log("✅ Загружена версия core.js v4");

var token = localStorage.getItem('token');
var roleCode = (localStorage.getItem('roleCode') || 'EMPLOYEE').toUpperCase();
var isAdmin = roleCode === 'ADMIN';
var currentUserId = parseInt(localStorage.getItem('userId'));
if (!token) window.location.replace('/login');

var STATUS_MAP = {
    'DRAFT': 'Черновик',
    'IN_PROGRESS': 'В процессе',
    'REVISION': 'Пересмотр',
    'COMPLETED': 'Выполнен',
    'ARCHIVED': 'В архиве',
    'REJECTED': 'Отклонён',
    'PENDING': 'Не прочитано'
};

var ROUTE_STATUS_MAP = {
    'PENDING': 'Не прочитано',
    'WAITING': 'Ожидает',
    'IN_PROGRESS': 'В процессе',
    'COMPLETED': 'Выполнен',
    'REJECTED': 'Отклонён',
    'CANCELLED': 'Отменён'
};

var TASKS = [
    { code: 'APPROVAL', name: 'На согласовании', action: 'APPROVE' },
    { code: 'SIGNING', name: 'На подписании', action: 'SIGN' },
    { code: 'REGISTRATION', name: 'На регистрации', action: 'REGISTER' },
    { code: 'REVIEW', name: 'На рассмотрении', action: 'REVIEW' },
    { code: 'AWARENESS', name: 'На ознакомлении', action: 'READ' },
    { code: 'EXECUTION', name: 'На исполнении', action: 'EXECUTE' }
];

var CATEGORIES = [];
var ADMIN_SECTIONS = [
    { code: 'REFERENCE', name: 'Управление справочниками' },
    { code: 'PERMISSIONS', name: 'Управление полномочиями' }
];

var REF_TYPES = [
    { code: 'departments', name: 'Подразделения' },
    { code: 'sectors', name: 'Секторы' },
    { code: 'nomenclatures', name: 'Номенклатуры дел' },
    { code: 'doc-types', name: 'Категории документов' },
    { code: 'doc-categories', name: 'Типы документов' },
    { code: 'doc-actions', name: 'Действия' },
    { code: 'route-stages', name: 'Этапы маршрутов' },
    { code: 'base-roles', name: 'Базовые роли' },
    { code: 'positions', name: 'Должности' },
    { code: 'permissions', name: 'Полномочия' },
    { code: 'users', name: 'Пользователи' }
];

var ALL_DOC_COLUMNS = [
    { key: 'documentId', label: 'Избранное', noSort: true, noFilter: true, sortable: false, filterable: false, fmt: function (v, r) {
        var id = r.documentId;
        var fav = favoriteDocIds.has(id);
        return '<button class="star-btn ' + (fav ? 'is-favorite' : '') + '" onclick="toggleFavorite(\'doc\', ' + id + ', this)" title="' + (fav ? 'Убрать из избранного' : 'В избранное') + '">' + (fav ? '★' : '☆') + '</button>';
    }, defaultVisible: true },
    { key: 'createdAt', label: 'Дата', fmt: function (v) { return v ? new Date(v).toLocaleDateString('ru-RU') : '—'; }, defaultVisible: true },
    { key: 'registrationNumber', label: 'Рег. номер', fmt: function (v) { return v || '—'; }, defaultVisible: true },
    { key: 'title', label: 'Название', defaultVisible: true },
    { key: 'status', label: 'Статус', fmt: function (v) { return STATUS_MAP[v] || v || '—'; }, defaultVisible: true },
    { key: 'authorName', label: 'Автор', defaultVisible: true },
    { key: 'completedAt', label: 'Дата завершения', fmt: function (v) { return v ? new Date(v).toLocaleDateString('ru-RU') : '—'; }, defaultVisible: true }
];

var ALL_TASK_COLUMNS = [
    { key: 'routeId', label: 'Избранное', noSort: true, noFilter: true, sortable: false, filterable: false, fmt: function (v, r) {
        var id = r.routeId;
        var fav = favoriteTaskIds.has(id);
        return '<button class="star-btn ' + (fav ? 'is-favorite' : '') + '" onclick="toggleFavorite(\'task\', ' + id + ', this)" title="' + (fav ? 'Убрать из избранного' : 'В избранное') + '">' + (fav ? '★' : '☆') + '</button>';
    }, defaultVisible: true },
    { key: 'title', label: 'Содержание', defaultVisible: true },
    { key: 'deadline', label: 'Срок', fmt: function (v) { return v ? new Date(v).toLocaleDateString('ru-RU') : '—'; }, defaultVisible: true },
    { key: 'routeStatus', label: 'Статус', fmt: function (v, r) {
        var s = (r && (r.routeStatus || r.status)) || null;
        return ROUTE_STATUS_MAP[s] || s || '—';
    }, defaultVisible: true }
];

var currentSection = null;
var currentData = [];
var currentRefType = 'departments';
var currentPermissionUserId = null;
var currentPositionId = null;
var currentPermissionMode = 'users';
var activeFilters = {};
var sortConfig = { key: null, direction: 'asc' };
var pageSize = 50;
var columnVisibility = {};
var currentFilterKey = null;
var currentDocId = null;
var currentDocAuthor = '';
var currentRouteId = null;
var currentActionCode = null;
var allUsers = [];
var donutChartInstance = null;
var barChartInstance = null;

var favoriteDocIds = new Set();
var favoriteTaskIds = new Set();

ALL_DOC_COLUMNS.forEach(c => columnVisibility[c.key] = c.defaultVisible);
ALL_TASK_COLUMNS.forEach(c => columnVisibility[c.key] = c.defaultVisible);

function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
}

function formatSize(b) {
    if (b < 1024) return b + ' Б';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' КБ';
    return (b / 1024 / 1024).toFixed(1) + ' МБ';
}

function logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('userId');
    localStorage.removeItem('fullName');
    localStorage.removeItem('roleCode');
    localStorage.removeItem('role');
    localStorage.removeItem('departmentId');
    try {
        localStorage.removeItem('currentSection');
        localStorage.removeItem('currentRefType');
        localStorage.removeItem('currentPermissionMode');
    } catch (e) {}
    window.location.replace('/login');
}

function saveCurrentSection() {
    if (!currentSection) return;
    try {
        localStorage.setItem('currentSection', JSON.stringify(currentSection));
        if (currentSection.type === 'admin' && currentSection.code === 'REFERENCE') {
            localStorage.setItem('currentRefType', currentRefType);
        }
        if (currentSection.type === 'admin' && currentSection.code === 'PERMISSIONS') {
            localStorage.setItem('currentPermissionMode', currentPermissionMode);
        }
    } catch (e) { /* ignore */ }
}

function restoreSavedSection() {
    try {
        var raw = localStorage.getItem('currentSection');
        if (!raw) return null;
        var parsed = JSON.parse(raw);
        if (!parsed || typeof parsed.type !== 'string' || typeof parsed.code !== 'string') return null;

        // Раздел администрирования доступен только админу
        if (parsed.type === 'admin' && !isAdmin) return null;

        var knownTypes = ['task', 'incoming', 'outgoing', 'favorite', 'notifications', 'doc', 'admin'];
        if (knownTypes.indexOf(parsed.type) === -1) return null;

        return parsed;
    } catch (e) {
        return null;
    }
}

function shortName(u) {
    if (!u) return '—';
    var ln = u.lastName || '';
    var fn = u.firstName || '';
    var mn = u.middleName || '';
    var res = ln;
    if (fn) res += ' ' + fn.charAt(0) + '.';
    if (mn) res += ' ' + mn.charAt(0) + '.';
    return res.trim() || '—';
}

function lookupAuthorName(id) {
    if (id == null) return null;
    if (!Array.isArray(allUsers) || allUsers.length === 0) return null;
    var nid = (typeof id === 'number') ? id : parseInt(id, 10);
    if (isNaN(nid)) return null;
    var u = allUsers.find(function (x) { return x.userId === nid; });
    return u ? shortName(u) : null;
}

function normalizeAuthor(row) {
    var name = null;
    if (row.author && typeof row.author === 'object') name = shortName(row.author);
    if ((!name || name === '—') && row.authorName) name = row.authorName;
    if ((!name || name === '—') && row.senderName) name = row.senderName;
    if ((!name || name === '—') && row.sender && typeof row.sender === 'object') name = shortName(row.sender);
    if ((!name || name === '—') && row.documentAuthor && typeof row.documentAuthor === 'object') name = shortName(row.documentAuthor);
    if ((!name || name === '—') && row.authorId != null) name = lookupAuthorName(row.authorId);
    if ((!name || name === '—') && row.authorUserId != null) name = lookupAuthorName(row.authorUserId);
    if ((!name || name === '—') && row.userId != null) name = lookupAuthorName(row.userId);
    return name || '—';
}

function normalizeTaskRow(row) {
    var c = Object.assign({}, row);
    if (!c.title && c.documentTitle) c.title = c.documentTitle;
    if (!c.title && c.document && c.document.title) c.title = c.document.title;
    if (!c.content && c.documentContent) c.content = c.documentContent;
    if (!c.content && c.document && c.document.content) c.content = c.document.content;
    if (!c.routeStatus && c.status) c.routeStatus = c.status;
    if (!c.routeStatus && c.taskStatus) c.routeStatus = c.taskStatus;
    if (!c.status && c.routeStatus) c.status = c.routeStatus;
    if (!c.documentId && c.document && c.document.documentId) c.documentId = c.document.documentId;
    if (!c.documentId && c.docId != null) c.documentId = c.docId;
    if (!c.authorName || c.authorName === '—') c.authorName = normalizeAuthor(c);
    if (!c.routeId && c.id != null) c.routeId = c.id;
    return c;
}

function normalizeDocRow(row) {
    var c = Object.assign({}, row);
    if (!c.title && c.documentTitle) c.title = c.documentTitle;
    if (!c.title && c.document && c.document.title) c.title = c.document.title;
    if (!c.status && c.documentStatus) c.status = c.documentStatus;
    if (!c.status && c.document && c.document.status) c.status = c.document.status;
    if (!c.documentId && c.document && c.document.documentId) c.documentId = c.document.documentId;
    if (!c.documentId && c.docId != null) c.documentId = c.docId;
    if (!c.authorName || c.authorName === '—') c.authorName = normalizeAuthor(c);
    return c;
}

async function loadCategories() {
    try {
        var resp = await fetch('/api/ref/doc-categories', {
            headers: { 'Authorization': 'Bearer ' + token }
        });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        var data = await resp.json();
        CATEGORIES = (data || [])
            .filter(c => c.isActive !== false)
            .map(function (c) {
                return { code: c.code, name: c.name, categoryId: c.categoryId };
            });
    } catch (e) {
        console.error('Не удалось загрузить категории документов:', e);
        CATEGORIES = [];
    }
}

async function loadFavorites() {
    try {
        const headers = { 'Authorization': 'Bearer ' + token };
        const [docs, tasks] = await Promise.all([
            fetch('/api/favorites/document-ids', { headers }).then(r => r.json()),
            fetch('/api/favorites/task-ids', { headers }).then(r => r.json())
        ]);
        favoriteDocIds = new Set(Array.isArray(docs) ? docs : []);
        favoriteTaskIds = new Set(Array.isArray(tasks) ? tasks : []);
    } catch (e) {
        console.error('Ошибка загрузки избранного:', e);
    }
}

async function updateNotificationCounts() {
    try {
        const headers = { 'Authorization': 'Bearer ' + token };
        const [unreadResp, tasksResp] = await Promise.all([
            fetch('/api/notifications/count-unread', { headers }),
            fetch('/api/notifications/count-unread-tasks', { headers })
        ]);
        const unread = await unreadResp.json();
        const tasks = await tasksResp.json();

        const badge = document.getElementById('notifBadge');
        if (badge) {
            const count = unread && unread.count ? unread.count : 0;
            if (count > 0) { badge.textContent = count; badge.style.display = 'inline-block'; }
            else { badge.style.display = 'none'; }
        }

        const sidebarNotifBadge = document.getElementById('notifSidebarBadge');
        if (sidebarNotifBadge) {
            const count = unread && unread.count ? unread.count : 0;
            if (count > 0) { sidebarNotifBadge.textContent = count; sidebarNotifBadge.style.display = 'inline-block'; }
            else { sidebarNotifBadge.style.display = 'none'; }
        }

        const taskBadge = document.getElementById('incomingTaskBadge');
        if (taskBadge) {
            const count = tasks && tasks.count ? tasks.count : 0;
            if (count > 0) { taskBadge.textContent = count; taskBadge.style.display = 'inline-block'; }
            else { taskBadge.style.display = 'none'; }
        }
    } catch (e) {
        console.error('Ошибка уведомлений:', e);
    }
}

async function markNotifRead(id) {
    try {
        await fetch('/api/notifications/' + id + '/read', {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + token }
        });
        updateNotificationCounts();
        if (currentSection && currentSection.type === 'notifications') {
            loadSection(currentSection);
        }
    } catch (e) {}
}

async function markAllNotificationsRead() {
    try {
        await fetch('/api/notifications/read-all', {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + token }
        });
        updateNotificationCounts();
        if (currentSection && currentSection.type === 'notifications') {
            loadSection(currentSection);
        }
    } catch (e) {}
}

async function toggleFavorite(type, id, btnEl) {
    const url = type === 'doc' ? '/api/favorites/documents/toggle' : '/api/favorites/tasks/toggle';
    const body = type === 'doc' ? { documentId: id } : { routeId: id };
    try {
        const resp = await fetch(url, {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        const res = await resp.json();
        if (res.isFavorite) {
            if (type === 'doc') favoriteDocIds.add(id); else favoriteTaskIds.add(id);
            btnEl.innerHTML = '★';
            btnEl.classList.add('is-favorite');
        } else {
            if (type === 'doc') favoriteDocIds.delete(id); else favoriteTaskIds.delete(id);
            btnEl.innerHTML = '☆';
            btnEl.classList.remove('is-favorite');
        }
        if (currentSection && currentSection.type === 'favorite') {
            loadSection(currentSection);
        }
    } catch (e) {
        showAlert('Ошибка', 'Не удалось изменить избранное');
    }
}

function getDocActions(row) {
    const id = row && row.documentId;
    if (id === null || id === undefined || id === '' || id === 'null') {
        return '<span class="muted" style="font-size:12px;">Нет данных</span>';
    }
    return '<button class="action-link" onclick="openDocumentView(' + Number(id) + ')">Открыть</button>';
}

function getTaskActions(row) {
    const docId = row && row.documentId;
    if (docId === null || docId === undefined || docId === '' || docId === 'null') {
        return '<span class="muted" style="font-size:12px;">Нет документа</span>';
    }
    return '<button class="action-link" onclick="openDocumentView(' + Number(docId) + ')">Открыть</button>';
}

function toggleGroup(btn) {
    var items = btn.nextElementSibling;
    var icon = btn.querySelector('span:last-child');
    if (!items) return;

    if (items.style.display === 'none') {
        items.style.display = 'flex';
        if (icon) icon.textContent = '−';
    } else {
        items.style.display = 'none';
        if (icon) icon.textContent = '+';
    }
}

function renderSidebar() {
    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;

    let html = '<p class="sidebar-label">Разделы</p><nav>';

    // ====== ПРОБЛЕМА 5: все группы по умолчанию ЗАКРЫТЫ ======
    // display: none + иконка "+"

    html += '<div class="nav-group">';
    html += '<button class="nav-group__title" onclick="toggleGroup(this)"><span>Задачи</span><span>+</span></button>';
    html += '<div class="nav-group__items" style="display: none; flex-direction: column;">';

    TASKS.forEach(t => {
        html += `<button class="nav-item" data-key="task:${t.code}" onclick="loadSection({type:'task', code:'${t.code}'})">${t.name}</button>`;
    });
    html += '</div></div>';

    html += '<div class="nav-group">';
    html += '<button class="nav-group__title" onclick="toggleGroup(this)"><span>Исходящие</span><span>+</span></button>';
    html += '<div class="nav-group__items" style="display: none; flex-direction: column;">';
    html += `<button class="nav-item" data-key="outgoing:DOCUMENTS" onclick="loadSection({type:'outgoing', code:'DOCUMENTS'})">Документы</button>`;
    html += `<button class="nav-item" data-key="outgoing:TASKS" onclick="loadSection({type:'outgoing', code:'TASKS'})">Задачи</button>`;
    html += '</div></div>';

    html += '<div class="nav-group">';
    html += '<button class="nav-group__title" onclick="toggleGroup(this)"><span>Избранное</span><span>+</span></button>';
    html += '<div class="nav-group__items" style="display: none; flex-direction: column;">';
    html += `<button class="nav-item" data-key="favorite:DOCUMENTS" onclick="loadSection({type:'favorite', code:'DOCUMENTS'})">Документы</button>`;
    html += `<button class="nav-item" data-key="favorite:TASKS" onclick="loadSection({type:'favorite', code:'TASKS'})">Задачи</button>`;
    html += '</div></div>';

    html += '<div class="nav-group">';
    html += '<button class="nav-group__title" onclick="toggleGroup(this)"><span>Уведомления</span><span>+</span></button>';
    html += '<div class="nav-group__items" style="display: none; flex-direction: column;">';
    html += `<button class="nav-item" data-key="notifications:ALL" onclick="loadSection({type:'notifications', code:'ALL'})">
                <span>Все уведомления</span>
                <span id="notifSidebarBadge" class="sidebar-badge" style="display:none;">0</span>
             </button>`;
    html += '</div></div>';

    html += '<div class="nav-group">';
    html += '<button class="nav-group__title" onclick="toggleGroup(this)"><span>Категории документов</span><span>+</span></button>';
    html += '<div class="nav-group__items" style="display: none; flex-direction: column;">';
    if (!CATEGORIES || CATEGORIES.length === 0) {
        html += '<div class="muted" style="padding: 8px 16px; font-size: 12px;">Нет активных категорий</div>';
    } else {
        CATEGORIES.forEach(d => {
            html += `<button class="nav-item" data-key="doc:${d.code}" onclick="loadSection({type:'doc', code:'${d.code}'})">${escapeHtml(d.name)}</button>`;
        });
    }
    html += '</div></div>';

    if (isAdmin) {
        html += '<div class="nav-group">';
        html += '<button class="nav-group__title" onclick="toggleGroup(this)"><span>Администрирование</span><span>+</span></button>';
        html += '<div class="nav-group__items" style="display: none; flex-direction: column;">';
        ADMIN_SECTIONS.forEach(a => {
            html += `<button class="nav-item" data-key="admin:${a.code}" onclick="loadSection({type:'admin', code:'${a.code}'})">${a.name}</button>`;
        });
        html += '</div></div>';
    }

    html += '</nav>';
    sidebar.innerHTML = html;
    updateNotificationCounts();
}

function applyTaskRowStyles() {
    var rows = document.querySelectorAll('#tableContainer tbody tr');
    rows.forEach(function (tr) {
        if (tr.classList.contains('task-completed')) return;
        var cells = tr.querySelectorAll('td');
        for (var i = 0; i < cells.length; i++) {
            var t = cells[i].textContent.trim();
            if (t === 'Выполнен' || t === 'В архиве' || t === 'Завершен' || t === 'Завершён') {
                tr.classList.add('task-completed');
                break;
            }
        }
    });

    var tables = document.querySelectorAll('#tableContainer table');
    tables.forEach(function (table) {
        var headers = table.querySelectorAll('thead th');
        var idx = -1;
        headers.forEach(function (th, i) {
            if (th.textContent.trim() === 'Содержание') idx = i;
        });
        if (idx < 0) return;
        table.querySelectorAll('tbody tr').forEach(function (tr) {
            var cells = tr.querySelectorAll('td');
            if (cells[idx]) {
                cells[idx].style.minWidth = '420px';
                cells[idx].style.whiteSpace = 'normal';
                cells[idx].style.wordWrap = 'break-word';
                cells[idx].style.lineHeight = '1.4';
            }
        });
    });
}

function applyTaskCompletionFilter() {
    var filterEl = document.getElementById('taskCompletionFilter');
    if (!filterEl) return;
    var filter = filterEl.value;
    var rows = document.querySelectorAll('#tableContainer tbody tr');
    rows.forEach(function (tr) {
        var isCompleted = tr.classList.contains('task-completed');
        if (filter === 'ACTIVE' && isCompleted) tr.style.display = 'none';
        else if (filter === 'COMPLETED' && !isCompleted) tr.style.display = 'none';
        else tr.style.display = '';
    });
}

function updateViewSidebarForSection(section) {
    var taskBlock = document.getElementById('taskFilterBlock');
    var colToggles = document.getElementById('columnToggles');
    var dateBlock = document.getElementById('dateFilterBlock');

    if (section && section.type === 'notifications') {
        if (taskBlock) taskBlock.style.display = 'none';
        if (colToggles) colToggles.style.display = 'none';
        if (dateBlock) dateBlock.style.display = 'none';
        return;
    }

    if (colToggles) colToggles.style.display = '';

    var showFilter = section && (
        section.type === 'task' ||
        section.type === 'incoming' ||
        section.type === 'outgoing' ||
        section.type === 'favorite' ||
        section.type === 'doc'
    );

    if (taskBlock) taskBlock.style.display = showFilter ? '' : 'none';
    if (dateBlock) dateBlock.style.display = showFilter ? '' : 'none';
    if (showFilter) {
        resetDateFilter();
    }
}

function renderNotificationsList(items) {
    var listEl = document.getElementById('notifList');
    if (!listEl) return;
    if (!items || items.length === 0) {
        listEl.innerHTML = '<div class="muted" style="padding: 32px; text-align: center; border: 1px dashed var(--border-pink); border-radius: 16px; width: 100%; box-sizing: border-box;">Нет уведомлений</div>';
        return;
    }
    var html = '';
    items.forEach(function (n) {
        var isUnread = !n.isRead;
        html +=
            '<div class="notification-card ' + (isUnread ? 'unread' : '') + '" ' +
                 'style="' +
                     'display: flex; flex-direction: column;' +
                     'width: 100%; min-width: 0; box-sizing: border-box;' +
                     'padding: 20px;' +
                     'border: 1px solid ' + (isUnread ? 'var(--magenta)' : 'var(--border-pink)') + ';' +
                     'border-radius: 12px;' +
                     'background: ' + (isUnread ? 'var(--bg-pink-light)' : '#fff') + ';' +
                     'box-shadow: 0 4px 12px rgba(217, 17, 105, 0.04);' +
                 '">' +
                '<div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; gap: 16px; width: 100%; min-width: 0;">' +
                    '<div style="font-weight: 700; font-size: 16px; color: var(--text-dark); line-height: 1.3; word-break: break-word; min-width: 0; flex: 1 1 auto;">' + escapeHtml(n.title) + '</div>' +
                    '<div style="font-size: 13px; color: var(--text-muted); white-space: nowrap; flex: 0 0 auto;">' + new Date(n.createdAt).toLocaleString('ru-RU') + '</div>' +
                '</div>' +
                '<div style="font-size: 14px; color: var(--text-dark); margin-bottom: 16px; line-height: 1.5; white-space: pre-line; word-break: break-word;">' + escapeHtml(n.message || '') + '</div>' +
                '<div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap;">' +
                    (isUnread ? '<button class="button button--secondary" style="padding: 6px 16px; height: 32px; font-size: 13px;" onclick="markNotifRead(' + n.notificationId + ')">Отметить прочитанным</button>' : '') +
                    (n.documentId ? '<button class="button button--primary" style="padding: 6px 16px; height: 32px; font-size: 13px;" onclick="openDocumentView(' + n.documentId + ')">Перейти к документу</button>' : '') +
                '</div>' +
            '</div>';
    });
    listEl.innerHTML = html;
}

function renderNotifListTo(elId, items, emptyMessage) {
    var listEl = document.getElementById(elId);
    if (!listEl) return;
    if (!items || items.length === 0) {
        listEl.innerHTML = '<div class="muted" style="padding: 32px; text-align: center; width: 100%; box-sizing: border-box;">' + escapeHtml(emptyMessage || 'Нет уведомлений') + '</div>';
        return;
    }
    var html = '';
    items.forEach(function (n) {
        var isUnread = !n.isRead;
        html +=
            '<div class="notification-card ' + (isUnread ? 'unread' : '') + '" ' +
                 'style="' +
                     'display: flex; flex-direction: column;' +
                     'width: 100%; min-width: 0; box-sizing: border-box;' +
                     'padding: 16px 20px;' +
                     'border-bottom: 1px solid var(--border-pink);' +
                     'background: ' + (isUnread ? 'var(--bg-pink-light)' : '#fff') + ';' +
                 '">' +
                '<div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; gap: 16px; width: 100%; min-width: 0;">' +
                    '<div style="font-weight: 700; font-size: 15px; color: var(--text-dark); line-height: 1.3; word-break: break-word; min-width: 0; flex: 1 1 auto;">' + escapeHtml(n.title) + '</div>' +
                    '<div style="font-size: 12px; color: var(--text-muted); white-space: nowrap; flex: 0 0 auto;">' + new Date(n.createdAt).toLocaleString('ru-RU') + '</div>' +
                '</div>' +
                '<div style="font-size: 14px; color: var(--text-dark); margin-bottom: 12px; line-height: 1.5; white-space: pre-line; word-break: break-word;">' + escapeHtml(n.message || '') + '</div>' +
                '<div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">' +
                    (isUnread ? '<button class="button button--secondary" style="padding: 4px 12px; height: 28px; font-size: 12px;" onclick="markNotifRead(' + n.notificationId + ')">Прочитано</button>' : '') +
                    (n.documentId ? '<button class="button button--primary" style="padding: 4px 12px; height: 28px; font-size: 12px;" onclick="openDocumentView(' + n.documentId + ')">Перейти</button>' : '') +
                '</div>' +
            '</div>';
    });
    listEl.innerHTML = html;
}

function filterModalNotifications() {
    var input = document.getElementById('notifModalSearch');
    if (!input) return;
    var data = window._notifData || [];
    var q = (input.value || '').toLowerCase().trim();
    var items = q ? data.filter(function (n) {
        return (n.title || '').toLowerCase().indexOf(q) !== -1
            || (n.message || '').toLowerCase().indexOf(q) !== -1
            || (n.createdAt && String(n.createdAt).toLowerCase().indexOf(q) !== -1);
    }) : data.slice();
    renderNotifListTo('notificationsList', items, q ? 'Ничего не найдено' : 'Нет уведомлений');
}

function applyNotifFilters() {
    var listEl = document.getElementById('notifList');
    if (!listEl || !window._notifData) return;
    var q = ((document.getElementById('notifSearch') && document.getElementById('notifSearch').value) || '').toLowerCase().trim();
    var readFilter = document.getElementById('notifReadFilter') ? document.getElementById('notifReadFilter').value : 'ALL';
    var sort = document.getElementById('notifSort') ? document.getElementById('notifSort').value : 'DATE_DESC';

    var items = window._notifData.slice();
    if (q) {
        items = items.filter(function (n) {
            return (n.title || '').toLowerCase().indexOf(q) !== -1
                || (n.message || '').toLowerCase().indexOf(q) !== -1
                || (n.createdAt && String(n.createdAt).toLowerCase().indexOf(q) !== -1);
        });
    }
    if (readFilter === 'UNREAD') items = items.filter(function (n) { return !n.isRead; });
    else if (readFilter === 'READ') items = items.filter(function (n) { return n.isRead; });

    items.sort(function (a, b) {
        if (sort === 'DATE_ASC') return new Date(a.createdAt) - new Date(b.createdAt);
        if (sort === 'TITLE_ASC') return (a.title || '').localeCompare(b.title || '');
        if (sort === 'TITLE_DESC') return (b.title || '').localeCompare(a.title || '');
        return new Date(b.createdAt) - new Date(a.createdAt);
    });

    renderNotificationsList(items);
}

async function loadSection(section) {
    currentSection = section;
    saveCurrentSection();
    currentData = [];
    activeFilters = {};
    sortConfig = { key: null, direction: 'asc' };
    currentPermissionUserId = null;
    currentPositionId = null;
    window._permContextUser = null;
    window._permContextPosition = null;

    if (typeof updateViewSidebarForSection === 'function') {
        updateViewSidebarForSection(section);
    }

    var tableSearchEl = document.getElementById('tableSearch');
    if (tableSearchEl) tableSearchEl.value = '';

    document.getElementById('standardView').style.display = 'block';
    document.getElementById('dashboardView').style.display = 'none';
    document.getElementById('documentView').style.display = 'none';

    const titleEl = document.getElementById('pageTitle');
    const subtitleEl = document.getElementById('pageSubtitle');
    const currentSectionTitleEl = document.getElementById('currentSectionTitle');
    const refToolbar = document.getElementById('refToolbar');
    const tableContainer = document.getElementById('tableContainer');
    const tableSearch = document.getElementById('tableSearch');
    const docCountEl = document.getElementById('docCount');

    if (section.type === 'admin') {
        if (refToolbar) refToolbar.style.display = 'flex';
        if (tableSearch) tableSearch.style.display = 'block';
    } else if (section.type === 'notifications') {
        if (refToolbar) refToolbar.style.display = 'none';
        if (tableSearch) tableSearch.style.display = 'none';
    } else {
        if (refToolbar) refToolbar.style.display = 'none';
        if (tableSearch) tableSearch.style.display = 'block';
    }

    tableContainer.innerHTML = '<div class="muted" style="padding:32px;text-align:center;">Загрузка...</div>';

    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('nav-item--active'));
    const navEl = document.querySelector(`.nav-item[data-key="${section.type}:${section.code}"]`);
    if (navEl) {
        navEl.classList.add('nav-item--active');
        var parentGroup = navEl.closest('.nav-group');
        if (parentGroup) {
            var items = parentGroup.querySelector('.nav-group__items');
            var icon = parentGroup.querySelector('.nav-group__title span:last-child');
            if (items && items.style.display === 'none') {
                items.style.display = 'flex';
                if (icon) icon.textContent = '−';
            }
        }
    }

    try {
        const headers = { 'Authorization': 'Bearer ' + token };
        let data = [];

        if (section.type === 'notifications') {
            titleEl.textContent = 'Уведомления';
            if (currentSectionTitleEl) currentSectionTitleEl.textContent = 'Уведомления';
            subtitleEl.textContent = 'Центр оповещений о задачах и событиях';
            docCountEl.style.display = 'none';

            const notifData = await fetch('/api/notifications', { headers }).then(r => r.json());
            window._notifData = Array.isArray(notifData) ? notifData : [];

            let html = '<div style="padding: 24px;">' +
                '<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; flex-wrap: wrap; gap: 16px;">' +
                    '<h2 style="margin: 0; font-size: 20px; color: var(--text-dark);">Все уведомления</h2>' +
                    '<button class="button button--secondary" onclick="markAllNotificationsRead()">Прочитать все</button>' +
                '</div>' +
                '<div style="display: flex; gap: 12px; margin-bottom: 24px; flex-wrap: wrap; width: 100%;">' +
                    '<input id="notifSearch" class="topbar-search" placeholder="Поиск по уведомлениям..." oninput="applyNotifFilters()" style="flex: 1; min-width: 200px;">' +
                    '<select id="notifReadFilter" onchange="applyNotifFilters()" style="padding: 8px 12px; border-radius: 8px; border: 1px solid var(--border-pink); background: #fff; font-size: 14px; height: 40px;">' +
                        '<option value="ALL">Все</option>' +
                        '<option value="UNREAD">Непрочитанные</option>' +
                        '<option value="READ">Прочитанные</option>' +
                    '</select>' +
                    '<select id="notifSort" onchange="applyNotifFilters()" style="padding: 8px 12px; border-radius: 8px; border: 1px solid var(--border-pink); background: #fff; font-size: 14px; height: 40px;">' +
                        '<option value="DATE_DESC">Сначала новые</option>' +
                        '<option value="DATE_ASC">Сначала старые</option>' +
                        '<option value="TITLE_ASC">По названию (А-Я)</option>' +
                        '<option value="TITLE_DESC">По названию (Я-А)</option>' +
                    '</select>' +
                '</div>' +
                '<div id="notifList" style="display: flex; flex-direction: column; gap: 16px; width: 100%; box-sizing: border-box;"></div>' +
            '</div>';

            tableContainer.innerHTML = html;
            applyNotifFilters();
            return;
        }

        docCountEl.style.display = 'block';

        if (section.type === 'incoming' && section.code === 'TASKS') {
            titleEl.textContent = 'Входящие задачи';
            if (currentSectionTitleEl) currentSectionTitleEl.textContent = 'Входящие задачи';
            subtitleEl.textContent = 'Задачи, назначенные на вас';
            data = await fetch('/api/documents/tasks?action=ALL', { headers }).then(r => r.json());
            if (!Array.isArray(data)) data = [];
            currentData = data.map(normalizeTaskRow);
            applySearch();
            applyTaskRowStyles();
            applyTaskCompletionFilter();

        } else if (section.type === 'outgoing') {
            let title = section.code === 'DOCUMENTS' ? 'Исходящие документы' : 'Исходящие задачи';
            titleEl.textContent = title;
            if (currentSectionTitleEl) currentSectionTitleEl.textContent = title;

            if (section.code === 'DOCUMENTS') {
                subtitleEl.textContent = 'Документы, где вы автор';
                data = await fetch('/api/outgoing/documents', { headers }).then(r => r.json());
                if (!Array.isArray(data)) data = [];
                currentData = data.map(normalizeDocRow);
                docCountEl.textContent = currentData.length;
                renderTable('tableContainer', currentData, ALL_DOC_COLUMNS, false, getDocActions);
            } else {
                subtitleEl.textContent = 'Задачи по вашим документам';
                data = await fetch('/api/outgoing/tasks', { headers }).then(r => r.json());
                if (!Array.isArray(data)) data = [];
                currentData = data.map(normalizeTaskRow);
                docCountEl.textContent = currentData.length;
                renderTable('tableContainer', currentData, ALL_TASK_COLUMNS, false, getTaskActions);
                applyTaskRowStyles();
                applyTaskCompletionFilter();
            }

        } else if (section.type === 'favorite') {
            let title = section.code === 'DOCUMENTS' ? 'Избранные документы' : 'Избранные задачи';
            titleEl.textContent = title;
            if (currentSectionTitleEl) currentSectionTitleEl.textContent = title;
            subtitleEl.textContent = '';

            if (section.code === 'DOCUMENTS') {
                data = await fetch('/api/favorites/documents', { headers }).then(r => r.json());
                if (!Array.isArray(data)) data = [];
                currentData = data.map(normalizeDocRow);
                docCountEl.textContent = currentData.length;
                renderTable('tableContainer', currentData, ALL_DOC_COLUMNS, false, getDocActions);
            } else {
                data = await fetch('/api/favorites/tasks', { headers }).then(r => r.json());
                if (!Array.isArray(data)) data = [];
                currentData = data.map(normalizeTaskRow);
                docCountEl.textContent = currentData.length;
                renderTable('tableContainer', currentData, ALL_TASK_COLUMNS, false, getTaskActions);
                applyTaskRowStyles();
                applyTaskCompletionFilter();
            }

        } else if (section.type === 'task') {
            const taskInfo = TASKS.find(t => t.code === section.code);
            const displayTitle = taskInfo ? taskInfo.name : 'Задачи';

            titleEl.textContent = displayTitle;
            if (currentSectionTitleEl) currentSectionTitleEl.textContent = displayTitle;
            subtitleEl.textContent = '';

            data = await fetch(`/api/documents/tasks?action=${taskInfo?.action || 'ALL'}`, { headers }).then(r => r.json());
            if (!Array.isArray(data)) data = [];
            currentData = data.map(normalizeTaskRow);
            applySearch();
            applyTaskRowStyles();
            applyTaskCompletionFilter();

        } else if (section.type === 'doc') {
            const category = CATEGORIES.find(c => c.code === section.code);
            const displayTitle = category ? category.name : section.code;

            titleEl.textContent = displayTitle;
            if (currentSectionTitleEl) currentSectionTitleEl.textContent = displayTitle;
            subtitleEl.textContent = '';

            data = await fetch('/api/documents/my?type=' + encodeURIComponent(section.code), { headers }).then(r => r.json());
            if (!Array.isArray(data)) data = [];
            currentData = data.map(normalizeDocRow);
            applySearch();
            applyTaskRowStyles();
            applyTaskCompletionFilter();

        } else if (section.type === 'admin') {
            if (section.code === 'REFERENCE') {
                titleEl.textContent = 'Управление справочниками';
                if (currentSectionTitleEl) currentSectionTitleEl.textContent = 'Управление справочниками';
                subtitleEl.textContent = '';
                loadReferenceManagement();
                return;
            } else {
                titleEl.textContent = 'Управление полномочиями';
                if (currentSectionTitleEl) currentSectionTitleEl.textContent = 'Управление полномочиями';
                subtitleEl.textContent = '';
                loadPermissionManagement();
                return;
            }
        }
    } catch (e) {
        tableContainer.innerHTML = `<div class="muted" style="padding:32px;text-align:center;color:#b00020;">Ошибка: ${escapeHtml(e.message)}</div>`;
    }
}

document.addEventListener('DOMContentLoaded', async function () {
    var userNameEl = document.getElementById('userName');
    var userRoleEl = document.getElementById('userRole');
    if (userNameEl) userNameEl.textContent = localStorage.getItem('fullName') || 'Пользователь';
    if (userRoleEl) userRoleEl.textContent = isAdmin ? 'Администратор' : 'Сотрудник';

    fetch('/api/ref/users', { headers: { 'Authorization': 'Bearer ' + token } })
        .then(r => r.json())
        .then(data => { if (Array.isArray(data)) allUsers = data.filter(u => u.isActive); })
        .catch(e => console.error(e));

    await loadCategories();
    await loadFavorites();

    try {
        var savedRefType = localStorage.getItem('currentRefType');
        if (savedRefType && REF_TYPES.some(function (r) { return r.code === savedRefType; })) {
            currentRefType = savedRefType;
        }
        var savedPermMode = localStorage.getItem('currentPermissionMode');
        if (savedPermMode === 'users' || savedPermMode === 'positions') {
            currentPermissionMode = savedPermMode;
        }
    } catch (e) {}

    renderSidebar();

    var saved = restoreSavedSection();
    var defaultSection = saved || (isAdmin
        ? { type: 'admin', code: 'REFERENCE' }
        : { type: 'incoming', code: 'TASKS' });

    loadSection(defaultSection);

    document.addEventListener('click', function (e) {
        var popover = document.getElementById('filterPopover');
        if (popover && popover.style.display === 'flex' && !popover.contains(e.target) && !e.target.classList.contains('filter-icon')) {
            closeFilterPopover();
        }
    });

    var tableEl = document.getElementById('tableContainer');
    if (tableEl) {
        new MutationObserver(function () {
            applyTaskRowStyles();
            applyTaskCompletionFilter();
        }).observe(tableEl, { childList: true, subtree: true });
    }

    setInterval(updateNotificationCounts, 30000);
});

var ALERT_TYPE_CONFIG = {
    success: { icon: '✓', color: '#166534', bg: '#dcfce7', border: '#86efac', btnLabel: 'Понятно' },
    error: { icon: '✕', color: '#991b1b', bg: '#fee2e2', border: '#fca5a5', btnLabel: 'Закрыть' },
    warning: { icon: '!', color: '#854d0e', bg: '#fef08a', border: '#fde047', btnLabel: 'Понятно' },
    info: { icon: 'i', color: '#0369a1', bg: '#e0f2fe', border: '#7dd3fc', btnLabel: 'ОК' }
};

function detectAlertType(title) {
    var t = String(title || '').toLowerCase();
    if (t.indexOf('ошибк') !== -1 || t.indexOf('неудач') !== -1 || t.indexOf('провал') !== -1) return 'error';
    if (t.indexOf('успех') !== -1 || t.indexOf('готово') !== -1 || t.indexOf('сохранён') !== -1 || t.indexOf('сохранен') !== -1) return 'success';
    if (t.indexOf('вниман') !== -1) return 'warning';
    return 'info';
}

function showAlert(title, message, type) {
    if (typeof closeFilterIfOpen === 'function') {
        closeFilterIfOpen();
    }
    var modal = document.getElementById('alertModal');
    var titleEl = document.getElementById('alertTitle');
    var msgEl = document.getElementById('alertMessage');
    var iconEl = document.getElementById('alertIcon');
    var btnEl = document.getElementById('alertOkBtn');
    var contentEl = modal ? modal.querySelector('.custom-modal-content') : null;

    if (!modal || !titleEl || !msgEl) {
        console.warn('[showAlert] Модальное окно не найдено. ' + title + ': ' + message);
        return;
    }

    if (!type) type = detectAlertType(title);
    var cfg = ALERT_TYPE_CONFIG[type] || ALERT_TYPE_CONFIG.info;

    titleEl.textContent = title || 'Уведомление';
    msgEl.textContent = message || '';
    msgEl.style.whiteSpace = 'pre-line';

    if (iconEl) {
        iconEl.textContent = cfg.icon;
        iconEl.style.background = cfg.bg;
        iconEl.style.color = cfg.color;
        iconEl.style.border = '2px solid ' + cfg.border;
        iconEl.style.display = 'flex';
    }
    if (btnEl) {
        btnEl.textContent = cfg.btnLabel;
        btnEl.style.background = cfg.color;
        btnEl.style.borderColor = cfg.color;
        btnEl.style.color = '#ffffff';
    }
    if (contentEl) {
        contentEl.style.borderTop = '4px solid ' + cfg.color;
    }

    modal.classList.add('open');
}

function closeAlert() {
    var modal = document.getElementById('alertModal');
    if (modal) modal.classList.remove('open');
}

function showConfirm(title, message, onConfirm, opts) {
    if (typeof closeFilterIfOpen === 'function') {
        closeFilterIfOpen();
    }
    opts = opts || {};
    var modal = document.getElementById('confirmModal');
    if (!modal) return;

    var titleEl = document.getElementById('confirmTitle');
    var msgEl = document.getElementById('confirmMessage');
    var okBtn = document.getElementById('btnConfirmAction');
    var cancelBtn = document.getElementById('btnConfirmCancel');

    if (titleEl) titleEl.textContent = title || 'Подтверждение';
    if (msgEl) {
        msgEl.textContent = message || 'Вы уверены?';
        msgEl.style.whiteSpace = 'pre-line';
    }

    var isDanger = opts.danger !== false;
    if (okBtn) {
        okBtn.textContent = opts.confirmLabel || 'Да';
        okBtn.style.background = isDanger ? '#b00020' : 'var(--magenta)';
        okBtn.style.borderColor = isDanger ? '#b00020' : 'var(--magenta)';
        okBtn.onclick = function () {
            modal.classList.remove('open');
            if (!onConfirm) return;
            try {
                var res = onConfirm();
                if (res && typeof res.catch === 'function') {
                    res.catch(function (e) { console.error('[showConfirm] ошибка в onConfirm:', e); });
                }
            } catch (e) {
                console.error('[showConfirm] ошибка в onConfirm:', e);
            }
        };
    }
    if (cancelBtn) {
        cancelBtn.textContent = opts.cancelLabel || 'Отмена';
        cancelBtn.onclick = function () { modal.classList.remove('open'); };
    }

    modal.classList.add('open');
}

function closeFilterIfOpen() {
    var popover = document.getElementById('filterPopover');
    if (popover && popover.style.display !== 'none') {
        popover.style.display = 'none';
    }
    if (typeof closeFilterPopover === 'function') {
        try { closeFilterPopover(); } catch (e) {}
    }
}

(function setupModalObserver() {
    function init() {
        if (window._modalObserverInit) return;
        window._modalObserverInit = true;

        var observer = new MutationObserver(function (mutations) {
            mutations.forEach(function (m) {
                if (m.type === 'attributes' && m.attributeName === 'class') {
                    var el = m.target;
                    if (el && el.classList
                        && el.classList.contains('custom-modal')
                        && el.classList.contains('open')) {
                        closeFilterIfOpen();
                    }
                }
            });
        });

        document.querySelectorAll('.custom-modal').forEach(function (modal) {
            observer.observe(modal, { attributes: true, attributeFilter: ['class'] });
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();

(function setupApplySearchEnhancement() {
    function tryWrap() {
        if (typeof applySearch !== 'function') {
            setTimeout(tryWrap, 150);
            return;
        }
        if (window._applySearchEnhance) return;
        window._applySearchEnhance = true;

        var orig = applySearch;
        applySearch = function () {

            if (currentSection && currentSection.type === 'admin' && currentSection.code === 'PERMISSIONS'
                    && (currentPermissionUserId != null || currentPositionId != null)) {
                var data = (currentData || []).slice();

                var searchInput = document.getElementById('tableSearch');
                var q = (searchInput && searchInput.value ? searchInput.value : '').toLowerCase().trim();
                if (q) {
                    data = data.filter(function (row) {
                        return Object.keys(row).some(function (k) {
                            var val = row[k];
                            if (val == null) return false;
                            if (typeof val === 'object') {
                                try { return JSON.stringify(val).toLowerCase().indexOf(q) !== -1; }
                                catch (e) { return false; }
                            }
                            return String(val).toLowerCase().indexOf(q) !== -1;
                        });
                    });
                }

                if (typeof activeFilters !== 'undefined' && activeFilters) {
                    Object.keys(activeFilters).forEach(function (fk) {
                        var fv = activeFilters[fk];
                        if (fv === null || fv === undefined || fv === '') return;
                        var fvl = String(fv).toLowerCase();
                        data = data.filter(function (row) {
                            var rv = row[fk];
                            if (rv === undefined) {
                                var parts = fk.split('.');
                                rv = row;
                                for (var i = 0; i < parts.length; i++) {
                                    if (rv == null) break;
                                    rv = rv[parts[i]];
                                }
                            }
                            if (rv === undefined || rv === null) return false;
                            if (fk === 'expiresAt') {
                                var disp = rv ? new Date(rv).toLocaleString('ru-RU') : 'Бессрочно';
                                return String(disp).toLowerCase().indexOf(fvl) !== -1;
                            }
                            return String(rv).toLowerCase().indexOf(fvl) !== -1;
                        });
                    });
                }

                if (sortConfig && sortConfig.key) {
                    var dir = sortConfig.direction === 'desc' ? -1 : 1;
                    var sKey = sortConfig.key;
                    data.sort(function (a, b) {
                        var av = a[sKey], bv = b[sKey];
                        if (sKey === 'permissionName') {
                            av = av || a.permissionCode || '';
                            bv = bv || b.permissionCode || '';
                        }
                        if (sKey === 'documentTypeName') { av = av || 'Все'; bv = bv || 'Все'; }
                        if (sKey === 'categoryName') { av = av || 'Все'; bv = bv || 'Все'; }
                        if (sKey === 'departmentName') { av = av || 'Все'; bv = bv || 'Все'; }
                        if (sKey === 'sectorName') { av = av || 'Все'; bv = bv || 'Все'; }
                        if (sKey === 'expiresAt') {
                            av = av ? new Date(av).getTime() : Number.MAX_SAFE_INTEGER;
                            bv = bv ? new Date(bv).getTime() : Number.MAX_SAFE_INTEGER;
                        }
                        if (av == null) return 1;
                        if (bv == null) return -1;
                        if (typeof av === 'string' && typeof bv === 'string') {
                            return av.localeCompare(bv, 'ru') * dir;
                        }
                        if (av < bv) return -1 * dir;
                        if (av > bv) return 1 * dir;
                        return 0;
                    });
                }

                if (currentPermissionUserId != null) {
                    renderUserPermissions(window._permContextUser, data);
                } else if (currentPositionId != null) {
                    renderPositionPermissions(window._permContextPosition, data);
                }
                var dc = document.getElementById('docCount');
                if (dc) dc.textContent = data.length + ' полномочий';
                return;
            }

            if (currentSection && (currentSection.type === 'favorite' || currentSection.type === 'outgoing')) {
                var data = (currentData || []).slice();

                var q = (document.getElementById('tableSearch').value || '').toLowerCase().trim();
                if (q) {
                    data = data.filter(function (row) {
                        return Object.keys(row).some(function (k) {
                            var val = row[k];
                            if (val == null) return false;
                            if (typeof val === 'object') {
                                try { return JSON.stringify(val).toLowerCase().indexOf(q) !== -1; }
                                catch (e) { return false; }
                            }
                            return String(val).toLowerCase().indexOf(q) !== -1;
                        });
                    });
                }

                if (typeof activeFilters !== 'undefined' && activeFilters) {
                    Object.keys(activeFilters).forEach(function (fk) {
                        var fv = activeFilters[fk];
                        if (fv === null || fv === undefined || fv === '') return;
                        var fvl = String(fv).toLowerCase();
                        data = data.filter(function (row) {
                            var rv = row[fk];
                            if (rv === undefined) {
                                var parts = fk.split('.');
                                rv = row;
                                for (var i = 0; i < parts.length; i++) {
                                    if (rv == null) break;
                                    rv = rv[parts[i]];
                                }
                            }
                            if (rv === undefined || rv === null) return false;
                            return String(rv).toLowerCase().indexOf(fvl) !== -1;
                        });
                    });
                }

                if (sortConfig && sortConfig.key) {
                    var dir = sortConfig.direction === 'desc' ? -1 : 1;
                    var sKey = sortConfig.key;
                    data.sort(function (a, b) {
                        var av = a[sKey], bv = b[sKey];
                        if (sKey === 'authorName') {
                            if (!av || av === '—') av = normalizeAuthor(a);
                            if (!bv || bv === '—') bv = normalizeAuthor(b);
                        }
                        if (av == null) return 1;
                        if (bv == null) return -1;
                        if (typeof av === 'string' && typeof bv === 'string') {
                            return av.localeCompare(bv, 'ru') * dir;
                        }
                        if (av < bv) return -1 * dir;
                        if (av > bv) return 1 * dir;
                        return 0;
                    });
                }

                if (currentSection.code === 'DOCUMENTS') {
                    renderTable('tableContainer', data, ALL_DOC_COLUMNS, false, getDocActions);
                } else {
                    renderTable('tableContainer', data, ALL_TASK_COLUMNS, false, getTaskActions);
                    if (typeof applyTaskRowStyles === 'function') applyTaskRowStyles();
                    if (typeof applyTaskCompletionFilter === 'function') applyTaskCompletionFilter();
                }
                document.getElementById('docCount').textContent = data.length;
                return;
            }

            orig();
        };
    }

    if (document.readyState === 'complete') {
        tryWrap();
    } else {
        window.addEventListener('load', tryWrap);
    }
})();

(function setupNavigationGuard() {
    if (window._navGuardInit) return;
    window._navGuardInit = true;

    if (token && history && history.replaceState) {
        try {
            if (!history.state || !history.state.appNav) {
                history.replaceState({ appNav: true }, '', location.href);
            }
        } catch (e) {}
    }

    window.addEventListener('popstate', function (e) {
        if (!localStorage.getItem('token')) return;
        if (!e.state || !e.state.appNav) {
            try {
                history.pushState({ appNav: true }, '', location.href);
            } catch (err) {}
        }
    });
})();

var dateFilterPreset = 'ALL';
var dateFilterFrom = null;
var dateFilterTo = null;

function formatDateInput(d) {
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
}

function resetDateFilter() {
    dateFilterPreset = 'ALL';
    dateFilterFrom = null;
    dateFilterTo = null;
    var presetSel = document.getElementById('datePresetFilter');
    if (presetSel) presetSel.value = 'ALL';
    var fromEl = document.getElementById('dateFromFilter');
    if (fromEl) fromEl.value = '';
    var toEl = document.getElementById('dateToFilter');
    if (toEl) toEl.value = '';
}

function hasActiveDateFilter() {
    return (dateFilterFrom != null) || (dateFilterTo != null);
}

function getRowFilterDate(row) {
    if (!row) return null;
    var isTask = currentSection && (
        currentSection.type === 'task' ||
        currentSection.type === 'incoming' ||
        (currentSection.type === 'outgoing' && currentSection.code === 'TASKS') ||
        (currentSection.type === 'favorite' && currentSection.code === 'TASKS')
    );
    var val = isTask ? (row.deadline || row.createdAt) : (row.createdAt || row.registrationDate || row.completedAt || row.deadline);
    if (!val) return null;
    var d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
}

function applyDateFilterToCurrentTable() {
    if (typeof applySearch === 'function') {
        applySearch();
    }
}

function onDatePresetChange() {
    var sel = document.getElementById('datePresetFilter');
    if (!sel) return;
    dateFilterPreset = sel.value;
    var fromEl = document.getElementById('dateFromFilter');
    var toEl = document.getElementById('dateToFilter');
    if (dateFilterPreset === 'ALL') {
        dateFilterFrom = null;
        dateFilterTo = null;
        if (fromEl) fromEl.value = '';
        if (toEl) toEl.value = '';
    } else if (dateFilterPreset === '7' || dateFilterPreset === '30' || dateFilterPreset === '90') {
        var days = parseInt(dateFilterPreset, 10);
        var to = new Date();
        to.setHours(23, 59, 59, 999);
        var from = new Date();
        from.setDate(from.getDate() - (days - 1));
        from.setHours(0, 0, 0, 0);
        dateFilterFrom = from;
        dateFilterTo = to;
        if (fromEl) fromEl.value = formatDateInput(from);
        if (toEl) toEl.value = formatDateInput(to);
    } else if (dateFilterPreset === 'CUSTOM') {
        onCustomDateChange();
        return;
    }
    applyDateFilterToCurrentTable();
}

function onCustomDateChange() {
    var fromEl = document.getElementById('dateFromFilter');
    var toEl = document.getElementById('dateToFilter');
    var fromVal = fromEl ? fromEl.value : '';
    var toVal = toEl ? toEl.value : '';
    var presetSel = document.getElementById('datePresetFilter');
    if (presetSel && presetSel.value !== 'CUSTOM') {
        presetSel.value = 'CUSTOM';
    }
    dateFilterPreset = 'CUSTOM';
    dateFilterFrom = fromVal ? new Date(fromVal + 'T00:00:00') : null;
    dateFilterTo = toVal ? new Date(toVal + 'T23:59:59.999') : null;
    if (dateFilterFrom && dateFilterTo && dateFilterFrom > dateFilterTo) {
        var tmp = dateFilterFrom;
        dateFilterFrom = dateFilterTo;
        dateFilterTo = tmp;
        if (fromEl) fromEl.value = formatDateInput(dateFilterFrom);
        if (toEl) toEl.value = formatDateInput(dateFilterTo);
    }
    applyDateFilterToCurrentTable();
}

function fixFavoriteColumnDOM() {
    var container = document.getElementById('tableContainer');
    if (!container) return;
    var table = container.querySelector('table');
    if (!table) return;
    var rows = table.querySelectorAll('tbody tr');
    var favIndex = -1;
    for (var i = 0; i < rows.length; i++) {
        var star = rows[i].querySelector('.star-btn');
        if (star) {
            var td = star.closest('td');
            if (td) {
                favIndex = td.cellIndex;
                break;
            }
        }
    }
    if (favIndex < 0) return;
    table.querySelectorAll('tr').forEach(function (tr) {
        var cell = tr.children[favIndex];
        if (cell) cell.classList.add('favorite-col');
    });
    var theadRow = table.querySelector('thead tr');
    var thFav = theadRow ? theadRow.children[favIndex] : null;
    if (thFav) {
        thFav.querySelectorAll('.sort-icon, .filter-icon').forEach(function (el) { el.remove(); });
        var titleSpan = thFav.querySelector('.th-title > span:first-child');
        if (titleSpan) {
            titleSpan.textContent = '★';
            titleSpan.title = 'Избранное';
        }
        thFav.style.setProperty('width', '48px', 'important');
        thFav.style.setProperty('min-width', '48px', 'important');
        thFav.style.setProperty('max-width', '48px', 'important');
        thFav.style.setProperty('padding', '8px 4px', 'important');
        thFav.style.setProperty('text-align', 'center', 'important');
        if (!thFav._favClickBlocked) {
            thFav._favClickBlocked = true;
            thFav.addEventListener('click', function (e) {
                e.stopImmediatePropagation();
            }, true);
        }
    }
    var colgroup = table.querySelector('colgroup');
    if (colgroup && colgroup.children[favIndex]) {
        var col = colgroup.children[favIndex];
        col.style.setProperty('width', '48px', 'important');
        col.style.setProperty('min-width', '48px', 'important');
        col.style.setProperty('max-width', '48px', 'important');
    }
}

document.addEventListener('DOMContentLoaded', function () {
    if (typeof renderTable === 'function' && !window._renderTableDateWrapped) {
        window._renderTableDateWrapped = true;
        var origRenderTable = renderTable;
        renderTable = function (containerId, data) {
            var args = Array.prototype.slice.call(arguments);
            if (containerId === 'tableContainer' && Array.isArray(data)) {
                if (hasActiveDateFilter()) {
                    data = data.filter(function (row) {
                        var d = getRowFilterDate(row);
                        if (!d) return false;
                        if (dateFilterFrom && d < dateFilterFrom) return false;
                        if (dateFilterTo && d > dateFilterTo) return false;
                        return true;
                    });
                    args[1] = data;
                }
            }
            var res = origRenderTable.apply(this, args);
            if (containerId === 'tableContainer') {
                fixFavoriteColumnDOM();
            }
            return res;
        };
    }
});