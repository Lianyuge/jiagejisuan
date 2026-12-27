(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const input = $('keyword');
  const list = $('options');
  const menu = $('suggestions');
  const result = $('result');
  const catalog = window.PRICE_CATALOG;
  const storeKey = 'baiwei.lookup.history.v1';
  const limit = 50;
  const pageSize = 8;
  const icon = id => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
  const escape = value => String(value).replace(/[&<>"']/g, ch =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));
  const fmt = amount => Number.isFinite(amount) ? '¥' + amount.toFixed(2) : '—';
  const specLabel = item => item.spec + '/' + item.unit;
  const badge = item => '<span class="badge' + (item.channel === '流通' ? ' trade' : '') + '">' + escape(item.channel) + '</span>';
  const examples = [...document.querySelectorAll('.examples button')];

  if (!Array.isArray(catalog) || !catalog.length) {
    $('meta').textContent = '产品目录加载失败，请刷新页面重试';
    [$('browse'), input, ...examples].forEach(el => { el.disabled = true; });
    return;
  }
  $('meta').innerHTML = '<span>已收录 <strong>' + catalog.length + '</strong> 款产品</span><i></i><span>更新于 2026.12.07</span>';
  $('submit').disabled = false;
  const byCode = new Map(catalog.map(p => [p.code, p]));
  const priceKeys = ['agent', 'supply', 'distribution', 'retail', 'promo', 'poster'];
  const norm = str => str.normalize('NFKC').toLowerCase()
    .replace(/公斤|千克/g,'kg').replace(/克/g,'g').replace(/毫升/g,'ml').replace(/升/g,'l')
    .replace(/[()（）·/、,，-]/g,'').replace(/\s+/g,' ').trim();
  const searchIndex = catalog.map(item => {
    const {name, alias, spec, unit, code, channel} = item;
    const names = [name, alias].filter(Boolean).map(norm);
    const labels = [spec];
    if (spec.endsWith('kg')) labels.push(Math.round(parseFloat(spec)*1000) + 'g');
    if (spec.endsWith('ml')) labels.push((parseFloat(spec)/1000) + 'l');
    return {item, code, names, labels, amount: parseFloat(spec) * (spec.endsWith('kg') ? 1000 : 1),
      text: names.flatMap(n => labels.map(label => n+label+unit+channel)).join(' ')};
  });

  function matches(query) {
    const normalized = norm(query);
    if (!normalized) return catalog;
    const terms = normalized.replace(/(\d)\s+(kg|ml|g|l)\b/g,'$1$2').split(' ');
    return searchIndex.filter(row => terms.every(term => {
      if (/^\d+(?:\.\d+)?(?:kg|g|ml|l)$/.test(term)) return row.labels.includes(term);
      return row.text.includes(term) || (/^\d{4,}$/.test(term) && row.code.includes(term));
    })).sort((a,b) => {
      const weight = r => r.code === normalized ? -2 : r.names.some(n => n === normalized) ? -1 :
        Math.min(...r.names.map(n => n.indexOf(terms[0])).filter(i => i >= 0), 100);
      return weight(a) - weight(b) || (a.item.name === b.item.name ? a.amount - b.amount :
        a.item.name.localeCompare(b.item.name,'zh-CN'));
    }).map(row => row.item);
  }

  let candidates = [];
  let active = -1;
  let chosen = null;
  let composing = false;
  function hideMenu() {
    menu.hidden = true;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
    examples.forEach(el => el.classList.remove('active'));
  }
  function highlight(text, query) {
    const key = query.split(/\s+/).find(s => s && text.includes(s));
    if (!key) return escape(text);
    const i = text.indexOf(key);
    return escape(text.slice(0,i)) + '<mark>' + escape(key) + '</mark>' + escape(text.slice(i+key.length));
  }
  function showMenu(query = input.value.trim()) {
    candidates = matches(query);
    active = -1;
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded','true');
    examples.forEach(el => el.classList.toggle('active',query === el.textContent));
    $('summary').textContent = !candidates.length ? '没有找到相关产品，试试更短的品名或商品条码' :
      (query ? '找到 ' : '全部 ') + candidates.length + ' 款产品，选择一款查看价格';
    list.innerHTML = candidates.map((p,i) => {
      const extra = p.alias ? ' · ' + highlight(p.alias,query) : '';
      return '<div role="option" id="choice-' + i + '" aria-selected="false" data-index="' + i + '">' +
        '<div class="choice"><strong>' + highlight(p.name,query) + '</strong><small>' + escape(p.code) +
        extra + '</small></div><span class="option-spec">' + escape(specLabel(p)) + '</span>' +
        badge(p) + icon('chevron') + '</div>';
    }).join('');
    menu.hidden = false;
    list.scrollTop = 0;
    fitMenu();
  }
  function fitMenu() {
    if (menu.hidden || !window.visualViewport) return;
    const vp = window.visualViewport;
    const y = list.getBoundingClientRect().top - vp.offsetTop;
    if (vp.height < 600 && y > vp.height * .46) {
      window.scrollBy(0, y - Math.max(110, vp.height * .36));
    }
  }
  window.visualViewport?.addEventListener('resize', fitMenu);
  function move(step) {
    if (menu.hidden) showMenu();
    if (!candidates.length) return;
    if (active >= 0) list.children[active].setAttribute('aria-selected','false');
    active = active === -1 ? (step > 0 ? 0 : candidates.length-1) :
      (active+step+candidates.length) % candidates.length;
    const option = list.children[active];
    option.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',option.id);
    if (option.offsetTop < list.scrollTop + list.offsetTop) list.scrollTop = option.offsetTop - list.offsetTop;
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.offsetTop + list.clientHeight) {
      list.scrollTop = option.offsetTop - list.offsetTop + option.offsetHeight - list.clientHeight;
    }
  }
  function fill(value) {
    input.value = value;
    $('reset').hidden = !value;
  }
  function reset() {
    chosen = null;
    result.hidden = true;
    fill('');
    hideMenu();
  }
  function begin(value) {
    reset();
    fill(value);
    input.focus({preventScroll:true});
    showMenu();
  }
  $('browse').onclick = () => begin('');
  examples.forEach(el => { el.onclick = () => begin(el.textContent); });
  $('reset').onclick = () => { reset(); input.focus(); };
  input.oncompositionstart = () => { composing = true; };
  input.oncompositionend = () => { composing = false; onEdit(); };
  function onEdit() {
    chosen = null;
    result.hidden = true;
    $('reset').hidden = !input.value;
    if (!composing && input.value.trim()) showMenu();
    else hideMenu();
  }
  input.addEventListener('input',onEdit);
  input.addEventListener('click',() => {
    if (chosen) {
      input.select();
      if (menu.hidden) showMenu(chosen.name);
    } else if (input.value.trim() && menu.hidden) showMenu();
  });
  input.addEventListener('keydown',e => {
    if (e.isComposing || composing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (menu.hidden) reset(); else hideMenu();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    } else if (e.key === 'Tab') hideMenu();
  });
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('.search-wrap,.examples,#browse')) hideMenu();
  });
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click',e => {
    const el = e.target.closest('[role="option"]');
    if (el) select(candidates[Number(el.dataset.index)]);
  });
  function submit() {
    if (composing) return;
    if (!menu.hidden && active >= 0) return select(candidates[active]);
    if (menu.hidden) showMenu();
    if (candidates.length === 1) return select(candidates[0]);
    input.focus({preventScroll:true});
  }
  $('lookup').addEventListener('submit',e => { e.preventDefault(); submit(); });

  const timeLabel = ts => {
    const d = new Date(ts);
    const pad = n => String(n).padStart(2,'0');
    const date = d.toDateString() === new Date().toDateString() ? '今天' :
      [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
    return date + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  function warnStorage() {
    $('privacy').textContent = '浏览器未允许保存，记录仅在本页有效';
  }
  function readHistory() {
    try {
      const data = JSON.parse(localStorage.getItem(storeKey) || '[]');
      if (!Array.isArray(data)) return [];
      return data.filter(row => row && byCode.has(row.code) && Number.isFinite(row.at) &&
        priceKeys.every(key => row[key] === null || Number.isFinite(row[key]))).slice(0,limit);
    } catch { warnStorage(); return []; }
  }
  let history = readHistory();
  let visible = pageSize;
  function saveHistory() {
    try {
      if (history.length) localStorage.setItem(storeKey,JSON.stringify(history));
      else localStorage.removeItem(storeKey);
    } catch { warnStorage(); }
    renderHistory();
  }
  window.addEventListener('storage',e => {
    if (e.key === storeKey || e.key === null) { history = readHistory(); renderHistory(); }
  });
  function historyItem(entry) {
    const item = {...byCode.get(entry.code)};
    for (const key of priceKeys) item[key] = entry[key];
    return item;
  }
  function labelPrices(item) {
    return item.channel === '流通' ? [['代理商价','agent'],['分销价','distribution']] :
      [['代理商价','agent'],['商超供价','supply'],['店促价','promo'],['海报价','poster']];
  }
  function renderHistory() {
    const hasAny = Boolean(history.length);
    $('empty').hidden = hasAny;
    $('count').hidden = $('history').hidden = $('clear').disabled = !hasAny;
    $('count').textContent = history.length;
    $('history').innerHTML = history.slice(0,visible).map((entry,i) => {
      const p = historyItem(entry);
      const values = [...labelPrices(p).slice(0,2),['建议零售价','retail']];
      const prices = values.map(([label,key]) =>
        '<div class="history-price' + (key === 'retail' ? ' highlight' : '') + '"><small>' +
        label + '</small>' + (key === 'retail' && p[key] == null ? '暂无报价' : fmt(p[key])) + '</div>').join('');
      return '<div class="history-row" data-index="' + i + '">' +
        '<button class="identity" data-action="view"><strong>' + escape(p.name) + ' ' +
        escape(p.spec) + '</strong><small>' + escape(p.channel) + ' · ' + timeLabel(entry.at) + '</small></button>' +
        prices + '<div class="row-actions"><button class="again" data-action="view">查看</button>' +
        '<button class="delete" data-action="remove" aria-label="删除' + escape(p.name + p.spec) + '的记录">' +
        icon('close') + '</button></div></div>';
    }).join('');
    $('more').hidden = history.length <= visible;
    $('more').textContent = '查看更多记录（剩余 ' + Math.max(0,history.length-visible) + ' 条）';
  }
  $('more').onclick = () => { visible += pageSize; renderHistory(); };
  $('history').onclick = e => {
    const action = e.target.closest('button[data-action]');
    if (!action) return;
    const i = Number(action.closest('.history-row').dataset.index);
    if (action.dataset.action === 'view') {
      const row = history[i];
      select(historyItem(row),row.at);
    } else {
      history.splice(i,1);
      saveHistory();
    }
  };
  const dialog = $('confirm');
  $('clear').onclick = () => { dialog.returnValue = ''; dialog.showModal(); };
  dialog.addEventListener('close',() => {
    if (dialog.returnValue !== 'clear') return;
    history = [];
    visible = pageSize;
    saveHistory();
    reset();
  });

  let timer;
  function notify(text) {
    $('notice').textContent = text;
    $('notice').hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { $('notice').hidden = true; },2400);
  }
  async function copyPrices(p) {
    const text = [p.name + ' ' + specLabel(p) + '（' + p.channel + '）', '条码 ' + p.code,
      ...[['建议零售价','retail'],...labelPrices(p)].filter(([,k]) => p[k] != null)
        .map(([label,k]) => label + ' ' + fmt(p[k]))].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      notify('已复制产品和价格');
    } catch {
      const range = document.createRange();
      range.selectNodeContents(result);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      notify('请复制已选中的价格信息');
    }
  }
  function select(p, previousTime = null) {
    hideMenu();
    chosen = p;
    fill(p.name + ' ' + p.spec);
    input.blur();
    const prices = labelPrices(p);
    const hasPrice = p.retail != null;
    const price = hasPrice ? '<div class="money">' + fmt(p.retail) + '<small>/ ' + escape(p.unit) + '</small></div>' :
      '<div class="unquoted">暂无报价</div>';
    const levels = prices.map(([label,key]) => '<div><dt>' + label + '</dt><dd' +
      (p[key] == null ? ' class="missing" aria-label="未提供"' : '') + '>' + fmt(p[key]) + '</dd></div>').join('');
    const note = previousTime ? '历史报价 · ' + timeLabel(previousTime) :
      (hasPrice ? (prices.some(([,k]) => p[k] == null) ? '“—” 表示该项暂无报价' : '以上为单' + p.unit + '价格') :
      '价格表暂未提供这款产品的报价');
    result.innerHTML = '<div class="caption"><div><h3>' + escape(p.name) + badge(p) + '</h3>' +
      '<div class="product-meta"><span>' + escape(specLabel(p)) + '</span><span>' + escape(p.box+p.unit) +
      '/箱</span><span>条码 ' + escape(p.code) + '</span></div></div>' +
      '<div class="retail">建议零售价' + price + '</div></div>' +
      (hasPrice ? '<dl class="levels' + (prices.length === 4 ? ' four' : '') + '" style="--cols:' +
      prices.length + '">' + levels + '</dl>' : '') + '<div class="actions"><span>' + escape(note) + '</span>' +
      (previousTime ? '<button class="minor" id="current">查询最新价格' + icon('chevron') + '</button>' :
      (hasPrice ? '<button class="minor" id="copyPrice">' + icon('copy') + '复制价格</button>' : '')) + '</div>';
    result.hidden = false;
    if ($('copyPrice')) $('copyPrice').onclick = () => copyPrices(p);
    if (previousTime) {
      $('current').onclick = () => select(byCode.get(p.code));
    } else {
      const entry = {code:p.code, at:Date.now()};
      for (const key of priceKeys) entry[key] = p[key];
      if (history[0]?.code === p.code && priceKeys.every(key => history[0][key] === entry[key])) history.shift();
      history.unshift(entry);
      history = history.slice(0,limit);
      visible = pageSize;
      saveHistory();
    }
    const bounds = result.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom > window.innerHeight) result.scrollIntoView?.({block:'nearest'});
  }
  window.installBarcodeScanner?.({
    onOpen: hideMenu,
    hasCode: code => byCode.has(code),
    onMatch: code => select(byCode.get(code)),
    onManual: () => { reset(); input.focus(); }
  });
  renderHistory();
})();
