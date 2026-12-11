# Modbus 功能码字典映射器 · day2

把数字功能码翻译成中英文名称和用途，例如：

**3 → Read Holding Registers（读取保持寄存器）**

## 直接使用

1. 双击本文件夹中的 **index.html**，使用 Edge、Chrome、Firefox 等现代浏览器打开。
2. 输入功能码，点击 **翻译功能码**，或按 **Ctrl + Enter**（Mac 为 Command + Enter）。
3. 可复制全部结果，或保存为中文文本文件。

不需要安装 Python、Node.js 或其他依赖，不需要联网或启动服务器。请将本文件夹中的 HTML、JS、CSS 文件放在一起。

## 输入示例

| 输入 | 结果 |
| --- | --- |
| 3 或 0x03 | Read Holding Registers · 读取保持寄存器 |
| 6 | Write Single Register · 写入单个寄存器 |
| 16 或 0x10 | Write Multiple Registers · 写入多个寄存器 |
| 0x83 或 131 | 功能码 3 的异常响应；具体失败原因需要另看异常码字节 |
| 43 或 0x2B | Encapsulated Interface Transport · 封装接口传输 |
| 43，MEI 下拉框选 14 | Read Device Identification · 读取设备标识 |
| 65 | 用户自定义功能，需要查设备厂商的手册 |
| 3, 0x06, 16, 0x83 | 依次查询多个功能码 |

纯数字始终按十进制解释，因此 **10** 和 **0x10** 是两个不同功能码。支持英文/中文逗号、分号、顿号、空格和换行；单批最多 100 项。无效格式和越界数值会明确报错，不会把 3abc 当成 3。

下方字典可以按功能分类、数字、中英文名称搜索。点击名称或右侧箭头可直接查询。功能码为 43 时，可使用 MEI 类型下拉框查看 13 / 0x0D 和 14 / 0x0E 的具体含义。独立输入 14 表示基础功能码 14，不表示 MEI 14。

## 运行原理

可以把程序想成一本以数字为页码的小词典。程序先检查你输入的内容是不是完整整数，把十进制和十六进制统一成数字，再查找对应的名称。遇到异常响应，先去掉最高位的 0x80，找出原请求的功能码。界面负责显示、搜索、复制和下载，核心字典负责解析和映射。

所有核心函数都写有详细中文注释，解释了输入、返回值、处理步骤、边界情况和这么写的原因。代码文件顶部也有大白话版说明。

## 文件说明

| 文件 | 用途 |
| --- | --- |
| index.html | 工具入口，双击打开 |
| mapper.js | 核心字典、解析、异常响应识别、批量查询、搜索、纯文本导出 |
| app.js | 网页按钮、结果展示、剪贴板与下载交互 |
| styles.css | 离线样式和窄屏布局 |
| test-mapper.cjs | 核心逻辑自动检查，普通使用无需运行 |
| README.md | 本说明文件 |

如果浏览器限制本地文件的剪贴板权限，程序会尝试兼容复制；仍失败时可使用 **保存**。下载文件为带 BOM 的 UTF-8 文本，便于 Windows 记事本识别中文。

## 作为代码使用（可选）

如果电脑已经安装 Node.js，可以直接调用核心代码：

    const mapper = require('./mapper.js');
    console.log(mapper.lookupCode(3).name);
    // Read Holding Registers

    console.log(mapper.lookupCode('0x83').baseCode);
    // 3

    console.log(mapper.lookupCode(43, { meiType: 14 }).name);
    // Read Device Identification

    console.log(mapper.toPlainText(mapper.translateText('3, 6, 0x83')));

运行自动检查：

    npm test
    # 或
    node --test test-mapper.cjs

## 映射依据与范围

依据 Modbus Organization 的 **MODBUS Application Protocol Specification V1.1b3，2012-04-26**，第 5、6、7 节及附录 A。官方文档地址：

    https://www.modbus.org/file/secure/modbusprotocolspecification.pdf

本工具收录该规范的 19 个公共基础功能码，并对功能码 43 的 MEI 类型 13、14 提供解释。用户自定义区间为 65–72 和 100–110；保留码按附录 A 单独标明。设备是否支持某个功能取决于设备本身。

这是离线功能码解释工具，不是 Modbus 主站，不连接设备，也不会发送实际读写命令。不解析寄存器地址、CRC、设备数据或完整报文；功能码 8 的诊断子功能和异常码字节不在本次查询范围内。

## 许可

本项目基于 [MIT License](LICENSE) 开源，可自由使用、修改与再分发。
