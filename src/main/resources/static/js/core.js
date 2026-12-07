console.log("✅ Загружена версия core.js с поддержкой исходящих, избранного и уведомлений");

var token = localStorage.getItem('token');
var roleCode = (localStorage.getItem('roleCode') || 'EMPLOYEE').toUpperCase();
var isAdmin = roleCode === 'ADMIN';
var currentUserId = parseInt(localStorage.getItem('userId'));
if (!token) window.location.href = '/login';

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
    { key: 'createdAt', label: 'Дата', fmt: v => v ? new Date(v).toLocaleDateString('ru-RU') : '—', defaultVisible: true },
    { key: 'registrationNumber', label: 'Рег. номер', fmt: v => v || '—', defaultVisible: true },
    { key: 'title', label: 'Название', defaultVisible: true },
    { key: 'status', label: 'Статус', fmt: v => STATUS_MAP[v] || v || '—', defaultVisible: true },
    { key: 'authorName', label: 'Автор', defaultVisible: true },
    { key: 'completedAt', label: 'Дата завершения', fmt: v => v ? new Date(v).toLocaleDateString('ru-RU') : '—', defaultVisible: true }
];

var ALL_TASK_COLUMNS = [
    { key: 'title', label: 'Содержание', defaultVisible: true },
    { key: 'routeStatus', label: 'Статус задачи', fmt: v => ROUTE_STATUS_MAP[v] || v || '—', defaultVisible: true },
    { key: 'deadline', label: 'Срок', fmt: v => v ? new Date(v).toLocaleDateString('ru-RU') : '—', defaultVisible: true },
    { key: 'authorName', label: 'Отправитель', defaultVisible: true }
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
    localStorage.clear();
    window.location.href = '/login';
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
            if (count > 0) {
                badge.textContent = count;
                badge.style.display = 'inline-block';
            } else {
                badge.style.display = 'none';
            }
        }

        const sidebarNotifBadge = document.getElementById('notifSidebarBadge');
        if (sidebarNotifBadge) {
            const count = unread && unread.count ? unread.count : 0;
            if (count > 0) {
                sidebarNotifBadge.textContent = count;
                sidebarNotifBadge.style.display = 'inline-block';
            } else {
                sidebarNotifBadge.style.display = 'none';
            }
        }

        const taskBadge = document.getElementById('incomingTaskBadge');
        if (taskBadge) {
            const count = tasks && tasks.count ? tasks.count : 0;
            if (count > 0) {
                taskBadge.textContent = count;
                taskBadge.style.display = 'inline-block';
            } else {
                taskBadge.style.display = 'none';
            }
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
    const id = row.documentId;
    const fav = favoriteDocIds.has(id);
    return `<button class="star-btn ${fav ? 'is-favorite' : ''}" onclick="toggleFavorite('doc', ${id}, this)" title="${fav ? 'Убрать из избранного' : 'В избранное'}">${fav ? '★' : '☆'}</button>
            <button class="action-link" onclick="openDocumentView(${id})">Открыть</button>`;
}

function getTaskActions(row) {
    const id = row.routeId;
    const docId = row.documentId;
    const fav = favoriteTaskIds.has(id);
    return `<button class="star-btn ${fav ? 'is-favorite' : ''}" onclick="toggleFavorite('task', ${id}, this)" title="${fav ? 'Убрать из избранного' : 'В избранное'}">${fav ? '★' : '☆'}</button>
            <button class="action-link" onclick="openDocumentView(${docId})">Открыть</button>`;
}

/* =========================================================
 * САЙДБАР (Сворачиваемые группы)
 * ========================================================= */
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

    // 1. Задачи
    html += '<div class="nav-group">';
    html += '<button class="nav-group__title" onclick="toggleGroup(this)"><span>Задачи</span><span>−</span></button>';
    html += '<div class="nav-group__items" style="display: flex; flex-direction: column;">';

    TASKS.forEach(t => {
        html += `<button class="nav-item" data-key="task:${t.code}" onclick="loadSection({type:'task', code:'${t.code}'})">${t.name}</button>`;
    });
    html += '</div></div>';

    // 3. Исходящие
    html += '<div class="nav-group">';
    html += '<button class="nav-group__title" onclick="toggleGroup(this)"><span>Исходящие</span><span>−</span></button>';
    html += '<div class="nav-group__items" style="display: flex; flex-direction: column;">';
    html += `<button class="nav-item" data-key="outgoing:DOCUMENTS" onclick="loadSection({type:'outgoing', code:'DOCUMENTS'})">Документы</button>`;
    html += `<button class="nav-item" data-key="outgoing:TASKS" onclick="loadSection({type:'outgoing', code:'TASKS'})">Задачи</button>`;
    html += '</div></div>';

    // 4. Избранное
    html += '<div class="nav-group">';
    html += '<button class="nav-group__title" onclick="toggleGroup(this)"><span>Избранное</span><span>−</span></button>';
    html += '<div class="nav-group__items" style="display: flex; flex-direction: column;">';
    html += `<button class="nav-item" data-key="favorite:DOCUMENTS" onclick="loadSection({type:'favorite', code:'DOCUMENTS'})">Документы</button>`;
    html += `<button class="nav-item" data-key="favorite:TASKS" onclick="loadSection({type:'favorite', code:'TASKS'})">Задачи</button>`;
    html += '</div></div>';

    // 5. Уведомления
    html += '<div class="nav-group">';
    html += '<button class="nav-group__title" onclick="toggleGroup(this)"><span>Уведомления</span><span>−</span></button>';
    html += '<div class="nav-group__items" style="display: flex; flex-direction: column;">';
    html += `<button class="nav-item" data-key="notifications:ALL" onclick="loadSection({type:'notifications', code:'ALL'})">
                <span>Все уведомления</span>
                <span id="notifSidebarBadge" class="sidebar-badge" style="display:none;">0</span>
             </button>`;
    html += '</div></div>';

    // 2. Категории документов
    html += '<div class="nav-group">';
    html += '<button class="nav-group__title" onclick="toggleGroup(this)"><span>Категории документов</span><span>−</span></button>';
    html += '<div class="nav-group__items" style="display: flex; flex-direction: column;">';
    if (!CATEGORIES || CATEGORIES.length === 0) {
        html += '<div class="muted" style="padding: 8px 16px; font-size: 12px;">Нет активных категорий</div>';
    } else {
        CATEGORIES.forEach(d => {
            html += `<button class="nav-item" data-key="doc:${d.code}" onclick="loadSection({type:'doc', code:'${d.code}'})">${escapeHtml(d.name)}</button>`;
        });
    }
    html += '</div></div>';

    // 6. Администрирование
    if (isAdmin) {
        html += '<div class="nav-group">';
        html += '<button class="nav-group__title" onclick="toggleGroup(this)"><span>Администрирование</span><span>−</span></button>';
        html += '<div class="nav-group__items" style="display: flex; flex-direction: column;">';
        ADMIN_SECTIONS.forEach(a => {
            html += `<button class="nav-item" data-key="admin:${a.code}" onclick="loadSection({type:'admin', code:'${a.code}'})">${a.name}</button>`;
        });
        html += '</div></div>';
    }

    html += '</nav>';
    sidebar.innerHTML = html;
    updateNotificationCounts();
}

async function loadSection(section) {
    currentSection = section;
    currentData = [];
    activeFilters = {};
    sortConfig = { key: null, direction: 'asc' };

    var tableSearchEl = document.getElementById('tableSearch');
    if (tableSearchEl) tableSearchEl.value = '';

    document.getElementById('standardView').style.display = 'block';
    document.getElementById('dashboardView').style.display = 'none';
    document.getElementById('documentView').style.display = 'none';

    const titleEl = document.getElementById('pageTitle');
    const subtitleEl = document.getElementById('pageSubtitle');
    const currentSectionTitleEl = document.getElementById('currentSectionTitle'); // Элемент хлебных крошек
    const refToolbar = document.getElementById('refToolbar');
    const tableContainer = document.getElementById('tableContainer');
    const tableSearch = document.getElementById('tableSearch');
    const docCountEl = document.getElementById('docCount');

    // Настройка видимости тулбаров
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

    // Подсветка активного пункта меню
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('nav-item--active'));
    const navEl = document.querySelector(`.nav-item[data-key="${section.type}:${section.code}"]`);
    if (navEl) navEl.classList.add('nav-item--active');

    try {
        const headers = { 'Authorization': 'Bearer ' + token };
        let data = [];

        // --- УВЕДОМЛЕНИЯ ---
        if (section.type === 'notifications') {
            titleEl.textContent = 'Уведомления';
            if (currentSectionTitleEl) currentSectionTitleEl.textContent = 'Уведомления';
            subtitleEl.textContent = 'Центр оповещений о задачах и событиях';
            docCountEl.style.display = 'none';

            const notifData = await fetch('/api/notifications', { headers }).then(r => r.json());

            let html = `
                <div style="padding: 24px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px;">
                        <h2 style="margin: 0; font-size: 20px; color: var(--text-dark);">Все уведомления</h2>
                        <button class="button button--secondary" onclick="markAllNotificationsRead()">Прочитать все</button>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 16px; max-width: 900px; margin: 0 auto;">
            `;

            if (!Array.isArray(notifData) || notifData.length === 0) {
                html += `
                        <div class="muted" style="padding: 32px; text-align: center; border: 1px dashed var(--border-pink); border-radius: 16px;">
                            У вас нет уведомлений
                        </div>
                `;
            } else {
                notifData.forEach(n => {
                    const isUnread = !n.isRead;
                    const cardStyle = `padding: 20px; border: 1px solid ${isUnread ? 'var(--magenta)' : 'var(--border-pink)'}; border-radius: 12px; background: ${isUnread ? 'var(--bg-pink-light)' : '#fff'}; box-shadow: 0 4px 12px rgba(217, 17, 105, 0.04);`;

                    html += `
                            <div class="notification-card ${isUnread ? 'unread' : ''}" style="${cardStyle}">
                                <div class="notification-header" style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; gap: 16px;">
                                    <div class="notification-title" style="font-weight: 700; font-size: 16px; color: var(--text-dark); line-height: 1.3;">
                                        ${escapeHtml(n.title)}
                                    </div>
                                    <div class="notification-date" style="font-size: 13px; color: var(--text-muted); white-space: nowrap;">
                                        ${new Date(n.createdAt).toLocaleString('ru-RU')}
                                    </div>
                                </div>
                                <div class="notification-text" style="font-size: 14px; color: var(--text-dark); margin-bottom: 16px; line-height: 1.5;">
                                    ${escapeHtml(n.message || '')}
                                </div>
                                <div class="notification-actions" style="display: flex; gap: 12px; align-items: center;">
                                    ${isUnread ? `
                                        <button class="button button--secondary" style="padding: 6px 16px; height: 32px; font-size: 13px;" onclick="markNotifRead(${n.notificationId})">
                                            Отметить прочитанным
                                        </button>
                                    ` : ''}
                                    ${n.documentId ? `
                                        <button class="button button--primary" style="padding: 6px 16px; height: 32px; font-size: 13px;" onclick="openDocumentView(${n.documentId})">
                                            Перейти к документу
                                        </button>
                                    ` : ''}
                                </div>
                            </div>
                    `;
                });
            }

            html += `
                    </div>
                </div>
            `;
            tableContainer.innerHTML = html;
            return;
        }

        docCountEl.style.display = 'block';

        // --- ВХОДЯЩИЕ ЗАДАЧИ ---
        if (section.type === 'incoming' && section.code === 'TASKS') {
            titleEl.textContent = 'Входящие задачи';
            if (currentSectionTitleEl) currentSectionTitleEl.textContent = 'Входящие задачи';
            subtitleEl.textContent = 'Задачи, назначенные на вас';
            data = await fetch('/api/documents/tasks?action=ALL', { headers }).then(r => r.json());
            if (!Array.isArray(data)) data = [];
            currentData = data;
            applySearch();

        // --- ИСХОДЯЩИЕ ---
        } else if (section.type === 'outgoing') {
            let title = section.code === 'DOCUMENTS' ? 'Исходящие документы' : 'Исходящие задачи';
            titleEl.textContent = title;
            if (currentSectionTitleEl) currentSectionTitleEl.textContent = title;

            if (section.code === 'DOCUMENTS') {
                subtitleEl.textContent = 'Документы, где вы автор';
                data = await fetch('/api/outgoing/documents', { headers }).then(r => r.json());
            } else {
                subtitleEl.textContent = 'Задачи по вашим документам';
                data = await fetch('/api/outgoing/tasks', { headers }).then(r => r.json());
            }
            if (!Array.isArray(data)) data = [];
            currentData = data;
            applySearch();

        // --- ИЗБРАННОЕ ---
        } else if (section.type === 'favorite') {
            let title = section.code === 'DOCUMENTS' ? 'Избранные документы' : 'Избранные задачи';
            titleEl.textContent = title;
            if (currentSectionTitleEl) currentSectionTitleEl.textContent = title;
            subtitleEl.textContent = '';

            if (section.code === 'DOCUMENTS') {
                data = await fetch('/api/favorites/documents', { headers }).then(r => r.json());
            } else {
                data = await fetch('/api/favorites/tasks', { headers }).then(r => r.json());
            }
            if (!Array.isArray(data)) data = [];
            currentData = data;
            applySearch();

        // --- ЗАДАЧИ (СОГЛАСОВАНИЕ, ПОДПИСАНИЕ и т.д.) ---
        } else if (section.type === 'task') {
            const taskInfo = TASKS.find(t => t.code === section.code);
            const displayTitle = taskInfo ? taskInfo.name : 'Задачи';

            titleEl.textContent = displayTitle;
            if (currentSectionTitleEl) currentSectionTitleEl.textContent = displayTitle;
            subtitleEl.textContent = '';

            data = await fetch(`/api/documents/tasks?action=${taskInfo?.action || 'ALL'}`, { headers }).then(r => r.json());
            if (!Array.isArray(data)) data = [];
            currentData = data;
            applySearch();

        // --- ДОКУМЕНТЫ (КАТЕГОРИИ) ---
        } else if (section.type === 'doc') {
            // Ищем реальное название категории по её коду в массиве CATEGORIES
            const category = CATEGORIES.find(c => c.code === section.code);
            const displayTitle = category ? category.name : section.code;

            titleEl.textContent = displayTitle;
            if (currentSectionTitleEl) currentSectionTitleEl.textContent = displayTitle;
            subtitleEl.textContent = '';

            data = await fetch('/api/documents/my?type=' + encodeURIComponent(section.code), { headers }).then(r => r.json());
            if (!Array.isArray(data)) data = [];
            data = data.map(function (d) {
                return Object.assign({}, d, {
                    authorName: d.author
                        ? (d.author.lastName + ' ' + (d.author.firstName ? d.author.firstName.charAt(0) : '') + '.')
                        : '—'
                });
            });
            currentData = data;
            applySearch();

        // --- АДМИНИСТРИРОВАНИЕ ---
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
    renderSidebar();

    var defaultSection = isAdmin
        ? { type: 'admin', code: 'REFERENCE' }
        : { type: 'incoming', code: 'TASKS' };

    loadSection(defaultSection);

    document.addEventListener('click', function (e) {
        var popover = document.getElementById('filterPopover');
        if (popover && popover.style.display === 'flex' && !popover.contains(e.target) && !e.target.classList.contains('filter-icon')) {
            closeFilterPopover();
        }
    });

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