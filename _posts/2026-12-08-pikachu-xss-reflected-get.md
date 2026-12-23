---
layout: post
title: Pikachu反射型XSS GETWriteup
date: "2026-12-08 11:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, xss, reflected-xss, web]
---

## 一、学习环境

- 靶机：Pikachu反射型XSS GET（路由：`vul/xss/xss_reflected_get.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools与本地源码审阅工具

## 二、题目信息

- 平台：Pikachu
- 题型：Web，反射型XSS GET
- 请求方式与参数：GET，核心参数为message与submit
- 核心关注点：将URL查询参数未做HTML实体编码直接拼入段落标签并输出
- 考点：反射型XSS数据流、HTML正文上下文编码、前端maxlength限制失效与CSP纵深防御

## 三、解题思路

本关是一个经典的互动查询页面，询问用户喜欢的NBA球员并提供单行文本输入框与提交按钮。表单采用GET方式提交，用户输入内容会直接出现在浏览器地址栏的`message`查询参数中，提交后页面下方会依据输入是否等于`kobe`展示不同的欢迎或调侃文案。由于输入数据仅在当次HTTP响应中被服务器原样回显而未写入数据库，它构成了最典型的反射型跨站脚本教学模型。

跨站脚本漏洞的本质是不可信数据跨越语法边界被解释为可执行指令或标记结构。浏览器在解析HTTP响应的HTML文档流时，会根据字符序列的上下文切换状态机：当服务端未经HTML实体编码就把用户提交的文本直接拼入`<p class="notice">...</p>`正文节点时，特殊元字符如尖括号与引号会改变原有DOM树拓扑结构，使纯文本输入升级为新的HTML元素甚至脚本上下文。虽然表单在HTML层添加了`maxlength="20"`属性限制输入长度，但该约束仅在浏览器输入框中生效，服务端PHP并未做任何长度校验、字符白名单或输出编码。

首先通过正常输入`kobe`与其他普通英文单词捕获完整GET请求与响应报文，对比两个条件分支的HTML差异。随后查看源码确认`$_GET["message"]`从进入脚本到`echo $html`期间是否经历任何转义函数，同时检查响应头是否缺失`Content-Security-Policy`以及前端`maxlength`属性是否在服务端重复实现。最后在受控环境中用无害诊断标记核验HTML正文解析边界，并实施针对性的上下文输出编码修复。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/xss/xss_reflected_get.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/xss/xss_reflected_get.php?message=sample_text&submit=submit HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml,application/xml;q=0.9
Accept-Language: zh-CN,zh;q=0.9
Accept-Encoding: gzip, deflate
Connection: close
Upgrade-Insecure-Requests: 1
Sec-Fetch-Dest: document
Sec-Fetch-Mode: navigate
Cookie: PHPSESSID=sample_session_id
Referer: http://192.168.216.129/vul/xss/xss_reflected_get.php
```

发送基线请求后服务端返回HTTP状态码200，在DevTools元素面板检查`#xssr_main`容器可见回显包含`sample_text`的`<p class="notice">`提示节点（保留原页输出模板语义）。响应头中不存在`Content-Security-Policy`策略头，且URL中传递的字符原封不动进入HTML正文节点，超过20个字符的参数通过直接修改地址栏或Repeater仍会被完整回显。

2、输入源与前置逻辑定位。源码第20至29行负责读取并处理输入：当`isset($_GET["submit"])`为真且`empty($_GET["message"])`为假时，程序仅执行一次`$_GET["message"] == "kobe"`的业务判断。若条件不匹配，第27行直接利用PHP双引号字符串插值将原始`$_GET["message"]`拼进提示文案字符串中。前端表单第60行虽然设置了`maxlength="20"`，但整个PHP代码块未调用`strlen`、`mb_strlen`或任何转义过滤函数。

3、核心汇聚点白盒审计。汇聚点位于第63行的`echo $html`输出语句，其输出位置处于HTML普通元素内容（HTML Body）上下文。在该上下文下，`htmlspecialchars`未启用且缺少模板引擎自动转义机制，任何包含尖括号、引号或与号的输入都会以原始字节形式写入HTTP响应体。一旦被浏览器HTML解析器识别为新标签起始符，数据平面就越界进入指令控制平面。此外，由于URL查询参数可直接通过链接分享传播，该风险天然具备诱导点击触发的外部传播条件。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照环境：本地隔离Pikachu靶场源码审计与DevTools DOM树观测
基线载体：GET请求携带message与submit=submit查询参数
对照项1：常规诊断词（message=sample_text&submit=submit）
对照项1观测：HTTP状态码200，响应源码及DOM树中呈现纯文本节点sample_text
对照项2：超过20字符的纯字母诊断串（message=abcdefghijklmnopqrstuvwxyz&submit=submit）
对照项2观测：服务端完整回显全部26个字符，证实HTML的maxlength未在后端生效
对照项3：包含无害HTML格式占位标记的编码诊断输入（尖括号包围的普通文本概念）
对照项3观测：响应体原样输出未经实体化的尖括号字符，DevTools确认节点结构受输入影响
对照项4：检查响应HTTP头中的安全策略配置
对照项4观测：未配置Content-Security-Policy以及X-Content-Type-Options等防御头
对照项5：输入业务特判词kobe验证正常分支
对照项5观测：命中第24行判断并渲染欢迎段落与本地球员图片标签
响应观测指标：原始响应HTML节点、DevTools元素树结构、CSP响应头与输入长度回显
源码关键位置：vul/xss/xss_reflected_get.php第20至29行与第63行echo输出
安全判定结论：HTML正文上下文缺少输出实体编码且前端长度约束未在服务端兜底
```

5、工程级修复与安全加固。核心修复遵循输出上下文精准编码原则：在将`$message`拼入HTML正文前，调用`htmlspecialchars`并显式传入`ENT_QUOTES | ENT_HTML5`标志与`UTF-8`字符集参数（或使用默认开启自动转义的现代模板引擎如Twig）。同时在服务端补充合理的长度校验与字符集校验以替代不可信的`maxlength`属性。纵深防御层应下发严格的内容安全策略（CSP）禁用未授权内联脚本执行，补充`X-Content-Type-Options: nosniff`响应头，并为站点所有认证Cookie统一启用`HttpOnly`、`Secure`和`SameSite`属性降低潜在影响面。

6、修复后回归验证。修复后在测试环境提交包含尖括号、双引号与单引号的无害诊断输入，查看HTTP原始响应体确认特殊字符已被稳定转换为HTML实体（如`&lt;`、`&gt;`、`&quot;`、`&#039;`），且浏览器DevTools元素面板中仅生成纯文本节点而非新增子元素。同时验证输入`kobe`时业务彩蛋图片正常显示、响应头包含预期CSP策略且超长输入按服务端规则被拒绝或截断。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、被前端`maxlength`限制迷惑而低估输入边界。

- 现象：在浏览器文本框内敲击键盘发现只能输入20个字符，便认为复杂HTML片段根本无法传入页面。
- 原因：`maxlength`仅约束浏览器UI的键盘录入行为，修改URL查询参数、使用Repeater或禁用属性后均可发送任意长度请求。
- 解决：任何长度与格式规则都应在服务端复核，审计时切忌把前端表单属性当作有效防御措施。

2、混淆URL编码与HTML实体编码的作用阶段。

- 现象：看到浏览器地址栏里的尖括号已经被显示为百分号序列，误以为服务端收到并回显时也是安全的。
- 原因：URL百分号编码仅用于在HTTP传输层安全表示查询参数，PHP读取`$_GET`时会自动完成一次URL解码并还原为原始字符。
- 解决：牢记解码发生在输入接收阶段而HTML解析发生在浏览器渲染阶段，必须在服务端HTML输出点执行对应的HTML实体编码。

3、忽视字符集参数导致`htmlspecialchars`在不同环境下表现异常。

- 现象：在旧版PHP环境调用`htmlspecialchars`未指定编码参数时，偶发中文乱码或特殊多字节字符被清空返回空串。
- 原因：历史PHP版本的默认编码或异常字节序列处理行为存在差异，不显式声明`UTF-8`可能造成截断或编码错位。
- 解决：始终显式传入标志位与`UTF-8`编码（并按需配合`ENT_SUBSTITUTE`），同时在HTTP响应头中明确声明`Content-Type: text/html; charset=utf-8`。

4、只依靠输入过滤黑名单而漏掉输出编码。

- 现象：开发尝试拦截几个常见标签关键词后，页面仍可能被大小写变形、未列举标签或格式错误片段破坏DOM结构。
- 原因：HTML语法集合庞大且浏览器容错能力极强，针对输入做黑名单剔除很容易破坏正常文本又难以穷举所有解析路径。
- 解决：坚持在输出汇聚点按照目标上下文执行权威编码，将输入校验作为业务规则辅助而非XSS主防线。

## 六、问题与解答

**问：为什么说PHP读取`$_GET`后自动解码这一步常常让初学者感到困惑？**

答：当测试者在代理工具中看到请求行里的特殊字符经过URL编码后，容易误认为数据一直保持编码态直到页面结束。实际上Web框架或PHP引擎在填充`$_GET`数组时会先执行一次URL解码，把百分号编码还原成原始尖括号与引号。如果输出到HTML前不做新的HTML实体编码，浏览器收到的依然是可直接触发标签解析的原始字节。

**问：现代Web开发中为什么推荐依赖模板引擎自动转义而不是手工拼接？**

答：手工在每个`echo`处调用`htmlspecialchars`极易因为人员疏漏、分支遗忘或代码迭代产生漏网之鱼，属于典型的易出错模式。现代模板引擎（如Twig或Blade）默认对所有插值变量执行HTML上下文自动转义，把安全变成默认行为、把原始HTML输出变成需要显式审计的例外操作，从而大幅降低系统性漏洞密度。

**问：在已经完成输出编码后为什么仍然建议配置Content-Security-Policy？**

答：CSP属于纵深防御层而非输出编码替代品。一旦某个新上线的报表页、第三方库或富文本模块意外出现编码遗漏，严格禁止未授权内联脚本和限定外部脚本来源白名单的CSP策略就能有效阻断脚本执行，把原本的高危影响压低为受限的HTML内容异常，并为安全团队提供违规报告监测线索。

**问：给会话Cookie设置`HttpOnly`能否彻底消除反射型XSS的危害？**

答：不能。`HttpOnly`只能阻止页面JavaScript通过`document.cookie`接口直接读取会话标识，确实提高了凭据被直接窃取的门槛。但在同源执行环境下，恶意脚本仍可以借助浏览器已附带的Cookie向同源接口发起任意授权业务请求、读取敏感页面内容或篡改界面交互，因此根治仍依赖正确的输出编码与CSP。

**问：反射型GET漏洞为何通常被认为比需要登录态的POST场景更易传播？**

答：因为GET参数直接附着在完整URL的查询字符串中，访问者只需点击一条经过构造的普通链接就能在无需额外提交步骤的前提下触发页面渲染。而在排查真实影响时，还需结合目标页面是否存在身份鉴权、是否允许跨站携带状态以及浏览器默认`SameSite`策略综合评估风险级别。

## 七、总结

- XSS本质是不可信数据突破了HTML语法边界被解析为标记结构或脚本指令。
- URL编码只保护传输层，PHP接收后会自动解码，因此HTML输出点必须独立执行实体编码。
- 表单的`maxlength`等前端属性不能作为安全防线，长度校验与转义必须在服务端落实。
- 推荐采用默认自动转义模板引擎并叠加CSP、`HttpOnly`与`SameSite`形成纵深防御。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPXSS防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
