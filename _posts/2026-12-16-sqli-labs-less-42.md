---
layout: post
title: SQLi-Labs第42关POST登录报错型堆叠查询与局部转义审计Writeup
date: "2026-12-16 14:00:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, stacked-query, mysqli-multi-query, post, auth, error-based, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第42关POST登录报错型堆叠查询与局部转义审计（目录：`Less-42/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-42`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第42关
- 请求方式与参数：POST（表单提交至login.php处理），核心参数为表单字段login_user与login_password（提交按钮mysubmit）
- 核心关注点：login.php仅对login_user调用mysqli_real_escape_string而未处理login_password即传入mysqli_multi_query
- 考点：不对称输入防护、password字段裸拼接、mysqli_multi_query报错回显与会话Cookie缺陷

## 三、解题思路

从第42关开始，堆叠查询专题从简单的GET详情查询升级到了完整的POST表单登录认证系统，并且包含登录页index.php、鉴权脚本login.php、已登录主页logged-in.php、改密脚本pass_change.php以及辅助提示页。开发者显然意识到需要对用户输入进行防注入转义，于是特意在login_user字段上调用了mysqli_real_escape_string，却犯了一个极具真实代表性的低级失误：把login_password字段完全原样拼接进了单引号SQL查询中，并且使用mysqli_multi_query执行认证查询。这种顾头不顾尾的半成品防护，恰恰是现实代码审计中最高频的突破口。

打开Less-42/login.php查看sqllogin函数即可一目了然。第25行使用mysqli_real_escape_string转义了POST提交的login_user，紧接着第26行却直接把POST提交的login_password原样赋值给password变量。随后第42行构造SELECT查询并把username与password同时放入单引号中，交给第43行的@mysqli_multi_query执行。更严重的是，第61行到第73行在无结果集或查询失败的两个else分支里都调用了print_r打印mysqli_error原始错误。由此攻击面直接从用户名字段转移到了未设防的密码字段，且可借助错误回显与多语句通道形成严重危害。

审计多文件认证系统时必须覆盖全部表单提交目标与鉴权后续页面。首先从Less-42/index.php的form action确认真正的数据汇聚脚本是login.php，而非停留在index.php空查；其次逐字段核对login_user与login_password的处理不对称性，并重点审计mysqli_multi_query与mysqli_error回显分支；再次追踪登录成功后的会话签发逻辑（发现硬编码Auth Cookie且注释与实际过期时间不符）以及logged-in.php、pass_change.php中的权限校验缺少exit与二次SQL拼接问题；最后给出完整认证与数据访问层重构方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-42/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /sqli-labs/Less-42/login.php HTTP/1.1
Host: 192.168.216.129
Content-Type: application/x-www-form-urlencoded
Content-Length: 48
Accept: text/html,application/xhtml+xml
Accept-Language: zh-CN,zh;q=0.9
Connection: close

login_user=Dumb&login_password=Dumb&mysubmit=Login
```

从Less-42/index.php提交合法基线账号口令后，浏览器实际向Less-42/login.php发起POST请求。认证成功时服务端把username存入SESSION，下发名为Auth值为1的Cookie并返回302跳转至logged-in.php；认证失败时输出slap1.jpg图片并在无结果集或SQL异常分支打印mysqli_error原始错误。另外值得注意，由于login.php第1行到第8行已经提前输出了HTML标签，在未开启输出缓冲的PHP环境中调用session_start与header跳转还可能引发headers already sent隐患。

2、输入源与前置逻辑定位。在Less-42/index.php第2行到第5行检查SESSION与Cookie并尝试重定向至logged-in.php（但header后缺少exit终止执行），第20行定义POST表单指向login.php，包含login_user、login_password与mysubmit字段，且页面meta字符集仍使用古老的ISO-8859-1。进入Less-42/login.php后，第11行启动会话，第13行引入db-creds.inc，第23行创建mysqli连接对象con1但全程未调用mysqli_set_charset也未在函数结尾调用mysqli_close释放连接。

3、核心汇聚点白盒审计。本关至少包含四处真实代码级风险。第一处位于login.php第25行到第43行：login_user经过mysqli_real_escape_string处理，而login_password毫无过滤即被单引号拼接进SQL并交由@mysqli_multi_query执行。第二处位于第61行到第73行：两个else分支均直接调用print_r打印mysqli_error原始报错。第三处位于第84行：setcookie下发固定值Auth=1且无HttpOnly、Secure、SameSite属性（注释写15分钟而实际time加3600为60分钟）。第四处位于logged-in.php与pass_change.php：logged-in.php直接输出未HTML编码的SESSION用户名；pass_change.php在header重定向后缺少exit，且UPDATE语句直接拼接来自SESSION的username并混用旧版mysql扩展。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：基线POST登录（login_user=Dumb，login_password=Dumb）
观测结果：提交至login.php，成功写入SESSION并下发Auth=1 Cookie，跳转logged-in.php
审计判断：确认实际鉴权入口是login.php而非index.php，且成功凭据来自数据库row[1]字段

对照项2：用户名字段单引号边界对照（login_user含引号，login_password正常）
观测结果：login_user被mysqli_real_escape_string转义，未触发SQL语法报错
审计判断：仅审阅首个字段极易误判整个登录接口已经做好了防注入转义

对照项3：密码字段单引号边界对照（login_user正常，login_password含引号）
观测结果：页面进入else分支并直接打印mysqli_error语法报错文本
审计判断：确认存在典型的不对称转义缺陷，login_password完全裸露在单引号拼接上下文中

对照项4：多语句执行能力与会话Cookie属性审计
观测结果：底层调用mysqli_multi_query，Auth Cookie恒为可伪造值1且无HttpOnly与SameSite
审计判断：除堆叠查询风险外，会话管理与未加exit的重定向逻辑均不符合安全规范

对照项5：改密链路二次检查（pass_change.php）
观测结果：使用旧版mysql_query直接拼接SESSION中的username执行UPDATE语句
审计判断：若认证阶段可令异常字符串进入SESSION，会在改密环节进一步放大为二次注入
```

5、工程级修复与安全加固。修复需要覆盖登录认证、会话管理与改密链路三个模块。首先重写login.php的sqllogin函数：彻底弃用mysqli_multi_query与字符串拼接，改用mysqli_prepare单语句预编译查询仅按login_user检索用户哈希摘要，并在PHP应用层调用password_verify校验login_password；统一使用mysqli_set_charset指定utf8mb4并在执行完毕后关闭语句与连接，移除所有mysqli_error客户端回显。其次修复会话逻辑：把session_start与header跳转移到任何HTML输出之前，每次header重定向后紧跟exit；登录成功后调用session_regenerate_id生成全新会话ID，废除无意义且可伪造的Auth=1明文Cookie，并配置HttpOnly、SameSite与Secure属性。最后同步重构pass_change.php为预处理语句并修复logged-in.php输出缺少htmlspecialchars编码的问题。

6、修复后回归验证。回归测试应按完整业务闭环逐一验证。首先使用合法凭据登录确认仅当口令匹配时才建立新会话ID并跳转到logged-in.php，检查Set-Cookie头包含HttpOnly与SameSite标志且不再下发Auth=1。其次分别在login_user与login_password传入包含引号、反斜杠、分号与长字符串的边界值，确认两字段受到一致的预编译或哈希验证处理，页面返回统一模糊的失败提示且无任何mysqli_error报错。第三验证未登录状态下直接向pass_change.php发送POST请求会被立即拦截重定向并终止执行（不触发任何数据库更新）。第四验证特殊字符用户名在logged-in.php被安全HTML转义。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、只转义用户名而漏掉密码字段导致不对称防护。

- 现象：审阅代码前半段看见mysqli_real_escape_string便放下戒心，却没注意下一行的login_password是原样取自POST。
- 原因：开发者可能错误认为密码框有星号遮盖或包含特殊符号需要保留原文，从而故意跳过了密码字段的安全处理。
- 解决：绝不依赖对单个字段打补丁式的手工转义，正确做法是让密码永远通过password_verify在应用层核验而不进入SQL。

2、在header重定向后忘记调用exit终止后续代码执行。

- 现象：index.php、logged-in.php与pass_change.php中的鉴权跳转行后均未写exit或die，可能造成未授权代码继续执行。
- 原因：PHP的header函数只是向响应头缓冲区添加Location指令，并不会像return那样立刻中断当前脚本运行。
- 解决：形成肌肉记忆，每一条用于鉴权或重定向的header Location语句后必须紧跟exit或return终止流程。

3、信任可伪造的Auth=1前端Cookie作为辅助鉴权凭证。

- 现象：代码同时用Cookie Auth=1与SESSION username判断是否登录，且Cookie注释写15分钟实际却设置成3600秒。
- 原因：固定常量Cookie值毫无密码学随机性，外部客户端可随意伪造请求头绕过外层isset检查，注释与代码不一致更易埋雷。
- 解决：只依赖服务端受控的Session机制（配合session_regenerate_id与严格Cookie安全属性）判断认证态。

4、忽视login.php中HTML先于session_start输出的问题。

- 现象：文件第1行到第8行先输出html与body标签，第11行才启动session_start且第85行调用header跳转。
- 原因：若服务器未开启output_buffering，HTTP头早已发送，会导致会话Cookie与重定向指令全部失效并产生警告。
- 解决：遵循MVC或前后端分离原则，将所有会话校验、数据库操作与跳转逻辑全部前置到任何HTML输出之前。

## 六、问题与解答

**问：为什么开发者在Less-42中对用户名转义却不对密码做同样的处理？**

答：这种现象在真实业务代码里非常普遍，通常源于两个误解：一是部分开发者误认为密码中包含单引号等特殊字符如果转义会影响口令比对结果，其实他们混淆了“防注入转义”与“改变原始密码”；二是复制代码时漏掉了第二个字段。更深层的架构错误在于把密码明文直接拼入SQL查询语句，而正确方式是只按用户名用预处理语句取出加盐哈希值，再把原始密码交给password_verify在应用层安全比对。

**问：为什么本关登录表单在index.php而白盒审计重点却必须放在login.php？**

答：查看Less-42/index.php第20行可以看到表单属性写为method=POST且action=login.php，说明index.php只负责渲染静态登录页面和检查既有会话跳转，真正的用户输入解析、数据库连接、SQL拼装与mysqli_multi_query调用全部发生在login.php的sqllogin函数中。在白盒审计与抓包排障时，务必先看form action与Burp实际提交的POST路径，避免在仅做展示的前端模板页浪费时间。

**问：两个else分支都调用print_r打印mysqli_error有何含义？**

答：查看源码第43行到第73行可以发现，外层else处理mysqli_multi_query直接返回false（例如首条语句存在语法错误）的情形，内层else处理multi_query返回true但mysqli_store_result没有取得结果集（例如查询未返回记录集或中间阶段异常）的情形。两处都向页面打印mysqli_error意味着无论是明显语法错误还是部分异常状态，客户端都能获得底层数据库反馈，放大了报错注入与探测面。

**问：为何要一并审计logged-in.php与pass_change.php的缺陷？**

答：因为身份认证是一个完整闭环而不是孤立的单次SQL查询。本关pass_change.php在验证用户未登录时只检查Cookie是否缺失且header跳转后未加exit，同时在UPDATE语句里直接把$_SESSION中的username拼接进旧版mysql_query查询，存在经典的二次注入放大链；而logged-in.php直接echo输出$_SESSION中的username而未做htmlspecialchars编码，可能导致存储型或二次XSS。统一审计才能避免修好登录口却在改密口失守。

**问：在修复login.php时为什么还要特别纠正Cookie过期时间注释与HTML输出顺序？**

答：虽然这些看上去像代码风格小问题，但实际上直接影响安全可靠性。源码setcookie的参数time加3600对应的是60分钟有效期，但旁边注释却误写为15 Minutes，极易误导后续安全评估人员对会话超时策略做出错误判断；而第1至第8行在session_start和header之前输出HTML，在关闭输出缓冲的环境中会直接破坏登录重定向与Cookie下发逻辑，因此必须在安全重构时一并彻底规范。

## 七、总结

- 仅转义login_user而漏掉login_password是不对称防护典型失误，密码字段裸露即构成严重注入入口。
- 审计表单登录关卡必须顺着action追踪到真正处理请求的login.php及后续logged-in与pass_change链路。
- 鉴权场景应废除固定值Auth=1 Cookie，在header重定向后紧跟exit并将所有控制逻辑置于HTML输出之前。
- 根治登录注入需使用单语句预处理按用户名取哈希，再由password_verify完成常数时间口令比对。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP认证安全指南](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
