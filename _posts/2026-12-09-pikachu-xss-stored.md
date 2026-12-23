---
layout: post
title: Pikachu存储型XSSWriteup
date: "2026-12-09 10:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, xss, stored-xss, web]
---

## 一、学习环境

- 靶机：Pikachu存储型XSS（路由：`vul/xss/xss_stored.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools与本地源码审阅工具

## 二、题目信息

- 平台：Pikachu
- 题型：Web，存储型XSS
- 请求方式与参数：POST，核心参数为message、submit与删除参数id
- 核心关注点：入库前仅做SQL转义而读取message表渲染留言列表时未做HTML实体编码
- 考点：存储型XSS持久化链路、SQL转义与HTML编码边界混淆、GET删除无CSRF防护

## 三、解题思路

本关是一个公开留言板应用，用户在多行文本域`textarea`中输入留言内容并点击提交后，数据通过POST方式发送至`vul/xss/xss_stored.php`并持久化保存到MySQL的`message`表中。每次页面刷新都会重新查询该表的全部记录并依次渲染为留言列表，每条留言右侧附带一个删除链接。与仅影响当次响应的反射型不同，存储型问题会让所有后续访问该页面的浏览器反复解析受污染的数据记录。

存储型XSS最常见的研发误区是把数据库层的安全转义错误地当作全局无害化处理。源码在入库前调用了封装`mysqli_real_escape_string`的`escape`函数，其唯一职责是转义SQL字符串定界符与反斜杠，防止数据写入时破坏SQL语法树；转义字符在MySQL完成解析后并不会留在字段内容里，尖括号和引号仍以原始形式落库。随后页面读取`message`表并直接拼入`<p class="con">...</p>`HTML节点，缺少HTML实体编码。同时删除操作通过GET参数`id`直接触发状态变更且缺乏CSRF防护，进一步放大了业务侧安全隐患。

先在留言板提交一条普通诊断文本捕获POST入库请求与刷新后的HTML列表结构，同时记录删除链接的URL形式。随后白盒审阅`xss_stored.php`与`inc/mysql.inc.php`，区分`escape`函数的真实保护边界与HTML渲染阶段的编码空缺。在受控测试中验证特殊HTML元字符能否原样落库并原样回显，测试完毕及时清理诊断留言，并同步评估删除接口的请求方法、CSRF保护与重复输出瑕疵。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/xss/xss_stored.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
POST /vul/xss/xss_stored.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml,application/xml;q=0.9
Accept-Language: zh-CN,zh;q=0.9
Accept-Encoding: gzip, deflate
Content-Type: application/x-www-form-urlencoded
Content-Length: 33
Origin: http://192.168.216.129
Connection: close
Cookie: PHPSESSID=sample_session_id
Referer: http://192.168.216.129/vul/xss/xss_stored.php

message=sample_note&submit=submit
```

提交普通留言后页面返回HTTP状态码200，在`#show_message`容器内新增一条`<p class="con">sample_note</p>`节点以及一条携带记录编号参数的删除超链接。重新执行一次无表单数据的GET刷新请求，该条记录依然从数据库读出并稳定呈现在留言列表中，证明数据已完成服务端持久化。

2、输入源与前置逻辑定位。入库逻辑位于第23至30行：检查`$_POST`中存在非空`message`后调用`escape`执行SQL转义，并拼接INSERT语句将`$message`与当前时间`now()`写入`message`表的`content`与`time`列。删除逻辑位于第33至45行：检测GET参数`id`满足`is_numeric`后执行DELETE语句按主键删除，删除成功时通过输出内联JS跳转回当前页面。整段流程没有引入任何身份鉴权、CSRF令牌或内容长度与频次限制。

3、核心汇聚点白盒审计。核心输出汇聚点位于第80至84行：`select * from message`取出全表记录后，在`while`循环内直接输出`<p class="con">{$data["content"]}</p>`和删除链接，未对数据库字段`content`调用`htmlspecialchars`。值得注意的是第79行和第86行连续两次执行了`echo $html;`，属于典型的模板笔误，一旦`$html`写入数据库异常提示就会在页面重复渲染两遍。此外第36行虽然前置了`is_numeric`校验，但直接使用变量拼接SQL删除语句且仅依赖GET请求触发破坏性操作，不符合安全编码最佳实践。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照环境：本地隔离Pikachu靶场源码审计与数据库读写闭环对照
基线载体：POST提交message写入message表，随后GET刷新读取留言列表
对照项1：POST提交普通诊断留言（message=sample_note&submit=submit）
对照项1观测：HTTP状态码200，新留言写入message表并在后续GET刷新中持续出现
对照项2：POST提交含特殊引号与尖括号占位符的无害诊断文本
对照项2观测：mysqli_real_escape_string确保INSERT语句无SQL报错，但读取渲染时响应体原样输出未转义尖括号
对照项3：观察删除链接HTTP请求方式（GET携带id参数）
对照项3观测：无CSRF令牌且无需POST确认，直接访问对应id链接即执行记录删除
对照项4：检查第79行与第86行输出语句
对照项4观测：两处重复执行echo $html，一旦出现提示消息将被渲染两次
对照项5：测试完成后通过页面删除链接清理本次创建的诊断留言
对照项5观测：响应输出脚本跳转指令并回到留言板，诊断记录从列表移除
响应观测指标：刷新后持久化HTML节点、原始特殊字符是否转义、删除请求方法与数据库状态
源码关键位置：xss_stored.php第23至45行及第79至86行渲染循环
安全判定结论：SQL转义与HTML编码边界混淆导致持久化XSS，且删除操作存在CSRF与GET副作用缺陷
```

5、工程级修复与安全加固。数据库操作层应将INSERT和DELETE全部重构为`mysqli`或PDO预处理参数化查询，并把`escape`仅视作历史兼容手段而不再用于XSS防护。HTML渲染层必须在输出`$data["content"]`时调用`htmlspecialchars`（显式指定`ENT_QUOTES | ENT_HTML5`与`UTF-8`），并对输出到链接参数的`$data["id"]`做整数类型强制转换；若业务确需支持富文本格式，应使用基于白名单的成熟HTML净化库（如HTML Purifier）。删除接口改为POST方法并绑定高熵CSRF令牌与服务端权限检查，同时移除重复的`echo $html`语句并配置严格CSP响应头。

6、修复后回归验证。修复后向留言板提交包含尖括号和引号的无害诊断文本，刷新页面后核查原始HTML源码确认已全部实体化转义、DevTools元素面板仅呈现纯文本节点。随后尝试使用GET方式请求旧删除链接，确认记录不再被删除；使用带有效CSRF令牌的POST删除请求确认正常业务功能可用，最后清理测试数据保持环境整洁。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误信`mysqli_real_escape_string`能够同时防御XSS。

- 现象：在审计代码时看到写入数据库前已经调用了`escape`函数，便错误认为存入数据已经是安全字符串无需在输出时再处理。
- 原因：SQL转义仅面向数据库词法解释器，引号反斜杠在SQL解析完成入库后会被剥离，完全不会转义尖括号等HTML元字符。
- 解决：牢记每个解释器都有独立的安全编码规则：SQL用预处理绑定、HTML正文用实体编码、URL用协议白名单与URL编码。

2、在入库阶段做HTML实体编码导致多端数据污染。

- 现象：为了省事直接把`htmlspecialchars`的结果存进数据库，结果移动端API、导出CSV或邮件通知界面都直接显示出`&lt;`等原始实体符号。
- 原因：将单一展示层（HTML）的编码耦合到数据存储层，违背了按输出上下文编码的架构原则。
- 解决：数据库尽量保存经过业务合法性校验的原始规范数据，仅在渲染到具体视图（如Web HTML页面）时按目标上下文执行输出编码。

3、测试后未及时清理持久化诊断数据污染共享靶场。

- 现象：在留言板中留下的诊断标记每次打开页面都会持续渲染，干扰后续其他用例的基线观察。
- 原因：存储型问题的特点是数据跨会话持久化存在，与单次响应即消失的反射型测试不同。
- 解决：每次完成存储型对照验证后务必记录新增记录ID并及时删除清理，避免在公用测试环境遗留脏数据。

4、删除接口使用GET方法并依赖内联JS跳转。

- 现象：预加载脚本、浏览器插件或跨站图片请求可能意外触发留言删除，且第39行直接使用脚本跳转导致无JS环境下体验异常。
- 原因：GET在HTTP语义中应为安全且幂等的操作，用来执行`DELETE`破坏性语句违背协议规范并暴露CSRF风险。
- 解决：将删除操作重构为POST或DELETE方法，强制验证CSRF令牌与操作者权限，并在服务端通过标准HTTP状态码303重定向返回列表页。

## 六、问题与解答

**问：为什么说面向HTML编码应该放在输出阶段而不是入库阶段？**

答：同一份存储在数据库里的留言内容未来可能被Web网页、原生移动端App、小程序、PDF报表或JSON接口同时消费。如果在写入时强行转义为HTML实体，非HTML客户端就会把实体符号原样展示出来，或者二次转义出现双重乱码。遵循入库校验语义、出库匹配上下文编码的原则，既保证数据保真度又确保每类终端各司其职。

**问：为什么源码中针对删除`id`使用了`is_numeric`仍然建议换成预处理语句？**

答：虽然`is_numeric`能拦住多数常见非数字字符串，但它会放行科学计数法、前导符号或十六进制等边界形式（取决于PHP版本差异），且拼接SQL的做法本身脆弱易错，一旦后续开发者调整逻辑去掉校验就立刻演变成注入缺陷。使用参数化查询或显式整数转型`(int)`能从根本上固化类型与语法边界。

**问：当业务需求明确要求留言板支持加粗和超链接等富文本时该如何防御？**

答：纯实体编码会把合法格式标签也变成纯文本而破坏业务体验，此时应当引入经社区长期检验的白名单HTML净化器（如后端HTML Purifier或配合前端DOMPurify），严格限定允许的标签集合与属性集合（如仅允许安全协议的`href`），彻底剥离事件处理器属性、内联脚本与危险伪协议。

**问：为什么存储型XSS的整体风险等级通常高于单次触发的反射型XSS？**

答：反射型通常需要诱导受害者点击特定URL才能触发，而存储型一旦写入高访问量公共页面或管理后台，所有正常浏览该页面的用户无需任何额外交互就会自动加载并解析受污染节点，影响范围呈持久化与一对多扩散特征，且更容易对高权限会话造成连带冲击。

**问：注释中提到删除口可能存在SQL注入提示时审计者应如何客观验证？**

答：审计必须以实际代码和运行时行为为准而不是盲从作者彩蛋注释。查阅`xss_stored.php`第33行可见入口已强制要求`is_numeric($_GET["id"])`，同时在当前数据库字符集与PHP版本下核查该校验是否阻断非数字语法字符，客观区分历史残留注释、低风险设计瑕疵与真实可利用漏洞。

## 七、总结

- SQL转义只保护数据库查询边界，完全不能阻止存储型XSS在HTML渲染阶段爆发。
- 数据层应采用参数化查询保真存储，HTML展示层则在输出瞬间按上下文精准执行实体编码。
- 富文本场景禁止手写黑名单正则，应选用成熟的白名单HTML净化库并搭配严格CSP策略。
- 状态变更操作（如删除留言）必须改用POST或DELETE方法，严禁使用无CSRF防护的GET链接。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPXSS防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
