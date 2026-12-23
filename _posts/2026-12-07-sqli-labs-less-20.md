---
layout: post
title: SQLi-Labs第20关Cookie明文凭据报错注入Writeup
date: "2026-12-07 14:20:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, cookie-injection, session, error-based, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第20关Cookie明文凭据报错注入（目录：`Less-20/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-20`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools应用面板与网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第20关
- 请求方式与参数：HTTP POST登录与Cookie请求头携带，核心参数为登录表单uname/passwd（受check_input保护）及Cookie字段uname（完全未清洗且明文存储）
- 核心关注点：认证后分支直接将明文Cookie值拼入单引号SELECT查询，失败时调用die输出mysql_error
- 考点：Cookie客户端可篡改本质、伪会话明文凭据缺陷、headers-already-sent隐患、认证后分支SELECT报错注入与服务端会话修复

## 三、解题思路

第20关把注入载体从单次HTTP头推进到了跨请求维持登录状态的Cookie字段，HTML标题标明为Cookie报错型注入。在早期Web开发中，很多系统为了省去服务端Session存储，直接把用户名明文写进客户端Cookie，并在后续每次请求中凭Cookie值反查数据库获取用户资料。这种设计同时踩中了两类高危红线：一是用客户端可随意篡改的明文Cookie充当身份凭证（垂直与水平越权），二是将Cookie原样拼接进SQL查询（报错型注入）。

Less-20/index.php通过第14行的未设置Cookie条件分支（对isset结果取反）把程序拆分为两个完全独立的执行分支。未携带Cookie时进入登录分支：第76行和第77行调用check_input保护POST表单，验证成功后在第89行调用setcookie将uname明文设为用户名并设置一小时过期时间，随后调用header跳转回index.php。一旦请求携带了uname Cookie，程序就会跳过密码校验直接进入第119行else分支：第127行读取原始$_COOKIE["uname"]，第143行将其裸输出到页面，第147行直接拼入users表查询条件（WHERE username等于单引号包裹的cookee并附加LIMIT单行限制），第151行查询失败时调用die直接暴露mysql_error。

审计基于Cookie的身份机制时，首先要区分服务端随机Session ID与客户端自声明状态值：凡是把用户名、角色ID或用户ID直接放进Cookie而缺乏服务端状态或密码学签名的实现，均属于高危认证缺陷。其次要同时审查Cookie的写入属性（HttpOnly、Secure、SameSite）以及读取后的去向——包括是否流入SQL查询、文件操作或HTML渲染。在本关中还需额外留意源码里output buffering依赖与重复include等真实工程隐患。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-20/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-20/index.php HTTP/1.1
Host: 192.168.216.129
Cookie: uname=Dumb
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml
Connection: close
```

首次无Cookie访问Less-20/index.php时展示登录表单；用基线账号Dumb登录后，响应下发Set-Cookie头将uname明文设为Dumb并重定向回本页。随后浏览器携带Cookie: uname=Dumb发起GET请求时，页面会直接打印当前User-Agent、来源IP、明文Cookie值与过期时间，并在下方明文回显Dumb的Login name、Password和ID，同时提供Delete Your Cookie按钮。如果直接在DevTools或代理中把Cookie值改为admin，无需输入密码即可查看管理员资料。

2、输入源与前置逻辑定位。Less-20/index.php第12行和第17行存在冗余的include(../sql-connections/sql-connect.php)调用，在未设置Cookie时会被引入两次，建立重复数据库连接。第13行开启error_reporting(0)。值得注意的PHP运行细节在第88行到第90行以及第188行到第191行：程序先echo了HTML字符串，随后才调用setcookie与header(Location: index.php)，若php.ini未开启output_buffering，这两处均会失效并无法正确写入Cookie或重定向。另外第190行删除Cookie分支调用了未定义的$row1[username]，在无报错抑制时会产生警告。第205行到第208行还会将每次读取到的原始Cookie值追加写入Less-20/result.txt。

3、核心汇聚点白盒审计。核心汇聚点位于第147行：对users表的SELECT查询直接将cookee变量拼入WHERE username单引号字面量中并附加LIMIT单行限制，其中cookee直接来源于$_COOKIE["uname"]，未经过任何转义、签名验证或类型检查。与第13至19关不同，第149行到第152行在查询结果为空或失败时直接调用die函数终止整个页面渲染并打印完整MySQL报错信息（Issue with your mysql），因此不会渲染下方的删除Cookie表单。成功分支第156行到第164行还会直接回显users表的username、password和id三个字段。与此同时，第135行裸输出HTTP_USER_AGENT、第143行裸输出cookee，均未做htmlspecialchars处理，叠加了明显的反射型XSS风险；且Cookie设置未启用HttpOnly、Secure与SameSite安全属性。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：以下为依据Less-20/index.php源码整理的Cookie状态机与边界对照记录，未执行恶意注入载荷。

[对照1] 未携带Cookie访问index.php
  执行路径：进入第14行if分支，显示登录表单与Less-20.jpg
  安全观察：登录POST参数受check_input（20字节截断）保护

[对照2] 携带合法基线Cookie（Cookie: uname=Dumb）
  执行路径：跳过密码认证，直接进入第119行else分支执行SELECT
  页面特征：HTTP 200，打印UA、IP、Cookie值，并明文回显Dumb的账号、密码与ID

[对照3] 客户端直接把Cookie值篡改为其他已有用户名（如admin）
  执行路径：缺少服务端Session或签名校验，系统直接信任客户端声明
  审计结论：构成无需口令的水平与垂直越权（会话伪造）高危漏洞

[对照4] 携带含未配对单引号的异常Cookie值
  执行路径：第147行单引号配对被破坏，mysql_query返回假值
  页面特征：触发第151行die函数，立即中断HTML渲染并直接输出Issue with your mysql与错误详情

[对照5] 点击Delete Your Cookie提交POST submit
  执行路径：进入第179行else分支，调用setcookie设过期时间并重定向
  源码缺陷：第190行引用了本分支未定义的$row1[username]，且echo在header之前执行

[附加缺陷汇总]
  setcookie缺少HttpOnly、Secure、SameSite属性；第135行与第143行裸输出导致XSS；result.txt记录Cookie明文
```

5、工程级修复与安全加固。本关的修复不能停留在给Cookie加转义或加Base64编码，而必须重构为标准的服务端会话体系。第一，使用PHP原生session_start()并配合高熵随机Session ID（登录后调用session_regenerate_id(true)防止会话固定），服务端只在$_SESSION中存放不可被客户端直接篡改的user_id，彻底停止使用明文用户名Cookie作为身份凭证。第二，通过session_set_cookie_params为会话Cookie强制开启HttpOnly、SameSite=Lax（或Strict）以及HTTPS环境下的Secure属性。第三，将所有数据库查询（含登录与资料读取）全部迁移至PDO或mysqli预处理语句，使用绑定参数查询用户资料且绝不在页面上明文回显数据库password列。第四，对输出到HTML的UA与会话展示信息统一执行htmlspecialchars编码，移除第151行的die(mysql_error())直接输出，修正header前输出内容与重复include问题，并清理result.txt调试日志。

6、修复后回归验证。修复后通过五项断言验证会话与数据库安全。第一，验证登录后响应头中Set-Cookie仅含随机Session ID且具备HttpOnly与SameSite属性，不含明文用户名或密码。第二，尝试修改客户端Cookie值后再次访问，服务端必须将其视为无效会话并重新跳转登录页，绝不允许越权查看其他账户资料。第三，在Cookie中携带含单引号等异常字符时，页面平滑退回登录态或通用错误页，零mysql_error报错且HTML结构不被die函数截断。第四，确认资料页不再显示明文password字段且UA回显经过HTML转义。第五，关闭php.ini中的output_buffering测试登录与退出重定向，确认不会出现headers already sent警告。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、忽略Cookie本身作为身份伪造与越权入口。

- 现象：把全部注意力放在第147行的SQL报错上，忽略了即使不注入只要把Cookie改为admin就能直接登录。
- 原因：第20关直接将明文用户名存进客户端Cookie并在后端无条件信任，缺少服务端Session映射与密码学签名。
- 解决：身份状态必须保存在服务端Session或经过签名校验的令牌中，Cookie仅承载高熵随机标识或受保护凭证。

2、在输出HTML后调用setcookie和header。

- 现象：将代码迁移到关闭了output_buffering的PHP环境中后，登录成功无法写入Cookie也无法跳转。
- 原因：HTTP协议要求所有响应头必须在响应体输出之前发送，第88行与第188行在调用header前已经echo了HTML标签。
- 解决：将认证、Cookie设置与重定向逻辑统一放在任何HTML输出之前，并在header跳转后立刻调用exit终止脚本。

3、die报错中断页面掩盖后续状态与日志。

- 现象：提交异常Cookie后页面上连Delete Your Cookie按钮都消失了，用户无法在界面上自助退出。
- 原因：第151行调用die()直接终结PHP进程并向浏览器倾倒原始MySQL错误，破坏了正常HTML闭合与后续清理流程。
- 解决：采用异常捕获与优雅降级策略，查询失败时记录服务端日志、清理无效会话并引导用户安全返回登录页。

4、把明文Cookie记录进Web目录result.txt。

- 现象：第205行到第208行把每次请求读取的Cookie明文追加写入文件，存在会话泄露风险。
- 原因：调试代码未随功能上线清理，一旦Web目录配置不当就会把所有访问者的会话标识直接暴露出来。
- 解决：生产环境严禁记录完整Cookie或Session ID到普通日志文件，确需排障时仅记录脱敏哈希或截断指纹。

## 六、问题与解答

**问：为什么说第20关即使给Cookie做了SQL预处理依然存在高危漏洞？**

答：因为Cookie在HTTP协议中完全存储于客户端并由浏览器每次自动带回，服务端无条件信任$_COOKIE[uname]等于把身份声明权完全交给了用户。即使第147行改用预处理语句彻底根治了SQL注入，任意用户依然可以通过修改Cookie值为admin或其他账号名，无需知晓对方密码就直接冒充其身份读取资料，这属于高危认证绕过与越权漏洞。

**问：setcookie缺少HttpOnly和SameSite属性分别会带来什么风险？**

答：缺少HttpOnly属性意味着页面一旦存在XSS漏洞，前端JavaScript就可以直接通过document.cookie读取会话凭据并外传，造成会话劫持。缺少SameSite属性则使浏览器在跨站第三方请求中也可能自动附带该Cookie，显著增加CSRF跨站请求伪造的成功概率。此外在HTTPS站点上还应加上Secure属性防止Cookie在明文HTTP通道中泄露。

**问：第20关源码中为什么会出现两次include sql-connect.php？**

答：这是Less-20/index.php的真实代码冗余：第12行已经在分支判断外引入了sql-connect.php，而第17行在未设置Cookie的if分支内部又重复执行了一遍include而非include_once。虽然它不会直接引发注入漏洞，但会在未登录请求中重复执行连接代码并降低维护性，正式工程中应统一使用require_once集中加载连接配置。

**问：为什么第20关在开启output_buffering时看起来跳转正常？**

答：PHP在开启output_buffering后，echo输出的内容会先暂存在服务端内存缓冲区里而不会立刻发送给浏览器，因此后续调用的setcookie和header依然能够修改HTTP响应头。但这种行为严重依赖特定服务器配置，一旦迁移到关闭缓冲或流式输出的环境就会直接触发headers already sent错误导致登录失效，正确做法是把头部逻辑严格前置。

**问：第20关的删除Cookie分支为什么引用了未定义的$row1变量？**

答：查看第190行可以看到退出分支调用setcookie删除uname时传入了$row1["username"]作为值参数并把过期时间设为过去一小时，这明显是从第89行登录分支直接复制粘贴过来的代码。因为在已携带Cookie的else分支里根本没有定义$row1变量，PHP会将其视作null并传入空值；只是因为过期时间设为了过去时间，浏览器仍会移除Cookie，同时第13行关闭了错误报告才掩盖了这一Notice警告。

## 七、总结

- 客户端明文Cookie既不可用于身份自证（导致无需密码伪造越权），也不可直接拼入SQL（导致报错注入）。
- 第20关在已携带Cookie分支将原始$_COOKIE[uname]放入单引号SELECT查询，失败时直接die输出mysql_error。
- 工程修复必须迁移到服务端随机Session体系，并为Cookie配置HttpOnly、SameSite与Secure安全属性。
- Less-20同时暴露了重复include、echo后调用header、退出分支引用未定义变量$row1及result.txt记录Cookie等多处真实代码问题。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP会话管理指南](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
