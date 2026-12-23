---
layout: post
title: SQLi-Labs第50关数值型堆叠排序报错Writeup
date: "2026-12-18 14:40:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, order-by, stacked, error-based, numeric, mysqli-multi-query, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第50关数值型堆叠排序报错（目录：`Less-50/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-50`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools、PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第50关
- 请求方式与参数：GET，核心参数为查询字符串参数sort，源码接收后赋给变量$id
- 核心关注点：ORDER BY子句无引号直接拼接，调用mysqli_multi_query且回显mysqli_error报错
- 考点：mysqli_multi_query堆叠风险、标题与真实报错反差、单结果集提取瑕疵、白名单与单语句加固

## 三、解题思路

从第50关开始进入ORDER BY堆叠注入系列，底层数据库连接文件从sql-connect.php切换为sqli-connect.php，查询函数由单语句mysql_query升级为支持多语句的mysqli_multi_query。需要特别注意的是，第50关HTML标题虽然写着ORDER BY Clause Blind based，但源码第66至71行实际上保留了print_r输出mysqli_error的报错分支，属于典型的标题与代码真实行为不一致案例。

第13行引入sqli-connect.php获取$con1连接，第14行显式调用error_reporting关闭PHP警告，第15至21行读取sort并追加写入result.txt。第23行将$id无引号拼入ORDER BY子句，第25行交给mysqli_multi_query执行。相比单语句查询函数，mysqli_multi_query允许数据库引擎一次解析执行由分号分隔的多条SQL语句，大幅放大了拼接缺陷的破坏上限。当首条语句出错返回false时，第69行直接输出mysqli_error内容。

审计时务必核对三处核心变化：连接文件变为sqli-connect.php、执行API变为mysqli_multi_query、结果集渲染变为mysqli_store_result配mysqli_fetch_row与printf。此外要重点指出标题Blind与第69行显式报错的矛盾，避免被标题误导。防御方案上必须双重治理，既要用白名单映射锁死ORDER BY语法位置，也要彻底废除mysqli_multi_query改为单语句接口。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-50/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-50/index.php?sort=1 HTTP/1.1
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

未传sort参数时，第73至78行输出数值输入提示与Less-50.jpg图片，移除了前四关的D4rk署名；传入合法列序号1、2、3时，mysqli_multi_query执行成功并由mysqli_store_result取出首个结果集按对应列排序渲染。遇到首句语法错误时，尽管标题写着Blind，页面仍会通过第69行回显mysqli_error信息。

2、输入源与前置逻辑定位。第13行引入sqli-connect.php，该文件通过mysqli_connect创建句柄$con1并选择数据库。第14行直接在页面顶部添加error_reporting(0)屏蔽PHP错误。第15至16行获取GET参数sort赋给$id且仅做isset检查。第19至21行依旧把原始值明文追加到同目录result.txt。第73至78行缺省分支引用../images/Less-50.jpg且无作者署名。

3、核心汇聚点白盒审计。汇聚点第23至25行是本关最高危位置，无引号ORDER BY拼接叠加mysqli_multi_query多语句执行能力，使得任意未拦截的语法边界都可能演变为多语句滥用风险。渲染阶段第42至62行仅调用一次mysqli_store_result读取首个结果集，未调用mysqli_free_result释放内存，也没有循环处理mysqli_next_result；第49、52、55行使用printf直接打印字段且未做HTML实体编码，若数据包含百分号或HTML标记仍存在显示异常与XSS隐患。失败分支第66至71行只检查首句失败并直接输出mysqli_error。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项01-缺省访问
输入类别：不携带sort参数
代码分支：第73至78行else分支
观测要点：显示数值输入提示与Less-50.jpg，无作者署名

对照项02-正常列排序
输入类别：合法列序号1、2、3
代码分支：第25至64行表格渲染分支
观测要点：mysqli_store_result取回首结果集，表格按目标列排序

对照项03-标题与行为反差
输入类别：超范围列序号或语法错误概念输入
代码分支：第66至71行mysqli_error分支
观测要点：页面标题写着Blind，但实际直接回显mysqli_error报错文本

对照项04-多语句能力风险
输入类别：受控占位符<conceptual_stacked_boundary>
代码分支：第25行mysqli_multi_query多语句执行通道
观测要点：审计确认API原生允许多条SQL语句在同一调用中解析执行

对照项05-资源与输出审查
输入类别：结果集遍历与字段展示路径
代码分支：第42至62行mysqli_fetch_row与printf
观测要点：缺乏mysqli_free_result释放、缺乏HTML转义且首句以外错误不可见

对照项06-目标架构对照
核心结论：废除mysqli_multi_query并强制白名单映射
验证方式：改用单语句接口配最小权限数据库账号并关闭错误回显
审计结论：同时消除多语句攻击面、ORDER BY拼接与报错泄露
```

5、工程级修复与安全加固。修复需要API收敛与输入治理并进。第一，将mysqli_multi_query彻底替换为单语句的mysqli_prepare或PDO预编译接口，从驱动能力层禁止单次请求执行多条SQL语句。第二，对ORDER BY列键名与排序方向实施严格白名单映射，绝不允许外部原始输入进入SQL字符串。第三，落实数据库账号最小权限原则，常规列表查询账号只授予目标表SELECT权限，禁止结构变更与文件读写权限。第四，移除前端mysqli_error回显，补齐资源释放与htmlspecialchars输出转义，清理result.txt明文日志。

6、修复后回归验证。回归测试验证四项结果。其一，合法白名单键1、2、3仍按预期列稳定排序并完整渲染表格，结果集释放正常无连接泄漏。其二，非白名单键或包含多语句分隔概念字符的输入被应用层白名单在执行前拦截。其三，驱动层确认不再调用mysqli_multi_query，数据库低权限账号无权执行非查询类操作。其四，强制触发数据库异常时前端只显示脱敏通用提示，不回显mysqli_error原文。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、轻信HTML标题误判本关没有报错回显。

- 现象：看到页面标题写着ORDER BY Clause Blind based，便直接跳过错误回显审查。
- 原因：第66至71行明确调用了print_r输出mysqli_error，标题属于复用旧模板时未同步修改的瑕疵。
- 解决：审计结论一律以真实执行源码与实际响应为准，不依赖页面标题或注释描述。

2、以为迁移到mysqli就自动防止了注入。

- 现象：看到代码不再使用旧版mysql扩展而改用mysqli，便认为安全问题已经解决。
- 原因：mysqli本身只是现代驱动，如果不使用预编译与白名单而是直接拼接并调用mysqli_multi_query，风险反而更高。
- 解决：严禁在业务查询中使用mysqli_multi_query，必须配合单语句API、参数化与标识符白名单。

3、忽略首语句之外的错误与资源管理。

- 现象：第25行仅判断首条语句是否成功，第42行取出结果集后也未释放资源。
- 原因：mysqli_multi_query的返回值仅反映第一条语句状态，未清理结果集还会带来连接状态污染与资源泄漏。
- 解决：改用单语句查询并显式释放结果集，同时按标准错误处理流程捕获所有异常。

4、忽略数据库账号权限过大的放大效应。

- 现象：业务列表查询使用高权限账号连接数据库，一旦发生多语句拼接后果不堪设想。
- 原因：驱动多语句能力与高权限数据库账号叠加，会把普通查询漏洞放大为数据篡改或跨库访问风险。
- 解决：严格贯彻最小权限原则，为只读展示模块配置仅含SELECT权限的独立数据库账号。

## 六、问题与解答

**问：为什么说第50关的危险上限明显高于前面的第46关和第48关？**

答：第46关和第48关使用的是旧版mysql_query接口，默认一次调用只允许执行单条SQL语句；而第50关在第25行换成了mysqli_multi_query，该接口设计初衷就是支持一次发送并执行由分号分隔的多条SQL语句。当它与无引号ORDER BY字符串拼接以及高权限数据库账号同时出现时，风险不再局限于读取当前排序结果，而可能演变为多语句滥用。

**问：第50关源码中页面标题与实际错误回显行为存在什么明显矛盾？**

答：打开Less-50/index.php可以看到第5行HTML标题为ORDER BY Clause Blind based，看起来像是无报错盲注关卡；但继续往下读到第66至71行会发现，程序在mysqli_multi_query返回false时依然调用print_r输出mysqli_error内容。这说明标题只是开发者从模板复制时未及时更新，真实行为依然属于报错回显型。

**问：第50关在结果集渲染和printf用法上有哪些容易忽略的代码质量问题？**

答：源码第42行只调用了一次mysqli_store_result取出首个结果集，结束循环后没有调用mysqli_free_result释放内存，也没有关闭连接。同时第49、52、55行使用printf配合%s输出单元格数据，既没有比直接echo提供HTML实体编码防护，还容易在开发者误把变量放到格式字符串首位时诱发格式化问题。正规写法应统一使用htmlspecialchars。

**问：为什么mysqli_multi_query的返回值判定在多语句场景下本身不够可靠？**

答：根据PHP官方文档语义，mysqli_multi_query的布尔返回值只表明第一条SQL语句的语法与执行准备是否成功，后续语句即使出现错误也不会直接让该if条件变成false，必须配合循环调用mysqli_next_result才能完整感知。因此在不需要批量脚本执行能力的Web业务接口中，最安全且最易维护的做法是直接禁用mysqli_multi_query并改用单语句查询。

**问：修复第50关时数据库最小权限原则能起到怎样的纵深防御作用？**

答：最小权限原则确保即便未来某处代码不慎出现新的拼接缺陷，受影响范围也被严格限制在只读业务表内。对于users列表排序展示接口，为其分配的数据库账号只需要目标表的SELECT权限，且应当禁用写表、建删对象、加载或导出系统文件等能力，同时限制仅允许来自应用服务器的连接。它不能替代白名单，但能显著降低最坏情况下的损害程度。

## 七、总结

- 第50关切换到sqli-connect.php与mysqli_multi_query，开启了多语句执行能力，使拼接漏洞危害上限显著提高。
- 尽管HTML标题写着Blind based，源码第69行仍保留mysqli_error显式报错，审计必须以真实代码为准。
- 迁移到mysqli本身并不自动安全，必须禁用mysqli_multi_query、使用白名单映射并落实最小权限账号。
- 同步清理result.txt明文日志、补齐结果集释放与HTML转义，才能完成工程级闭环修复。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP注入漏洞防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Injection_Prevention_Cheat_Sheet.html)
