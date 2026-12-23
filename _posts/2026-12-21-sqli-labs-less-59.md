---
layout: post
title: SQLi-Labs第59关数字型报错反馈挑战Writeup
date: "2026-12-21 14:40:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, challenge, numeric, error-based, attempt-limit, static-output, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第59关数字型报错反馈挑战（目录：`Less-59/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-59`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater，浏览器DevTools，VS Code白盒审计，本地phpStudy与MySQL

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第59关
- 请求方式与参数：GET（查询参数）与POST（重置与答案提交表单），核心参数为GET参数id，POST参数reset，key与answer_key，以及Cookie参数challenge
- 核心关注点：security.users无引号无括号裸整型拼接查询与原始mysql_error回显
- 考点：Challenge系列唯一裸整型SQL槽位，5次极紧上限，静态数组回显，原始MySQL报错暴露，无引号数字参数类型校验缺失

## 三、解题思路

第59关对应Challenge-6，在全部12个Challenge关卡中拥有最简洁却也最危险的SQL参数位置：既无单引号或双引号，也无圆括号包裹，用户输入id被直接作为裸数字表达式拼入WHERE子句。与第58关一致，本关维持$times=5的极紧预算，采用静态$unames数组屏蔽正常结果直出，但通过第114行直接向页面回显mysql_error原始错误。

源码第97行构造了WHERE id=$id LIMIT 0与1的SQL语句。相比第55关的单层圆括号整型（14次，直出无报错）和第64关的双层圆括号整型（130次，静态无报错），本关完全没有外层定界符，任何空格，运算符或函数名都会立刻被MySQL解析器当作SQL语法成分处理。命中记录时输出$unames[$row[id]]与$pass[$row[id]]，失败时由print_r(mysql_error())暴露底层解析错误，使开发者与审计人员能在极少请求内确认参数类型为无引号裸数值槽位。

审查无引号裸整型接口的核心原则是零信任输入验证：只要后端直接把字符串拼入SQL数值位，任何面向字符串设计的引号转义或关键字替换都是徒劳。审计阶段先核对入口第67行是否缺失intval或filter_var检查，再核查第114行错误处理是否泄露MySQL语法位置提示，最后排查静态数组映射与超限跳转控制流是否完整。受控诊断时保持其他参数不变，对比正常整数，负数及非数字单词在报错反馈上的直接差异。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-59/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-59/index.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8
Accept-Language: zh-CN,zh;q=0.9,en;q=0.8
Cookie: challenge=<32位随机MD5会话值>
Connection: close

HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8

You have made : 1 of 5 attempts
Your Login name : Angelina
Your Password : dhakkan
```

请求id=1时计数器显示1 of 5 attempts，输出静态数组索引1对应的Angelina与dhakkan。当输入非数字字符如纯字母abc时，第114行会直接暴露类似Unknown column abc in where clause的MySQL原始报错，瞬间暴露了裸数值表达式上下文——这是带引号关卡不会触发的独有错误特征。

2、输入源与前置逻辑定位。公共基础设施部分与第58关完全相同：error_reporting(0)，动态表名与列名解析，$times=5（第27行），reset重置与PHP_SELF反射跳转，result.txt无锁追加日志，next_tryy与view_attempts计数显示，以及第85行超限后缺少exit的refresh 3秒跳转。核心差异仅集中在第97行移除了一切引号和圆括号定界符，同时保留第104行至第108行的静态数组输出与第114行的mysql_error原始打印。

3、核心汇聚点白盒审计。汇聚点第97行的风险极其突出：第一，由于参数直接暴露在裸表达式上下文中，即便全站开启了全局转义魔法（如历史PHP的magic_quotes_gpc）或手工调用addslashes，也完全无法阻止非引号类SQL关键字与运算符注入；第二，第114行回显的Unknown column等报错信息会直接把未加引号的输入当作列名解析失败并回显给客户端，极易泄露表字段命名规则与数据库结构；第三，静态数组映射与错误屏蔽缺位叠加，给攻击面留下了低成本的报错探测口。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
[诊断记录一：合法正整数基线]
输入类别：id=1
计数器变化：1 of 5 attempts
响应特征：HTTP 200，正常输出静态数组第1项Angelina与dhakkan

[诊断记录二：裸非数字标识符解析对照]
输入类别：无引号纯字母占位词（如testval）
计数器变化：2 of 5 attempts
响应特征：HTTP 200，页面直接返回MySQL错误提示未知列testval
关键推论：未出现引号解析错误而是触发列名解析失败，这是无引号裸整型槽位的典型指纹特征

[诊断记录三：单引号字符干扰对照]
输入类别：包含单个单引号的受控测试值
计数器变化：3 of 5 attempts
响应特征：HTTP 200，直接返回MySQL语法错误提示并标明near位置

[诊断记录四：不存在整数范围对照]
输入类别：id=999
计数器变化：4 of 5 attempts
响应特征：HTTP 200，空白结果且无任何错误提示

[诊断记录五：对比括号整型家族]
Less-59：WHERE id=$id（裸整型，5次，报错回显）
Less-55：WHERE id=($id)（单层括号，14次，直出无报错）
Less-64：WHERE id=(($id))（双层括号，130次，静态无报错）
风险结论：裸整型对转义补丁零免疫且配合报错回显时探测效率最高
```

5、工程级修复与安全加固。修复方案应坚持白名单校验与参数化双保险：在接入层使用filter_var验证id为严格正整数且限制合理最大值上限（避免超大整数溢出），随后通过PDO预处理语句以PDO::PARAM_INT类型绑定执行查询，禁止任何变量直插SQL。同时彻底关闭第114行与第154行的mysql_error输出，建立生产环境通用异常拦截与脱敏提示机制，详细报错仅写入受控日志系统。对于静态数组映射，补充下标存在性检查与范围断言。并完成全局公共缺陷治理：超限分支补充exit，移除result.txt无锁日志，去除PHP_SELF开放重定向并增加CSRF令牌与Cookie安全属性。

6、修复后回归验证。回归验收需要重点核查以下用例：一，id=1正常返回预期结果；二，输入纯字母testval，负数，小数，科学计数法，含空格数字及数组参数id[]时，应用在进入MySQL层前即返回统一HTTP 400参数错误，响应体完全不含Unknown column，MySQL或syntax等字样；三，通过抓包确认即使触发数据库层模拟故障，响应体也仅展示中性提示和跟踪ID；四，验证到达6次阈值时响应体不再执行查询或报错打印；五，静态扫描确认全站不存在裸整型变量直接拼接SQL的历史遗留写法。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、寄希望于全局引号转义来防御裸数字型参数。

- 现象：参考旧式安全加固文档开启了addslashes或依赖转义函数包装$_GET[id]，误判已消除注入隐患。
- 原因：第97行WHERE id=$id没有任何引号定界符，转义函数既不拦截空格也不拦截括号或关键字，输入testval等纯字母依然会直接参与SQL语法解析。
- 解决：数字型参数必须通过ctype_digit或FILTER_VALIDATE_INT实施严格白名单验证并配合PDO::PARAM_INT参数绑定。

2、忽视Unknown column报错泄露无引号上下文的指纹。

- 现象：测试时只关注引号是否引发syntax error，忽略了纯字母输入返回Unknown column的警示信号。
- 原因：在MySQL解析器中，未加引号的纯标识符会被当成列名查找，第114行原样回显该错误等于直接告知外部调用者参数处于无引号表达式上下文中。
- 解决：在生产环境中彻底屏蔽数据库原始错误消息，同时在安全审计中把纯字母触发未知列报错作为裸数字拼接的快速识别依据。

3、使用弱整型强转掩盖恶意前缀输入而未记录告警。

- 现象：仅简单写成$id=(int)$_GET[id]后直接继续查询，虽然阻止了注入但静默接受了恶意畸形请求。
- 原因：PHP中(int)强制转换会把带有非法后缀的字符串截断为前导数字，甚至把纯字母转为0，既掩盖了客户端异常意图也不利于入侵检测与审计告警。
- 解决：拒绝依赖静默截断，应先通过严格正则或filter_var判定输入整体为合法正整数，对非法格式直接拒绝并记录脱敏安全日志。

4、误把第59关的无括号形态当作与第55关完全等价。

- 现象：在整理加固或测试清单时将第59关与第55关合并处理，遗漏了两关在报错回显与尝试预算上的本质差异。
- 原因：第55关有圆括号，14次预算，直出真实字段且屏蔽报错；第59关无圆括号，5次预算，静态数组且直接回显mysql_error，两者在错误处理整改与异常检测上关注点不同。
- 解决：建立按接口维度的台账，同时记录SQL语法上下文，报错暴露状态，回显内容类型与限流策略，逐一完成回归验收。

## 六、问题与解答

**问：为什么纯字母输入在第59关会触发Unknown column报错？**

答：因为第97行的SQL模板是WHERE id=$id且没有任何引号包裹，当输入为纯字母例如testval时，MySQL语法解析器不会把它识别为字符串字面量，而是把它当作待查询表的列名标识符去元数据里查找。查找失败后数据库抛出Unknown column错误，并被第114行的print_r(mysql_error())原样打印到网页中。

**问：使用intval和FILTER_VALIDATE_INT校验哪个更严谨？**

答：在安全防御口径下，FILTER_VALIDATE_INT配合min_range约束比单独使用intval更严谨。intval属于宽松转换函数，会把包含非法尾部的字符串截断为有效数字或把无效字符静默变为0；而filter_var在检测到任何非法字符，溢出或非整数形式时会直接返回false，便于应用立即返回400拒绝请求并保留清晰的异常告警记录。

**问：为什么全部12个Challenge关卡里只有第59关是裸整型？**

答：作者设计Challenge系列时希望在有限的12个关卡里尽可能覆盖单引号，双引号，裸数字，单层括号与双层括号的组合，并交叉分配三种不同的反馈渠道与尝试预算。第59关刚好承担了无括号裸数字配合报错回显的代表角色，用于检验审计人员在无引号且仅5次机会下识别表达式槽位并实施类型防卫的能力。

**问：如果将PDO绑定类型写成字符串绑定给数字列会有风险吗？**

答：在使用真实服务端预处理（PDO::ATTR_EMULATE_PREPARES设为false）时，即使以字符串类型绑定参数，数据库驱动仍会在协议层面分离代码与数据，不会引发SQL注入。但为了避免MySQL在索引字段上出现隐式类型转换导致索引失效或执行计划劣化，对整型主键字段仍应先验证整数格式再显式使用PDO::PARAM_INT绑定。

**问：为什么第59关还要关闭模拟预处理ATTR_EMULATE_PREPARES？**

答：PHP PDO默认可能启用客户端模拟预处理，此时驱动会在PHP端手工拼接转义后的字符串再发送给MySQL，虽然在规范字符集下通常安全，但在历史特殊字符集配置或复杂表达式中仍存在边角隐患。将ATTR_EMULATE_PREPARES显式设为false并指定charset=utf8mb4，可以让MySQL服务器原生执行语句编译与参数绑定，安全性与规范性最高。

## 七、总结

- 第59关是Challenge系列中唯一的无引号无括号裸整型SQL模板，预算5次且直接回显mysql_error。
- 无引号纯字母会触发Unknown column报错，直观暴露表达式上下文，且一切引号转义补丁对此完全无效。
- 应优先采用严格正整数白名单校验与原生PDO::PARAM_INT预处理绑定，拒绝用(int)静默截断掩盖异常。
- 同步关闭第114行与第154行的原始错误输出，补齐超限exit，CSRF防护与最小数据库账户权限。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP错误处理安全指南](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html)
