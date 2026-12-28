(function () {
  'use strict';
  const YB = window.YB = {};

  YB.FEED_TAGS = {
    admission_information:        '招生信息',
    enrolment_information:        '录取通知',
    initial_test_information:     '初试信息',
    postgraduate_recommendation:  '保研信息',
    retest_information:           '复试信息',
    school_information:           '学校动态',
    special_plan_enrollment:      '专项招生',
    subject_adjust:               '专业调整',
    summer_camp:                  '夏令营',
    transfer_information:         '调剂信息',
  };

  const TAG_STYLE = {
    admission_information:       ['#ede9fe','#6d28d9'],
    enrolment_information:       ['#cffafe','#0e7490'],
    initial_test_information:    ['#f3e8ff','#7e22ce'],
    postgraduate_recommendation: ['#dcfce7','#15803d'],
    retest_information:          ['#fef3c7','#b45309'],
    school_information:          ['#f1f5f9','#475569'],
    special_plan_enrollment:     ['#fee2e2','#b91c1c'],
    subject_adjust:              ['#fef9c3','#78350f'],
    summer_camp:                 ['#d1fae5','#065f46'],
    transfer_information:        ['#dbeafe','#1d4ed8'],
  };

  YB.esc = function (s) {
    if (s == null) return '';
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  };

  YB.renderTagChip = function (key) {
    const label = YB.FEED_TAGS[key] || key;
    const [bg, color] = TAG_STYLE[key] || ['#f1f5f9','#475569'];
    return `<span class="tag-chip" style="background:${bg};color:${color}">${YB.esc(label)}</span>`;
  };

  let session;
  const labels = {
    waiting: '等待授权', pending: '正在等待官网确认', expired: '授权已失效',
    denied: '已取消授权', unavailable: '授权服务暂不可用', ready: '已授权',
  };
  const names = { 'school:read': '院校', 'admissions:read': '招生目录', 'feeds:read': '公告',
    'adjustment:read': '调剂', 'admissions:analyze': '录取分析', offline_access: '持续访问' };
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('yanbot-dashboard') : null;
  if (channel) channel.onmessage = () => location.reload();
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  YB.hasTool = name => !!session?.tools.includes(name);
  YB.link = value => {
    try {
      const url = new URL(value);
      if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return YB.esc(url.href);
    } catch {}
    return '#';
  };

  async function post(path, payload) {
    const response = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, generation: session?.generation }) });
    const body = await response.json();
    if (response.status === 401 || (response.status === 409 && !body.error?.includes('招生'))) {
      channel?.postMessage('changed');
      location.reload();
    }
    if (!response.ok || !body.ok) throw Object.assign(new Error(body.error || '请求失败'), { statusCode: response.status });
    return body;
  }

  YB.callTool = async function (tool, args) {
    if (!session?.ready) throw new Error('请先前往研Bot授权');
    if (!YB.hasTool(tool)) throw new Error('此项查询未获授权，请检查官网应用权限');
    return (await post('call', { tool, args })).data;
  };

  const published = data => /^R[1-9]\d*$/.test(data?.releaseId) && !data.testOnly;
  YB.readAdmission = async function (version, tool, params = {}) {
    const pin = version?.releaseId ? { releaseId: version.releaseId } : {};
    const data = await YB.callTool(tool, { ...params, ...pin });
    if (!published(data) || (pin.releaseId && pin.releaseId !== data.releaseId)) {
      throw Object.assign(new Error('招生数据已更新'), { statusCode: 409 });
    }
    return data;
  };

  YB.admissionVersion = async function () {
    const meta = await YB.callTool('get_admission_data_version', {});
    if (!published(meta)) throw new Error('招生版本暂不可用，请稍后重试');
    return meta;
  };

  YB.pollStatus = function (badgeEl, onReady) {
    const container = document.querySelector('.container');
    const panel = document.createElement('section');
    panel.className = 'auth-panel';
    panel.setAttribute('aria-live', 'polite');
    const title = document.createElement('strong');
    const info = document.createElement('span');
    const buttons = document.createElement('div');
    panel.append(title, info, buttons);
    if (container) { container.hidden = true; container.before(panel); }
    else document.body.prepend(panel);
    const button = (text, action, primary = false) => {
      const el = document.createElement('button');
      el.className = 'btn btn-sm ' + (primary ? 'btn-primary' : 'btn-ghost');
      el.textContent = text;
      el.onclick = async () => {
        if (action === 'reload') return location.reload();
        buttons.querySelectorAll('button').forEach(b => { b.disabled = true; });
        if (container) container.hidden = true;
        try {
          const result = await post(action, {});
          channel?.postMessage('changed');
          if (action === 'login') location.assign(result.url);
          else location.reload();
        } catch (error) {
          info.textContent = error.message;
          buttons.replaceChildren();
          button('返回仪表盘', 'reload');
        }
      };
      buttons.appendChild(el);
    };
    async function check() {
      try {
        const response = await fetch('/api/status', { cache: 'no-store' });
        if (!response.ok) throw new Error();
        const state = await response.json();
        if (session && session.generation !== state.generation) return location.reload();
        if (!session || session.status !== state.status) {
          session = state;
          badgeEl.className = 'badge ' + (state.ready ? 'ready' : 'connecting');
          badgeEl.textContent = labels[state.status];
          buttons.replaceChildren();
          panel.classList.toggle('authorized', state.ready);
          title.textContent = state.ready ? '可用权限' : '研Bot 本地仪表盘';
          if (state.ready) {
            info.textContent = state.scopes.map(s => names[s]).join(' · ');
            button('切换账号或权限', 'login');
            button('退出并撤销授权', 'logout');
            if (container) container.hidden = false;
            onReady?.();
          } else {
            info.textContent = state.status === 'pending' ? '请在官网完成确认。已关闭授权页时可以取消本次请求。'
              : (state.status === 'waiting' ? '' : labels[state.status] + '。') +
              '访问院校、公告和招生数据前，请在研Bot官网登录或注册并选择允许查询的范围。无需安装教师工作台。';
            if (state.status === 'pending') button('取消本次请求', 'cancel');
            else button('前往研Bot授权', 'login', true);
          }
        }
        // Only local state is polled. Login and reconnection are never triggered here.
        if (state.ready || state.status === 'pending') setTimeout(check, 5000);
      } catch {
        badgeEl.className = 'badge error';
        badgeEl.textContent = '本地服务异常';
        if (container) container.hidden = true;
        info.textContent = '请确认仪表盘服务正在运行。';
        buttons.replaceChildren();
        button('重新检查', 'reload');
      }
    }
    check();
  };

  YB.formatDate = function (iso) {
    if (!iso) return '';
    const d = new Date(iso), now = new Date(), diff = now - d;
    if (diff < 60000)       return '刚刚';
    if (diff < 3600000)     return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000)    return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 86400000*3)  return Math.floor(diff / 86400000) + ' 天前';
    const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), day = String(d.getDate()).padStart(2,'0');
    return `${y}-${m}-${day}`;
  };

  YB.formatScore = function (v) {
    if (v == null || v === '') return '—';
    return YB.esc(v);
  };

  YB.formatNum = function (v) {
    if (v == null || v === '' ) return '—';
    if (v === '*') return '*';
    return Number(v).toLocaleString('zh-CN');
  };

  YB.showLoading = function (el) {
    el.innerHTML = '<div class="state-loading"><div class="spinner"></div>查询中…</div>';
  };

  YB.showError = function (el, msg) {
    el.innerHTML = `<div class="state-error">查询失败：${YB.esc(msg)}</div>`;
  };

  YB.showEmpty = function (el, msg) {
    el.innerHTML = `<div class="state-empty"><div class="state-empty-icon">🔍</div><p>${YB.esc(msg || '未找到相关数据')}</p></div>`;
  };

  /* renderTable(el, rows, colDefs, opts)
     colDefs: [{key, label, fmt(val,row), cls, sortKey}]
     opts:    {sortBy, sortOrder, onSort, emptyMsg} */
  YB.renderTable = function (el, rows, colDefs, opts) {
    opts = opts || {};
    el.innerHTML = '';
    if (!rows || rows.length === 0) { YB.showEmpty(el, opts.emptyMsg); return; }

    const theadCells = colDefs.map(c => {
      let cls = c.sortKey ? 'sortable' : '';
      if (c.sortKey && opts.sortBy === c.sortKey) cls += ' sort-' + opts.sortOrder;
      return `<th class="${cls.trim()}" data-sort="${c.sortKey||''}">${YB.esc(c.label)}</th>`;
    }).join('');

    const tbodyRows = rows.map(row => {
      const cells = colDefs.map(c => {
        let val = c.fmt ? c.fmt(row[c.key], row) : YB.esc(row[c.key] ?? '—');
        return `<td class="${c.cls||''}">${val}</td>`;
      }).join('');
      return `<tr>${cells}</tr>`;
    }).join('');

    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    wrap.innerHTML = `<table><thead><tr>${theadCells}</tr></thead><tbody>${tbodyRows}</tbody></table>`;
    if (opts.onSort) {
      wrap.querySelectorAll('th.sortable').forEach(th => {
        if (th.dataset.sort) th.addEventListener('click', () => opts.onSort(th.dataset.sort));
      });
    }
    el.appendChild(wrap);
  };

  /* renderPagination(el, pagination, onPage) */
  YB.renderPagination = function (el, pagination, onPage) {
    el.innerHTML = '';
    if (!pagination || pagination.total === 0) return;
    const { page, totalPages, total } = pagination;
    const wrap = document.createElement('div');
    wrap.className = 'pagination';
    wrap.innerHTML = `
      <span class="pagination-info">共 ${YB.formatNum(total)} 条，第 ${YB.formatNum(page)} / ${YB.formatNum(totalPages)} 页</span>
      <div class="pagination-btns">
        <button class="btn btn-ghost btn-sm prev-btn" ${page<=1?'disabled':''}>← 上一页</button>
        <button class="btn btn-ghost btn-sm next-btn" ${page>=totalPages?'disabled':''}>下一页 →</button>
      </div>`;
    wrap.querySelector('.prev-btn').addEventListener('click', () => { if (page > 1) onPage(page-1); });
    wrap.querySelector('.next-btn').addEventListener('click', () => { if (page < totalPages) onPage(page+1); });
    el.appendChild(wrap);
  };

  /* debounce helper */
  YB.debounce = function (fn, ms) {
    let t; return function (...a) { clearTimeout(t); t = setTimeout(() => fn.apply(this, a), ms); };
  };
})();
