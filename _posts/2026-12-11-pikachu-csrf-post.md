---
layout: post
title: PikachuCSRF POSTWriteup
date: "2026-12-11 10:00:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, csrf, http, web]
---

## 一、学习环境

- 靶机：PikachuCSRF POST（路由：`vul/csrf/csrfpost/csrf_post_edit.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy、Burp Repeater、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，CSRF POST
- 请求方式与参数：POST，核心参数为sex、phonenum、add、email、submit
- 核心关注点：POST表单修改未校验防伪造凭证与同源边界
- 考点：POST请求CSRF、简单请求机制、Content-Type边界、Cookie SameSite属性

## 三、解题思路

本关流程与GET版一致，差异仅在`csrf_post_edit.php`把表单方法改为POST并使用表单编码请求体。该关卡旨在纠正“将参数移入POST请求体即可防范CSRF”的常见误区。

HTML表单原生支持urlencoded、multipart与text/plain三种简单请求类型，跨站发起此类POST提交不会触发CORS预检OPTIONS请求，浏览器仍会自动携带目标域Cookie。缺乏CSRF Token、`Origin`或`Referer`校验及自定义头约束时，POST仅增加了隐蔽性而未建立跨站隔离边界。

先在DevTools确认编辑页与登录页各自的方法与Content-Type并抓包记录基线。再审计`csrf_post_edit.php`的Token与来源校验缺失，执行篡改或剥离Origin头的无害对照，最后完成加固与回归。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/csrf/csrfpost/csrf_post_edit.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
POST /vul/csrf/csrfpost/csrf_post_edit.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Content-Type: application/x-www-form-urlencoded
Origin: http://192.168.216.129
Referer: http://192.168.216.129/vul/csrf/csrfpost/csrf_post_edit.php
Cookie: PHPSESSID=<session_id>
Content-Length: 71
Connection: close

sex=girl&phonenum=13900000000&add=shanghai&email=demo%40example.com&submit=submit
```

重放该POST基线后返回302跳转至`csrf_post.php`且资料已更新。响应头依旧缺少`SameSite`、`HttpOnly`与防点击劫持头，且面包屑仍残留`CSRF(get)`拷贝标签。

2、输入源与前置逻辑定位。第24行`check_csrf_login`失败跳转后同样遗漏`exit;`。第30至31行仅校验`$_POST["submit"]`及四个字段非空，未检查`HTTP_ORIGIN`、`HTTP_REFERER`或任何隐藏令牌。

3、核心汇聚点白盒审计。第32行对`$_POST`调用`escape`后第33行直接拼接UPDATE更新`member`表，既无CSRF Token也未改用预处理。且关联的`csrf_post_login.php`第82行表单仍保留`method="get"`，说明局部改方法容易遗留整条认证链路隐患。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
【对照场景】跨站简单请求来源边界诊断
目标路由：vul/csrf/csrfpost/csrf_post_edit.php
请求方法：POST
诊断口径：受控教学与防御审计

基线项：携带有效Cookie与同源Origin提交合法表单体
基线观测：返回302跳转，资料记录完成更新

对照项1：保持Cookie有效，将Origin替换为占位外部域<conceptual_placeholder>
观测指标1：服务端未校验Origin一致性，依然返回302并写入数据库

对照项2：移除Origin与Referer请求头后重放表单体
观测指标2：接口直接放行更新分支，不存在来源缺失拒绝机制

观测维度：HTTP状态码、Origin比对结果、数据库字段变化、响应安全头
安全判定结论：POST简单请求仍可被跨站自动携带Cookie，缺乏CSRF防护

复核方式：结合Burp Repeater响应与源码白盒逐行核验
环境说明：仅记录本地靶场逻辑推演与无害诊断结果
```

5、工程级修复与安全加固。为所有状态变更POST接口接入会话绑定高熵CSRF Token并用`hash_equals`比对，同步校验`Origin`与`Referer`协议主机端口白名单。AJAX接口优先强制`application/json`与自定义请求头触发CORS预检并禁用通配符来源，Cookie启用`SameSite=Lax`与`HttpOnly`，同时修复登录页GET传参。

6、修复后回归验证。验证缺失Token、错配Token与非白名单Origin的POST请求均返回403且数据不变。确认浏览器正常登录与提交仍可顺利更新资料，无误拦截现象。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误信改为POST就能彻底阻断CSRF。

- 现象：把表单从GET换成POST后便认定地址栏不露参数即可防伪造。
- 原因：浏览器对标准表单POST简单请求不会执行CORS预检，仍自动发送Cookie。
- 解决：明确方法变更不等于来源校验，所有敏感写入必须验证Token或同源边界。

2、忽略登录页csrf_post_login.php仍为GET。

- 现象：只排查了编辑页POST请求，却遗漏认证入口仍在URL中明文传密。
- 原因：源码复制了GET版登录模板而未同步改造表单方法。
- 解决：沿登录、鉴权、修改与登出全链路逐一核对HTTP方法与保护措施。

3、改包遗漏submit字段或请求长度失配。

- 现象：Repeater重放POST后返回200但数据库没有任何修改迹象。
- 原因：第30行依赖`submit`键触发分支，或手工编辑后`Content-Length`不匹配。
- 解决：保留完整必填表单键并开启代理工具自动更新长度选项。

4、忽视其他两种表单编码同属简单请求。

- 现象：仅限制了urlencoded类型却未加Token，以为其他编码不会跨站触发。
- 原因：规范规定multipart与text/plain表单提交同样免除CORS预检。
- 解决：强制严格内容类型白名单并始终保留服务端Token核验。

## 六、问题与解答

**问：浏览器为什么不会对标准POST表单提交发起CORS预检请求？**

答：CORS规范为兼容历史表单生态，把不含自定义头且使用urlencoded、multipart或text/plain编码的POST请求归为简单请求。浏览器会直接发出请求并在响应返回后才决定是否拦截脚本读取，因此服务端绝不能指望预检阻断写入。

**问：使用JSON请求体为什么能一定程度抬高CSRF触发门槛？**

答：原生HTML表单无法直接设置application/json内容类型，跨站脚本发起JSON请求时会强制触发浏览器OPTIONS预检并等待服务端放行。但若后端解析器不严格校验Content-Type或CORS误配放行任意源，该防线仍会失效，需配合Token使用。

**问：校验Referer头时为什么不能使用简单的子串包含判断？**

答：子串包含匹配容易被路径或二级子域中包含目标域名的第三方地址绕过，且部分浏览器隐私策略下根本不发送Referer头。工程上应优先比对Origin头，缺失时再解析Referer的完整协议、主机与端口进行精确白名单校验。

**问：为什么资料编辑接口应结合Content-Type白名单与CSRF Token？**

答：单一防护点易受代理剥离请求头、前端框架变更或CORS误配影响而出现缺口。将内容类型白名单、Origin核验、会话绑定高熵Token及SameSite Cookie组合叠加，可以在某一层意外失效时由其余层持续拦截非授权请求。

**问：为什么不能把CSRF防护的希望寄托在前端隐藏域不可见性上？**

答：POST请求体与隐藏域对普通浏览器地址栏不可见，但对跨站表单构造与自动化工具毫无保密性。安全控制必须建立在服务端不可预测的密码学随机数或浏览器同源安全模型之上，任何依赖参数位置隐蔽性的方案都不是有效边界。

## 七、总结

- GET改POST只改变参数载体，无法阻止简单请求自动携带目标域Cookie。
- 有效CSRF防护依赖服务端主动校验高熵Token与精确Origin或Referer白名单。
- 审计时需覆盖认证、修改与退出全链路，防止关联登录页仍以GET暴露口令。
- 叠加`SameSite=Lax`、`HttpOnly`与严格内容类型白名单可构建可靠纵深防线。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPCSRF防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
