---
layout: post
title: SQLi-Labs第40关单引号括号盲注堆叠查询与残留文件审计Writeup
date: "2026-12-15 14:20:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, stacked-query, mysqli-multi-query, blind, parenthesis, error-suppression, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第40关单引号括号盲注堆叠查询与残留文件审计（目录：`Less-40/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-40`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第40关
- 请求方式与参数：GET（URL查询字符串传参），核心参数为查询参数id
- 核心关注点：mysqli_multi_query执行单引号圆括号拼接SQL并隐藏错误回显，同目录残留认证旧文件
- 考点：单引号圆括号边界、错误回显抑制下的盲注差异、multi_query静默执行与残留认证脚本审计

## 三、解题思路

第40关进入堆叠查询的盲注变体阶段，页面标题标注为stacked Query String type Blind。相比第38关和第39关，本关在输入边界上增加了圆括号包裹，在输出表现上彻底移除了print_r打印mysqli_error的报错分支。许多开发人员误以为隐藏了数据库错误信息后攻击者就无从下手，但事实上底层依然调用了mysqli_multi_query直接执行未过滤的拼接SQL。更值得白盒审计注意的是，本地Less-40目录中还混杂了整套仿照第24关的残留认证与改密PHP文件，展现出真实项目迭代中极其常见的遗留文件风险。

观察Less-40/index.php的核心查询语句可以看到，参数id同时被外围单引号与圆括号双重包裹（形式为id等于括号内单引号拼接id）。这种结构变更要求正常语法分析时必须同时兼顾引号与圆括号的配对平衡。在输出控制上，程序移除了mysqli_multi_query返回false时的else报错分支，导致语法错误和空结果集在HTTP页面上都只表现为缺少用户名与密码输出区块，形成典型的布尔盲注与时间侧信道观测面。而由于底层接口仍然是支持多语句的mysqli_multi_query，即便界面保持静默，服务端依然可能按顺序处理分号后的合法语句。

审计本关不能局限于index.php本身，而应采用入口文件加全目录盘点的方法。第一步对照Less-38检查index.php中圆括号边界、mysqli_multi_query调用及删除error输出分支后的响应特征；第二步扫描同目录其他PHP文件，重点审视残留的login.php、login_create.php、new_user.php、Logged-in.php与pass_change.php是否存在已废弃函数、硬编码Cookie逻辑或二次注入；第三步把隐藏报错与参数化防御区分开，明确静默失败只能降低信息泄露而无法消除注入根因。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-40/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-40/index.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml
Accept-Language: zh-CN,zh;q=0.9
Connection: close
```

请求基线id=1时页面返回HTTP状态码200，渲染Your Username is与Your Password is信息。当传入不存在的数值或触发语法不平衡时，页面不再像前两关那样打印黄色mysqli_error错误文案，而是仅保留黑色背景与Less-40图片，呈现出一致的空白数据区。然而在本地目录盘点中，可以直接看到login.php、new_user.php、login_create.php、Logged-in.php、pass_change.php、failed.php与forgot_password.php共七个与主关卡标题无直接关联的残留业务脚本。

2、输入源与前置逻辑定位。在Less-40/index.php第2行到第3行设置error_reporting为0并引入db-creds.inc。第23行到第29行接收GET参数id后不经任何校验便写入result.txt日志。第33行到第42行建立mysqli连接并重复调用@mysqli_select_db，同样未显式配置连接字符集。与index.php不同的是，同目录残留的login.php、login_create.php与pass_change.php反而引入了旧版sql-connect.php，造成同一目录下mysqli与已废弃mysql两套驱动混用的混乱架构。

3、核心汇聚点白盒审计。主入口核心汇聚点位于Less-40/index.php第46行到第72行，查询模板为单引号加圆括号包裹的SELECT * FROM users WHERE id=(引号内拼接id) LIMIT 0到1，通过mysqli_multi_query执行并仅取第一组结果集展示，完全删除了mysqli_error输出分支。而在附属残留文件中同样存在多处高危汇聚点：login_create.php第25行到第27行使用了早已移除的mysql_escape_string且第48行INSERT语句改用双引号包裹变量造成转义语义不匹配；pass_change.php第31行到第38行直接拼接来自会话变量的username执行UPDATE且Auth Cookie校验逻辑存在缺陷。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：基线合法请求（参数id传入1）
观测结果：正常返回单条用户username与password，响应体长度大于异常请求
审计判断：确认SQL查询条件为单引号圆括号包裹并限制LIMIT 0到1

对照项2：语法不平衡对照（对比Less-38观察报错回显差异）
观测结果：HTTP状态码仍为200，页面不再输出任何mysqli_error黄色报错文本
审计判断：确认本关通过删除else错误分支隐藏了显式报错，但内部查询依然发生解析异常

对照项3：空记录与语法失败响应相似度对比
观测结果：传入不存在id与非法非数字字符串时，页面均仅渲染默认框架和背景图片
审计判断：虽然消除了显式报错，但布尔真假（是否显示用户信息区块）差异仍然清晰存在

对照项4：盲注与多语句静默执行评估（不执行破坏性操作）
观测结果：底层调用未变，仍是支持分号多语句的mysqli_multi_query
审计判断：关闭报错只是表层遮蔽，无法阻断布尔差异观测、时间侧信道与多语句后台执行

对照项5：同目录残留文件盘点（login_create.php与pass_change.php）
观测结果：发现多达7个仿Less-24旧脚本，混用已废弃mysql_escape_string且Auth校验可疑
审计判断：真实部署中此类未下线旧路由会形成隐蔽绕过入口，放大整个应用的攻击面

对照项6：驱动层混用风险排查
观测结果：index.php使用mysqli扩展连接数据库，残留认证脚本却引入旧版sql-connect.php
审计判断：同一业务目录混用两套数据库驱动既增加维护复杂度也扩大安全隐患面
```

5、工程级修复与安全加固。修复方案需要同时治理主入口与目录遗留资产。在Less-40/index.php中，首先移除mysqli_multi_query并替换为mysqli_prepare单语句预处理绑定，同时在入口使用FILTER_VALIDATE_INT强校验参数id为正整数；其次显式调用mysqli_set_charset设定utf8mb4并删除result.txt明文落盘。在错误处理上保持对外统一返回通用提示页面（不输出mysqli_error），但把详细异常连同请求追踪编号记录到服务端受保护日志中供运维排查。在资产清理上立即下线并删除与本关业务无关的七个残留认证文件，确保不存在双引号拼接与已废弃mysql_escape_string的暗门路由。

6、修复后回归验证。回归测试分为主入口与目录清理两部分。主入口方面，传入id=1应正常输出业务字段且不泄露明文口令与内部异常；传入非法整数、引号、括号及分号边界样本时应统一返回HTTP状态码400，确认响应体无布尔差异与数据库报错，代码扫描确认不再存在mysqli_multi_query。目录清理方面，请求login.php、login_create.php、new_user.php、pass_change.php等废弃路由应全部返回404，防止残留认证逻辑绕过新架构防护。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、以为关闭error回显就把SQL注入彻底修好了。

- 现象：删除else分支打印mysqli_error后，普通测试不再看到黄色报错信息，团队便误判接口已经安全。
- 原因：关闭报错只能消除报错注入回显渠道，SQL语法树依然可被用户输入操控，布尔返回差异、响应时间与后台多语句执行依然存在。
- 解决：正确错误处理只能作为纵深防御的辅助层，根本修复必须依靠参数化预处理语句与严格输入验证。

2、忽略圆括号包裹边界导致误判注入上下文。

- 现象：在源码审计或修复验证时习惯性套用单引号模型，漏掉了外围圆括号这一语法配对约束。
- 原因：真实SQL模板经常包含多重括号、IN子句或子查询嵌套，必须精读真实代码行才能完整理解解析边界。
- 解决：白盒阶段逐字核对查询拼接行，而从根本上使用预编译占位符可以彻底摆脱对引号和括号层数的依赖。

3、只审index.php而放过同目录残留的废弃脚本。

- 现象：虽然把Less-40/index.php加固到位，但同目录遗留的login_create.php等旧脚本依然可被外部直接访问。
- 原因：项目复制或版本迭代时常遗忘删除历史文件，形成无人维护却拥有相同数据库访问权的影子路由。
- 解决：建立全目录文件清单审计机制，发布前清理一切未纳入路由表的旧版PHP脚本与草稿文件。

4、混淆盲注页面静默失败与服务端监控盲区。

- 现象：源码既设置error_reporting为0又完全删除了mysqli_error分支，出错时既不通知用户也没有写服务端日志。
- 原因：完全吞没异常虽然挡住了前端信息泄露，但也让运维和安全团队彻底失去发现注入探测与系统故障的线索。
- 解决：对外返回统一无敏感信息的错误页，对内将完整错误码、SQL模板摘要与来源IP写入受保护的审计日志。

## 六、问题与解答

**问：关闭mysqli_error回显后为什么Less-40依然存在严重安全隐患？**

答：因为删除报错输出分支只是蒙住了外部观察语法错误的一扇窗口，并没有改变后端SQL语句未过滤直接拼接的事实。首先页面仍然根据查询是否命中结果来决定是否显示用户信息区块，存在清晰的布尔真假差异；其次攻击者仍可能利用数据库执行耗时变化构造时间侧信道；最重要的是底层依然运行mysqli_multi_query，多条合法SQL语句即使没有任何页面回显，依然可能在数据库服务端后台被静默执行。因此隐藏报错绝不等同于漏洞修复。

**问：Less-40目录中残留的那批认证PHP文件会带来哪些实际风险？**

答：通过本地真实文件审查可以看到，Less-40目录下除index.php外还残留了login.php、new_user.php、login_create.php、Logged-in.php、pass_change.php等七个仿Less-24的认证脚本。其中login_create.php使用了已被废弃移除的mysql_escape_string并且在INSERT语句里用双引号拼接变量，使单引号转义形同虚设；pass_change.php直接拼接来自SESSION的username并在缺少exit的情况下检验可伪造的Auth Cookie。这些影子路由如果随项目上线，会直接绕过主入口的一切加固措施。

**问：在错误处理安全指南口径下应该怎样平衡不回显错误与内部排障？**

答：OWASP错误处理最佳实践强调客户端与服务端输出彻底分离。面对外部浏览器或API调用者，应当永远返回语义统一、不包含SQL文本、表名、列名或驱动版本的友好提示（如请求无效或系统繁忙），并可附带一个无害的随机请求追踪编号；与此同时，服务端内部应当把完整错误码、出错文件行号、调用堆栈摘要以及脱敏参数安全写入私有日志平台，方便研发与安全响应人员凭追踪编号快速定位根因。

**问：为什么在本关中即使不执行任何破坏性指令也能判定存在多语句风险？**

答：因为在白盒代码审计场景下，最可靠且零副作用的判据就是直接核查源码调用的数据访问API及其参数来源。只要确认代码第48行使用了mysqli_multi_query，并且传入的SQL字符串是由未经类型约束和参数化的外部输入直接拼接而成，就可以从机制上百分百判定存在堆叠查询风险，根本不需要冒着污染数据或破坏表结构的风险去发送建号、改密或删表语句。先审计定位再通过单元测试验证预处理修复是更专业的流程。

**问：Less-40与前两关的错误页面处理相比反映了哪类常见的安全误区？**

答：前两关直接用print_r打印原始数据库报错，属于典型的过度泄露；而Less-40采取的极端做法是把整个报错分支连同日志记录一起删空，并保留顶部error_reporting为0。这反映了安全实践中常见的另一极端误区，即认为“不报错就等于没漏洞”的掩耳盗铃思路。真正的工程化安全处理需要做到：用预编译参数绑定从根源消灭注入，用统一对外响应消除信息泄露，同时用私有服务端日志维持可观测性与告警能力。

## 七、总结

- 删除mysqli_error回显分支只是消除报错通道，无法阻断布尔盲注、时间侧信道与静默多语句执行。
- 圆括号加单引号的复合边界提醒审计者必须逐字核对真实SQL模板，预处理方可摆脱边界依赖。
- 全目录盘点发现Less-40残留多达7个旧版认证脚本，真实项目中必须清理未授权影子路由。
- 规范错误处理应做到对外统一脱敏响应、对内记录带追踪编号的受保护审计日志。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP错误处理安全指南](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html)
