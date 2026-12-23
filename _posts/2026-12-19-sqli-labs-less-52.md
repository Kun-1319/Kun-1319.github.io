---
layout: post
title: SQLi-Labs第52关数值型堆叠排序盲注Writeup
date: "2026-12-19 14:20:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, order-by, stacked, blind, numeric, mysqli-multi-query, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第52关数值型堆叠排序盲注（目录：`Less-52/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-52`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools、PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第52关
- 请求方式与参数：GET，核心参数为查询字符串参数sort，源码接收后赋给变量$id
- 核心关注点：ORDER BY子句无引号直接拼接，调用mysqli_multi_query且移除显式报错分支
- 考点：静默堆叠执行面、无报错盲注与高危害叠加、单结果集盲区、白名单与单语句防御

## 三、解题思路

第52关是ORDER BY系列中危险度极高却表面极其安静的样本。它保持了第50关的sqli-connect.php连接、无引号数值型ORDER BY拼接以及mysqli_multi_query多语句接口，同时删掉了第66至71行的mysqli_error报错输出分支。这次HTML标题ORDER BY Clause Blind based终于与真实无报错行为一致，但静默特征也更容易掩盖多语句执行风险。

第13至21行加载sqli-connect.php、执行error_reporting(0)、读取GET参数sort并明文写入result.txt。第23行无引号拼接ORDER BY $id，第25行交给mysqli_multi_query执行。正常查询时第42至62行取回首个结果集并渲染表格；当首条语句出错返回false时，因缺失else分支，程序静默跳过表格区域且仍返回HTTP 200 OK。尽管前端看不到报错文本，数据库引擎仍完整保留了多语句解析执行能力。

白盒审查将第52关与第50关直接diff，确认总行数从88行减为83行正是因为删去了else报错分支，且缺省图片更新为Less-52.jpg。动态诊断时重点关注两类信号：首句成功与失败造成的表格有无差异，以及无回显场景下不可依赖界面文字判断是否发生异常执行。防御侧重通过架构替换彻底禁用mysqli_multi_query并施加前置白名单。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-52/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-52/index.php?sort=1 HTTP/1.1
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

未传sort参数时，第68至73行输出数值输入提示与Less-52.jpg图片，无作者署名；传入合法列序号1、2、3时，返回200 OK并正常按对应列排序展示users表。当传入超范围列序号或非法语法时，页面保持200 OK但跳过表格输出，不展示任何mysqli_error文字，体现出静默无报错特征。

2、输入源与前置逻辑定位。第13行引入sqli-connect.php获取$con1句柄，第14行调用error_reporting(0)。第15至16行提取GET参数sort并赋给$id，未做任何类型或枚举校验。第19至21行依旧把原始sort值明文追加到同目录result.txt。第68至73行缺省分支展示../images/Less-52.jpg，第25行后没有else分支处理执行失败状态。

3、核心汇聚点白盒审计。汇聚点第23至25行将外部可控输入直接拼入无引号ORDER BY并传入mysqli_multi_query。删去else报错分支后，不仅首条语句出错会静默失败，后续可能被拼接的语句在返回值层面更是完全不可见。这导致应用层既无错误提示也无安全告警，而底层数据库却暴露在多语句解析风险之中。同时第42至62行继续存在无结果集释放与printf无HTML实体编码的问题。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项01-缺省访问
输入类别：不携带sort参数
代码分支：第68至73行else分支
观测要点：显示数值输入提示与Less-52.jpg，无SQL执行

对照项02-正常列排序
输入类别：合法列序号1、2、3
代码分支：第25至64行表格渲染分支
观测要点：返回200 OK且表格行顺序随目标列正常改变

对照项03-首句静默失败
输入类别：超范围列序号占位输入
代码分支：mysqli_multi_query返回false且无else
观测要点：HTTP 200但无表格、无报错文本，呈现静默吞错

对照项04-隐蔽多语句风险
输入类别：受控占位符<conceptual_silent_stacked>
代码分支：第25行mysqli_multi_query多语句解析通道
观测要点：界面完全无显式错误反馈，但API能力层仍允许多语句执行

对照项05-可观测性盲区
输入类别：重复异常边界请求
代码分支：无else告警日志，仅result.txt明文堆积
观测要点：安全监控难以察觉异常SQL失败与潜在探测活动

对照项06-目标架构对照
核心结论：废除mysqli_multi_query并启用白名单映射与统一告警
验证方式：合法键排序正常，异常键在数据库前被拦截并产生脱敏告警
审计结论：彻底消除静默堆叠攻击面与运维监控盲区
```

5、工程级修复与安全加固。修复重点是把高危静默模式改为强约束可观测模式。第一，将mysqli_multi_query全面替换为单语句mysqli_prepare或PDO预编译接口，从根本上取消多语句执行能力。第二，对ORDER BY参数建立严格的白名单映射，只允许服务端预设的列名与ASC或DESC常量进入SQL。第三，恢复规范的异常捕获与脱敏告警日志，拒绝无else的静默吞错，同时保持面向用户的通用错误响应。第四，配齐只读最小权限数据库账号，移除Web目录result.txt日志并对表格输出做htmlspecialchars转义。

6、修复后回归验证。回归测试确认四项核心指标。第一，白名单合法键1、2、3能够稳定排序并正常渲染HTML表格，查询结束后释放结果集。第二，非法键或含多语句分隔特征的概念输入在到达数据库之前被白名单直接拦截，统一返回400或安全默认排序。第三，静态扫描确认工程中不再存在mysqli_multi_query调用。第四，受控异常可准确进入服务端日志并触发监控指标，而前端页面不泄露数据库内部信息。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、将无回显堆叠接口误判为低危问题。

- 现象：黑盒测试看不到报错也看不到附加查询输出，便认为即使存在问题也难以造成实质危害。
- 原因：mysqli_multi_query不需要前端回显也能在数据库端执行多条语句，静默吞错反而降低了被及时发现的概率。
- 解决：将多语句API与无校验拼接一律列为高危项，立即替换为单语句接口与白名单映射。

2、依赖页面响应判断多语句是否执行失败。

- 现象：因为接口仍返回200 OK和完整表格，就误以为后续异常语句未被执行。
- 原因：mysqli_multi_query仅依据首条语句结果决定布尔返回值，且本关只取首个结果集渲染。
- 解决：绝不靠前端渲染现象推测多语句安全性，必须从白盒代码层面禁用多语句执行函数。

3、只关注单点漏洞忽视数据库审计日志。

- 现象：认为把前端报错关干净就能防探测，却没配置应用与数据库异常日志。
- 原因：静默吞错加缺乏审计监控会让异常SQL行为在后台长期潜伏而无人察觉。
- 解决：在应用网关、业务代码和数据库侧建立分级脱敏日志，对高频非法排序键触发告警。

4、忽视无转义输出与同目录日志残留。

- 现象：重构查询后依然保留printf原始输出和同目录result.txt明文追加。
- 原因：同文件内的数据流风险彼此独立，单一SQL修复无法解决XSS与敏感信息泄露。
- 解决：同步实施htmlspecialchars输出编码、结果集资源释放及日志目录外迁。

## 六、问题与解答

**问：为什么无报错的mysqli_multi_query往往比有报错的普通查询更危险？**

答：危险性取决于两点：一是破坏上限，mysqli_multi_query允许多语句执行，即便页面不回显任何结果，数据库端仍可能被要求执行非预期的写入、修改或高耗时操作；二是隐蔽性，移除else报错分支且叠加error_reporting(0)后，系统表面风平浪静，缺乏告警可见性，导致恶意行为更难被运维和安全团队及时察觉并止损。

**问：第52关在只取首个结果集的情况下为什么依然需要严格禁用多语句API？**

答：因为mysqli_store_result只影响PHP把哪一份结果集渲染到HTML表格里，并不能阻止数据库引擎在服务端处理后续分号分隔的SQL语句。换言之，前端只显示第一份结果表，并不代表后面的语句没有运行。只要底层仍使用mysqli_multi_query且存在未校验拼接，就必须视为完整的多语句风险面并彻底替换。

**问：审计第52关时如何用最短时间与第48关和第50关做出准确区分？**

答：先看数据库连接文件与查询函数：第48关引入sql-connect.php并调用mysql_query，属于单语句静默型；第50关和第52关都引入sqli-connect.php并调用mysqli_multi_query，属于多语句型。再看失败分支：第50关第66至71行保留了mysqli_error显式报错，而第52关删除了else分支成为静默型。三关两步即可完全分开。

**问：如果要在企业里批量排查类似第52关的隐患推荐哪些静态审计关键词？**

答：在PHP代码库中应重点扫描mysqli_multi_query、PDO多语句模拟配置以及直接把外部GET或POST变量拼入ORDER BY或GROUP BY的字符串表达式。同时排查缺少else分支或空catch块的静默数据库调用，以及直接向Web目录执行fopen写入的调试日志片段。配合白名单规则与CI静态扫描，可以把此类高危写法拦截在上线前。

**问：第52关的数据库账号权限与SQL防注入白名单之间应该如何分工？**

答：白名单映射在应用层充当第一道结构防线，负责从根本上确保只有预设列名与排序方向常量能进入SQL，直接阻断语法注入和盲注侧信道；单语句驱动在连接层取消多语句能力，封堵堆叠执行面；最小权限数据库账号在数据层兜底，保证该查询模块最多只能读取目标业务表。三者各司其职、互为补充，构成完整的纵深防御体系。

## 七、总结

- 第52关是无引号ORDER BY拼接、mysqli_multi_query多语句与静默无报错的叠加，隐蔽性与危害均很高。
- 仅取首个结果集渲染不能阻止数据库执行后续语句，防范堆叠必须从驱动层禁用mysqli_multi_query。
- 与第50关相比，第52关删除了else报错分支并更新缺省图片为Less-52.jpg，标题与真实静默行为一致。
- 上线前应通过白名单映射、单语句接口、最小权限账号与异常脱敏告警构建完整纵深防御。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP注入漏洞防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Injection_Prevention_Cheat_Sheet.html)
