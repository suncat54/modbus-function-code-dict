/*
 * Modbus 功能码字典映射器 · 核心代码
 *
 * 【先用大白话说清楚原理】
 * 你可以把这个文件当成一本小词典：左边是数字，右边是它代表的操作。
 * 比如收到 3，程序就在词典里找到 Read Holding Registers（读取保持寄存器）。
 * 程序先检查输入是不是完整的整数，再把十进制或带 0x 的十六进制统一成数字，
 * 最后查字典。遇到 0x83 这样的异常响应，会先去掉最高位，查回原功能码 3；
 * 具体为什么出错，要看响应里另外的“异常码”字节，单凭功能码无法知道。
 *
 * 【怎么用】
 * 普通使用：双击同文件夹里的 index.html，输入 3、0x03 或一组功能码即可。
 * 在网页代码里：ModbusMapper.lookupCode(3)。
 * 在 Node.js 里：const mapper = require('./mapper.js'); mapper.lookupCode('0x03');
 * 批量查询：mapper.translateText('3, 0x06, 16, 0x83')。
 * 功能码 43 需要更具体的含义时：mapper.lookupCode(43, { meiType: 14 })。
 * 本文件不联网、不访问串口、不向任何设备发送读写命令。
 *
 * 映射依据：MODBUS Application Protocol Specification V1.1b3（2012-04-26），
 * 第 5、6、7 节及附录 A。规范地址也记录在 README.md 中。
 */

(function exposeMapper(root, factory) {
  'use strict';
  // 同一份查表代码既能被浏览器直接加载，也能被 Node.js 的 require 加载。
  // 浏览器没有 module 对象，因此把公开接口放在 window.ModbusMapper 上。
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ModbusMapper = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createMapper() {
  'use strict';

  // 只记录规范中已定义的 19 个公共基础功能码；43/13、43/14 是同一基础码的 MEI 类型。
  // category 仅供界面筛选，不用于判断设备是否实际支持该功能。
  // serialOnly 标记规范明确限定为 Serial Line only 的功能。
  const FUNCTIONS = Object.freeze([
    { code: 1, name: 'Read Coils', chinese: '读取线圈', category: 'read', object: '线圈 · 1 bit', serialOnly: false, description: '读取一组连续线圈的开关状态，结果为 0 或 1。' },
    { code: 2, name: 'Read Discrete Inputs', chinese: '读取离散输入', category: 'read', object: '离散输入 · 1 bit', serialOnly: false, description: '读取一组连续离散输入的状态，例如传感器的开关信号。' },
    { code: 3, name: 'Read Holding Registers', chinese: '读取保持寄存器', category: 'read', object: '保持寄存器 · 16 bit', serialOnly: false, description: '读取一组连续的保持寄存器，常用于查看设备参数或运行数据。' },
    { code: 4, name: 'Read Input Registers', chinese: '读取输入寄存器', category: 'read', object: '输入寄存器 · 16 bit', serialOnly: false, description: '读取一组连续的输入寄存器，常用于查看采集到的测量值。' },
    { code: 5, name: 'Write Single Coil', chinese: '写入单个线圈', category: 'write', object: '线圈 · 1 bit', serialOnly: false, description: '将一个线圈设置为开或关，对应写入值 0xFF00 或 0x0000。' },
    { code: 6, name: 'Write Single Register', chinese: '写入单个寄存器', category: 'write', object: '保持寄存器 · 16 bit', serialOnly: false, description: '向一个保持寄存器写入一个 16 位数值。' },
    { code: 7, name: 'Read Exception Status', chinese: '读取异常状态', category: 'diagnostic', object: '8 个异常状态位', serialOnly: true, description: '读取设备的 8 个异常状态位；这是普通功能码 7，与高位为 1 的异常响应不同。' },
    { code: 8, name: 'Diagnostics', chinese: '诊断', category: 'diagnostic', object: '诊断子功能', serialOnly: true, description: '执行通信诊断；具体操作由诊断子功能码决定，本工具只翻译基础功能码。' },
    { code: 11, name: 'Get Comm Event Counter', chinese: '获取通信事件计数器', category: 'diagnostic', object: '通信状态与事件计数', serialOnly: true, description: '读取设备的通信状态字和通信事件计数。' },
    { code: 12, name: 'Get Comm Event Log', chinese: '获取通信事件日志', category: 'diagnostic', object: '通信事件日志', serialOnly: true, description: '读取通信状态、事件计数、消息计数和事件日志。' },
    { code: 15, name: 'Write Multiple Coils', chinese: '写入多个线圈', category: 'write', object: '线圈 · 1 bit', serialOnly: false, description: '一次设置一组连续线圈的开关状态。' },
    { code: 16, name: 'Write Multiple Registers', chinese: '写入多个寄存器', category: 'write', object: '保持寄存器 · 16 bit', serialOnly: false, description: '一次向一组连续的保持寄存器写入数值。' },
    { code: 17, name: 'Report Server ID', chinese: '报告服务器标识', category: 'diagnostic', object: '设备标识与运行状态', serialOnly: true, description: '读取设备标识、运行指示状态和附加信息；旧资料中也常称 Report Slave ID。' },
    { code: 20, name: 'Read File Record', chinese: '读取文件记录', category: 'read', object: '文件记录', serialOnly: false, description: '按文件号、记录号和记录长度读取文件记录数据。' },
    { code: 21, name: 'Write File Record', chinese: '写入文件记录', category: 'write', object: '文件记录', serialOnly: false, description: '将数据写入指定文件中的记录。' },
    { code: 22, name: 'Mask Write Register', chinese: '掩码写入寄存器', category: 'write', object: '保持寄存器 · 16 bit', serialOnly: false, description: '使用 AND 掩码和 OR 掩码修改一个保持寄存器中的指定比特。' },
    { code: 23, name: 'Read/Write Multiple Registers', chinese: '读写多个寄存器', category: 'write', object: '保持寄存器 · 16 bit', serialOnly: false, description: '在一次事务中先写入、再读取保持寄存器，可指定不同的读写区间。' },
    { code: 24, name: 'Read FIFO Queue', chinese: '读取 FIFO 队列', category: 'read', object: '先进先出队列', serialOnly: false, description: '读取指定 FIFO 队列中的寄存器数据及队列计数。' },
    { code: 43, name: 'Encapsulated Interface Transport', chinese: '封装接口传输', category: 'other', object: 'MEI 封装接口', serialOnly: false, description: '封装其他接口的数据；MEI 类型 13 为 CANopen 通用引用，14 为读取设备标识。' }
  ].map(Object.freeze));

  const BY_CODE = new Map(FUNCTIONS.map(entry => [entry.code, entry]));
  const RESERVED_CODES = new Set([9, 10, 13, 14, 41, 42, 90, 91, 125, 126, 127]);
  const CATEGORIES = Object.freeze({ read: '读取', write: '写入 / 读写', diagnostic: '诊断', other: '其他' });
  const MAX_BATCH = 100;
  const MAX_INPUT_LENGTH = 4096;

  /**
   * 将一个字节格式化成统一的十六进制显示。
   *
   * 为什么单独写：同一个数可能出现在结果卡片、字典、导出文本里。统一在这里
   * 补足两位并使用大写字母，可以保证 3 始终显示为 0x03，15 始终显示为 0x0F。
   * 这个函数只做显示，不负责推断输入的进制；传入文本前应先调用 parseCode。
   *
   * @param {number} value 已经转换成数字的整数，范围 0 至 255。
   * @returns {string} 带 0x 前缀、至少两位的十六进制文本。
   * @throws {RangeError} 传入非整数、负数或超过一个字节的数时抛出。
   * @example formatHex(3) // '0x03'
   */
  function formatHex(value) {
    if (!Number.isInteger(value) || value < 0 || value > 255) {
      throw new RangeError('十六进制显示只接受 0–255 的整数。');
    }
    return '0x' + value.toString(16).toUpperCase().padStart(2, '0');
  }

  /**
   * 严格检查并解析一个功能码，阻止“只读到一半”的误识别。
   *
   * 处理步骤：先检查类型并去掉首尾空格；以 0x 或 0X 开头的文本按十六进制
   * 处理，其他文本必须全部由十进制数字组成。正则检查通过后才调用 Number。
   * 不能直接使用 parseInt('3abc')，因为它会错误地得到 3。这里也拒绝小数、
   * 负数、科学计数法文本以及 true、null 等会被 JavaScript 自动转换的值。
   * 最后检查范围：功能码是一个字节，0 无效，所以只接受 1 至 255。
   * 注意 128 在字节范围内，但去掉异常标志后得到无效的 0，lookupCode 会再拒绝它。
   *
   * @param {string|number} input 单个功能码，例如 3、'03'、'0x03'。
   * @returns {{value:number, hex:string, binary:string, radix:number, original:string}}
   *   value 是统一的数值；hex 和 binary 供显示；radix 表示文本原本使用的进制。
   * @throws {TypeError|RangeError} 格式不完整、类型不合适或数值越界时抛出中文错误。
   */
  function parseCode(input) {
    if (typeof input !== 'string' && typeof input !== 'number') {
      throw new TypeError('请输入整数功能码，例如 3 或 0x03。');
    }
    const original = String(input).trim();
    if (!original) throw new TypeError('请输入至少一个功能码。');
    const isHex = /^0x[0-9a-f]+$/i.test(original);
    if (!isHex && !/^\d+$/.test(original)) {
      throw new TypeError('格式无效：只接受十进制整数或带 0x 前缀的十六进制整数。');
    }
    const value = Number(original);
    if (!Number.isSafeInteger(value) || value < 1 || value > 255) {
      throw new RangeError('功能码范围为 1–255；0 不是有效功能码。');
    }
    return Object.freeze({ value, hex: formatHex(value), binary: value.toString(2).padStart(8, '0'), radix: isHex ? 16 : 10, original });
  }

  /**
   * 查询一个功能码，并解释异常响应、保留码及用户自定义码。
   *
   * 核心流程：
   * 1. parseCode 先保证输入合法。数值达到 128 表示最高位为 1，即异常响应标志。
   * 2. 用 value & 0x7F 清除最高位，取得原始请求的功能码。例如 0x83 -> 0x03。
   * 3. 在 BY_CODE 中查基础功能。没有查到时，按规范区分用户自定义、明确保留、
   *    本字典未分配三种情况，绝不会编造一个设备厂商的私有含义。
   * 4. 只有基础功能码为 43 且没有异常标志时，才用 meiType 进一步解释封装接口。
   *    异常响应中并不含有正常的 MEI 负载，因此不能拿选择框去推断其 MEI 类型。
   * 5. 返回新对象，不改动共享字典。isException 只说明响应形式，不代表异常原因；
   *    异常原因必须另外读取异常码字节。
   *
   * @param {string|number} input 单个十进制或十六进制功能码。
   * @param {{meiType?: number|null}} options 可选参数，MEI 类型只接受 13 或 14。
   * @returns {object} 含 code、baseCode、name、chinese、description、status、
   *   isException 等字段的结果；status 可为 known、custom、reserved、unassigned。
   * @throws {Error} 输入不合法，或选择了当前工具未支持的 MEI 类型时抛出。
   */
  function lookupCode(input, options = {}) {
    const parsed = parseCode(input);
    const isException = parsed.value >= 128;
    const baseCode = parsed.value & 0x7F;
    if (baseCode === 0) throw new RangeError('0x80 还原后是无效功能码 0，不能映射为有效请求。');
    const entry = BY_CODE.get(baseCode);
    let details;
    if (entry) {
      details = { ...entry, status: 'known' };
    } else if ((baseCode >= 65 && baseCode <= 72) || (baseCode >= 100 && baseCode <= 110)) {
      details = { name: 'User-Defined Function', chinese: '用户自定义功能', category: 'other', object: '由设备厂商定义', status: 'custom', description: '位于用户自定义功能码区间，具体操作请查看设备厂商的协议手册。' };
    } else if (RESERVED_CODES.has(baseCode)) {
      details = { name: 'Reserved Function Code', chinese: '保留功能码', category: 'other', object: '规范保留', status: 'reserved', description: 'V1.1b3 附录 A 明确保留的功能码，本工具不为它指定公共功能名称。' };
    } else {
      details = { name: 'Unassigned Public Function Code', chinese: '未分配的公共功能码', category: 'other', object: '当前字典未定义', status: 'unassigned', description: '本工具依据的 V1.1b3 规范未定义该公共功能码的操作，请结合设备手册确认。' };
    }
    let meiType = null;
    if (baseCode === 43 && !isException && options.meiType != null) {
      meiType = options.meiType;
      if (meiType === 13) {
        details = { ...details, name: 'CANopen General Reference', chinese: 'CANopen 通用引用', description: '功能码 43 搭配 MEI 类型 13（0x0D），封装 CANopen 通用引用请求与响应。' };
      } else if (meiType === 14) {
        details = { ...details, name: 'Read Device Identification', chinese: '读取设备标识', description: '功能码 43 搭配 MEI 类型 14（0x0E），读取厂商、产品代码和版本等设备标识。' };
      } else {
        throw new RangeError('本工具只支持 MEI 类型 13 或 14；不指定时查询基础功能码 43。');
      }
    }
    return Object.freeze({ ...details, code: parsed.value, hex: parsed.hex, binary: parsed.binary, original: parsed.original, radix: parsed.radix, baseCode, baseHex: formatHex(baseCode), isException, meiType, categoryLabel: CATEGORIES[details.category], transport: details.serialOnly ? '仅串行链路' : '通用应用层' });
  }

  /**
   * 把一段输入拆成多个功能码，并逐项保留成功或失败的结果。
   *
   * 支持英文/中文逗号、分号、顿号以及空格、换行、制表符。空的分隔片段会忽略，
   * 但完全没有功能码时会返回一条明确错误。比如 '3, abc, 16' 会产生三条结果：
   * 第一条和第三条正常翻译，第二条说明格式错误，便于用户一次修正多个输入。
   * 为避免大段粘贴卡住界面，最多接受 4096 字符和 100 个功能码；超过限制时
   * 整批返回错误，不会静默丢掉后面的输入。重复值和输入顺序都保留。
   *
   * @param {string} text 用户输入框的完整内容。
   * @param {{meiType?: number|null}} options 传给 lookupCode 的查询选项。
   * @returns {Array<object>} 每项含 ok、input；成功项含 result，失败项含 error。
   *   用户输入错误会作为数据返回，调用方无需为普通输入错误再写 try/catch。
   */
  function translateText(text, options = {}) {
    if (typeof text !== 'string') return [{ ok: false, input: '', error: '请输入文本形式的功能码。' }];
    if (text.length > MAX_INPUT_LENGTH) return [{ ok: false, input: '', error: '输入内容过长，请控制在 4096 个字符以内。' }];
    const tokens = text.trim().split(/[\s,，;；、]+/u).filter(Boolean);
    if (!tokens.length) return [{ ok: false, input: '', error: '请输入至少一个功能码，例如 3 或 0x03。' }];
    if (tokens.length > MAX_BATCH) return [{ ok: false, input: '', error: '每批最多查询 100 个功能码，请分批输入。' }];
    return tokens.map(input => {
      try { return { ok: true, input, result: lookupCode(input, options) }; }
      catch (error) { return { ok: false, input, error: error.message }; }
    });
  }

  /**
   * 按关键词和分类筛选完整字典。
   *
   * 名称搜索不区分英文大小写，中文按包含关系匹配。数字会与十进制功能码、
   * 完整十六进制文本做精确数值匹配，避免搜索 3 时误出现 23、43。
   * 返回一个新的数组，界面重新绘制时不会修改原字典。
   *
   * @param {string} query 搜索词，可为 '保持'、'Holding'、'3' 或 '0x03'。
   * @param {string} category all、read、write、diagnostic 或 other。
   * @returns {Array<object>} 保持功能码升序的字典条目。
   */
  function searchDictionary(query = '', category = 'all') {
    const keyword = String(query).trim().toLowerCase();
    const numeric = /^\d+$/.test(keyword) || /^0x[0-9a-f]+$/i.test(keyword);
    return FUNCTIONS.filter(entry => {
      if (category !== 'all' && entry.category !== category) return false;
      if (!keyword) return true;
      if (numeric) return Number(keyword) === entry.code;
      return [entry.name, entry.chinese, entry.description, entry.object, entry.code === 17 ? 'Report Slave ID' : ''].join(' ').toLowerCase().includes(keyword);
    });
  }

  /**
   * 将当前批次转成适合复制或保存的纯文本。
   *
   * 复制和下载共用本函数，确保两处得到完全相同的信息。每项保留原输入、
   * 十六进制值、中英文名称和用途；异常响应另外标出还原的请求功能码，
   * 并提醒用户异常原因需要查看异常码字节。错误项也保留，便于一起记录。
   *
   * @param {Array<object>} rows translateText 返回的结果数组。
   * @returns {string} 用空行分隔各条目的文本，不含任何 HTML 标签。
   */
  function toPlainText(rows) {
    return rows.map(row => {
      if (!row.ok) return (row.input || '空输入') + ' → 输入错误：' + row.error;
      const result = row.result;
      const lines = [result.original + ' → ' + result.name + '（' + result.chinese + '）', '十进制：' + result.code + ' | 十六进制：' + result.hex + ' | 二进制：' + result.binary, '用途：' + result.description];
      if (result.meiType !== null) lines.push('MEI 类型：' + result.meiType + '（' + formatHex(result.meiType) + '）');
      if (result.isException) lines.push('异常响应；原请求功能码：' + result.baseCode + '（' + result.baseHex + '）。具体原因需查看响应中的异常码字节。');
      if (result.status === 'known') lines.push('适用范围：' + result.transport);
      return lines.join('\n');
    }).join('\n\n');
  }

  return Object.freeze({ FUNCTIONS, CATEGORIES, MAX_BATCH, parseCode, formatHex, lookupCode, translateText, searchDictionary, toPlainText });
});
