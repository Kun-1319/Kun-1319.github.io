---
layout: post
title: SQLi-Labs第19关Referer请求头报错注入Writeup
date: "2026-12-07 14:00:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, http-header, referer, insert-query, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第19关Referer请求头报错注入（目录：`Less-19/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-19`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第19关
- 请求方式与参数：HTTP POST登录表单与Referer请求头，核心参数为表单uname/passwd（受check_input保护）及HTTP头HTTP_REFERER（未清洗）
- 核心关注点：登录成功后执行的INSERT INTO security.referers语句直接拼接原始Referer，且回显报错与原始请求头
- 考点：Referer来源头不可信性、双列INSERT语句审计、变量命名混淆排查、SQL注入与反射XSS叠加治理

## 三、解题思路

第19关与第18关同属HTTP请求头注入系列，HTML标题标注为Referer报错型注入。在Web统计分析、防盗链检查与来源归因功能中，后端经常会把Referer请求头直接保存进数据库报表或展示在管理页面。由于浏览器通常自动填充Referer且很少被普通表单验证框架拦截，开发者极易遗漏对这一隐蔽输入源的安全转义与长度校验。

阅读Less-19/index.php可以发现，整体流程沿用第18关的双阶段结构：第76行和第77行使用check_input（20字节截断）保护POST表单字段uname与passwd，第97行执行登录SELECT查询。差异出现在第66行与第103行：第66行读取$_SERVER[HTTP_REFERER]，却仍沿用第18关的变量名uagent；登录成功后第103行向security.referers表的referer与ip_address两列执行INSERT插入（VALUES中均为单引号包裹的变量值），只有两列且不记录username。紧接着第109行直接输出未转义的Referer，第112行打印mysql_error返回值。

审计Referer相关功能时，不能仅靠浏览器地址栏或前端表单推测数据流，应检查所有读取HTTP_REFERER的位置及其下游写入表结构。白盒审查要特别警惕复制粘贴代码导致的变量名错位问题（如本关用uagent变量存放Referer），以及日志标签误写错误。此外，如果站点同时用Referer做来源校验或CSRF防御，也需明确Referer在特定场景下可能被代理修改或被Referrer-Policy策略清空。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-19/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /sqli-labs/Less-19/index.php HTTP/1.1
Host: 192.168.216.129
Content-Type: application/x-www-form-urlencoded
Content-Length: 36
Origin: http://192.168.216.129
Referer: http://192.168.216.129/sqli-labs/Less-19/
Connection: close

uname=Dumb&passwd=Dumb&submit=Submit
```

页面加载时第69行直接打印客户端来源IP。携带合法Referer与基线账号Dumb提交后，HTTP状态码为200，页面以蓝色字体显示Your Referer is及来源URL，并渲染images/flag.jpg，同时向security.referers表插入一条含来源与IP的记录。若去掉Referer请求头但凭据合法，PHP中HTTP_REFERER为空值，仍能正常进入成功分支并插入空字符串来源记录。

2、输入源与前置逻辑定位。第37行到第62行的check_input函数同样截断至20字节，第76行和第77行分别清洗uname与passwd。第66行直接把$_SERVER[HTTP_REFERER]赋值给变量uagent，这种变量名复用虽然不影响PHP执行，却极易在人工审查时让人误以为在操作User-Agent。第90行到第93行再次出现与第18关相同的复制粘贴Bug：向Less-19/result.txt写入的标签为Referer:，但实际写入的变量是已加引号的uname而非Referer。连接初始化来自第34行引入的sql-connect.php，第35行执行error_reporting(0)。

3、核心汇聚点白盒审计。核心汇聚点位于第103行到第104行：向security.referers表的referer与ip_address两列执行INSERT，直接拼接单引号包裹的uagent与IP变量。与第18关向uagents表写入三列不同，本关仅向referers表写入referer与ip_address两列（setup-db.php中referers.referer定义为varchar(256)，ip_address为varchar(35)）。由于变量uagent未经过任何转义或URL格式校验，任何包含未配对单引号的Referer都会破坏INSERT语句语法并在第112行暴露mysql_error详情。同时第109行直接echo原始Referer字符串，未调用htmlspecialchars，叠加了反射型XSS风险；且如果后台报表页也未转义读取referers表，还会演化为存储型XSS。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
实验说明：以下为依据Less-19/index.php与setup-db.php源码整理的受控基线与请求头边界对照记录，不含攻击载荷。

[对照1] 合法账号配正常Referer头
  执行路径：SELECT通过，INSERT向security.referers写入两列记录
  页面特征：HTTP 200，显示IP、来源URL及flag.jpg，无数据库报错

[对照2] 合法账号但请求中缺失Referer头
  执行路径：$_SERVER[HTTP_REFERER]为空值，INSERT插入空字符串referer
  页面特征：HTTP 200，显示Your Referer is: 后为空白，输出flag.jpg

[对照3] 错误账号配异常Referer头
  执行路径：第97行SELECT返回0行，跳过第103行INSERT与第109行回显
  页面特征：HTTP 200，仅输出IP地址与slap.jpg，报错不可见

[对照4] 合法账号配含未配对单引号的Referer头
  执行路径：SELECT通过，INSERT中单引号破坏第一个字段定界
  页面特征：第112行直接打印MySQL语法错误提示并展示flag.jpg，同时原样回显Referer

[对照5] 第18关与第19关写入表结构差异对照
  Less-18：security.uagents（uagent、ip_address、username三列）
  Less-19：security.referers（referer、ip_address两列）

[对照6] 源码维护缺陷核查
  第66行：变量名uagent实际存放HTTP_REFERER
  第91行：result.txt标签写Referer:，实际写入值却是$uname

[附加风险]
  第109行裸输出Referer导致反射XSS；若来源统计后台直接渲染表数据则构成存储XSS
```

5、工程级修复与安全加固。修复方案从参数化写入、URL格式校验、输出编码与错误脱敏四个方面落地。首先废弃旧版mysql扩展，使用PDO或mysqli预处理语句分别改造第97行SELECT与第103行INSERT，通过绑定参数将referer与ip_address作为纯数据写入security.referers。其次在业务层使用filter_var(FILTER_VALIDATE_URL)校验Referer格式（仅接受http与https协议，允许为空），并按varchar(256)上限安全截断，防止超长或异常协议来源污染统计表。再次在第109行以及未来读取referers表的所有前端展示页面中强制使用htmlspecialchars并指定ENT_QUOTES与UTF-8编码进行HTML上下文转义，彻底阻断反射与存储型XSS。最后移除mysql_error前端打印，重命名误导性变量uagent为referer，并清理result.txt错误调试日志。

6、修复后回归验证。修复验证涵盖四个核心断言。第一，提交合法账号与标准https来源Referer，确认正常登录并在referers表中产生正确记录。第二，缺失Referer头时请求应平稳成功并写入空值或NULL，无PHP未定义索引警告。第三，携带含单引号、双引号及非法协议特征的Referer值，验证不会触发MySQL语法报错，若启用URL白名单则记录被拦截或规范化为空值，且HTML回显经过完整实体转义。第四，验证错误密码不会触发INSERT写入，同时静态审计确认已无HTTP请求头直接拼接SQL或裸输出HTML的代码。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、被复制粘贴的变量名uagent误导审计结论。

- 现象：快速浏览第103行和第109行代码时看到变量名uagent，误以为第19关仍在处理User-Agent请求头。
- 原因：作者直接复制了第18关模板，仅把第66行的数组下标改成了HTTP_REFERER，却没有重命名接收变量uagent。
- 解决：代码审计必须向上回溯变量的真实赋值源头，不能仅凭变量命名推断数据来源。

2、误以为浏览器自动填充的Referer无法被篡改。

- 现象：认为正常浏览网页时用户无法编辑地址栏以外的Referer头，因此省略转义处理。
- 原因：Referer属于客户端可控HTTP请求头，通过代理工具或自定义HTTP客户端可以填入任意字符序列。
- 解决：严格遵循零信任输入原则，把所有HTTP请求头与表单参数同等看待并执行参数化与格式校验。

3、忽略第18关与第19关INSERT列数的差异。

- 现象：对照数据库结构时沿用三列假设，导致对referers表的审计记录不准确。
- 原因：uagents表包含uagent、ip_address和username三列，而referers表仅包含referer和ip_address两列。
- 解决：核对写入汇聚点时必须同步查阅setup-db.php或真实数据库表DDL，确认列数、类型和长度限制。

4、只修SQL注入而忽略潜在存储型XSS链路。

- 现象：使用预处理参数化安全保存了含HTML字符的Referer，却未在展示页面做转义。
- 原因：预处理语句忠实保存原始字符，如果前端或后台报表直接将数据库里的referer字段渲染进DOM，就会触发存储型XSS。
- 解决：坚持入库参数化与出库上下文编码双重策略，前端展示来源URL时还需校验协议是否为http或https。

## 六、问题与解答

**问：第19关和第18关在源码结构上有哪些实质性不同？**

答：主要差异有三处：第一，输入源从$_SERVER[HTTP_USER_AGENT]切换为$_SERVER[HTTP_REFERER]（尽管第66行仍沿用了旧变量名uagent）；第二，写入目标表从security.uagents切换为security.referers，插入列数也从三列缩减为referer与ip_address两列；第三，页面回显文案改为Your Referer is，日志文件标签改为Referer:但仍误写了$uname。

**问：为什么即使没有数据库错误回显Referer也不应直接作为可信来源依据？**

答：首先Referer头在HTTP规范中属于客户端自报字段，任意脚本工具都可以伪造成目标站内URL，因此绝不能单独作为CSRF防御或访问控制依据。其次在部分隐私插件或严格Referrer-Policy配置下，正常浏览器也不会发送Referer，会导致依赖它的业务误判。安全的CSRF防御应采用不可预测的同步令牌与SameSite Cookie属性。

**问：如果把Referer先用urlencode编码再入库能否彻底防注入？**

答：不建议把urlencode当作SQL防护手段。虽然urlencode会把单引号编码为百分号格式，从而表面上避开了部分SQL定界冲突，但它会改变原始数据语义（导致统计与查询失真），而且如果业务或报表其他位置执行了urldecode再拼接，依然会重新引爆二次注入。最规范的做法是使用预处理语句原样安全存储，再在展示时做上下文编码。

**问：为什么建议对保存入库的Referer额外校验协议是否为http或https？**

答：因为来源统计页面通常会把保存下来的Referer字段渲染为可点击的a标签href属性。如果只做了HTML实体转义而没有限制URL协议，一旦有人在Referer中写入javascript伪协议字符串，用户点击该来源链接时仍会触发跨站脚本执行。因此入库和渲染链接时必须同步限定协议白名单为http或https。

**问：开发团队在复制模板代码新增页面时应如何避免本关这类遗留Bug？**

答：应尽量避免直接复制整份业务PHP文件再手工修改局部字符串，因为这样极易带出第19关里的变量名错位、日志标签写错以及旧版转义函数遗漏等问题。更好的工程实践是抽象可复用的请求解析、预处理入库与审计日志公共组件，新接口通过配置和参数传入差异项，同时辅以代码评审与静态分析规则自动检出未用变量和拼接SQL。

## 七、总结

- 第19关把不可信来源转移至HTTP_REFERER头，通过两列INSERT写入security.referers并保留mysql_error回显。
- 复制粘贴代码导致第66行用uagent存放Referer且第91行日志误写uname，白盒审计必须逐行回溯赋值来源。
- Referer头既可能引发SQL注入也可能经第109行回显或报表页面触发反射与存储型XSS，需同步校验URL协议白名单。
- 工程修复应统一采用预处理绑定参数、URL格式验证、htmlspecialchars输出编码并清理错误回显与明文日志。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP注入漏洞防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Injection_Prevention_Cheat_Sheet.html)
