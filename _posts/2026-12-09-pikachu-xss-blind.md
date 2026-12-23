---
layout: post
title: PikachuXSS盲打Writeup
date: "2026-12-09 11:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, xss, blind-xss, web]
---

## 一、学习环境

- 靶机：PikachuXSS盲打（路由：`vul/xss/xssblind/xss_blind.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools与本地源码审阅工具

## 二、题目信息

- 平台：Pikachu
- 题型：Web，XSS盲打
- 请求方式与参数：POST，核心参数为content、name与submit
- 核心关注点：前台仅入库并提示收到反馈，后台admin.php读取xssblind表直接渲染至表格单元格
- 考点：跨端盲打持久化链路、前台与后台信任域隔离、Cookie缺失保护属性与管理员权限风险

## 三、解题思路

本关模拟真实业务中常见的用户意见反馈或工单提交入口：普通访客在`xss_blind.php`填写看法与姓名并点击提交后，前端页面永远只返回一句静态感谢文案，完全不回显任何提交内容。而在另一端的管理后台`vul/xss/xssblind/admin.php`（需经`admin_login.php`登录），管理员查看意见列表时，系统才会将数据库`xssblind`表中的历史提交逐行渲染出来。这种提交端与触发端分离的持久化模型被称为XSS盲打。

盲打的本质依然是存储型XSS，其特殊性在于输出汇聚点位于提交者无权直接浏览的跨信任域界面（如运营工单台、审计后台或客服面板）。前台虽然调用了`escape`函数防止INSERT阶段发生SQL注入，但未执行输出编码约束；管理员后台`admin.php`在使用PHP heredoc语法渲染HTML表格行时，直接把`content`、`name`等字段插入`<td>`单元格。与此同时，`admin_login.php`下发的认证Cookie缺少`HttpOnly`、`Secure`和`SameSite`保护，且删除接口仍采用无CSRF防护的GET方式，使得高权限后台一旦解析到未转义输入便面临严重的会话与业务操作风险。

先在前台提交一条带唯一标识的普通反馈，确认响应体不包含输入回显并观察数据库入库行为。随后按白盒审计路径联动阅读`xss_blind.php`、`admin_login.php`、`admin.php`与`inc/function.php`中的认证函数，绘制完整的跨页面数据流向图。在本地靶场登录后核验管理员列表页的原始HTML与表格DOM结构，验证完毕后立即删除测试记录，并给出覆盖后台编码、Cookie加固与删除接口重构的修复方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/xss/xssblind/xss_blind.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
POST /vul/xss/xssblind/xss_blind.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml,application/xml;q=0.9
Accept-Language: zh-CN,zh;q=0.9
Accept-Encoding: gzip, deflate
Content-Type: application/x-www-form-urlencoded
Content-Length: 54
Origin: http://192.168.216.129
Connection: close
Cookie: PHPSESSID=sample_session_id
Referer: http://192.168.216.129/vul/xss/xssblind/xss_blind.php

content=sample_feedback&name=sample_user&submit=提交
```

前台提交基线反馈后返回HTTP状态码200，页面仅展示`谢谢参与，阁下的看法我们已经收到`静态提示，在DevTools元素面板与响应源码中均检索不到`sample_feedback`或`sample_user`。切换至后台`admin.php`完成登录后，才在意见列表表格的第三列与第四列看到上述诊断值被原样渲染在`<td>`标签内。

2、输入源与前置逻辑定位。前台`xss_blind.php`第25至36行在`content`非空时，对`content`与`name`分别调用`escape`执行SQL转义，连同服务器生成的`time`字符串一起插入`xssblind`表，成功后只追加固定感谢文本。后台`admin.php`第24至27行调用`check_xss_login`验证Cookie，同样在已引入`header.php`之后才执行无`exit`的`header`跳转。第32至36行通过GET参数`id`删除记录，全程无CSRF令牌与操作确认。

3、核心汇聚点白盒审计。真正的输出汇聚点位于`admin.php`第82至95行：执行`select * from xssblind`读取全部意见记录后，使用PHP heredoc块（`<<<A`）直接拼接`id`、`time`、`content`和`name`四个字段进HTML表格行。此处未对任何用户可控字段调用`htmlspecialchars`，甚至连`name`字段也与`content`一样处于完全裸露的HTML表格正文上下文。而`admin_login.php`第42至43行下发的`ant[uname]`和`ant[pw]`Cookie均未启用`HttpOnly`等安全标志，叠加后台高权限语义显著抬高了风险。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照环境：本地隔离Pikachu靶场前台提交与后台admin.php联合验证
基线载体：前台POST写入xssblind表，后台登录GET渲染意见列表表格
对照项1：前台提交普通反馈（content=sample_feedback&name=sample_user）
对照项1观测：前台响应无回显；后台表格td节点正常显示sample_feedback与sample_user
对照项2：前台在name字段填入含特殊尖括号占位符的无害诊断文本（验证非显眼字段）
对照项2观测：后台第90行同样原样输出未编码特殊字符，证实两个输入字段均存在渲染缺陷
对照项3：检查admin_login.php登录后下发的Set-Cookie属性
对照项3观测：ant[uname]与ant[pw]均未配置HttpOnly、Secure与SameSite
对照项4：检查后台admin.php删除链接方式
对照项4观测：采用GET携带id参数删除，缺少POST方法约束与CSRF令牌验证
对照项5：验证完毕后通过后台删除链接清理本次测试数据
对照项5观测：对应测试行从xssblind表中移除，后台恢复基线状态
响应观测指标：前台静态提示、后台表格原始HTML单元格、Set-Cookie安全属性
源码关键位置：xss_blind.php第25至36行、admin.php第82至95行heredoc渲染块
安全判定结论：跨端持久化存储型XSS，前台SQL转义无法保护后台HTML表格输出上下文
```

5、工程级修复与安全加固。前台数据库写入与后台删除均应改用预处理语句参数化查询，彻底取代手动字符串拼接SQL。后台`admin.php`在渲染`content`、`name`与`time`等全部动态字段时统一使用`htmlspecialchars`（指定`ENT_QUOTES | ENT_HTML5`与`UTF-8`），并对`id`强制转型为整数；理想情况下将管理后台迁移至默认开启自动转义的模板引擎和独立子域名。同时整改后台认证体系：采用服务端随机Session替代明文与哈希Cookie，启用`HttpOnly`、`Secure`、`SameSite=Strict`、将跳转鉴权前移并紧跟`exit`、把删除动作改为带CSRF令牌的POST接口并配置严格CSP策略。

6、修复后回归验证。修复后在前台的`content`与`name`字段分别提交含尖括号和引号的无害诊断文本，登录后台查看原始HTML源码确认所有表格单元格均已完成实体转义且DOM未产生任何意外标签。同时验证未登录直接请求`admin.php`返回干净的302跳转且不含数据表内容，GET方式删除请求失效并确认POST带令牌删除正常工作，最后清理全部诊断记录。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、只测试主表单输入框而漏掉姓名、备注等辅助字段。

- 现象：在排查意见反馈功能时仅验证了大段文本域`content`，忽略了旁边的单行输入框`name`或HTTP头日志字段。
- 原因：开发者往往只对主要内容字段加关注，实际上`admin.php`第89与90行对`content`和`name`采用了完全一致的无转义渲染。
- 解决：审计存储型与盲打链路时应建立全字段清单，包括所有表单项、下拉值乃至后台可能展示的`User-Agent`等元数据。

2、因提交后页面无变化而误判漏洞不存在。

- 现象：黑盒测试阶段提交诊断输入后只看到静态感谢提示，反复刷新前台页面无任何异常，便错误标为安全接口。
- 原因：盲打的输出汇聚点位于完全独立的后台系统或离线异步报表页面，前台响应永远不会呈现真实渲染结果。
- 解决：将盲打审计转为白盒数据流追踪，定位所有读取对应数据表（如`xssblind`）的后台、导出和邮件模板代码逐一核查。

3、误把前台的静态反馈提示当成已经做了数据过滤。

- 现象：由于提交时无论输入什么都返回同样的感谢文案，测试者误认为服务端已经丢弃或净化了异常内容。
- 原因：前台仅执行了入库成功状态判断而没有返回业务数据，实际上原始字符已经被完整写入数据库等待后台加载。
- 解决：通过白盒阅读数据库写入语句或受控查询后台测试列表，直接确认落库内容与渲染时的转义状态。

4、管理后台与公开前台共用同域且缺少权限与CSP隔离。

- 现象：一旦后台出现渲染遗漏，受影响范围直接跨越管理员高权限会话与同域所有Cookie资源。
- 原因：后台没有部署在独立安全域，也没有配置严格禁止外联与内联脚本的CSP响应头以及强健的Cookie属性。
- 解决：尽量将管理后台隔离至独立域名或内网访问控制域，配合独立会话Cookie、严格CSP与MFA显著压缩潜在爆发半径。

## 六、问题与解答

**问：为什么开发团队在编写管理后台页面时更容易遗漏XSS输出编码？**

答：很多团队在心智模型中把管理后台视为只有内部可信员工才能访问的安全区域，误以为后台展示数据风险较低而放松了模板审查。但后台恰恰是汇聚外部未信任工单、订单备注、实名申请和异常日志的核心节点，一旦把外部提交的数据直接拼进内部HTML表格，反而会精准打击权限最高的管理员账户。

**问：在企业安全测试中为什么禁止对未知公网盲打接口投递外联探测脚本？**

答：未知公网后台可能承载真实客户隐私与生产业务数据，投递外联脚本不仅可能触发不可控的跨站数据回传和合规风险，还会污染生产数据库甚至干扰正常运维工单处理。合规测试必须局限于已授权范围与可控靶场环境，优先借助源码审计定位数据流或在授权沙箱中验证无害占位文本。

**问：把管理后台迁移到独立子域名在防御盲打XSS方面能带来什么实质收益？**

答：独立子域名搭配未泛化域名属性的Cookie（不设置顶级父域`Domain`），可以借由浏览器同源策略和Cookie作用域限制，把潜在的前后台会话边界隔离开来。同时还方便针对管理员域单独配置更严格的CSP策略、更短的会话超时、网络访问白名单以及强多因素认证要求。

**问：审阅`admin.php`第82至95行的heredoc拼接语法时应关注哪些问题？**

答：PHP heredoc（`<<<A`）只是多行双引号字符串的语法糖，内部变量插值不会附带任何自动HTML转义语义，极易因为排版整齐而掩盖拼接风险。审计时应对所有在heredoc、双引号字符串及`echo`中直接插值的数据库数组元素保持高度警惕，统一要求预先经过编码或改用自动转义模板。

**问：前台意见反馈除了HTMLXSS外还应考虑哪些配套防护？**

答：面向匿名的意见或工单入口容易遭遇垃圾灌水、自动化脚本投递和超大文本存储冲击，工程上应同步落实字段长度上限、提交速率限制、风险触发式服务端验证码以及审计日志记录，确保数据层容量和后台客服运营队列不会因异常输入失控。

## 七、总结

- XSS盲打的实质是跨信任域的持久化存储型XSS，前台无回显不代表数据已无害化。
- 审计时必须追踪数据表全部消费者，包括管理后台表格、姓名等辅助字段以及异步导出模块。
- 管理后台的渲染风险往往高于公开前台，应落实默认输出编码、严格CSP与域名会话隔离。
- 后台认证Cookie必须启用`HttpOnly`、`Secure`和`SameSite`，删除等操作须改为带CSRF令牌的POST。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPXSS防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
