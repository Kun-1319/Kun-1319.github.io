---
layout: post
title: PikachuXSS href输出Writeup
date: "2026-12-10 10:40:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, xss, url-validation, web]
---

## 一、学习环境

- 靶机：PikachuXSS href输出（路由：`vul/xss/xss_03.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools与本地源码审阅工具

## 二、题目信息

- 平台：Pikachu
- 题型：Web，XSS href输出
- 请求方式与参数：GET，核心参数为message与submit
- 核心关注点：已用ENT_QUOTES实体编码但未对a标签href执行URL协议白名单校验
- 考点：URL协议语义边界、htmlspecialchars能力边界、parse_url白名单校验与控制字符规避

## 三、解题思路

本关进一步聚焦上一关遗留的复合上下文问题：页面邀请用户输入一个常用的网站URL地址，并在提交后生成一个可点击的超链接引导用户自己访问。源码已经非常规范地调用了`htmlspecialchars`并显式传入`ENT_QUOTES`，因此尖括号与双单引号均无法再逃逸出HTML属性边界，但链接的安全性依然存在致命缺口。

浏览器的文档渲染涉及多个串联的解析阶段：先由HTML解析器切分标签与属性并解码属性值中的字符实体，当用户点击`<a>`标签时再把解码后的完整字符串交给URL解析器处理协议方案与跳转目标。这意味着即便服务端用`ENT_QUOTES`彻底封锁了HTML词法逃逸，只要未校验URL自身的协议白名单（如`http`和`https`），输入仍然可以直接指向浏览器支持的可执行伪协议方案（例如脚本URI协议或特定数据URI）。另外，HTML解析器会在URL解析前自动还原字符实体，且URL解析器会忽略特定前导空白或控制字符，因此仅靠简单字符串前缀黑名单同样极易失效。

先输入合法`https://`地址与`www.baidu.com`观察页面的两个响应分支，再测试空参数提交以核查源码里的条件逻辑瑕疵。随后查看`vul/xss/xss_03.php`第20至32行确认`ENT_QUOTES`转义位置与URL验证缺失，并对比实体编码与协议白名单各自覆盖的解析层，最终设计以严格URL解析和协议白名单为核心的工程修复方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/xss/xss_03.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/xss/xss_03.php?message=https://example.com&submit=submit HTTP/1.1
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
Referer: http://192.168.216.129/vul/xss/xss_03.php
```

发送基线请求后返回HTTP状态码200，页面在表单下方生成`<a> 阁下自己输入的url还请自己点一下吧</a>`，其`href`属性值为`https://example.com`。若输入参数值为`www.baidu.com`，则仅输出调侃段落而不渲染超链接；若将`message`留空提交，响应竟然同时输出了提示段落和一个空的`<a>`超链接节点。

2、输入源与前置逻辑定位。源码第20至32行负责处理GET输入：第21行`if(empty($_GET["message"]))`输出提示文本后缺少`else`衔接，导致程序继续落入第24行的`if/else`判断并在空值场景下也生成了超链接标签。第29行对`$_GET["message"]`调用了`htmlspecialchars`并显式设置`ENT_QUOTES`，但整个文件从未调用`parse_url`、`filter_var`或任何协议白名单检查。

3、核心汇聚点白盒审计。汇聚点位于第30行拼装的`<a>`元素`href`属性。此处`ENT_QUOTES`已经正确解决了HTML属性定界逃逸，任何单引号、双引号和尖括号在原始响应中都会被转为实体。然而当浏览器执行点击导航时，HTML实体会先被还原，随后交给URL解析器评估协议前缀；在缺乏协议白名单约束的情况下，任何非`http`/`https`的伪协议地址都可以绕过HTML编码检查直接被浏览器识别为可执行导航目标。此外外链跳转也未添加`rel="noopener noreferrer"`属性，存在潜在的`opener`引用安全规范隐患。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照环境：本地隔离Pikachu靶场源码审计与解析层边界对照
基线载体：GET请求传递message作为超链接目标URL并经ENT_QUOTES编码
对照项1：合法HTTPS URL（message=https://example.com&submit=submit）
对照项1观测：HTTP状态码200，生成合法https超链接节点
对照项2：无协议域名文本（message=example.com&submit=submit）
对照项2观测：被浏览器解释为当前目录下的相对路径，提示输入缺乏规范协议校验
对照项3：含单引号与尖括号的无害诊断文本
对照项3观测：ENT_QUOTES已将特殊字符稳定编码为实体，无法闭合href属性或注入新标签
对照项4：留空message参数提交
对照项4观测：因第21行缺少else分支，同时输出提示文字与空href超链接
对照项5：检查代码是否限制URL协议为http或https
对照项5观测：完全无协议白名单验证，实体编码无法阻止URL解析阶段的非HTTP协议语义
响应观测指标：href实体化结果、空提交DOM节点、协议白名单缺失与rel属性配置
源码关键位置：vul/xss/xss_03.php第21至31行（含missing else逻辑瑕疵）
安全判定结论：HTML属性编码充分但URL协议校验缺失，存在复合上下文伪协议风险与空分支瑕疵
```

5、工程级修复与安全加固。在渲染`<a>`标签前引入严格的URL规范化与协议白名单校验：先剔除或拒绝前后空白及ASCII控制字符，再使用`parse_url`解析并确认`scheme`严格属于小写的`http`或`https`白名单，且`host`非空；只有校验通过后才把结果经`htmlspecialchars`（`ENT_QUOTES | ENT_HTML5`与`UTF-8`）编码写入双引号包裹的`href`属性，否则直接返回URL格式不合法提示而不生成链接。外链建议补充`rel="noopener noreferrer"`，修复第21行缺少`else`的逻辑瑕疵并配置严格CSP响应头。

6、修复后回归验证。修复后在测试环境分别验证合法`http://`和`https://`地址能正常渲染并跳转，确认不含协议的文本、含控制字符的变形字符串、非允许伪协议占位符以及空值提交均被服务端直接拦截并提示请输入有效网址，不会输出异常`<a>`节点。同时核查已输出链接使用双引号包裹并包含安全`rel`属性。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、以为加上`ENT_QUOTES`就是XSS防护的终点。

- 现象：代码审查时看到参数经过了`htmlspecialchars`加`ENT_QUOTES`，直接通过审核放行了`href`和`src`属性输出。
- 原因：忽视了HTML属性编码与URL协议解释器分属两个不同的解析阶段，前者完全不感知协议方案语义。
- 解决：建立按输出槽位审查的清单，凡是涉及`href`、`src`、`action`、`formaction`或`location`跳转的动态值一律强制叠加URL协议白名单。

2、采用简单大小写敏感黑名单过滤危险协议。

- 现象：开发尝试用`stripos`检查开头是否为某危险协议，结果遇到前导空白、换行制表控制字符或HTML数字字符引用时依然失效。
- 原因：浏览器HTML解析器会在属性解码阶段先还原实体，URL解析器又会修剪特定控制字符并忽略协议大小写。
- 解决：严禁对URL协议使用黑名单拦截，必须采用标准解析器严格限制协议只允许`http`和`https`白名单。

3、用`filter_var`配合`FILTER_VALIDATE_URL`时忽视历史边界差异。

- 现象：直接认为通过`FILTER_VALIDATE_URL`的URL就一定是安全的`http`或`https`外链。
- 原因：该过滤器默认不仅接受`http`与`https`，在部分配置和版本下还可能放行非预期的其他协议方案。
- 解决：在校验URL格式之外，必须显式调用`parse_url`提取`PHP_URL_SCHEME`并转为小写后确认严格等于`http`或`https`。

4、忽视第21行`empty`判断后缺少`else`引起的异常DOM输出。

- 现象：空提交时页面一边提醒用户没输网址，一边在旁边渲染出一个指向当前页面自身的空链接。
- 原因：第21行独立的`if`执行完没有`else`或提前结束分支，程序继续落入第24行的条件判断。
- 解决：重构表单验证为清晰的互斥`if / elseif / else`结构，并在失败或空值分支明确阻止继续生成链接节点。

## 六、问题与解答

**问：为什么HTML实体编码无法阻止`href`属性中危险伪协议的执行？**

答：HTML实体编码的作用仅仅是让尖括号和引号不再破坏HTML标签与属性语法，但合法的伪协议字符（例如冒号和英文字母）本身并不属于HTML特殊元字符，经过`htmlspecialchars`后依然保持原样。即便强行将其编码为数字字符引用，浏览器也会在点击导航前先完成HTML属性解码再交给URL解析器识别协议，从而绕开纯编码防护。

**问：除了`a`标签的`href`属性之外还有哪些常见HTML属性同样面临URL协议风险？**

答：所有会触发浏览器资源加载、表单提交或导航跳转的属性都需要执行协议白名单审查，典型代表包括`iframe`的`src`、`form`的`action`、按钮的`formaction`、`object`的`data`、`meta`的`refresh`以及样式里的`url()`函数。如果业务仅需要站内跳转，则应直接校验相对路径并拒绝包含协议冒号和双斜杠开头的外域地址。

**问：在限制URL协议白名单时为什么还要额外警惕双斜杠开头的协议相对URL？**

答：以`//`开头的协议相对地址没有显式`http:`或`https:`前缀，但浏览器会继承当前页面协议并将其解析为外部域名请求。如果业务预期是仅允许站内相对路径跳转，未拦住`//`或反斜杠变形就会引入开放重定向或外部资源引入风险，因此白名单校验必须结合业务是仅站内还是允许外链来精确设计。

**问：外链标签添加`rel="noopener noreferrer"`能解决什么额外风险？**

答：虽然现代浏览器对带`target="_blank"`的新开标签页已逐步默认按`noopener`行为处理，但显式声明`rel="noopener noreferrer"`能确保兼容性，阻止新开的外部页面通过`window.opener`引用反过来操作原窗口导航（反向Tabnabbing），同时避免向第三方站点泄漏带有敏感查询参数的`Referer`来源头。

**问：若业务支持用户输入站外链接除协议白名单外还应关注什么风险？**

答：即便严格限定了`http`与`https`协议，完全开放的外链渲染仍可能被利用作为钓鱼跳板或声誉背书（尤其在用户资料页、评论区或跳转接口中）。成熟产品通常会搭配域名风险库检查、显著的离开本站安全提示页或为第三方UGC外链自动追加`rel="nofollow ugc noopener noreferrer"`。

## 七、总结

- `htmlspecialchars`只保障HTML语法边界，不能阻止浏览器在URL解析阶段解释危险伪协议。
- 动态写入`href`、`action`、`formaction`等URL属性前必须先执行严格的`http`/`https`协议白名单校验。
- 验证协议时须警惕前导空白、控制字符、HTML字符实体还原及`FILTER_VALIDATE_URL`的宽泛放行。
- 先完成语义校验再做实体编码输出，并注意互斥分支设计以杜绝异常空链接生成。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPXSS防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
