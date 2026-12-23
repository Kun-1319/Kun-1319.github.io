---
layout: post
title: SQLi-Labs第38关单引号字符串型堆叠查询与phpinfo审计Writeup
date: "2026-12-14 14:40:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, stacked-query, mysqli-multi-query, get, error-based, phpinfo, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第38关单引号字符串型堆叠查询与phpinfo审计（目录：`Less-38/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-38`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第38关
- 请求方式与参数：GET（URL查询字符串传参），核心参数为查询参数id
- 核心关注点：mysqli_multi_query直接执行未过滤的单引号拼接SQL，且同目录遗留phpinfo.php
- 考点：mysqli_multi_query多语句风险、单引号闭合边界、错误回显与遗留phpinfo信息泄露

## 三、解题思路

从第38关开始，SQLi-Labs靶场进入全新的Stacked Queries即堆叠查询系列。与前面使用旧版mysql扩展不同，本关直接引入db-creds.inc并使用mysqli扩展连接数据库。许多开发者在升级到mysqli后误以为换了新驱动就能天然免疫老漏洞，但Less-38/index.php特意选用了危险的多语句执行接口mysqli_multi_query，并且对GET参数id未实施任何校验、转义或参数化绑定。一旦外部输入成功闭合外围单引号并引入语句分隔符分号，数据库引擎就会按顺序解析执行后续附加的任意SQL语句，风险等级从单纯的数据读取陡升至篡改数据与破坏表结构。

在传统单语句接口（如mysql_query或mysqli_query）中，MySQL客户端驱动默认禁止在同一次调用中通过分号串行执行多条独立SQL语句，从而在客观上限制了注入者只能在当前SELECT查询内部拼装子查询或联合查询。然而mysqli_multi_query的原生设计目标正是允许在单次调用里提交由分号分隔的多条SQL命令（例如查询后紧跟写入或定义语句）。尽管Less-38源码注释掉了遍历后续结果集的mysqli_next_result循环，仅展示第一条SELECT结果集的username和password列，但这并不妨碍服务端数据库引擎在后台静默执行后续合法语句。本关坚持防御性视角，只阐述多语句引擎原理与禁用策略，不展示任何建号或删表等破坏性载荷。

审计堆叠查询系列关卡时，应当建立跨文件与API敏感函数双维度排查清单。首先在全目录检索mysqli_multi_query、multi_query以及PDO模拟预处理等高危调用；其次检查Less-38/index.php中参数id的来源、过滤状态、单引号拼接边界以及mysqli_error回显分支；再次排查同目录下的附属文件，本关实测存在一个直接调用phpinfo的Less-38/phpinfo.php遗留探针，属于极易被忽视的严重环境信息泄露隐患；最后提出替换单语句预处理接口与数据库账号最小权限隔离的纵深修复方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-38/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-38/index.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml
Accept-Language: zh-CN,zh;q=0.9
Connection: close
```

携带合法基线参数id=1访问页面时，服务端返回HTTP状态码200，通过mysqli_fetch_row读取结果集索引1和索引2并输出Your Username is与Your Password is信息。未传递参数id时页面提示Please input the ID as parameter with numeric value。另外通过本地目录排查直接访问Less-38/phpinfo.php会返回完整的PHP版本、加载扩展、系统路径及环境变量明细，印证了开发残留文件在真实部署中的高危暴露面。

2、输入源与前置逻辑定位。在Less-38/index.php顶部第2行到第3行开启error_reporting为0抑制PHP原生警告，并直接引入db-creds.inc获取主机名、账号、口令与库名变量。第23行到第29行检查GET参数id是否存在，未经任何清洗、类型转换或转义便写入同目录result.txt日志。第33行到第42行创建全新的mysqli连接对象con1并校验连接状态，随后再多余地执行一次@mysqli_select_db切换数据库（mysqli_connect第4个参数已经完成选库），且全程未设置连接字符集。

3、核心汇聚点白盒审计。核心高危汇聚点位于第46行到第78行。程序构造单引号包裹的查询SELECT * FROM users WHERE id=引号内拼接id并限制LIMIT 0到1，直接传入mysqli_multi_query执行。当首条语句返回结果集时，第53行通过mysqli_store_result取回第一组结果并用mysqli_fetch_row输出用户名与密码；第67行保留了空的mysqli_more_results判断块并注释掉了while mysqli_next_result遍历循环。第73行到第78行则在multi_query返回false时通过print_r输出mysqli_error原始报错信息。除index.php外，同目录的phpinfo.php仅包含一行phpinfo调用，直接暴露全部运行时环境敏感配置。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：基线单语句请求（参数id传入1）
观测结果：HTTP状态码200，输出单条用户username与password，无数据库异常文本
审计判断：确认结果集以数字下标row[1]与row[2]渲染，SQL查询模板为单引号包裹的字符串比较

对照项2：常规单引号不平衡诊断（概念性语法边界测试）
观测结果：mysqli_multi_query在解析首条语句时返回false，页面进入else分支打印mysqli_error报错
审计判断：证实本关属于报错回显型堆叠查询接口，外部可直接获得数据库语法错误线索

对照项3：分号多语句风险机制审计（不执行任何写入或删表指令）
观测结果：源码直接调用mysqli_multi_query，数据库驱动允许在同一次请求内解析多条语句
审计判断：即便代码注释了mysqli_next_result循环，服务端仍可能依次执行后续无回显语句

对照项4：遗留文件排查（Less-38/phpinfo.php）
观测结果：文件仅包含调用phpinfo函数的单行代码，无任何认证或IP限制
审计判断：在真实生产环境中会泄露绝对物理路径、PHP配置、禁用的危险函数与扩展详情

对照项5：资源释放与错误处理审查
观测结果：注释掉了mysqli_free_result，仅在末尾调用mysqli_close，同时顶部关闭error_reporting
审计判断：隐藏PHP告警不等于修复漏洞，反而可能掩盖运行期异常与连接句柄管理问题

对照项6：连接字符集初始化核查
观测结果：mysqli_connect之后未调用mysqli_set_charset显式指定utf8mb4编码
审计判断：存在默认连接编码依赖风险，重构时需在建连阶段固化统一字符集
```

5、工程级修复与安全加固。修复本关需要执行四层纵深措施。第一层立即将mysqli_multi_query替换为单语句预编译接口mysqli_prepare搭配mysqli_stmt_bind_param，从驱动协议层彻底禁用分号多语句解析并将用户输入与SQL语法完全分离。第二层对id参数执行FILTER_VALIDATE_INT正整数严格校验，拒绝一切非数字、符号或超范围输入。第三层遵循最小权限原则重构应用数据库账号，撤销DDL建表删表、文件读写与高危管理权限，确保Web进程仅拥有完成业务必需的最小DML权限。第四层立即删除遗留的phpinfo.php调试探针与result.txt日志文件，关闭mysqli_error对客户端的直接回显，并显式调用mysqli_set_charset指定utf8mb4。

6、修复后回归验证。修复完成后应逐项开展验证。正常访问id=1和id=2时应准确输出业务预期记录且不再包含明文口令与数据库错误消息。向id传入包含单引号、分号或非数字字符串的测试样本时，应被正整数校验直接拦截并返回统一400状态码；即使绕过外层校验测试底层数据访问函数，预编译语句也应保证单引号与分号仅作为普通字面量处理而不引发多语句执行。确认访问Less-38/phpinfo.php返回404未找到状态，同时通过数据库账号权限查询核实Web连接账号已无DDL与跨库特权。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、以为注释掉mysqli_next_result就能阻止多语句执行。

- 现象：源码注释了遍历后续结果集的while循环，开发人员误认为只取第一条结果集后多语句便不会产生影响。
- 原因：mysqli_next_result仅控制PHP端是否继续读取后续返回的结果集，并不阻止MySQL服务端在收到报文后解析执行分号后面的语句。
- 解决：彻底禁止在接收外部输入的业务路径上使用mysqli_multi_query，改用单语句预编译预处理接口。

2、升级到mysqli扩展后忽视仍然存在的拼接习惯。

- 现象：项目从老旧mysql扩展迁移到了mysqli，却只是机械替换了函数名前缀而继续使用字符串拼接。
- 原因：驱动扩展升级本身不提供任何自动防注入能力，不安全的拼接调用在mysqli中同样高危，multi_query反而放大了攻击后果。
- 解决：借迁移契机同步落实参数化查询规范，并在代码审查流水线中把mysqli_multi_query列入高危禁用清单。

3、忽略数据库账号最小权限原则导致单点漏洞失控。

- 现象：Web靶场或业务应用直接使用root等高权限账号连接数据库，导致任何注入风险都直接演变为整库失守。
- 原因：缺少权限隔离使数据库引擎不会拦截非预期的写入、删表或系统表访问操作。
- 解决：为每个业务模块配置独立受限数据库账号，仅授予必需表上的SELECT或受控DML权限，严格禁止DDL与文件特权。

4、部署上线时漏清理phpinfo等临时排障文件。

- 现象：目录扫描直接发现Less-38/phpinfo.php，一键暴露了整个PHP环境、目录结构与扩展配置。
- 原因：开发调试完成后未遵循发布清单删除测试脚本，使信息收集门槛大幅降低。
- 解决：在CI部署环节配置敏感文件黑名单拦截，禁止phpinfo、测试脚本与明文日志进入生产Web根目录。

## 六、问题与解答

**问：为什么升级使用mysqli扩展后Less-38反而比单语句关卡风险更高？**

答：因为mysqli扩展虽然是官方推荐替代旧版mysql扩展的新接口，但它专门提供了允许一次性执行多条分号分隔SQL语句的mysqli_multi_query函数。在Less-38源码中，开发者把未经任何过滤和绑定的GET参数id直接拼入单引号SQL并交给mysqli_multi_query运行，这就打通了原本在单语句接口中被默认禁止的多语句执行通道。因此问题不在于扩展新旧，而在于是否选用了高危多语句API以及是否使用预处理绑定。

**问：源码已经注释掉了mysqli_next_result循环为什么多语句依然危险？**

答：因为mysqli_next_result只负责在PHP客户端侧把指针移动到下一组返回的结果集用于页面渲染，它并不能撤回已经发送给MySQL服务端的SQL命令流。当MySQL收到包含多条合法语句的报文时，即便PHP应用程序丢弃了后续语句的返回值，服务端数据库引擎依然会按顺序完成所有不需要回显的数据更改或结构操作。因此注释读取循环只相当于蒙上眼睛，完全不会消除后台执行的破坏性风险。

**问：在真实安全审计中发现Less-38目录下的phpinfo.php应该如何评估？**

答：直接对外可访问的phpinfo.php属于典型的敏感环境信息泄露漏洞，一般评估为中危风险。它会一次性泄露服务器操作系统版本、PHP准确版本号、已加载模块与扩展列表、php.ini核心安全开关（如disable_functions与open_basedir状态）、真实Web物理路径以及环境变量。若恰好与其他漏洞组合，这些精确信息会显著加速针对性利用，因此在生产环境中必须立即删除或严格限制仅本地内网调试时临时启用。

**问：除了将multi_query改为预处理外数据库层面还要配合哪些防御措施？**

答：数据库层面最关键的纵深防线是最小权限原则与连接隔离。首先绝不能让Web应用使用root或具备CREATE、DROP、ALTER、FILE、GRANT权限的高危账号连接数据库，而应只分配特定业务库表的最小读写权限；其次可以把只读查询与写操作拆分到不同账号，防止查询接口被滥用于数据篡改；最后结合数据库审计日志监控异常语句频率与来源，即便应用层出现意外遗漏也能及时阻断并告警。

**问：重复调用mysqli_select_db与关闭error_reporting说明什么？**

答：Less-38/index.php在mysqli_connect的第4个参数中已经传入dbname完成了默认库选择，后续又重复调用@mysqli_select_db，同时在文件第2行强行设置了error_reporting为0。这反映了典型的粗放式遗留代码习惯：通过错误抑制符和全局关闭报错来掩盖潜在警告与编程瑕疵，而非从根源修正逻辑。在安全开发中应保持开发环境严格报错以便尽早发现隐患，在生产环境将错误写入受控日志而非静默吞掉。

## 七、总结

- mysqli_multi_query原生允许分号多语句执行，严禁接收未经参数化绑定的外部用户输入。
- 注释掉mysqli_next_result只能隐藏后续输出回显，无法阻止数据库服务端执行后续语句。
- 审计目录时应同步排查phpinfo.php等遗留调试探针与result.txt明文日志文件。
- 防御堆叠查询需结合单语句预处理、严格输入类型校验与数据库账号最小权限隔离。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
