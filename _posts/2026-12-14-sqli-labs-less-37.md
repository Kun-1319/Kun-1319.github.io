---
layout: post
title: SQLi-Labs第37关POST登录场景real_escape_string绕过审计Writeup
date: "2026-12-14 14:20:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, gbk, multibyte, escape-string, post, auth, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第37关POST登录场景real_escape_string绕过审计（目录：`Less-37/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-37`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第37关
- 请求方式与参数：POST（表单登录提交至当前页面），核心参数为表单字段uname与passwd（以及提交按钮submit）
- 核心关注点：mysql_real_escape_string在SET NAMES gbk之前调用并直接拼接单引号认证SQL
- 考点：认证接口宽字节风险、real_escape_string误用、明文口令比对与调试日志泄露

## 三、解题思路

第37关可以视为第34关的防护函数升级对照版，同时也是第36关从GET查询向POST登录场景的平移。在真实Web应用里，登录框往往是安全审核最受关注的边界接口之一，许多开发团队会将传统的addslashes替换为mysql_real_escape_string来加固用户名与密码参数，但忽略了字符集设置方式和认证口令本身不应直接进入SQL等值比对的架构原则。本地源码同时呈现了编码误用、明文口令查询、异常报错泄露与日志文件落盘四类叠加问题。

与Less-34相同，本关前端HTML头部声明UTF-8编码，后端表单处理器通过POST接收uname与passwd两个字段。在Less-37/index.php中，第60行和第61行先对两个输入分别调用mysql_real_escape_string，随后第67行才调用mysql_query执行SET NAMES gbk。由于公共连接脚本sql-connect.php未调用mysql_set_charset设定字符集，客户端库始终沿用默认单字节字符集执行转义，并在服务端切换至GBK后产生与第34关和第36关完全同源的双字节合并吞噬反斜杠隐患。此外，登录接口将口令原文直接参与SQL WHERE条件匹配，使任一注入突破或数据泄露都能直接换取凭据明文或绕过认证。

针对认证表单的白盒审计应当同时检查注入防护与身份鉴别设计两条主线。第一条主线追踪uname和passwd从POST表单进入到mysql_real_escape_string处理、result.txt原始记录、SET NAMES gbk执行以及单引号SQL拼接的全链路，重点对比与Less-34的源码差异；第二条主线审视认证逻辑本身，包括是否缺少口令哈希校验、是否缺失防暴力破解限速、是否在失败响应中回显mysql_error报错细节以及是否在页面底部打印已转义的密码内容。两者结合才能形成完整的登录接口加固方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-37/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /sqli-labs/Less-37/index.php HTTP/1.1
Host: 192.168.216.129
Content-Type: application/x-www-form-urlencoded
Content-Length: 32
Accept: text/html,application/xhtml+xml
Accept-Language: zh-CN,zh;q=0.9
Connection: close

uname=Dumb&passwd=Dumb&submit=Submit
```

使用基线凭据提交POST请求后，服务端返回HTTP状态码200并展示登录成功文字、用户名密码原文及flag图片，底部Hint栏分别打印转义后的uname与passwd。提交错误口令时页面进入else分支展示slap图片并在查询异常时调用print_r打印mysql_error信息。与Less-34源码对比可以看到，两者的表单结构、日志写入逻辑、SQL模板与底部Hint代码几乎完全一致，仅将第60至61行的addslashes换成了mysql_real_escape_string。

2、输入源与前置逻辑定位。在Less-37/index.php第46行到第61行，脚本判断POST数组中同时存在uname与passwd后，将未经处理的原始输入存入uname1与passwd1。第55行到第58行立刻把这两个原始变量明文追加写入同目录result.txt文件（并且拼接时连分隔符都未加，容易导致用户名和密码边界粘连）。紧接着第60行到第61行调用mysql_real_escape_string生成uname与passwd，此处并未传入连接句柄参数也未先设置连接字符集，说明开发团队依然停留在把转义函数当作独立字符串工具的误解中。

3、核心汇聚点白盒审计。查询汇聚点位于第67行到第70行，程序先下发SET NAMES gbk切换服务端会话字符集，随后构造SELECT username与password查询并采用单引号包裹两个字段且使用LIMIT 0到1限制结果行数。第72行到第91行的成功分支直接将数据库返回的username与password明文输出给浏览器；第92行到第102行的失败分支调用print_r输出mysql_error原始数据库错误；第113行到第114行在POST判断块之外无编码回显uname和passwd转义值，即便在首次GET加载时也会触发未定义变量告警或调试信息泄露。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：基线POST登录验证（uname=Dumb，passwd=Dumb）
观测结果：命中单条用户记录，响应展示flag图片并打印账号与密码明文，Hint回显合法字符
审计判断：确认登录认证直接依赖单条SQL等值匹配结果是否非空，无哈希与会话令牌签发

对照项2：与Less-34源码差异比对
观测结果：仅第60行与第61行由addslashes替换为mysql_real_escape_string，其余逻辑完全相同
审计判断：证实本关教学目的在于暴露不规范调用real_escape_string与addslashes面临同源风险

对照项3：调用时序与字符集错配核查
观测结果：mysql_real_escape_string先于SET NAMES gbk执行，sql-connect.php未调用mysql_set_charset
审计判断：客户端驱动库按单字节规则转义而服务端按GBK解析，安全边界在编码转换时失效

对照项4：口令回显与result.txt日志审视
观测结果：页面底部Hint回显密码字段转义值，磁盘result.txt记录明文uname1与passwd1
审计判断：违反最小暴露原则，任何代理缓存、肩窥或日志读取都将导致用户密码泄露

对照项5：认证错误与防爆破机制核查
观测结果：失败分支直接打印mysql_error，源码未包含速率限制、账户锁定或统一错误文案
审计判断：既帮助外部判断查询语法边界，也允许针对账号口令开展无限制在线枚举
```

5、工程级修复与安全加固。重构登录接口必须同时解决注入缺陷与认证架构缺陷。首先改用PDO或mysqli原生预编译语句（关闭模拟预处理），通过占位符严格绑定用户名参数，并在连接建立时统一指定utf8mb4字符集，彻底移除SET NAMES gbk与mysql_real_escape_string。其次改写认证算法为单字段按用户名检索出记录中的加盐哈希值（由password_hash生成），再在PHP应用层调用password_verify完成常数时间比对，避免密码直接出现在SQL语句或日志里。第三在登录成功时调用session_regenerate_id签发带HttpOnly与SameSite属性的会话Cookie，不再把密码原文返回前端。第四删除result.txt明文落盘与底部Hint回显，增加基于IP与账号维度的失败限速机制，并对错误响应统一返回模糊提示。

6、修复后回归验证。回归验收需要逐项确认安全性与可用性。正常账号配合正确口令应成功跳转或建立受保护会话，且响应体与HTML源码中绝不出现明文密码字段。错误口令、不存在账号以及包含引号、反斜杠、多字节高字节边界样本的POST提交应统一返回相同的模糊认证失败消息与HTTP状态，不泄露用户名是否存在也不回显SQL报错。连续触发多次失败登录时应激活限速策略并返回相应状态码。最后确认同目录不再生成result.txt，且服务端审计日志仅记录脱敏用户名、时间戳与来源地址。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、认为把密码字段一并做转义就可以直接放进SQL查询。

- 现象：开发者在登录语句里同时对uname和passwd执行转义拼接，既没消除宽字节风险又导致口令始终以明文流经SQL引擎与日志。
- 原因：认证口令根本不应该作为SQL查询条件明文传输到数据库比较，更不能在SQL拼接环节承担防注入压力。
- 解决：仅以用户名作为预编译查询条件取出哈希摘要，在应用层使用password_verify完成安全比对。

2、复制旧页面模板时把安全缺陷与调试代码原样继承。

- 现象：Less-37几乎完整复刻了Less-34的表单、result.txt写日志、SET NAMES gbk与底部Hint回显，只换了一个转义函数名。
- 原因：局部修补单个函数调用而未重构整体数据访问模板和日志逻辑，导致同类风险长期潜伏在派生页面中。
- 解决：通过统一的数据库访问层与认证中间件复用安全能力，禁止各个业务页面各自拼接SQL与打印调试提示。

3、在登录失败响应中输出具体数据库报错或区分提示细节。

- 现象：系统直接调用print_r暴露mysql_error，或在不同异常分支返回差异明显的页面文案与长度。
- 原因：详细的错误输出不仅泄漏数据库表结构和语法位置，还会辅助账号枚举与状态探测。
- 解决：对外始终返回统一的认证失败提示，将详细数据库异常写入服务端受保护日志供内部排查。

4、忽略HTML表单与密码字段的浏览器端安全属性。

- 现象：源码第22行将passwd输入框的type写成了text而非password，且底部Hint直接回显了输入口令。
- 原因：历史演示代码为了方便观察输入效果而牺牲了基本凭据保护属性，直接造成明文肩窥与截屏泄露。
- 解决：生产登录表单口令框必须使用type为password，禁止在响应体中回显用户输入的密码原文，并启用HTTPS传输。

## 六、问题与解答

**问：对比Less-34与Less-37的源码两者真正的差异点与共同缺陷是什么？**

答：仔细对比两个目录下的index.php文件可以看到，两者在HTML表单、result.txt明文日志写入、SET NAMES gbk调用、单引号拼接SQL语句、mysql_error回显以及页面底部Hint打印等所有结构上几乎完全一致，唯一实质性代码差异是第60行和第61行把addslashes换成了mysql_real_escape_string。共同缺陷在于转义函数都无法感知服务端GBK字符集，导致多字节语义分裂与明文认证问题依然同时存在。

**问：为什么登录接口把password输入框设为type等于text与Hint回显也算安全问题？**

答：虽然这类问题不属于SQL注入本身，但在安全评审中属于典型的凭据暴露缺陷。当密码输入框使用text类型时，用户键入的口令会明文显示在屏幕上，极易遭遇旁观者窥视或录屏泄露；而页面底部Hint把提交的passwd字段再次打印在HTML响应里，更会让明文口令留存在浏览器历史缓存、反向代理日志甚至误转发的排障截图中。因此在安全加固时必须把输入框恢复为password类型并彻底删除口令回显逻辑。

**问：按照现代认证规范应该怎样重新设计Less-37的登录SQL查询流程？**

答：现代安全认证遵循按身份标识单字段检索加应用层哈希核验原则。具体步骤是：先用PDO或mysqli原生预编译语句仅依据username参数查询用户记录的主键、权限角色以及存储的密码哈希字段；如果查询命中记录，再把用户POST提交的明文口令与数据库取出的哈希值一同交给password_verify函数验证；验证通过后立即调用session_regenerate_id刷新会话编号并建立安全Cookie。这样明文密码从不进入SQL模板。

**问：本关代码在向result.txt写日志时除了明文口令还有哪些设计瑕疵？**

答：查看Less-37/index.php第55行到第58行可以发现至少三处问题：第一是直接以追加模式打开Web目录内的文本文件，存在外部未授权下载风险；第二是fwrite写入User Name和Password之间缺少分隔符且未过滤换行符，容易引发日志伪造或字段粘连；第三是在没有文件锁机制的并发请求下可能出现写入内容交错。生产环境应改用结构化脱敏日志库输出至Web根目录之外。

**问：在未授权或公网测试时为什么不应盲目拿宽字节认证表单做实验？**

答：宽字节注入测试涉及构造非标准多字节编码与引号序列直接冲击业务认证后端，一旦触发异常不仅可能留下完整告警日志、污染业务审计数据，更可能意外绕过身份校验进入他人账号，触犯未授权访问与数据安全法规边界。学习与验证应当严格限定在本地搭建的phpStudy SQLi-Labs靶场内，优先通过阅读真实PHP源码、分析字符集状态机与在受控基线中比对防御修复前后的行为来完成掌握。

## 七、总结

- 局部把addslashes换成mysql_real_escape_string而不调整驱动字符集机制无法消除宽字节风险。
- 登录认证应仅以用户名作预编译检索条件，口令必须在应用层通过password_verify核验。
- 白盒审查认证页面需兼顾表单input类型、明文密码回显、防爆破限速与会话刷新等纵深控制。
- 彻底清理result.txt等Web目录明文调试日志，避免凭据泄露与日志注入次生问题。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP认证安全指南](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
