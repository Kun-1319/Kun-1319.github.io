---
layout: post
title: SQLi-Labs第46关数值型排序报错回显Writeup
date: "2026-12-17 14:20:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, order-by, error-based, numeric, mysql-query, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第46关数值型排序报错回显（目录：`Less-46/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-46`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools、PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第46关
- 请求方式与参数：GET，核心参数为查询字符串参数sort，源码接收后赋给变量$id
- 核心关注点：ORDER BY子句无引号直接拼接，调用mysql_query并回显mysql_error报错
- 考点：排序子句注入成因、标识符与值占位符差异、旧版mysql扩展报错泄露、日志追加与表格输出卫生

## 三、解题思路

本关位于SQLi-Labs的ORDER BY排序子句专项序列起点，页面标题明确标为ORDER BY-Error-Numeric。业务意图是让用户通过GET参数sort传入列序号或排序字段，由后端对users表结果集进行排序后展示ID、USERNAME、PASSWORD三列。由于排序子句位于查询语法结构位置而非普通WHERE等值条件位置，开发者若误把外部参数当作常规数据值直接拼接，就会打破SQL语句与数据边界，同时暴露数据库底层语法错误信息。

本地源码第14至23行读取GET参数sort赋给$id，仅做isset存在性判断便将其追加写入同目录result.txt日志，随后直接拼入SELECT全表查询的ORDER BY $id子句并交给mysql_query执行。排序位置不带引号包裹，数据库会把它解析为列索引、列名或表达式。当mysql_query返回false时，第55行通过print_r直接输出mysql_error内容，构成清晰的报错反馈通道。更关键的是，ORDER BY位置不能使用普通值占位符参数化，必须依靠列名与排序方向白名单映射。

审计本关采用从入口到汇聚点的静态追踪加基线对照思路。先核对sql-connect.php中的旧版mysql连接方式与错误抑制配置，再检查sort参数是否经过类型约束、枚举校验或白名单映射，随后逐行确认SQL拼接结构、result.txt写入位置、错误分支回显以及HTML表格输出转义情况。最后围绕正常基线与受控边界输入对比状态码、表格行序及错误提示变化，并据此设计白名单与单语句加固方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-46/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-46/index.php?sort=1 HTTP/1.1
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

未传sort参数时，第59至65行输出提示文本与Less-46.jpg图片并附D4rk署名；传入合法列序号1时，数据库按users表第1列排序并返回HTML表格，状态码为200 OK。若对照传入不同合法列序号2或3，可见表格行顺序随对应列值变化。本例依据本地源码结构整理，密码列已做脱敏示意。

2、输入源与前置逻辑定位。第13行引入sql-connect.php，该文件引入db-creds.inc后调用@error_reporting抑制PHP运行警告，并使用已废弃的mysql_connect与mysql_select_db建立连接。第14至15行直接提取GET参数sort并赋给$id，仅判断isset，未检查is_numeric、字符集或长度上限。第18至20行以追加模式打开result.txt，将原始sort值前缀SORT后换行写入，既缺乏输入换行净化，也把调试日志放在Web可直接访问的关卡目录中。

3、核心汇聚点白盒审计。核心汇聚点位于第22至23行，语句模板为SELECT全表查询后直接拼接ORDER BY $id，没有引号包裹也没有白名单校验。成功分支第39至48行通过mysql_fetch_assoc遍历行数据，未做htmlspecialchars转义就直接输出id、username、password单元格内容，存在二阶HTML或脚本注入隐患；第30行table属性还存在引号未闭合的HTML瑕疵。失败分支第52至57行直接调用print_r打印mysql_error，把表结构或语法解析细节暴露给前端调用方。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项01-缺省访问
输入类别：不携带sort查询参数
代码分支：第59至65行else提示分支
观测要点：返回参数提示、Less-46.jpg及D4rk署名，无SQL执行

对照项02-基线列序号
输入类别：合法列序号1或2或3
代码分支：第24至51行表格渲染分支
观测要点：状态码200，users表行顺序按目标列正常调整

对照项03-超范围列序号
输入类别：超出表列数的整数占位输入
代码分支：第52至57行mysql_error分支
观测要点：MySQL判定排序列未知，页面直接回显数据库报错信息

对照项04-非白名单表达式
输入类别：受控占位符<conceptual_order_expr>
代码分支：语法合法则进入表格渲染，非法则进入错误分支
观测要点：证明外部字符串直接参与ORDER BY语法解析，而非作为数据值处理

对照项05-日志与输出卫生
输入类别：含控制字符或HTML标记的概念测试样本
代码分支：第19行日志写入与第43至45行单元格输出
观测要点：确认原始输入进入result.txt且表字段未做HTML实体编码

对照项06-防护边界核验
核心结论：ORDER BY不能依赖普通值占位符参数化
验证方式：对照预编译值占位符与白名单映射后的SQL执行计划差异
审计结论：仅允许服务端硬编码列名映射及ASC或DESC方向常量进入语句
```

5、工程级修复与安全加固。工程修复需同步消除四类问题。第一，迁移旧版mysql扩展至PDO或mysqli，关闭生产环境错误回显并改为服务端脱敏日志记录。第二，对sort与可选方向参数实施严格白名单映射，例如将外部枚举键1、2、3或id、username、password映射为服务端写死的列名常量与ASC或DESC关键字，未命中则拒绝请求并返回400或回退到默认排序。第三，移除Web目录下的result.txt明文追加逻辑，如需审计日志应写入目录外受控路径并转义换行符。第四，表格输出统一使用htmlspecialchars并修正table标签属性引号，同时避免在业务页面直接回显口令字段。

6、修复后回归验证。修复后按四类用例回归。其一，缺省sort与非法键值均返回统一默认排序或标准400提示，响应体不出现MySQL语法或列信息。其二，合法白名单键1、2、3仍按预期列稳定排序。其三，输入受控非白名单占位字符时，白名单校验在拼装SQL前拦截，数据库层不执行任何动态表达式。其四，核对关卡目录不再新增或追加明文result.txt，所有单元格输出中的特殊HTML字符均被正确实体化。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误以为值占位符能直接修复ORDER BY。

- 现象：在预编译语句中将ORDER BY后改为绑定参数后，查询不报错但表格顺序完全不随参数变化。
- 原因：预编译值占位符仅绑定字面量数据，数据库会把传入列名当作常量字符串，导致所有行排序键相同。
- 解决：将动态列名和排序方向拆分为独立白名单映射表，仅把服务端硬编码的标识符与ASC或DESC常量写入SQL。

2、忽略mysql_error泄露带来的侧信道放大。

- 现象：认为没有WHERE参数化缺陷就无大碍，仍保留第55行的错误回显分支。
- 原因：数据库报错直接暴露解析状态、字段位置与语法细节，大幅降低恶意探测成本。
- 解决：线上统一返回通用错误提示，将带请求标识的完整错误细节仅写入服务端受控日志。

3、忽略result.txt日志的Web暴露风险。

- 现象：仅关注SQL注入修复，却保留第18至20行向关卡当前目录追加记录的代码。
- 原因：原始请求参数未净化且日志位于Web根目录内，可能引发日志伪造、敏感记录泄露及并发写入异常。
- 解决：将日志迁出Web可访问路径，限制文件权限，并使用结构化日志库对控制字符做转义。

4、把mysql_fetch_assoc结果直接输出到HTML。

- 现象：表格虽然按预期排序，但源码第43至45行和第30行存在未转义输出与标签闭合瑕疵。
- 原因：数据库中的异常用户名等字段若含HTML片段，浏览器会直接解释渲染，带来二阶XSS隐患。
- 解决：输出前统一使用htmlspecialchars并指定ENT_QUOTES与UTF-8编码，同时补齐标准HTML结构。

## 六、问题与解答

**问：为什么ORDER BY子句不能直接使用预编译的值占位符进行安全参数化？**

答：SQL语法解析阶段把ORDER BY后的项视为列名、列序号或表达式，而预编译值占位符只负责传输字面量数据。如果强行把列名作为值绑定，数据库引擎会把它当成固定常量字符串参与排序，所有记录得到相同排序值，业务逻辑随之失效。因此动态排序必须依靠服务端白名单字典把合法输入映射为固定列名与ASC或DESC关键字，而不是依赖普通值占位符。

**问：第46关源码中同时存在sql-connect和第55行报错输出有什么关系？**

答：sql-connect.php中的@error_reporting只屏蔽PHP自身运行期警告与通知，并不会拦截业务代码主动调用的mysql_error函数。当第23行mysql_query因SQL解析或语义错误返回布尔值false时，程序会进入第52至57行else分支，并用print_r把底层MySQL错误字符串直接输出到网页黄色字体区域。因此安全治理必须同时处理PHP错误级别与显式数据库错误回显。

**问：第46关和后续第48关以及第50关在源码层面有哪些最关键的结构差异？**

答：三者都使用无引号包裹的ORDER BY变量拼接，但底层API与错误可见性不同。第46关使用已废弃的mysql_query并保留mysql_error显式报错分支；第48关同样使用mysql_query但删除了else报错分支，变成静默无回显模式；第50关切换为mysqli_connect与mysqli_multi_query，引入多语句执行风险并保留mysqli_error报错回显。审计时要分别识别语法位置、API能力和错误反馈通道。

**问：如果业务确实需要支持按多列和升降序组合排序该如何设计白名单方案？**

答：推荐把排序字段与排序方向拆成两个独立且强约束的输入项。字段名通过关联数组映射到受信任的物理列名，方向仅接受规范化小写后命中的asc或desc映射结果。对于多列组合，限制最大排序字段数量并对输入数组逐项校验去重，全部通过后再用固定逗号拼接服务端白名单常量。任何未命中项立即拒绝或忽略，绝不允许客户端直接传递原始表达式、函数名或子句片段。

**问：为什么源码里把sort参数写入result.txt也会被归类为需要整改的隐患？**

答：第18至20行直接用fopen追加模式把未净化的用户输入写入与index.php相同的Web目录。这带来至少三类风险：其一，攻击者或测试者传入换行等控制字符可伪造多条看似正常的审计记录；其二，Web根目录下的文本日志可能被外部直接下载读取，暴露历史请求特征；其三，高并发追加缺乏文件锁，易造成行内容交错损坏。应移出Web目录并改用正规日志组件。

## 七、总结

- ORDER BY属于SQL标识符与关键字位置，普通值占位符无法安全参数化，必须使用列名与方向白名单映射。
- 第46关特征是无引号ORDER BY拼接、旧版mysql_query执行以及第55行显式mysql_error报错回显。
- error_reporting抑制不能替代移除显式数据库报错输出，生产环境应统一返回脱敏提示并记录受控日志。
- 审计真实源码时还需同步关注result.txt明文日志暴露、未转义表格渲染以及password字段直接展示等伴生问题。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
