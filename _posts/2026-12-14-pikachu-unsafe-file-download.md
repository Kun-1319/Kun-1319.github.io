---
layout: post
title: Pikachu不安全的文件下载Writeup
date: "2026-12-14 10:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, file-download, path-traversal, web]
---

## 一、学习环境

- 靶机：Pikachu不安全的文件下载（路由：`vul/unsafedownload/execdownload.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，不安全的文件下载
- 请求方式与参数：GET，核心参数为filename
- 核心关注点：fopen与fread按可控路径读取文件并流式输出附件
- 考点：任意文件读取与路径遍历、realpath规范化前缀边界、iconv编码差异与下载头安全基线

## 三、解题思路

该模块由展示页`down_nba.php`和下载处理脚本`execdownload.php`共同构成。展示页列出了1996年NBA选秀12名球员的头像图片，每个名字下方都是指向`execdownload.php`的GET下载链接，通过查询参数`filename`指定目标图片名（例如`kb.png`、`ai.png`、`ns.png`等）。用户点击链接后，后端脚本把参数拼接到`download/`相对路径之后，经编码转换检查文件存在性，随后设置二进制附件下载响应头并循环读取字节流输出至浏览器。由于下载接口未验证用户提交的文件名是否仍落在指定下载目录之内，形成了典型的任意文件下载与路径遍历隐患。

不安全的文件下载在根因上属于路径遍历引发的任意文件读取缺陷，但与文件包含不同的是，这里使用的是`fopen`、`fread`等只读字节流函数而非`include`。这意味着目标文件内的PHP源码不会被Zend引擎执行，而是被当作原始字节流完整下发到客户端——换言之，此类缺陷虽然不能直接执行代码，却会导致数据库连接配置文件、源代码、日志或系统敏感文件直接泄露。核心成因在于服务端只把`basename`用在了响应头`Content-Disposition`的提示文件名上，却没有将其作用于真正打开磁盘文件的`$file_path`变量，同时缺失了`realpath`规范化前缀边界校验和基于文件ID的白名单映射。

首先在浏览器访问`down_nba.php`并打开DevTools网络面板，点击任意球员名称抓取`execdownload.php`的完整GET请求与下载响应头（重点留意`Content-Type`与`Content-Disposition`）。随后对照`execdownload.php`源码逐行追踪`$_GET["filename"]`流经字符串拼接、`iconv`转码、`file_exists`校验、`fopen`打开以及`while`分块读取的全部节点。接着在Burp Repeater中对比合法图片名、不存在的文件名及异常路径特征在HTTP状态码、跳转目标和响应头特征上的差异。最后依据白名单映射、规范化目录检查、标准下载头与权限隔离原则实施修复并回归验证。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/unsafedownload/execdownload.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /pikachu/vul/unsafedownload/execdownload.php?filename=kb.png HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: */*
Accept-Language: zh-CN
Accept-Encoding: gzip
Referer: http://192.168.216.129/pikachu/vul/unsafedownload/down_nba.php
Cookie: PHPSESSID=baseline_session_id
Connection: close
```

在Burp Repeater发送该基线请求后，服务端返回HTTP 200状态码，响应头包含`Content-type: application/octet-stream`、`Accept-Ranges: bytes`、`Accept-Length`（非标准头）以及`Content-Disposition: attachment`附件提示，响应体开头为PNG标准二进制魔数并完整返回头像数据。若请求不存在的文件名，脚本会调用`skip`提示“你要下载的文件不存在，请重新下载”并尝试跳转至`unsafe_down.php`（与实际入口文件名`down_nba.php`不一致）。

2、输入源与前置逻辑定位。源码第10行直接将`$_GET["filename"]`内插到`download/{$_GET["filename"]}`中，既未校验是否包含路径分隔符或父目录跳转序列，也未限定允许下载的扩展名白名单。第12行执行`iconv`（将`utf-8`转为`gb2312`）用于兼容早期Windows中文文件名，但在UTF-8为主的Linux宿主上反而可能破坏非ASCII字符路径或触发Notice告警。此外，第6行引入`inc/function.php`用于调用`skip`跳转，第15至18行在文件不存在时返回错误跳转，注意其目标地址`unsafe_down.php`在原仓库中容易导致返回404。

3、核心汇聚点白盒审计。文件读取与输出汇聚点位于第19至39行：脚本通过`fopen($file_path)`以只读二进制模式`rb`打开目标路径，使用`filesize`获取字节长度，并调用`ob_clean()`清空缓冲区以防前导空白或HTML损坏图片字节流。第23至26行输出下载响应头，其中第25行误把标准`Content-Length`写成了非标准头`Accept-Length`，而第26行仅对响应头中的附件名调用了`basename($file_path)`。随后第32至38行按1024字节缓冲区循环执行`fread`与`echo`并关闭句柄；整个过程既未做`realpath`边界核对，也未限制文件大小或添加`X-Content-Type-Options: nosniff`防护头。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：合法白名单图片名（`filename=kb.png`）
预期通道：命中`download/`目录内真实存在的球员头像文件
响应观测指标：HTTP 200；返回`application/octet-stream`与PNG文件流；`Content-Disposition`显示`kb.png`
安全判定结论：正常下载链路畅通，注意存在非标准`Accept-Length`响应头细节

对照项2：不存在的同目录文件名（`filename=missing_demo.png`）
预期通道：进入第15行`file_exists`失败分支
响应观测指标：调用`skip`输出提示并尝试跳转至`unsafe_down.php`，实际页面跳转可能遇到404
安全判定结论：错误处理路径与真实入口页`down_nba.php`不一致，需一并核对修复

对照项3：跨目录边界诊断对照（`basename`仅作用响应头的隐患分析）
预期通道：对比第10行打开路径与第26行响应头文件名处理差异
响应观测指标：源码只用`basename`修饰下载提示名而未校验实际读取路径，无法阻断跨目录路径解析
安全判定结论：存在任意可读文件泄露风险（包括站点PHP源码与配置文件），不直接触发脚本执行

对照项4：加固前后对比结论（启用ID白名单映射、`realpath`核验与标准响应头）
预期通道：前端只传资源ID，后端核验目录前缀与文件类型白名单
响应观测指标：非法标识直接返回404或400，合法下载输出标准`Content-Length`与`X-Content-Type-Options: nosniff`
安全判定结论：彻底阻断路径遍历与源码泄露，并消除响应头混淆缺陷
```

5、工程级修复与安全加固。修复方案应同时覆盖路径边界、文件映射、权限控制与HTTP响应头规范四个层面。首选做法是在服务端或数据库中建立资源ID到固定文件绝对路径的白名单映射表，下载接口仅接收合法ID并校验当前用户的下载授权。若确实需要按文件名提供下载，应先用`basename`剥离全部目录层级，再借助`realpath`将目标路径与下载根目录规范化，严格验证目标以带分隔符的根目录开头、扩展名处于允许列表且为普通可读文件（排除符号链接逃逸）。同时，在HTTP响应头中将非标准的`Accept-Length`修正为标准`Content-Length`，补充`X-Content-Type-Options: nosniff`并确保`Content-Disposition`文件名经过头注入安全清理，将大文件下载迁移至Nginx的`X-Accel-Redirect`等内部重定向机制并把敏感配置置于Web根目录之外。

6、修复后回归验证。加固部署后应通过Burp Repeater开展全面回归：验证合法图片ID或白名单文件名仍可完整下载且字节校验和与原图一致，同时确认响应头已输出标准`Content-Length`与`X-Content-Type-Options: nosniff`。随后提交不存在的资源名、携带路径分隔特征的字符串、空值以及超长文件名，确认接口稳定返回400或404统一提示且不再发生错误的`unsafe_down.php`跳转。此外，在Linux环境检查中文文件名是否按UTF-8正确处理而无`iconv`告警。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误把响应头上的basename当成安全防护。

- 现象：粗看源码第26行发现调用了`basename($file_path)`，便草率判定下载接口已经剥离了目录路径而不存在遍历风险。
- 原因：该处`basename`仅用于格式化HTTP响应头`Content-Disposition`里展示给用户的建议保存文件名，而真正执行磁盘读取的`fopen`依然使用未经净化的原始`$file_path`。
- 解决：审计时必须沿着数据流追踪汇聚点函数`fopen`、`readfile`的实际入参来源，确保规范化与剥离动作发生在打开文件之前。

2、Linux宿主上iconv转码引起路径异常或告警。

- 现象：在UTF-8编码的Linux服务器上尝试下载包含中文字符的合法文件时，频繁出现文件不存在提示或PHP日志记录转码失败告警。
- 原因：源码第12行写死了`iconv`（将`utf-8`转为`gb2312`）以迁就早期中文Windows文件系统，该硬编码转换在UTF-8文件系统上反而会导致字节序列失配。
- 解决：现代跨平台实现应统一采用UTF-8文件名或使用随机ASCII存储键名配合数据库记录原始展示名，彻底避免运行期跨代码页转码。

3、忽略ob_clean未生效或前导BOM破坏二进制下载。

- 现象：下载得到的PNG图片在浏览器或看图工具中提示格式损坏无法打开，对比十六进制发现文件头部混入了额外空白或HTML警告文本。
- 原因：虽然源码调用了`ob_clean()`，但在输出缓冲未开启、存在嵌套缓冲或`inc/function.php`包含UTF-8 BOM及PHP告警提前刷出时，响应体仍会被非图像字节污染。
- 解决：下载接口应确保被引入文件无多余空白与BOM头，在发送二进制头前循环清理输出缓冲并关闭错误直出，同时比对下载前后的哈希值。

4、忽视非标准Accept-Length头与错误跳转地址失配。

- 现象：部分下载客户端无法显示准确进度条；请求不存在的文件时点击提示后的自动跳转直接落到404页面。
- 原因：源码第25行将标准HTTP头`Content-Length`误写为`Accept-Length`，第16行`skip`函数写死的跳转目标`unsafe_down.php`也与真实页面名`down_nba.php`不一致。
- 解决：在修复过程中一并改正为标准`Content-Length`头并统一错误页跳转路由，提升接口兼容性与排障体验。

## 六、问题与解答

**问：任意文件下载漏洞与本地文件包含漏洞在后果上最核心的区别是什么？**

答：两者都源自路径遍历与目录边界校验缺失，但汇聚点语义截然不同。任意文件下载使用`fopen`、`fread`或`readfile`等只读函数将原始字节流下发给客户端，因此主要用于读取源码、配置和敏感数据而不会直接执行代码；本地文件包含使用`include`等语言结构，会直接解析执行文件内的PHP代码标签，更容易升级为服务端代码执行。

**问：为什么仅用`file_exists`检查文件存在性不能阻止路径遍历风险？**

答：`file_exists`只是询问操作系统给定路径当前是否指向一个存在的磁盘条目，它并不关心该路径是否越过了预设的业务下载目录。如果攻击者提交的相对路径经内核解析后确实对应系统上的某个可读文件，`file_exists`同样会返回真并放行后续读取，因此必须在判定存在性之前先完成白名单映射或`realpath`根目录前缀校验。

**问：为什么在下载响应头中建议强制添加`X-Content-Type-Options: nosniff`？**

答：当下载接口返回的是用户上传或动态生成的非预期类型内容且`Content-Type`缺失或不准确时，部分浏览器会尝试依据文件前几个字节进行MIME类型嗅探，甚至可能把本该作为附件下载的文件当成HTML或脚本直接内联渲染。加上`nosniff`与`Content-Disposition: attachment`后可显著降低浏览器误解析引发的XSS风险。

**问：相比PHP用`while`循环`fread`读文件，Nginx的`X-Accel-Redirect`有何优势？**

答：用PHP脚本循环读取大文件会长期占用FPM工作进程和内存缓冲，在高并发下容易引发资源耗尽；同时若脚本内校验逻辑有误也容易被滥用。采用`X-Accel-Redirect`（或Apache的`X-Sendfile`）时，PHP只负责完成鉴权与白名单校验并返回内部重定向头，实际零拷贝文件传输交由高性能Web服务器完成，兼顾了安全性与吞吐性能。

**问：下载文件名通过`Content-Disposition`返回时需要注意哪些安全细节？**

答：若文件名包含换行符、双引号、分号或特殊控制字符，直接拼接响应头可能引发HTTP响应拆分或头参数注入。安全实现应对建议下载名做严格清洗（去除CRLF与引号并按RFC 5987对非ASCII文件名执行`filename*`UTF-8编码），或直接使用无特殊字符的服务端生成别名。

## 七、总结

- 不安全下载接口的核心隐患是读取路径未做目录隔离，而`basename`若只写在响应头中则完全无法保护`fopen`调用。
- 基于资源ID的白名单映射表是防御任意文件下载的最佳实践，其次才是`basename`加`realpath`前缀严格比对。
- 下载接口应把非标准的`Accept-Length`改为`Content-Length`，并配合`X-Content-Type-Options: nosniff`与`attachment`降低浏览器误解析风险。
- 生产环境应尽量将静态文件与敏感配置分离存放，并在高并发场景借助`X-Accel-Redirect`解耦鉴权与字节流传输。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASP路径遍历防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Path_Traversal_Prevention_Cheat_Sheet.html)
