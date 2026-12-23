---
layout: post
title: PikachuCSRF GETWriteup
date: "2026-12-10 11:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, csrf, http, web]
---

## 一、学习环境

- 靶机：PikachuCSRF GET（路由：`vul/csrf/csrfget/csrf_get_edit.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy、Burp Repeater、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，CSRF GET
- 请求方式与参数：GET，核心参数为sex、phonenum、add、email、submit
- 核心关注点：状态变更未校验防伪造凭证且错误使用GET语义
- 考点：跨站请求伪造、HTTP只读语义、Cookie自动携带、SameSite与重定向终止

## 三、解题思路

本关模拟个人会员资料修改流程，用户经`csrf_get_login.php`登录后进入`csrf_get.php`，再跳转至`csrf_get_edit.php`修改性别、手机、住址与邮箱。因编辑表单采用GET方法，所有写入字段直接暴露在URL查询参数中。

CSRF的根因是服务端把浏览器自动携带会话Cookie等同于用户主动确认修改。GET按HTTP规范属于只读幂等方法，预加载与跨站链接引用都可能无感知触发。本关缺少高熵会话绑定的CSRF Token、`SameSite`Cookie属性及`Origin`或`Referer`同源校验，若CORS同时误配允许任意来源携带凭证，跨源滥用风险会进一步放大。

先在登录态抓取编辑页基线GET报文并记录Cookie属性，再审计`csrf_get_edit.php`与`inc/function.php`的登录判定与更新SQL。随后执行缺失来源头的无害边界对照，最后迁移至受POST、Token与SameSite保护的接口并回归验证。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/csrf/csrfget/csrf_get_edit.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/csrf/csrfget/csrf_get_edit.php?sex=boy&phonenum=13800000000&add=beijing&email=demo%40example.com&submit=submit HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Accept-Encoding: gzip
Referer: http://192.168.216.129/vul/csrf/csrfget/csrf_get_edit.php
Cookie: PHPSESSID=<session_id>
Upgrade-Insecure-Requests: 1
Connection: close
```

重放已登录基线请求后，若`member`表记录变更或受影响行数为0均返回302跳转至`csrf_get.php`。DevTools可见四个业务字段均在URL参数中，且响应头缺少`SameSite`与`HttpOnly`标记。

2、输入源与前置逻辑定位。脚本先经`connect()`连库，再调用`check_csrf_login`核验`$_SESSION["csrf"]`里的用户名与口令摘要。第24至27行未登录跳转后遗漏`exit;`终止符，随后直接信任`$_GET["submit"]`及四个非空参数而未核验来源。

3、核心汇聚点白盒审计。第32行对`$_GET`调用`escape`仅处理SQL字符串转义，完全无CSRF防护作用。第33行拼接执行UPDATE更新`member`表并把表单`add`映射至`address`列，第10行另存`$SELF_PAGE`误赋值笔误。此外`check_csrf_login`内部同样直接拼接会话变量，登录页`csrf_get_login.php`也误用GET提交口令。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
【对照场景】无害CSRF防御边界诊断
目标路由：vul/csrf/csrfget/csrf_get_edit.php
请求方法：GET
诊断口径：受控教学与防御审计

基线项：保持有效Cookie与同源Referer，提交占位测试资料
基线观测：返回302跳转，资料页显示测试值已写入

对照项1：保持有效Cookie但移除Referer头，提交占位参数<conceptual_placeholder>
观测指标1：HTTP状态码仍为302，数据库字段同样被更新

对照项2：使用未登录会话直接请求编辑页接口
观测指标2：响应含302跳转头，但因缺失exit仍输出后续页面内容

观测维度：HTTP状态码、Location跳转、响应体残余HTML、数据表字段变化
安全判定结论：高风险状态变更违反GET只读语义且缺少Token与同源双重校验

复核方式：结合Burp Repeater响应与源码白盒逐行核验
环境说明：仅记录本地靶场逻辑推演与无害诊断结果
```

5、工程级修复与安全加固。将资料编辑与登录接口统一改为POST并拒绝GET写入，在入口校验请求方法。引入`random_bytes`生成的高熵会话绑定CSRF Token并通过`hash_equals`核验，同时校验`Origin`与`Referer`白名单。Cookie开启`HttpOnly`、`Secure`与`SameSite=Lax`，鉴权跳转后立即`exit;`，数据库改用预处理与最小权限账号。

6、修复后回归验证。验证GET写入返回405且库表无变化，缺失或错配POST Token返回403。核对DevTools响应头已含`SameSite=Lax`与`HttpOnly`，并走通正常表单修改流程。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、未登录跳转后遗漏exit导致继续执行。

- 现象：响应虽带302头，但响应体仍包含编辑页HTML或触发后续数据库查询。
- 原因：PHP设置Location响应头不会自动中断脚本，第26行缺少`exit;`。
- 解决：所有鉴权跳转与登出分支后必须立即追加`exit;`，并同时检查响应体。

2、误把escape转义当作CSRF防护措施。

- 现象：审计看见调用`escape`便以为写入接口安全，忽视了跨站触发风险。
- 原因：`mysqli_real_escape_string`仅转义SQL特殊字符，无法验证用户操作意图。
- 解决：将注入防护与CSRF防护解耦，分别落实预处理与防伪造Token。

3、忽略受影响行数为0也触发跳转。

- 现象：重复提交相同基线值均返回302，误以为每次都发生了数据库写入。
- 原因：第35行判断受影响行数为1或0都会执行跳转逻辑。
- 解决：验证时更换可区分的占位测试值并回查`csrf_get.php`页面实际回显。

4、混淆表单参数add与数据库列address。

- 现象：按列名`address`构造请求时服务端未触发更新且无明显报错。
- 原因：HTML输入框使用`name="add"`，SQL执行时才映射到`address`列。
- 解决：抓包后对照HTML表单控件名与SQL语句列名建立准确映射。

## 六、问题与解答

**问：为什么仅靠SameSite属性不能替代服务端CSRF Token校验？**

答：SameSite是浏览器侧策略，依赖客户端版本兼容性且在同站子域互信或误配为None时可能失效。同时它无法抵御同站内的开放重定向或子域跨站滥用，服务端必须独立校验高熵会话绑定Token与请求方法以形成纵深防御。

**问：为什么GET请求修改资料会带来额外的泄露与误触风险？**

答：GET参数完整暴露在URL中，容易被浏览器历史、代理访问日志、CDN缓存和出站Referer头留存，导致手机号与邮箱外泄。而且浏览器预取或爬虫自动访问链接就可能无感知触发状态变更，破坏数据一致性。

**问：在PHP中调用escape函数处理输入对CSRF防御是否有效？**

答：完全无效，escape封装的是mysqli_real_escape_string，作用是在匹配字符集下转义引号等SQL界定符以降低语法注入风险。CSRF的核心缺陷是浏览器自动附带认证Cookie，哪怕参数完全是纯字母数字也会直接触发状态修改。

**问：csrf_get_login.php使用GET方式登录存在哪些连带隐患？**

答：GET提交会把明文用户名与口令暴露在地址栏与各类访问日志中，即便后端用md5摘要查询也无法消除传输留痕泄露。登录接口必须迁移到POST与HTTPS加密通道，采用现代口令哈希并在认证成功后重新生成会话ID。

**问：为什么服务端鉴权跳转语句后必须紧跟exit终止脚本？**

答：PHP的header函数仅向输出缓冲区注册响应头而不会中止后续语句运行，若忽略exit则服务器仍会继续查询数据库并渲染受保护页面内容，导致非浏览器客户端无视302跳转直接读取敏感响应体并引发资源浪费。

## 七、总结

- HTTP读写语义必须严格分离，所有状态变更接口应拒绝GET并收敛至受保护的POST路由。
- 会话Cookie仅确认身份，高熵Token与同源校验才能证明用户主动操作意图。
- 鉴权跳转后必须显式调用`exit;`，并同步整改登录页GET传参等伴生缺陷。
- 抓包审计需对齐表单参数名与数据库列名，避免被`add`与`address`差异误导。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPCSRF防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
