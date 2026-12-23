---
layout: post
title: SQLi-Labs第39关数值型无引号堆叠查询与权限审计Writeup
date: "2026-12-15 14:00:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, stacked-query, mysqli-multi-query, numeric, get, error-based, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第39关数值型无引号堆叠查询与权限审计（目录：`Less-39/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-39`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第39关
- 请求方式与参数：GET（URL查询字符串传参），核心参数为查询参数id
- 核心关注点：mysqli_multi_query执行未校验且无引号包裹的数值型拼接SQL并回显mysqli_error
- 考点：数值型无引号上下文、mysqli_multi_query风险、错误回显与Less-38差异对比

## 三、解题思路

第39关延续了堆叠查询专题，源码页面标题标注为stacked Query Intiger type（原文存在拼写笔误Intiger）。与上一关使用单引号包裹参数id不同，本关去掉了SQL模板中的外围单引号，把GET参数直接暴露在数值型无引号位置上，同时继续使用mysqli_multi_query作为执行入口。在真实业务里，文章编号、订单号或分类ID等数字参数常常因为开发者疏于加引号或忽略类型检查，同时叠加错误的多语句API调用，从而造成边界更短、触发门槛更低的注入风险。

比较Less-38与Less-39两份真实PHP源码可以看到，两者的数据库连接初始化、result.txt写日志、mysqli_multi_query执行、结果集展示以及mysqli_error错误回显逻辑完全一致，唯一核心差异在于第46行的SQL模板从单引号包裹id变更为无引号的id=$id。在无引号数值上下文中，外部输入无需考虑闭合任何引号边界，甚至即便开发者在入口处临时补上了addslashes或mysqli_real_escape_string转义函数，也无法阻断非引号语法元素或分号分隔符被词法解析器识别。因此本关揭示了上下文识别与API选型必须同时把关的审计原则。

针对数值型多语句接口的审计步骤清晰直接。首先比对Less-38与Less-39源码差异，确认参数id未经过filter_var、ctype_digit或intval处理且在SQL模板中无引号包裹；其次确认第48行依然调用危险的多语句接口mysqli_multi_query并在失败分支输出mysqli_error原始报错；再次核查db-creds.inc中应用连接账号是否遵循最小权限配置以及目录是否残留敏感文件（本关未发现phpinfo.php，但仍写入result.txt）；最后制定白名单强校验加单语句预编译的完整修复路线。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-39/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-39/index.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml
Accept-Language: zh-CN,zh;q=0.9
Connection: close
```

请求基线id=1时返回HTTP状态码200并显示用户名与密码文本，逻辑与Less-38完全一致；未传入id时输出提示语要求提供数值型参数。通过本地目录列表确认Less-39仅包含index.php单个PHP脚本，不存在上一关遗留的phpinfo.php探针文件，但第27行到第29行同样会把每次接收到的原始id参数追加写入同目录result.txt。

2、输入源与前置逻辑定位。在Less-39/index.php第2行到第3行设置error_reporting为0并引入db-creds.inc。第23行到第29行检查GET数组存在id键后，直接将原始值赋给id并写入result.txt，整个入口处没有任何格式验证、长度约束或字符集清洗。第33行到第42行创建mysqli连接con1并在连接成功后重复调用@mysqli_select_db，未见mysqli_set_charset初始化语句。

3、核心汇聚点白盒审计。高危汇聚点集中在第46行到第78行。第46行构造无引号拼接语句SELECT * FROM users WHERE id=$id LIMIT 0到1，第48行将其直接传入mysqli_multi_query执行。第53行通过mysqli_store_result取回第一条结果集，再经mysqli_fetch_row以数组下标1和2输出用户名与口令；第67行保留空判断并注释掉了mysqli_next_result循环。第73行到第78行则在执行失败时直接调用print_r打印mysqli_error详细信息，使得无引号边界上的任何语法探测都能获得清晰即时的错误反馈。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：基线整数参数（参数id传入1）
观测结果：正常输出首条用户记录，无数据库报错文本
审计判断：确认SQL查询以数值列id等值匹配为条件并限制LIMIT 0到1

对照项2：与Less-38源码行级对比
观测结果：第46行移除了id两侧单引号，其余核心执行函数与错误回显完全相同
审计判断：从字符串型转为数值型后，闭合条件消失，单纯增加引号转义也失去意义

对照项3：非数字字符诊断（参数id传入abc）
观测结果：mysqli_multi_query执行返回false，else分支回显Unknown column相关错误
审计判断：证明外部输入直接落入无引号SQL语法层，且服务端对外暴露了底层报错细节

对照项4：多语句执行能力风险评估（不构造破坏性语句）
观测结果：因底层调用mysqli_multi_query，数据库驱动层未关闭分号多语句解析开关
审计判断：如果数据库账号权限过高，无回显的后续语句仍可能在后台被静默执行

对照项5：附属文件与日志审查
观测结果：目录不含phpinfo.php，但运行过程中仍会向result.txt明文追加输入参数id
审计判断：需一并清理测试日志写入代码，防止外部读取或磁盘空间滥用

对照项6：结果集资源释放核查
观测结果：源码注释了mysqli_free_result与mysqli_next_result，仅在末尾调用mysqli_close
审计判断：缺少显式结果集释放与连接编码设置，应在重构为预处理语句时一并规范
```

5、工程级修复与安全加固。工程修复应当从入口约束、驱动接口、账号权限与异常处理四个层面同步收口。入口层使用filter_input搭配FILTER_VALIDATE_INT以及正整数范围限制严格验证id，凡不满足要求的值直接返回HTTP状态码400并终止流程。数据访问层彻底禁用mysqli_multi_query，改为mysqli_prepare结合mysqli_stmt_bind_param以整数占位符绑定参数，并在连接创建后调用mysqli_set_charset设定utf8mb4。数据库层面撤销应用账号的DDL及无关表权限，落实只读或最小DML原则。运维与代码整洁层面删除result.txt写入逻辑并关闭mysqli_error对外回显，仅在私有服务端日志中记录带请求编号的异常详情。

6、修复后回归验证。修复后回归用例需验证四点。第一，传入合法正整数id=1与id=2时页面正常返回目标用户非敏感字段，无异常警告。第二，传入id=0、负数、浮点小数、字母字符串abc及含单引号或分号的边界值时，均被入口白名单直接拒绝并返回统一400页面，数据库不产生任何语法报错或额外查询。第三，直接核验修改后代码库不存在mysqli_multi_query调用且数据库响应不再回显原始mysqli_error文本。第四，确认运行测试过程中未在Web目录创建或追加result.txt文件。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、忽略无引号上下文与有引号上下文的防御差异。

- 现象：在排查Less-39时沿用修复字符串接口的习惯，仅在id进入SQL前补加mysqli_real_escape_string。
- 原因：无引号数值位置无需闭合单引号即可注入表达式或分号分隔符，字符串转义函数在此处完全无效。
- 解决：必须针对数值参数执行严格整数白名单校验，并在预处理语句中使用整数类型绑定参数。

2、只关注单页漏洞而忽视共用连接配置中的高危账号。

- 现象：修复单个页面代码后未核查db-creds.inc所配置的数据库账号权限，系统仍整体运行在高特权账号下。
- 原因：只要任意其他尚未修复的接口仍存在多语句或拼接缺陷，高特权共享账号就会让风险横向扩散。
- 解决：为Web服务配置独立最小权限数据库账号，并建立针对db-creds等凭据文件的安全管控与定期轮换机制。

3、被错误抑制符和注释代码干扰对真实执行路径的判断。

- 现象：源码顶部关闭error_reporting、中间注释了mysqli_free_result与mysqli_next_result，容易混淆实际生效代码。
- 原因：历史靶场代码经历过多轮复制修改，保留了大量失效注释块和冗余选库语句。
- 解决：白盒审计时逐行剥离注释干扰，聚焦真正运行的连接函数、SQL拼装行与执行结果分支。

4、把错误信息回显当作无害的排障便利长期保留。

- 现象：开发测试时依赖print_r打印mysqli_error快速发现SQL拼写错误，上线后忘记关闭。
- 原因：报错回显会把列名、表结构、语法偏移位置直接送给外部请求者，大幅降低漏洞探测与利用难度。
- 解决：按环境区分日志策略，生产环境关闭一切原始数据库错误回显，改用内部日志系统与统一错误页。

## 六、问题与解答

**问：Less-39与Less-38在漏洞触发条件与代码结构上有何异同？**

答：两关在数据库连接创建、result.txt写日志、mysqli_multi_query调用、结果集取值展示与mysqli_error报错回显等逻辑上几乎完全一致。核心区别有两点：一是第46行SQL模板中Less-38用单引号包裹参数id而Less-39移除了单引号成为纯粹的数值型上下文，使得无需闭合引号即可影响语法树且引号转义完全失效；二是Less-38目录下额外遗留了一个危险的phpinfo.php探针文件，而Less-39目录中仅保留了index.php。

**问：在Less-39加上mysqli_real_escape_string能否防御注入？**

答：不能。因为mysqli_real_escape_string设计用于转义即将被放入单引号或双引号内部的字符字面量，它不会过滤数字、空格、运算关键字或语句分隔符分号本身（分号在引号外同样不是该函数转义目标）。在WHERE id=$id LIMIT 0到1这样的无引号数值型上下文中，外部输入本就不受引号束缚，转义函数无法阻断表达式注入或多语句拼接。正确解法只能是严格正整数白名单校验叠加单语句预处理绑定。

**问：为什么mysqli_query替代mysqli_multi_query只是缓解？**

答：把mysqli_multi_query替换为单语句的mysqli_query确实可以关闭驱动层默认的多语句分号执行通道，阻断直接追加独立写语句或删表语句的风险。但如果开发者仍然采用字符串拼接把未经校验的id写入SQL，那么单语句内的布尔条件篡改、联合查询越权读取与数据库报错信息泄露等典型SQL注入漏洞依然完全存在。因此更换执行函数只是止损第一步，彻底根治必须改用预处理参数绑定与严格输入验证。

**问：为什么第46行的LIMIT 0到1限制在安全防御上几乎起不到实质作用？**

答：LIMIT 0到1仅仅在当前SELECT查询成功返回时限制应用程序最多渲染第一行记录，它既不约束WHERE子句里被拼接的表达式语义，也不影响分号后面任何独立附加语句的执行，更不会阻止服务端因语法错误触发mysqli_error信息回显。在工程开发中绝不能把分页限制或行数截取当作安全边界，所有查询边界保护都必须回到参数化查询与服务端最小权限设计上。

**问：在防御性代码审计中应该如何安全地验证一个接口是否存在多语句风险？**

答：最安全且准确的方式是直接进行白盒源码审阅与配置检查：在项目中全局搜索mysqli_multi_query、multi_query以及PDO驱动是否显式启用了多语句选项（例如MYSQL_ATTR_MULTI_STATEMENTS）。在黑盒受控测试环境下也绝不应发送任何建号、修改或删表等破坏性指令，而应通过查看连接驱动实现、数据库审计权限配置与非破坏性语法边界对照来判定风险并尽快推动重构为单语句预处理接口。

## 七、总结

- 数值型无引号上下文结合mysqli_multi_query构成了不需要引号闭合的高危多语句风险。
- 单纯将multi_query换成mysqli_query只能阻断多语句，不配合预处理仍会残留传统SQL注入。
- LIMIT限制仅影响返回行数渲染，无法约束WHERE表达式注入或后续分号语句的执行。
- 应对数值型参数强制执行FILTER_VALIDATE_INT校验，并收紧数据库账号至最小权限。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
