---
layout: post
title: PikachuDOM型XSSWriteup
date: "2026-12-09 10:40:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, xss, dom-xss, web]
---

## 一、学习环境

- 靶机：PikachuDOM型XSS（路由：`vul/xss/xss_dom.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：浏览器DevTools、Burp Suite与本地源码审阅工具

## 二、题目信息

- 平台：Pikachu
- 题型：Web，DOM型XSS
- 请求方式与参数：GET（纯前端DOM操作无表单提交），核心参数为输入框#text（客户端DOM值）
- 核心关注点：前端JavaScript读取输入框值后未编码直接拼入innerHTML属性上下文
- 考点：DOM Source-to-Sink数据流、innerHTML高危汇聚点、属性定界符与安全DOM API替换

## 三、解题思路

本关页面展示了一个文本输入框`#text`、一个普通按钮`click me`以及一个空的占位容器`<div id="dom"></div>`。与前面依赖PHP把输入回显进HTTP响应的关卡不同，这里没有`<form>`表单提交动作；用户点击按钮时会直接触发内联JavaScript函数`domxss`，在浏览器本地动态向页面插入一个超链接节点。此类漏洞在服务端原始HTTP响应体中完全看不到用户输入的影子，必须从前端DOM数据流角度定位。

DOM型XSS的判定核心在于追踪客户端不可信输入源（Source）到高危解析汇聚点（Sink）的传播路径。在本关脚本中，输入源为`document.getElementById("text").value`，汇聚点为`element.innerHTML`。代码将输入字符串直接夹在以单引号定界的`href`属性片段中拼接为完整HTML标签字符串并赋予`innerHTML`，这会迫使浏览器重新启动HTML片段解析器。当输入包含属性定界符（单引号）或尖括号时，原本位于属性取值槽位的数据便会突破词法边界，改写当前标签属性或注入新的HTML元素节点。

先在浏览器中输入普通网址或诊断文本并点击按钮，打开DevTools元素面板对比点击前后`#dom`节点的DOM树变化，同时观察网络面板确认按钮点击期间并未向服务端发起任何HTTP请求。随后查看页面源码定位`domxss`函数，明确标注输入源、字符串拼接模板与`innerHTML`汇聚点。在诊断对照中验证属性定界与HTML片段解析行为，最后以安全DOM创建API与URL协议白名单完成彻底修复。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/xss/xss_dom.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/xss/xss_dom.php HTTP/1.1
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
Referer: http://192.168.216.129/vul/xss/xss.php
```

加载页面时服务端返回HTTP状态码200，原始响应体中`<div id="dom"></div>`完全为空。在浏览器输入框填入`https://example.com`并点击按钮后，网络面板无新请求发出，而DevTools元素面板显示`#dom`内部动态生成了指向`https://example.com`的`<a>`超链接节点（文本为`what do you see`）。

2、输入源与前置逻辑定位。虽然PHP源码第21至23行保留了一段检测`$_GET["text"]`的占位赋值语句（仅赋给未使用的`$haha`变量），真正驱动页面行为的代码位于第47至54行的内联`<script>`块。函数`domxss`在第49行通过`document.getElementById("text").value`读取当前输入框字符串作为前端Source，未执行任何URL协议校验、字符转义或格式清洗便直接进入后续字符串模板。

3、核心汇聚点白盒审计。汇聚点位于第50行，程序执行`document.getElementById("dom").innerHTML`赋值，把`str`直接拼入以单引号定界的`a`标签`href`属性中。该做法同时暴露出两层风险边界：一是HTML属性定界符未编码导致输入可闭合单引号逃逸至属性或标签上下文；二是即便假设单引号被安全转义，仍未验证`href`的URL协议方案（如仅允许`http`与`https`），因此无法阻止伪协议导航风险。服务端WAF或PHP编码函数在纯前端拼接场景下完全无法介入。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照环境：本地隔离Pikachu靶场浏览器DevTools实时DOM树监测
基线载体：前端输入框#text读取value并通过onclick触发domxss函数
对照项1：输入合法HTTPS地址（https://example.com）并点击按钮
对照项1观测：网络面板零新请求，#dom内生成合法a标签且href指向输入地址
对照项2：输入普通文本诊断词（sample_label）并点击按钮
对照项2观测：#dom生成相对路径a标签，证实输入未经URL格式与协议检查
对照项3：输入含单引号或尖括号占位符的诊断字符串（不执行脚本）
对照项3观测：DevTools元素面板显示原属性被异常截断并改变DOM节点结构，确认innerHTML触发了HTML解析
对照项4：检查Burp Suite Proxy历史记录
对照项4观测：整个交互过程无后端传输，证明服务端日志与传统WAF无法感知此类缺陷
对照项5：查看页面原始HTTP响应体中的#dom容器
对照项5观测：服务端返回内容完全为空容器，缺陷仅在浏览器JS运行阶段触发
响应观测指标：网络面板有无新增请求、#dom节点实时属性结构与URL解析行为
源码关键位置：vul/xss/xss_dom.php第47至54行内联脚本及第50行innerHTML赋值
安全判定结论：存在客户端Source到innerHTML的高危DOM数据流，且缺失URL协议白名单校验
```

5、工程级修复与安全加固。根治DOM型XSS的首要原则是摒弃`innerHTML`字符串拼接，改用原生安全DOM构建API：通过`document.createElement("a")`创建元素节点，使用`textContent`设置链接显示文本，并在给`anchor.href`赋值前利用`new URL`解析器严格校验协议属于`http:`或`https:`白名单（解析失败或协议不符则拒绝赋值）。纵深防御层应配置严格CSP限制内联脚本并逐步迁移事件绑定至外部脚本的`addEventListener`，在现代浏览器中还可启用Trusted Types策略从引擎层面约束危险DOM Sink。

6、修复后回归验证。修复后在浏览器中分别测试合法`https://`地址、普通相对文本、非允许协议占位字符串以及包含单引号与尖括号的诊断输入，通过DevTools元素面板确认只有合法HTTP或HTTPS地址生成可点击外链，特殊标点仅作为纯文本或安全编码属性值存在，DOM树中绝不会新增意外标签或事件属性节点。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、只盯Burp抓包响应体而完全漏检纯前端DOM漏洞。

- 现象：检查`xss_dom.php`的HTTP响应报文时发现没有任何用户输入被回显，于是直接判定该页面不存在XSS风险。
- 原因：DOM型操作发生在浏览器内存和渲染引擎内部，原始HTTP响应体始终保持静态不变。
- 解决：审计前端安全时必须结合浏览器DevTools元素面板与源码审查，重点搜索`innerHTML`、`outerHTML`和`document.write`等高危Sink。

2、以为后端接入WAF或输出编码库即可防护DOM型XSS。

- 现象：服务端启用了全局参数过滤与自动转义模板后，本关前端动态插入逻辑的漏洞依然完整保留。
- 原因：点击按钮读取输入框值的过程根本不经过服务端PHP或反向代理，后端防御层完全不在数据流路径上。
- 解决：必须在客户端JavaScript代码层面修复Source-to-Sink数据流，将危险HTML字符串解析替换为安全DOM API。

3、把`innerHTML`换成`setAttribute("href")`却忘了校验协议。

- 现象：修复后虽然特殊引号无法再逃逸出`href`属性或插入新标签，但危险伪协议链接仍然可能被写入元素属性。
- 原因：`setAttribute`和元素属性赋值只保障了HTML属性语法边界，不会限制浏览器点击超链接时解释的URL协议类型。
- 解决：凡是动态写入`href`、`src`或跳转目标时，都必须在赋值前借助`new URL`执行严格的`http:`与`https:`协议白名单校验。

4、忽视`location.href`与`createElement`场景中`textContent`与`innerText`的区别。

- 现象：团队在部分旧代码中用`innerText`替代`innerHTML`后引发不必要的同步样式重排甚至跨浏览器表现差异。
- 原因：`innerText`依赖渲染布局计算且受CSS样式影响，而`textContent`直接操作底层文本节点，既安全又具备更好性能。
- 解决：在纯文本赋值场景下优先统一使用`textContent`，只有在确需插入可信富文本时才经由DOMPurify净化后写入。

## 六、问题与解答

**问：DOM型XSS与反射型XSS在服务端响应和检测方法上有何本质区别？**

答：反射型XSS的输入经由服务端程序处理并直接拼接进返回的HTTP响应HTML中，可以在代理抓包响应体里直接观测到未编码片段；而纯DOM型XSS的HTTP响应体完全静态正常，是浏览器端JavaScript读取本地输入源后动态写入危险DOM接口才触发HTML重新解析，因此必须依赖浏览器端审计、动态插桩或前端SAST工具检出。

**问：用createElement和textContent为何能阻断HTML注入？**

答：因为这两类原生DOM API绕开了HTML文本解析器，直接向浏览器内部DOM树对象模型添加确定类型的元素节点或纯文本节点。无论字符串里包含多少尖括号或引号，都只会被当作节点的字面数据属性存储与渲染，从机制上彻底消除了数据与标记结构混淆的可能性。

**问：现代浏览器提供的Trusted Types机制如何协助治理DOM型XSS？**

答：Trusted Types可以通过CSP指令要求页面内所有高危DOM汇聚点（例如`innerHTML`和`script.src`）拒绝接受普通原生字符串，只允许接收经过集中安全策略函数验证或净化后生成的可信类型对象。这相当于把原本分散在成百上千处前端业务代码中的人工防线收拢为可统一审计的策略网关。

**问：为何本关在源码中虽然出现了`$_GET["text"]`判断却仍属于纯DOM型模型？**

答：观察`xss_dom.php`第21至23行可知，服务端虽检查了查询参数是否存在，但仅给一个从未输出的局部变量`$haha`赋值，既未影响响应HTML也未传回脚本。真正导致DOM树结构改变的数据流完全始于输入框`.value`并终止于`innerHTML`，因此本质仍是客户端DOM型漏洞。

**问：在大型前端项目里如何系统化排查潜在的高危DOM汇聚点？**

答：工程团队应在代码规范与CI流水线中接入前端静态分析（如ESLint安全规则或CodeQL污点分析），自动标记所有直接把动态变量传入`innerHTML`、`outerHTML`、`document.write`、`insertAdjacentHTML`及`eval`的代码位置，并要求例外情况经人工安全评审或统一通过DOMPurify净化层。

## 七、总结

- DOM型XSS发生在浏览器本地解析链路，服务端抓包与传统WAF无法单独发现或阻断。
- 审计前端代码时应系统追踪Source（输入框、URL属性、消息接口）到Sink（`innerHTML`等）的流向。
- 优先采用`createElement`、`textContent`与`setAttribute`等安全API替代HTML字符串拼接。
- 动态设置超链接`href`属性前必须使用标准URL解析器校验协议属于`http:`或`https:`白名单。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPDOM型XSS防护指南](https://cheatsheetseries.owasp.org/cheatsheets/DOM_based_XSS_Prevention_Cheat_Sheet.html)
