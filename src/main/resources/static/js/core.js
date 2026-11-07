var token = localStorage.getItem('token');
var roleCode = (localStorage.getItem('roleCode') || 'EMPLOYEE').toUpperCase();
var isAdmin = roleCode === 'ADMIN';
var currentUserId = parseInt(localStorage.getItem('userId'));
if (!token) window.location.href = '/login';

// СТАТУСЫ ДОКУМЕНТА
var STATUS_MAP = {
    'DRAFT':       'Черновик',
    'IN_PROGRESS': 'В процессе',
    'REVISION':    'Пересмотр',
    'COMPLETED':   'Выполнен',
    'ARCHIVED':    'В архиве',
    'REJECTED':    'Отклонён',
    'PENDING':     'Не прочитано'
};

// СТАТУСЫ ЭТАПА МАРШРУТА
var ROUTE_STATUS_MAP = {
    'PENDING':     'Не прочитано',
    'WAITING':     'Ожидает',
    'IN_PROGRESS': 'В процессе',
    'COMPLETED':   'Выполнен',
    'REJECTED':    'Отклонён',
    'CANCELLED':   'Отменён'
};

var TASKS = [
    { code: 'APPROVAL',     name: 'На согласовании', action: 'APPROVE' },
    { code: 'SIGNING',      name: 'На подписании',   action: 'SIGN' },
    { code: 'REGISTRATION', name: 'На регистрации',  action: 'REGISTER' },
    { code: 'REVIEW',       name: 'На рассмотрении', action: 'REVIEW' },
    { code: 'AWARENESS',    name: 'На ознакомлении', action: 'READ' },
    { code: 'EXECUTION',    name: 'На исполнении',   action: 'EXECUTE' }
];

var CATEGORIES = [];

var ADMIN_SECTIONS = [
    { code: 'REFERENCE',   name: 'Управление справочниками' },
    { code: 'PERMISSIONS', name: 'Управление полномочиями' }
];

var REF_TYPES = [
    { code: 'departments',    name: 'Подразделения' },
    { code: 'sectors',        name: 'Секторы' },
    { code: 'nomenclatures',  name: 'Номенклатуры дел' },
    { code: 'doc-types',      name: 'Категории документов' },
    { code: 'doc-categories', name: 'Типы документов' },
    { code: 'doc-actions',    name: 'Действия' },
    { code: 'route-stages',   name: 'Этапы маршрутов' },
    { code: 'base-roles',     name: 'Базовые роли' },
    { code: 'positions',      name: 'Должности' },
    { code: 'permissions',    name: 'Полномочия' },
    { code: 'users',          name: 'Пользователи' }
];

var ALL_DOC_COLUMNS = [
    { key: 'createdAt',          label: 'Дата',            fmt: v => v ? new Date(v).toLocaleDateString('ru-RU') : '—', defaultVisible: true },
    { key: 'registrationNumber', label: 'Рег. номер',      fmt: v => v || '—', defaultVisible: true },
    { key: 'title',              label: 'Название',        defaultVisible: true },
    { key: 'status',             label: 'Статус',          fmt: v => STATUS_MAP[v] || v || '—', defaultVisible: true },
    { key: 'authorName',         label: 'Автор',           defaultVisible: true },
    { key: 'completedAt',        label: 'Дата завершения', fmt: v => v ? new Date(v).toLocaleDateString('ru-RU') : '—', defaultVisible: true }
];

var ALL_TASK_COLUMNS = [
    { key: 'title',       label: 'Содержание',    defaultVisible: true },
    { key: 'routeStatus', label: 'Статус задачи', fmt: v => ROUTE_STATUS_MAP[v] || v || '—', defaultVisible: true },
    { key: 'deadline',    label: 'Срок',          fmt: v => v ? new Date(v).toLocaleDateString('ru-RU') : '—', defaultVisible: true },
    { key: 'authorName',  label: 'Отправитель',   defaultVisible: true }
];

var currentSection = null;
var currentData = [];
var currentRefType = 'departments';

var currentPermissionUserId = null;
var currentPositionId       = null;
var currentPermissionMode   = 'users';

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

document.addEventListener('DOMContentLoaded', async function () {
    var userNameEl = document.getElementById('userName');
    var userRoleEl = document.getElementById('userRole');
    if (userNameEl) userNameEl.textContent = localStorage.getItem('fullName') || 'Пользователь';
    if (userRoleEl) userRoleEl.textContent = isAdmin ? 'Администратор' : 'Сотрудник';

    fetch('/api/ref/users', { headers: { 'Authorization': 'Bearer ' + token } })
        .then(r => r.json())
        .then(data => { allUsers = data.filter(u => u.isActive); })
        .catch(e => console.error(e));

    await loadCategories();
    renderSidebar();

    var defaultSection = isAdmin
        ? { type: 'admin', code: 'REFERENCE' }
        : { type: 'task', code: 'EXECUTION' };

    var el = document.querySelector('.nav-item[data-key="' + defaultSection.type + ':' + defaultSection.code + '"]');
    loadSection(defaultSection).then(function () { if (el) el.classList.add('nav-item--active'); });

    document.addEventListener('click', function (e) {
        var popover = document.getElementById('filterPopover');
        if (popover && popover.style.display === 'flex' && !popover.contains(e.target) && !e.target.classList.contains('filter-icon')) {
            closeFilterPopover();
        }
    });
});

/* ================================================================
 * МОДАЛЬНЫЕ УВЕДОМЛЕНИЯ И ПОДТВЕРЖДЕНИЯ
 * (замена нативных alert() / confirm())
 * ================================================================ */

var ALERT_TYPE_CONFIG = {
    success: { icon: '✓', color: '#166534', bg: '#dcfce7', border: '#86efac', btnLabel: 'Понятно' },
    error:   { icon: '✕', color: '#991b1b', bg: '#fee2e2', border: '#fca5a5', btnLabel: 'Закрыть'  },
    warning: { icon: '!', color: '#854d0e', bg: '#fef08a', border: '#fde047', btnLabel: 'Понятно' },
    info:    { icon: 'i', color: '#0369a1', bg: '#e0f2fe', border: '#7dd3fc', btnLabel: 'ОК'      }
};

function detectAlertType(title) {
    var t = String(title || '').toLowerCase();
    if (t.indexOf('ошибк') !== -1 || t.indexOf('неудач') !== -1 || t.indexOf('провал') !== -1) return 'error';
    if (t.indexOf('успех') !== -1 || t.indexOf('готово') !== -1 ||
        t.indexOf('сохранён') !== -1 || t.indexOf('сохранен') !== -1) return 'success';
    if (t.indexOf('вниман') !== -1) return 'warning';
    return 'info';
}

/**
 * Красивое модальное уведомление вместо alert().
 * @param {string} title    - заголовок
 * @param {string} message  - текст (поддерживает \n)
 * @param {string} [type]   - 'info' | 'success' | 'error' | 'warning'
 *                            (если не указан — определяется по заголовку)
 */
function showAlert(title, message, type) {
    var modal    = document.getElementById('alertModal');
    var titleEl  = document.getElementById('alertTitle');
    var msgEl    = document.getElementById('alertMessage');
    var iconEl   = document.getElementById('alertIcon');
    var btnEl    = document.getElementById('alertOkBtn');
    var contentEl= modal ? modal.querySelector('.custom-modal-content') : null;

    if (!modal || !titleEl || !msgEl) {
        console.warn('[showAlert] Модальное окно не найдено. ' + title + ': ' + message);
        return;
    }

    if (!type) type = detectAlertType(title);
    var cfg = ALERT_TYPE_CONFIG[type] || ALERT_TYPE_CONFIG.info;

    titleEl.textContent = title || 'Уведомление';
    msgEl.textContent   = message || '';
    msgEl.style.whiteSpace = 'pre-line';

    if (iconEl) {
        iconEl.textContent      = cfg.icon;
        iconEl.style.background = cfg.bg;
        iconEl.style.color      = cfg.color;
        iconEl.style.border     = '2px solid ' + cfg.border;
        iconEl.style.display    = 'flex';
    }
    if (btnEl) {
        btnEl.textContent       = cfg.btnLabel;
        btnEl.style.background  = cfg.color;
        btnEl.style.borderColor = cfg.color;
        btnEl.style.color       = '#ffffff';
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

/**
 * Красивое модальное подтверждение вместо confirm().
 * @param {string}   title
 * @param {string}   message
 * @param {Function} onConfirm    - вызывается после подтверждения (может быть async)
 * @param {Object}   [opts]       - { confirmLabel, cancelLabel, danger }
 */
function showConfirm(title, message, onConfirm, opts) {
    opts = opts || {};
    var modal     = document.getElementById('confirmModal');
    if (!modal) {
        console.warn('[showConfirm] Модальное окно подтверждения не найдено');
        return;
    }
    var titleEl   = document.getElementById('confirmTitle');
    var msgEl     = document.getElementById('confirmMessage');
    var okBtn     = document.getElementById('btnConfirmAction');
    var cancelBtn = document.getElementById('btnConfirmCancel');

    if (titleEl) titleEl.textContent = title || 'Подтверждение';
    if (msgEl) {
        msgEl.textContent = message || 'Вы уверены?';
        msgEl.style.whiteSpace = 'pre-line';
    }

    var isDanger = opts.danger !== false;
    if (okBtn) {
        okBtn.textContent       = opts.confirmLabel || 'Да';
        okBtn.style.background  = isDanger ? '#b00020' : 'var(--magenta)';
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