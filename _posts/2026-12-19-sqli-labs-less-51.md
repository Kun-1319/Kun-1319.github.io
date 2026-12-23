---
layout: post
title: SQLi-Labs第51关单引号堆叠排序报错Writeup
date: "2026-12-19 14:00:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, order-by, stacked, error-based, single-quote, mysqli-multi-query, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第51关单引号堆叠排序报错（目录：`Less-51/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-51`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools、PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第51关
- 请求方式与参数：GET，核心参数为查询字符串参数sort，源码接收后赋给变量$id
- 核心关注点：ORDER BY子句外层带单引号包裹拼接，调用mysqli_multi_query且回显mysqli_error报错
- 考点：单引号包裹叠加堆叠API、标题报错不一致、错误处理脱敏、白名单与最小权限修复

## 三、解题思路

第51关与第50关一样属于mysqli_multi_query堆叠排序报错系列，差异在于第23行在排序变量外层包裹了单引号。与第47关类似，这既使正常数字列序号退化为常量字符串而破坏排序功能，又不能阻止引号边界被破坏后的SQL拼接与多语句执行风险。页面第5行HTML标题同样误标为ORDER BY Clause Blind based，而第69行实际会回显mysqli_error原文。

第13至21行加载sqli-connect.php、关闭PHP错误报告、读取GET参数sort并追加写入result.txt。第23行构造带单引号包裹的ORDER BY变量拼接语句，第25行交给mysqli_multi_query执行。当用户输入纯数字时，数据库把它当作字符串常量，行序保持不变；当用户输入破坏单引号定界符的语法字符时，首条语句失败会触发第69行mysqli_error输出，且底层接口依然保留多语句解析能力。

对比第50关与第51关源码确认核心差异在第23行引号包裹与第77行Less-51.jpg图片引用。审查重点涵盖四条线：引号造成的语义失真、mysqli_multi_query引入的堆叠能力、第69行违反错误处理准则的显式报错回显，以及result.txt日志与printf无转义输出。整改策略直接消除无效引号与多语句函数，统一实施白名单与脱敏异常框架。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-51/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-51/index.php?sort=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml
Accept-Language: zh-CN,zh
Connection: close

HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8
Connection: close

<div style="margin-top:70px">Welcome Dhakkan<br>
<table border=1>
<tr><th>ID</th><th>USERNAME</th><th>PASSWORD</th></tr>
<tr><td>1</td><td>Dumb</td><td>...</td></tr>
</table>
</div>
```

未传sort参数时，第73至78行输出数值提示与Less-51.jpg，无D4rk署名；传入sort=1、2、3时，由于第23行带单引号包裹，结果表格虽然正常渲染但行序不随数字切换。若定界符闭合被破坏导致首句解析失败，页面无视Blind标题直接输出mysqli_error报错。本报文按源码推导整理。

2、输入源与前置逻辑定位。第13行引入sqli-connect.php获取$con1连接对象，第14行调用error_reporting(0)。第15至16行直接读取GET参数sort赋给$id并仅做isset检查。第19至21行把未经净化的输入明文追加至关卡目录result.txt。第73至78行缺少参数时展示Less-51.jpg，第75行提示文案仍要求输入数值，与第23行单引号语法相互矛盾。

3、核心汇聚点白盒审计。第23至25行在单引号包裹的ORDER BY位置直接拼接$id并交由mysqli_multi_query执行，既造成业务排序失效又留下高危多语句攻击面。第42至62行通过mysqli_store_result取回首结果集后用mysqli_fetch_row与printf直接输出字段，缺乏HTML实体编码与结果集释放。第66至71行直接调用print_r打印mysqli_error，暴露了数据库报错细节与引号解析上下文。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项01-缺省访问
输入类别：不携带sort参数
代码分支：第73至78行else分支
观测要点：显示数值输入提示与Less-51.jpg，提示语与引号语法矛盾

对照项02-引号常量效应
输入类别：合法数字1、2、3
代码分支：第25至64行表格渲染分支
观测要点：返回200 OK且表格存在，但行顺序不随参数变化

对照项03-定界符与报错反差
输入类别：受控占位符<conceptual_quote_error>
代码分支：第66至71行mysqli_error分支
观测要点：无视Blind标题直接打印底层数据库错误字符串

对照项04-多语句接口风险
输入类别：受控占位符<conceptual_stacked_quote>
代码分支：第25行mysqli_multi_query调用
观测要点：确认在引号闭合被突破后接口层面具备多语句执行能力

对照项05-日志与输出审计
输入类别：控制字符或HTML片段概念样本
代码分支：第19行result.txt写入与第49至55行printf输出
观测要点：Web目录日志未隔离且单元格输出未转义

对照项06-目标架构对照
核心结论：去除引号、禁用mysqli_multi_query并应用白名单映射
验证方式：校验合法键正常排序、异常输入统一脱敏拦截
审计结论：彻底收敛语法边界、错误处理与账号权限风险
```

5、工程级修复与安全加固。修复方案由四项协同构成。第一，移除ORDER BY后多余单引号，使用服务端白名单字典把合法字段键与排序方向映射为硬编码常量。第二，用单语句mysqli_prepare或PDO替换mysqli_multi_query，彻底关闭多语句执行通道并及时释放结果集。第三，遵循错误处理安全规范，删除前端print_r打印mysqli_error的代码，改为统一返回通用错误提示与追踪ID，详细报错仅写入服务端脱敏日志。第四，配合数据库只读最小权限账号、移出result.txt日志并实施HTML转义。

6、修复后回归验证。修复后分别核验功能、安全与错误处理。功能方面，合法白名单键1、2、3能真实驱动表格行序变化，消除原引号导致的失效问题。安全方面，引号异常或非白名单占位输入均被前置白名单直接拒止，代码审查确认无mysqli_multi_query调用残留。错误处理方面，模拟数据库连接或查询故障时，浏览器只收到通用错误页且无任何mysqli_error细节泄露，服务端受控日志可正常检索关联追踪ID。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、以为单引号包裹能挡住多语句接口风险。

- 现象：看到第23行变量被单引号包裹，便低估了第25行mysqli_multi_query的实际威胁。
- 原因：单引号只改变了字符串上下文，并未建立结构隔离，一旦定界符失衡仍可触发后续语法解析。
- 解决：必须同时移除拼接、切换单语句驱动并实行严格白名单映射，不可依赖引号充当边界防线。

2、忽略标题和提示文案带来的双重误导。

- 现象：误以为本关是无报错盲注且支持数字列排序，导致测试设计偏离实际代码行为。
- 原因：第5行标题错标为Blind，第75行提示语要求数值，但真实代码是带引号报错型。
- 解决：始终以第23行SQL拼装点、第25行执行函数与第69行错误分支为判断依据。

3、只修报错回显不修多语句驱动。

- 现象：删掉第69行mysqli_error输出后，认为接口已经达到安全发布标准。
- 原因：删报错只会把第51关变成类似第53关的静默形态，并未消除mysqli_multi_query的堆叠能力。
- 解决：优先根治底层执行接口与白名单校验，关闭错误回显仅作为纵深防御的最后一层。

4、忽视printf输出与资源回收细节。

- 现象：修复SQL层后仍保留第42行未释放结果集及第49至55行未转义输出。
- 原因：长期运行易积累内存占用，且缺乏HTML编码会在表内存在特殊字符时破坏页面甚至引发XSS。
- 解决：统一采用htmlspecialchars处理输出字段，并在查询结束阶段显式释放结果集资源。

## 六、问题与解答

**问：第51关和第47关都采用了单引号包裹的报错模式二者核心差异是什么？**

答：第47关调用的是旧版单语句mysql_query接口并在报错分支输出mysql_error，单次执行通常局限于一条查询语句；而第51关切换到sqli-connect.php并使用支持多语句的mysqli_multi_query接口，在报错分支输出mysqli_error，同时把fetch方式改为mysqli_store_result配mysqli_fetch_row与printf。两关的危险上限不在同一量级。

**问：在错误处理安全角度第51关暴露底层报错会带来哪些具体风险？**

答：直接回显mysqli_error会把数据库类型、引号闭合位置、语法解析报错点乃至列名表名等内部信息泄露给外部调用方。攻击者可据此快速确认参数所处SQL上下文，省去大量盲猜成本。同时本关还用error_reporting(0)屏蔽了PHP运行时错误，导致开发者自己看不到代码隐患却把数据库报错拱手交给前端，属于典型的本末倒置。

**问：如果项目里确实有个别运维脚本需要多语句执行应该如何与Web接口隔离？**

答：首先绝对不要在面向用户的普通Web查询接口中复用mysqli_multi_query，也不要在通用连接封装里默认开启多语句模式。确有数据库迁移或离线初始化脚本需要多语句时，应将其与在线Web应用彻底分离，放入受控命令行工具或独立发布流水线中运行，使用独立受限权限且不接收来自外部HTTP请求的未校验拼接参数。

**问：第51关源码中除了SQL问题外还有哪些符合白盒顺手整改的低成本点？**

答：第一，把第19至21行向关卡目录写入result.txt的调试逻辑移除或迁到Web根目录外并净化换行符；第二，修正第32行table标签未闭合的引号以及重复关闭的font标签；第三，把第49、52、55行的printf原样输出替换为htmlspecialchars转义输出；第四，将第5行错误的Blind标题更新为准确描述，减少后续维护团队的误判成本。

**问：为什么修复排序接口后还需要把数据库账号降权到最小权限集合？**

答：因为安全工程遵循纵深防御原则，假设应用层白名单或驱动配置未来在需求迭代中出现意外回退，数据库层的权限边界仍能充当最后一道硬闸门。对只读排序展示功能而言，专用账号只需对目标表拥有SELECT权限，屏蔽写入、删除、改表和文件访问等能力，可以有效防止单点代码失误演变为全局数据灾难。

## 七、总结

- 第51关在第50关基础上给ORDER BY变量加了单引号，既破坏数字排序语义又保留mysqli_multi_query堆叠风险。
- 源码第5行误标Blind标题、第75行误写数值提示，但第69行实际会直接回显mysqli_error原文。
- 正确的错误处理应关闭前端数据库报错泄露并启用服务端脱敏告警，不可用error_reporting掩盖真实缺陷。
- 工程修复须同步完成去引号、白名单映射、替换为单语句API、最小权限账号与HTML转义。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP错误处理安全指南](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html)
