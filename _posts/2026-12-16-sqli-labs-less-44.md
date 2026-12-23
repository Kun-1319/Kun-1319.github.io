---
layout: post
title: SQLi-Labs第44关POST登录盲注型堆叠查询与错误抑制审计Writeup
date: "2026-12-16 14:40:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, stacked-query, mysqli-multi-query, post, auth, blind, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第44关POST登录盲注型堆叠查询与错误抑制审计（目录：`Less-44/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-44`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第44关
- 请求方式与参数：POST（表单提交至login.php处理），核心参数为表单字段login_user与login_password（提交按钮mysubmit）
- 核心关注点：login.php未处理login_password即拼接单引号SQL并调用mysqli_multi_query，且隐藏全部数据库错误
- 考点：盲注型登录认证接口、不对称转义、error隐藏与布尔响应差异及会话管理缺陷

## 三、解题思路

第44关对应页面标题Less-44 - Stacked Query blind，是第42关的盲注静默版。对比Less-42与Less-44两份认证代码可以看到，开发方虽然移除了所有向客户端打印mysqli_error的语句，让异常提交看起来只是统一跳回一张slap1.jpg失败图片，但真正的致命缺陷却原封不动地保留了下来：login_password字段依旧毫无防护地拼接进单引号SQL语句，并由支持分号多语句的mysqli_multi_query函数执行。这种把隐藏报错当成加固的思路在现实企业后台登录口里极为常见，值得作为重点反例深入剖析。

在Less-44/login.php中，sqllogin函数第25行对login_user调用了mysqli_real_escape_string，而第26行直接读取原始login_password。第42行拼装出单引号包裹的SELECT * FROM users WHERE username=引号内变量并且password=引号内变量，随即交给第43行的@mysqli_multi_query执行。与Less-42的关键差异是删除了内外两个打印mysqli_error的else分支，因此当SQL出现语法错误或未返回结果集时，sqllogin函数均隐式返回null，触发外层else分支统一渲染slap1.jpg图片。尽管前端再也看不到报错细节，但认证成功跳转logged-in.php与失败展示图片的布尔差异清晰存在，且后台多语句引擎风险丝毫未减。

审查盲注型登录入口应当坚持从代码真相出发而不被统一的失败页面迷惑。第一步直接对比Less-42与Less-44的login.php源码，确认不对称转义、mysqli_multi_query调用及删除error分支三处关键事实；第二步核查sqllogin函数的返回值语义，注意第69行使用了非常怪异的松散比较写法；第三步检查认证成功后的SESSION、固定值Auth=1 Cookie以及关联的logged-in.php与pass_change.php；最后规划结合预编译参数绑定、哈希校验、统一对外错误提示与私有错误日志的完整改造方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-44/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /sqli-labs/Less-44/login.php HTTP/1.1
Host: 192.168.216.129
Content-Type: application/x-www-form-urlencoded
Content-Length: 48
Accept: text/html,application/xhtml+xml
Accept-Language: zh-CN,zh;q=0.9
Connection: close

login_user=Dumb&login_password=Dumb&mysubmit=Login
```

提交基线凭据至Less-44/login.php后，验证成功即写入SESSION并下发Auth=1 Cookie，随后通过header重定向至logged-in.php。提交错误口令或包含引号的异常password参数时，页面不再输出任何mysqli_error报错文本，而是统一返回包含slap1.jpg图片的HTTP 200响应体。这种表面干净的一致失败响应很容易让缺乏白盒视野的测试人员低估风险等级。

2、输入源与前置逻辑定位。在Less-44/index.php中，第2行到第5行检查SESSION与Auth Cookie并在缺少exit的情况下发起重定向，第20行把POST表单指向login.php。在Less-44/login.php中，第11行启动会话（同样位于第1行到第8行HTML标签输出之后），第23行创建mysqli连接未调用mysqli_set_charset也未在末尾调用mysqli_close。第25行与第26行延续不对称转义：仅处理login_user而完全放过login_password。

3、核心汇聚点白盒审计。汇聚点集中在Less-44/login.php第42行到第75行。第42行单引号拼接查询交由@mysqli_multi_query执行，无任何mysqli_error输出也没有内部日志写入。值得注意的是第69行的条件判断对login先取反再与整数0做双等号松散比较，在PHP运算符优先级下会先得到布尔值再参与弱类型转换，虽然能碰巧工作但可读性极差且极易在类型边界引发逻辑错误（类似地若数据库首行用户名为数字字符串0则可能产生认证判断歧义）。此外同目录logged-in.php与pass_change.php与前几关哈希完全一致，继续携带二次SQL拼接、未转义输出与缺少exit隐患。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：基线POST登录（login_user=Dumb，login_password=Dumb）
观测结果：认证通过并下发302重定向至logged-in.php，响应包含Set-Cookie头Auth=1
审计判断：成功与失败在HTTP状态码及跳转头层面存在清晰布尔区分

对照项2：与Less-42差异对照（在login_password传入含引号异常值）
观测结果：Less-42回显mysqli_error报错文本，Less-44统一返回slap1.jpg图片无报错文本
审计判断：确认本关只隐藏了报错回显，sqllogin底层未过滤拼接与multi_query执行未变

对照项3：sqllogin返回逻辑与松散比较审计
观测结果：第69行写为先取反再与0作双等号松散比较，函数无匹配分支时隐式返回null
审计判断：认证关键路径依赖松散类型转换存在隐患，应改为严格布尔与恒等运算符

对照项4：盲注可观测性与时间侧信道评估（不执行破坏性操作）
观测结果：无报错页面仍保留302跳转与slap1.jpg两种状态，且底层允许分号多语句执行
审计判断：隐藏报错无法阻止布尔盲注、响应耗时差异探测或静默多语句副作用

对照项5：关联页面安全状态核查
观测结果：pass_change.php与logged-in.php与Less-42完全相同，未修复二次注入与XSS
审计判断：单点屏蔽报错反而掩盖了整套认证链路上普遍存在的高危缺陷
```

5、工程级修复与安全加固。重构本关应当从根源消灭拼接缺陷并补齐可观测性。首先在login.php中彻底废除mysqli_multi_query与引号拼接，改用mysqli_prepare单语句预编译查询仅以login_user为参数检索用户加盐哈希，再由password_verify核验login_password，并将sqllogin返回值改造为明确的布尔或用户对象并使用严格恒等比较。其次将session_start与重定向逻辑提前至一切HTML输出之前，header跳转后强制紧跟exit，登录成功后调用session_regenerate_id并配置HttpOnly、SameSite、Secure安全属性，移除固定值Auth=1 Cookie。第三增加失败登录限速机制与私有审计日志（记录脱敏账号、来源IP、时间与内部数据库错误码），对外保持统一的模糊失败提示。

6、修复后回归验证。回归测试应重点验证盲注消除、严格比较与错误处理平衡。正常账号配正确口令应返回302跳转并建立具备安全标志的新会话ID；异常密码与含单引号、反斜杠、分号的测试输入应统一返回无敏感信息的登录失败页面且数据库日志中不出现异常SQL解析错误。核查代码确认不存在mysqli_multi_query、松散取反比较以及html前调用session_start的坏味道。同时验证连续失败登录触发速率限制，模拟数据库断开时私有日志可完整记录错误码而前端仅提示系统繁忙。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、把统一的slap失败图片误认为已经防住了SQL注入。

- 现象：无论输入错密码还是带引号的异常串，页面都只返回同一张失败图，很容易让人误以为后端做了严格过滤。
- 原因：盲注型缺陷的本质特点正是表面风平浪静，而后端SQL解析器实际上已经被外部输入扰动甚至执行了额外语句。
- 解决：决不能只依据前端有没有报错判断接口安全性，必须通过白盒源码审阅与预处理改造确保数据与指令彻底隔离。

2、在身份认证判断中使用容易混淆的松散比较写法。

- 现象：Less-44/login.php第69行写了取反后再双等号比较0的表达式，且sqllogin在失败路径没有显式return false。
- 原因：PHP松散比较对null、0、空串和字符串0有着隐晦的自动转换规则，极易在边缘用户名上引发认证绕过或误拒。
- 解决：为认证函数定义清晰返回类型（例如严格返回用户数组或null），调用侧统一使用恒等运算符进行明确判断。

3、登录口缺少防暴力破解与异常事件告警机制。

- 现象：本关既无验证码或频次限制，又抑制了一切错误日志，攻击者可以安静地发送大量试探请求。
- 原因：将错误静默吞没而未构建私有日志与限流策略，使安全运营团队对在线口令枚举与盲注探测完全失明。
- 解决：为认证接口配置IP与账号维度的渐进式限速与临时锁定策略，同时完整记录脱敏后的失败认证事件。

4、忽略登录成功后的302跳转与失败响应间的布尔差异。

- 现象：团队只盯住响应体里有没有报错关键词，却忽视了认证成功会返回302跳转到logged-in.php这一明显信号。
- 原因：只要存在可区分的两种状态（如状态码、跳转目标、响应长度或时延），外部就能逐位推导真假判断条件。
- 解决：不试图通过模糊跳转来掩盖注入漏洞，根本出路是彻底改用参数化预编译查询与哈希比对阻断注入成立。

## 六、问题与解答

**问：对比Less-42与Less-44的login.php源码在修复误区上给我们什么警示？**

答：两份源码的差别非常具有讽刺意味：开发者仅仅把第61行到第73行打印mysqli_error的两个else分支删掉了，却没有去修复第26行login_password未做任何处理的明显疏漏，也没有把高危的mysqli_multi_query替换为单语句预处理。这警示我们在实际安全整改中，绝对不能用“遮盖报错信息”这种治标不治本的掩盖手段来替代根源性代码修复，否则只会把显式漏洞变成更难被监控发现的隐蔽盲注。

**问：在Less-44的sqllogin调用中第69行的条件判断写法存在什么隐患？**

答：源码第69行使用了对变量先取反再与整数0做双等号松散比较的非常规表达式。一方面这种写法违反直觉，阅读者很难一眼看清其真值分支含义；另一方面在PHP弱类型体系下，当sqllogin没有命中记录时并未显式return 0而是隐式返回null，再叠加数据库若存在名为0的边界用户名字符串时，取反与松散比较的组合极容易诱发意想不到的认证逻辑错误。正确做法是让函数返回明确的数组或null并用恒等符号严格判定。

**问：为什么说隐藏报错后登录口依然存在清晰可观测的盲注信号？**

答：因为在身份认证场景中，登录成功与登录失败本来就必然会产生业务层面可区分的结果。在本关里，条件为真命中数据库记录时服务端会下发SESSION、设置Auth=1 Cookie并重定向跳转至logged-in.php；条件为假或SQL语法出错时则停留在login.php并渲染slap1.jpg图片。此外即便业务结果相同，攻击者也仍能观察数据库执行耗时变化来构建时间侧信道。因此盲注防御绝不能靠屏蔽错误文字。

**问：在没有报错提示的生产环境中如何尽早发现类似Less-44的隐蔽探测？**

答：需要构建代码审核与运行时监控双保险。在开发发布阶段通过SAST静态审计规则拦截所有未参数化的SQL拼接与mysqli_multi_query调用；在运行时阶段确保数据库访问异常写入受保护的私有日志并配置针对短时间高频登录失败、高频SQL错误码以及异常响应延时的告警阈值。这样即使前端保持沉默不泄露报错，安全响应团队也能第一时间感知到攻击活动。

**问：修复Less-44为何要补齐mysqli_close与字符集设置？**

答：查看Less-44/login.php可见，sqllogin函数每次调用都会创建一个新的mysqli连接对象con1，既没有显式调用mysqli_set_charset统一utf8mb4编码，也没有在函数返回前调用mysqli_stmt_close或mysqli_close释放资源。在并发访问较高的登录服务上，长期依赖脚本结束自动回收容易造成数据库连接池耗尽或字符集状态不一致，因此在安全重构时应当一并完善连接生命周期与编码规范。

## 七、总结

- Less-44仅删掉了mysqli_error输出分支，未转义的login_password与multi_query风险完全保留。
- 登录成功跳转与失败页面天然构成布尔盲注信号，静默报错无法阻止状态判断与后台多语句执行。
- 认证关键逻辑应避免松散取反比较，明确返回类型并使用严格恒等运算符。
- 必须结合预处理查询、password_verify、限速策略与私有异常日志构建完整的认证安全闭环。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP错误处理安全指南](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html)
