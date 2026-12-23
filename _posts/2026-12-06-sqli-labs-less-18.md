---
layout: post
title: SQLi-Labs第18关User-Agent请求头报错注入Writeup
date: "2026-12-06 14:40:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, http-header, user-agent, insert-query, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第18关User-Agent请求头报错注入（目录：`Less-18/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-18`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第18关
- 请求方式与参数：HTTP POST登录表单与User-Agent请求头，核心参数为表单uname/passwd（受check_input保护）及HTTP头HTTP_USER_AGENT（未清洗）
- 核心关注点：登录成功后执行的INSERT INTO security.uagents语句直接拼接原始User-Agent，且回显报错与原始请求头
- 考点：HTTP请求头非传统输入面识别、INSERT语句拼接报错注入、原始UA回显导致的反射XSS叠加风险、参数化日志入库修复

## 三、解题思路

第18关将攻击面从传统的表单字段扩展到了HTTP请求头，页面标题标注为Header Injection报错型注入。许多开发者会对表单文本框执行严格的校验与转义，却下意识认为User-Agent、IP地址等来自$_SERVER超全局数组的环境变量是浏览器或服务器自动生成的安全元数据。实际上HTTP请求头完全由客户端控制，任何代理工具或脚本都可以随意修改，直接拼接写入数据库日志表同样会引发高危注入风险。

Less-18/index.php在第76行和第77行对POST表单的uname与passwd都调用了check_input函数（此处截断长度为20字节，区别于第17关的15字节），使第97行的登录SELECT查询具备基础防护。然而第66行直接读取原始$_SERVER[HTTP_USER_AGENT]到变量uagent，一旦登录凭据合法并命中第100行if($row1)，程序就会在第103行执行INSERT INTO security.uagents将未经转义的uagent直接拼进SQL。紧接着第109行将原始uagent不经HTML转义直接echo回页面（同时引发反射XSS风险），第112行调用print_r打印mysql_error返回值。

审计现代Web应用时，必须把所有来自$_SERVER中以HTTP_开头的请求头字段视为不可信外部输入，全面追踪它们是否流入日志表INSERT语句、审计看板SQL或前端HTML模板。对于第18关这类仅在登录成功后才触发日志入库的代码，必须先备妥合法基线账号进入受保护分支，再检查uagent的数据库写入与HTML输出边界。同时应检查表中列定义长度（uagents.uagent为varchar(256)）以及代码里是否存在误导性日志记录错误。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-18/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /sqli-labs/Less-18/index.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Content-Type: application/x-www-form-urlencoded
Content-Length: 36
Origin: http://192.168.216.129
Referer: http://192.168.216.129/sqli-labs/Less-18/
Connection: close

uname=Dumb&passwd=Dumb&submit=Submit
```

打开页面时第69行会立刻输出客户端来源IP（Your IP ADDRESS is）。提交合法基线账号Dumb与正常浏览器User-Agent后，服务端返回HTTP 200，在蓝色字体区域打印原始User-Agent字符串，并渲染images/flag.jpg，数据库表security.uagents新增一条记录。若账号密码错误，服务端进入else分支渲染images/slap.jpg，不会执行第103行的INSERT日志写入语句。

2、输入源与前置逻辑定位。第37行到第62行的check_input函数将substr字节截断阈值设为20字节，其余逻辑与第17关一致。第66行与第67行分别读取$_SERVER[HTTP_USER_AGENT]与$_SERVER[REMOTE_ADDR]，均未执行长度限制或转义处理。一个值得指出的真实源码缺陷在第90行到第93行：程序写入Less-18/result.txt时，标签写着User Agent:，实际拼接的变量却是uname，属于典型的变量误写Bug。第97行登录查询按users.id降序排列并附加LIMIT单行限制，在存在重复用户名时会优先取id较大的记录。

3、核心汇聚点白盒审计。核心汇聚点位于第103行到第104行：向security.uagents表的uagent、ip_address与username三列执行INSERT插入，VALUES中依次填入单引号包裹的uagent变量、单引号包裹的IP变量以及未经再次包裹的uname变量。可以看到三个插入值中，uname因经过check_input已带引号包裹（纯数字除外），IP来自服务端socket地址相对可控但若未来改取X-Forwarded-For头也会变为外部可控输入，而uagent则是完全裸露的原始HTTP请求头。此外存在两重额外风险：一是第109行直接输出原始uagent未调用htmlspecialchars，构成反射型XSS隐患；二是第112行在成功分支中仍调用print_r(mysql_error())，任何破坏INSERT单引号配对的异常User-Agent都会直接吐出MySQL语法错误。对照setup-db.php可见uagents表结构为id、uagent varchar(256)、ip_address varchar(35)、username varchar(20)。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：以下为依据Less-18/index.php与setup-db.php源码整理的受控基线与请求头边界对照记录，不含攻击载荷。

[对照1] 合法账号配正常User-Agent
  执行路径：SELECT通过，执行INSERT写入security.uagents成功
  页面特征：HTTP 200，显示IP地址、原始User-Agent文本及flag.jpg，无报错

[对照2] 错误账号配异常User-Agent
  执行路径：第97行SELECT返回0行，跳过第103行INSERT与第109行UA回显
  页面特征：HTTP 200，仅显示IP地址与slap.jpg，无报错（易漏判请求头注入面）

[对照3] 合法账号配含未配对单引号的User-Agent
  执行路径：SELECT通过，进入第103行INSERT，单引号破坏VALUES第一个字段定界
  页面特征：第112行直接打印MySQL语法错误提示，同时第109行原样回显UA并展示flag.jpg

[对照4] 合法账号配含HTML标签特征字符的User-Agent
  代码行为：第109行直接echo未转义字符串
  审计结论：同一请求头字段同时构成SQL注入与反射XSS双风险面

[对照5] 纯数字用户名边界检查
  代码行为：check_input对纯数字返回无引号整数，INSERT第三个字段也会以整数形式拼入

[对照6] 日志文件result.txt核查
  代码缺陷：第91行把$uname误写成User Agent标签写入文件，与实际请求头不一致

[数据库表约束]
  security.uagents.uagent定义为varchar(256)，超长请求头在严格模式下会触发写入错误
```

5、工程级修复与安全加固。工程修复需覆盖数据库写入、前端输出与辅助配置三个层面。首先将第97行SELECT和第103行INSERT全部迁移至PDO或mysqli预处理语句，使用占位符分别绑定uagent、ip_address和username，确保HTTP请求头中的任何引号或特殊符号均只被存储为字面数据。其次在入库前对uagent按表结构执行多字节安全截断（不超过256字符），避免严格SQL模式下因超长头导致写入异常；同时明确不要盲信可伪造的X-Forwarded-For头。再次对第109行所有向HTML输出的用户可控值（包括uagent、IP和错误消息）统一使用htmlspecialchars并指定ENT_QUOTES与UTF-8编码，彻底阻断反射型XSS。最后移除第112行与第122行的mysql_error直接回显，并修正或移除第91行存在标签错误与明文隐患的result.txt调试日志。

6、修复后回归验证。修复后按四步执行回归核验。第一步使用合法账号与常规浏览器User-Agent登录，确认flag.jpg正常展示且security.uagents新增一条完整记录。第二步在合法登录请求中传入含单引号、双引号及尖括号的受控测试User-Agent，验证INSERT正常入库无任何数据库报错，且HTML响应中尖括号已被实体转义而非原样输出。第三步传入超过256字符的User-Agent，验证服务端安全截断后平稳入库，不出现数据库长度溢出错误。第四步验证错误密码提交时不触发INSERT也不暴露任何数据库错误，且静态扫描确认代码中已无HTTP请求头直接拼接SQL或裸输出HTML。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、只审计表单参数而忽略HTTP请求头。

- 现象：看到uname和passwd都调用了check_input就判定第18关已修复SQL注入。
- 原因：开发者对$_POST做了保护却信任了$_SERVER[HTTP_USER_AGENT]，而请求头在HTTP协议中同样完全由客户端控制。
- 解决：在审计规范中把所有$_SERVER[HTTP_*]请求头、Cookie以及URL路径统一纳入不可信输入源清单。

2、未提供合法账号导致触达不到INSERT分支。

- 现象：在未登录状态下修改User-Agent观察页面没有任何变化，误以为UA没有参与数据库交互。
- 原因：第103行的INSERT语句严格位于第100行登录成功分支内，认证失败时根本不会执行该查询。
- 解决：审计后置动作（审计日志、积分更新、偏好记录）时必须具备合法前置状态以完整覆盖目标代码分支。

3、忽略同一字段叠加的反射型XSS风险。

- 现象：修复了INSERT语句参数化后，仍保留了第109行直接echo原始uagent的代码。
- 原因：同一个不可信请求头同时流向SQL汇聚点与HTML输出汇聚点，只修SQL不修HTML转义会留下XSS漏洞。
- 解决：严格按上下文编码原则实施防护：入库使用预处理绑定参数，前端输出使用htmlspecialchars实体转义。

4、被result.txt里的错误日志标签误导。

- 现象：排查日志时看到result.txt里User Agent字段写着Dumb，误以为浏览器UA被中间件改写。
- 原因：Less-18/index.php第91行源码错误地将$uname变量拼接到了User Agent标签之后。
- 解决：日志异常排查应回到写入点源码逐行核对变量绑定关系，切勿轻信未经校验的文本标签。

## 六、问题与解答

**问：为什么PHP里来自$_SERVER数组的HTTP请求头同样不可信？**

答：在PHP运行机制中，$_SERVER数组里所有以HTTP_开头的键（如HTTP_USER_AGENT、HTTP_REFERER、HTTP_X_FORWARDED_FOR）都是Web服务器直接从客户端发送的原始HTTP报文头解析填充的。客户端只要借助浏览器插件、curl或代理工具即可随意修改这些值，其可控程度与GET或POST参数完全相同，绝不能直接拼接进SQL或HTML。

**问：第18关的check_input和第17关相比有什么细微差别？**

答：两关的check_input函数结构几乎一致，核心差别在于截断长度参数：第17关第44行使用substr将输入截断为15字节，而第18关第42行放宽到20字节以对齐users.username列定义varchar(20)。此外第18关对uname和passwd两个表单字段都调用了该函数，只遗漏了HTTP_USER_AGENT请求头。

**问：INSERT语句报错时第18关为什么同时存在安全隐患和业务数据丢失？**

答：第103行的INSERT语句本来负责把登录成功的客户端环境记录到security.uagents审计表中。如果攻击者或异常客户端发来含未配对单引号的User-Agent导致SQL语法错误，不仅第112行会向前端泄露数据库错误详情，而且这条本该记录的登录审计日志也会写入失败，造成安全追溯链条出现盲区。

**问：为什么说REMOTE_ADDR比X-Forwarded-For更适合做默认来源IP？**

答：REMOTE_ADDR来自操作系统TCP握手层面的对端地址，普通客户端在没有控制中间代理的情况下无法直接伪造；而X-Forwarded-For属于普通HTTP请求头，可以被任意客户端随意篡改。只有在部署了可信反向代理并严格校验代理跳数的架构下，才应解析可信链条中的客户端真实IP，且入库和输出时仍必须按不可信字符串做参数化与转义。

**问：在大型项目里如何避免日志入库功能反复出现请求头注入？**

答：最佳实践是把HTTP访问日志和业务审计日志写入逻辑收口到统一的公共中间件或异步日志收集管道中，禁止每个业务脚本自行拼写INSERT语句。若确实需要落地数据库表，统一封装经过安全审计的预处理入库函数，自动执行字段白名单、多字节长度截断与绑定参数操作，从架构上杜绝散落的手工拼接。

## 七、总结

- HTTP请求头如User-Agent完全由客户端可控，与POST表单字段处于同一信任边界，不可直接拼入SQL或HTML。
- 第18关的INSERT注入与UA反射回显都位于登录成功分支内，审计后置日志入库必须结合合法前置状态。
- 同一输入源可能同时流向SQL汇聚点与HTML汇聚点，需同步落实参数化查询与htmlspecialchars上下文转义。
- Less-18还存在result.txt标签误写uname、check_input截断为20字节以及mysql_error暴露等真实源码细节。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP注入漏洞防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Injection_Prevention_Cheat_Sheet.html)
