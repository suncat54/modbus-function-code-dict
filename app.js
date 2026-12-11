/*
 * Modbus 功能码字典映射器 · 网页交互
 *
 * 【大白话原理】
 * mapper.js 负责“查词典”，这个文件负责“接待用户”：读取输入框，调用查询，
 * 再把答案放到结果卡片里。点字典中的名称，也相当于替你填好数字并点一次查询。
 * 复制和保存使用同一份纯文本，所以得到的内容一致。页面没有服务器，也不会发请求。
 *
 * 【使用说明】
 * 双击 index.html 打开网页；输入 3 或 0x03，点“翻译功能码”。
 * 批量输入如 1, 3, 6, 0x83；按 Ctrl + Enter 或 Command + Enter 也能查询。
 * 修改输入后需要重新查询，此时复制、保存暂时禁用，避免拿到上一次的结果。
 * 想改功能码含义请编辑 mapper.js；想改界面样式请编辑 styles.css。
 */

(function startApp() {
  'use strict';
  const mapper = window.ModbusMapper;
  const ui = {
    form: document.getElementById('translate-form'),
    input: document.getElementById('code-input'),
    mei: document.getElementById('mei-type'),
    results: document.getElementById('results'),
    status: document.getElementById('result-status'),
    copy: document.getElementById('copy-button'),
    download: document.getElementById('download-button'),
    search: document.getElementById('dictionary-search'),
    filters: document.getElementById('filters'),
    body: document.getElementById('dictionary-body'),
    toast: document.getElementById('toast')
  };
  let currentRows = [];
  let activeCategory = 'all';
  let toastTimer;

  /**
   * 把可能含 HTML 符号的内容变成只能显示、不能执行的文字。
   *
   * 用户输入可能包含 <、>、引号等。结果卡片使用 HTML 模板排版，因此所有
   * 插入模板的动态文本必须经过这里。替换顺序由一次正则完成，不会把已经
   * 转换的 & 再转换一遍。这个函数只做显示转义，不会改变参与查表的原始输入。
   * @param {unknown} value 需要显示的任意值。
   * @returns {string} 可以安全放进 HTML 文本或双引号属性中的转义字符串。
   */
  function escapeHTML(value) {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(value).replace(/[&<>"']/g, character => entities[character]);
  }

  /**
   * 生成一张正常结果卡片，异常响应和未知码也沿用这套结构。
   *
   * 先根据查询状态选择颜色与标签，再展示数字、中英文名称及用途。异常响应
   * 必须额外显示原请求功能码和“另查异常码”的提示；不能凭 0x83 编造失败原因。
   * MEI 只在核心层确认有效时展示。函数只返回 HTML，不访问 DOM，便于保持
   * 每张卡片的排版一致。分类、数字和文本全部经过转义再写入模板。
   * @param {object} result mapper.lookupCode 返回的已校验结果。
   * @returns {string} 单个 article 元素的 HTML。
   */
  function renderResultCard(result) {
    const unknownLabels = { custom: '用户自定义', reserved: '规范保留', unassigned: '未分配' };
    const badge = result.isException ? '异常响应' : result.status === 'known' ? '已识别 · ' + result.categoryLabel : unknownLabels[result.status];
    const modifier = result.isException ? ' result-exception' : result.status !== 'known' ? ' result-unknown' : '';
    const transport = result.status === 'known' ? result.transport : '请结合设备手册确认';
    const mei = result.meiType !== null ? '<div><dt>MEI 类型</dt><dd>' + result.meiType + ' / ' + mapper.formatHex(result.meiType) + '</dd></div>' : '';
    const exception = result.isException ? '<p class="exception-note">原请求功能码：<code>' + result.baseCode + ' / ' + result.baseHex + '</code>。这是该功能的异常响应，具体原因需查看响应中的异常码字节。</p>' : '';
    return '<article class="result-card' + modifier + '">' +
      '<div class="result-top"><div class="code-display">' + escapeHTML(String(result.code).padStart(2, '0')) + '<small>' + escapeHTML(result.hex) + '</small></div><span class="result-badge">' + escapeHTML(badge) + '</span></div>' +
      '<h3 class="result-name">' + escapeHTML(result.name) + '</h3><p class="result-chinese">' + escapeHTML(result.chinese) + '</p>' +
      '<p class="result-description">' + escapeHTML(result.description) + '</p>' +
      '<dl class="result-meta"><div><dt>数据对象</dt><dd>' + escapeHTML(result.object) + '</dd></div><div><dt>适用范围</dt><dd>' + escapeHTML(transport) + '</dd></div><div><dt>二进制</dt><dd class="mono">' + escapeHTML(result.binary) + '</dd></div><div><dt>原输入</dt><dd class="mono">' + escapeHTML(result.original) + '</dd></div>' + mei + '</dl>' + exception + '</article>';
  }

  /**
   * 查询当前输入，并一次性更新卡片、统计信息和可复制的结果快照。
   *
   * 下拉框的空字符串转换成 null，其他值转换成数字，符合核心层的 MEI 参数要求。
   * 批量查询中的错误项单独显示，不遮住其他正确结果。存在错误时给输入框设置
   * aria-invalid，供辅助阅读器识别；结果条数通过独立的状态区域朗读。
   * 批次成功解释了多少项，不等于设备支持多少项，设备支持情况仍由设备决定。
   * @returns {void} 更新当前页面，不访问设备或网络。
   */
  function runTranslation() {
    const meiType = ui.mei.value === '' ? null : Number(ui.mei.value);
    currentRows = mapper.translateText(ui.input.value, { meiType });
    const valid = currentRows.filter(row => row.ok).length;
    const invalid = currentRows.length - valid;
    ui.results.innerHTML = currentRows.map(row => row.ok ? renderResultCard(row.result) : '<article class="result-error"><h3>' + escapeHTML(row.input || '空输入') + ' · 输入有误</h3><p>' + escapeHTML(row.error) + '</p></article>').join('');
    ui.status.textContent = '共 ' + currentRows.length + ' 项 · 已解释 ' + valid + ' 项' + (invalid ? ' · 输入错误 ' + invalid + ' 项' : ' · 本地查询完成');
    ui.input.setAttribute('aria-invalid', String(invalid > 0));
    ui.copy.disabled = false;
    ui.download.disabled = false;
  }

  /**
   * 根据搜索词和当前分类重画字典表格。
   *
   * 搜索规则交给核心层统一处理，页面只负责排版。表格里两个按钮都带
   * data-code 属性，由表格统一监听点击，筛选后不必重复给新行绑定事件。
   * 没有结果时保留表头并显示提示，同时更新可朗读的条数，避免留下旧条目。
   * @returns {void} 只修改字典区域，不影响上方已完成的查询。
   */
  function renderDictionary() {
    const entries = mapper.searchDictionary(ui.search.value, activeCategory);
    ui.body.innerHTML = entries.map(entry => '<tr><td class="decimal-cell">' + String(entry.code).padStart(2, '0') + '</td><td class="hex-cell"><code>' + mapper.formatHex(entry.code) + '</code></td><td><button type="button" class="lookup-link" data-code="' + entry.code + '" aria-label="查询 ' + entry.code + '，' + escapeHTML(entry.chinese) + '">' + escapeHTML(entry.name) + '</button><span class="translation-cell">' + escapeHTML(entry.chinese) + '</span></td><td><span class="category-pill category-' + escapeHTML(entry.category) + '">' + escapeHTML(mapper.CATEGORIES[entry.category]) + '</span></td><td class="transport-cell">' + (entry.serialOnly ? '仅串行链路' : '通用应用层') + '</td><td><button type="button" class="row-query" data-code="' + entry.code + '" aria-label="查询功能码 ' + entry.code + '">↗</button></td></tr>').join('');
    document.getElementById('dictionary-count').textContent = entries.length;
    document.getElementById('dictionary-empty').hidden = entries.length > 0;
    document.getElementById('dictionary-summary').textContent = '显示 ' + entries.length + ' / ' + mapper.FUNCTIONS.length + ' 个基础功能码';
  }

  /**
   * 把示例或字典条目填进输入框，然后立即查询。
   *
   * 每次先恢复“未指定 MEI”，避免上一次选择 14 影响这次对基础功能码 43 的查询。
   * 字典位于页面下方，scroll 为 true 时滚回查询区；考虑到减少动画的系统设置，
   * 滚动使用 auto。示例按钮就在输入区旁边，不需要额外滚动。
   * @param {string|number} value 示例代码或批量文本。
   * @param {boolean} scroll 是否滚动到输入区。
   * @returns {void}
   */
  function loadExample(value, scroll = false) {
    ui.input.value = String(value);
    ui.mei.value = '';
    runTranslation();
    if (scroll) {
      ui.input.focus({ preventScroll: true });
      document.querySelector('.workspace').scrollIntoView({ behavior: 'auto', block: 'start' });
    }
  }

  /**
   * 提醒用户输入发生变化，防止复制到上一次查询的答案。
   *
   * 编辑过程不立即弹出格式错误，因为用户可能正在输入 0x 的后半部分。
   * 保留上一次卡片供对照，但明确标记尚未更新，并暂停复制与保存。
   * 重新查询或选择示例后，runTranslation 会恢复按钮和新的结果快照。
   * @returns {void}
   */
  function markResultsStale() {
    ui.status.textContent = '输入已修改，请点击“翻译功能码”更新结果。';
    ui.input.removeAttribute('aria-invalid');
    ui.copy.disabled = true;
    ui.download.disabled = true;
  }

  /**
   * 清空输入、MEI 选择和结果，并把光标放回输入框。
   *
   * 同时清掉内存里的结果数组，避免清空后仍能导出旧答案。空状态只展示引导文案，
   * 不把“用户主动清空”当成输入错误。字典的筛选条件保留，方便继续浏览。
   * @returns {void}
   */
  function clearQuery() {
    ui.input.value = '';
    ui.mei.value = '';
    ui.input.removeAttribute('aria-invalid');
    currentRows = [];
    ui.results.innerHTML = '<div class="empty-state"><span aria-hidden="true">{ ? }</span><h3>下一个功能码，是什么意思？</h3><p>输入一个数字，或点选下方字典中的条目。</p></div>';
    ui.status.textContent = '等待输入';
    ui.copy.disabled = true;
    ui.download.disabled = true;
    ui.input.focus();
  }

  /**
   * 在页面底部短暂显示操作反馈，并通过 role=status 提供无障碍通知。
   *
   * 连续操作时先取消旧计时器，让新提示有完整的显示时间；用 textContent 写入，
   * 即使提示中出现特殊符号，也只会当作文字显示。
   * @param {string} message 要展示的中文反馈。
   * @returns {void}
   */
  function notify(message) {
    window.clearTimeout(toastTimer);
    ui.toast.textContent = message;
    ui.toast.hidden = false;
    toastTimer = window.setTimeout(() => { ui.toast.hidden = true; }, 3000);
  }

  /**
   * 为本地文件页面提供旧式复制后备方案。
   *
   * 一些浏览器禁止 file:// 页面使用现代剪贴板接口。这里临时创建一个只读
   * 文本框，选中其内容后执行浏览器复制命令，随后立即移除并恢复原来焦点。
   * execCommand 已不推荐用于新功能，但可作为这类离线场景的兼容后备；
   * 必须检查返回值，失败时明确告知用户可用保存功能，不能假装复制成功。
   * @param {string} text 当前批次的纯文本。
   * @returns {boolean} 浏览器是否报告复制成功。
   */
  function fallbackCopy(text) {
    const previousFocus = document.activeElement;
    const temporary = document.createElement('textarea');
    temporary.value = text;
    temporary.readOnly = true;
    temporary.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(temporary);
    let copied = false;
    try {
      temporary.select();
      copied = document.execCommand('copy');
    } catch (_) {
      copied = false;
    } finally {
      temporary.remove();
      if (previousFocus && previousFocus.focus) previousFocus.focus({ preventScroll: true });
    }
    return copied;
  }

  /**
   * 复制当前已经完成查询的全部结果。
   *
   * 优先使用浏览器 Clipboard API；被权限或本地文件限制拒绝时，再使用后备方案。
   * 读取的是查询时保存的 currentRows，不是尚未提交的新输入。按钮被禁用时
   * 直接退出，避免脚本误调用导致旧结果被复制。两种方案均失败则给出操作提示。
   * @returns {Promise<void>} 剪贴板写入是异步操作，完成后再显示成功或失败提示。
   */
  async function copyResults() {
    if (ui.copy.disabled || !currentRows.length) return;
    const text = mapper.toPlainText(currentRows);
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (_) {
      copied = false;
    }
    if (!copied) copied = fallbackCopy(text);
    notify(copied ? '已复制全部翻译结果' : '浏览器未允许复制，请点击“保存”获取文本。');
  }

  /**
   * 将当前结果下载为 UTF-8 文本文件，不经过任何服务器。
   *
   * Blob 开头加入 BOM，让 Windows 记事本更容易正确识别中文。临时对象 URL
   * 只在本地浏览器内存中存在；触发下载后延迟释放，给浏览器留出读取时间。
   * 浏览器若设置了下载拦截，用户仍需按其设置允许保存，因此提示使用“已发起”。
   * @returns {void} 下载文件默认名为 modbus-function-codes.txt。
   */
  function downloadResults() {
    if (ui.download.disabled || !currentRows.length) return;
    const content = '\uFEFFModbus 功能码翻译结果\n\n' + mapper.toPlainText(currentRows);
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'modbus-function-codes.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('已发起保存，请查看浏览器下载列表。');
  }

  /**
   * 集中绑定页面事件，避免在每次重画结果或表格时重复监听。
   *
   * 表单提交阻止默认跳转，快捷键同样走表单提交流程；输入编辑只标记过期。
   * 字典和示例使用事件委托，通过 closest 找到按钮，点击按钮里的 span 也有效。
   * 分类按钮同步更新 aria-pressed，让键盘和辅助阅读器知道当前选择了哪类。
   * 所有数据仍由 mapper.js 处理，事件层只负责把用户动作连接起来。
   * @returns {void} 本函数仅在页面初始化时调用一次。
   */
  function bindEvents() {
    ui.form.addEventListener('submit', event => { event.preventDefault(); runTranslation(); });
    ui.input.addEventListener('input', markResultsStale);
    ui.input.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        ui.form.requestSubmit();
      }
    });
    ui.mei.addEventListener('change', () => { if (ui.input.value.trim()) runTranslation(); });
    document.getElementById('clear-button').addEventListener('click', clearQuery);
    document.querySelector('.examples').addEventListener('click', event => {
      const button = event.target.closest('[data-example]');
      if (button) loadExample(button.dataset.example);
    });
    ui.copy.addEventListener('click', copyResults);
    ui.download.addEventListener('click', downloadResults);
    ui.search.addEventListener('input', renderDictionary);
    ui.filters.addEventListener('click', event => {
      const button = event.target.closest('[data-category]');
      if (!button) return;
      activeCategory = button.dataset.category;
      ui.filters.querySelectorAll('[data-category]').forEach(item => {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      renderDictionary();
    });
    ui.body.addEventListener('click', event => {
      const button = event.target.closest('[data-code]');
      if (button) loadExample(button.dataset.code, true);
    });
  }

  document.getElementById('dictionary-total').textContent = mapper.FUNCTIONS.length;
  bindEvents();
  renderDictionary();
  runTranslation();
})();
