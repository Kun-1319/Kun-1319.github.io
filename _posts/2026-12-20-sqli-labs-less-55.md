---
layout: post
title: SQLi-Labs第55关括号数字结果回显挑战Writeup
date: "2026-12-20 14:20:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, challenge, numeric, parentheses, attempt-limit, error-suppressed, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第55关括号数字结果回显挑战（目录：`Less-55/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-55`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater，浏览器DevTools，VS Code白盒审计，本地phpStudy与MySQL

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第55关
- 请求方式与参数：GET（查询参数）与POST（重置与答案提交表单），核心参数为GET参数id，POST参数reset，key与answer_key，以及Cookie参数challenge
- 核心关注点：security.users括号包裹整型拼接查询与动态challenges库重置逻辑
- 考点：括号包裹数字型上下文，14次尝试上限与独有4秒重置跳转，错误抑制下结果回显观测，PHP动态类型弱校验，超限未中断执行

## 三、解题思路

第55关对应Challenge-2，延续了第54关的动态challenges库框架，但将请求上限由10次放宽到$times=14，同时把SQL查询参数的语法包裹形态从单引号字符串改为无引号圆括号数值表达式。这一变化在真实业务中常见于开发团队用圆括号组合过滤条件却忽略整型强转的历史报表或详情查询接口。

源码第99行构造了以圆括号直接包裹用户输入id的SQL模板，即WHERE id=($id) LIMIT 0与1，没有任何单引号或双引号定界符。与第54关相同，命中记录时第106行与第108行直接输出数据库返回的username与password，失败分支第115行屏蔽了mysql_error。一个容易被忽略的源码细节是第93行：超限重置时的header跳转延时为refresh 4秒，而其余11个Challenge关卡均为refresh 3秒。对比第59关的无括号裸整数与第64关的双层括号盲注，本关展示了单层圆括号数字型在结果回显模式下的风险特征。

审计重点在于识别无引号圆括号表达式为何比带引号字面量更容易遭受类型混淆与逻辑改写。在源码阶段应同时检查前端提示文案与后端实现的一致性：第121行文字虽要求用户输入numeric value，但后端第67行仅做$id=$_GET[id]直接赋值，没有调用intval，ctype_digit或正则白名单。在受控验证中固定Cookie与无关参数，用正常正整数，零值，负数及含括号或非数字边界字符做对照，观测页面结果区域与响应头Refresh字段的变化。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-55/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-55/index.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8
Accept-Language: zh-CN,zh;q=0.9,en;q=0.8
Cookie: challenge=<32位随机MD5会话值>
Connection: close

HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8

You have made : 1 of 14 attempts
Your Login name:Dumb
Your Password:Dumb
```

请求id=1时计数器显示1 of 14 attempts，直接返回security.users第1行记录的Login name与Password且冒号前后无空格。响应体结构与第54关高度一致，仅图片引用切换为Less-55.jpg以及上限提示改为14。注意当Cookie缺失时，同样会重新执行data函数读取sessid并通过Set-Cookie下发缺少安全属性的challenge Cookie，但整个流程并未校验Cookie值。

2、输入源与前置逻辑定位。脚本前31行与Challenge系列公共模板一致，加载sql-connect-1.php与functions.php并调用error_reporting(0)掩盖运行时警告。第27行设定$times=14；第38行至第45行处理reset提交并把未验证的$pag即$_SERVER[PHP_SELF]传入setup-db-challenge.php的id参数。第65行进入GET参数id处理分支后，第71行至第73行把原始输入追加写入result.txt，第77行调用next_tryy自增tryy计数，第80行通过view_attempts输出尝试进度。第87行判断$tryyy大于等于15时执行重置提示并输出独有的refresh 4秒响应头，但同样没有exit终止脚本。

3、核心汇聚点白盒审计。本关核心汇聚点在第99行：mysql_query直接执行含有未经强转的($id)表达式的SQL文本。由于没有引号定界，任何能够合法构成MySQL表达式或提前闭合右括号的字符都会改变AST语法树结构，即便输入中完全不含引号也可能导致逻辑篡改。这意味依赖单纯的引号转义函数（例如仅针对字符串设计的addslashes）在本关完全失效。此外，第149行至第155行的answer_key提交分支同样存在双重转义，无CSRF保护，无独立频控以及失败时die打印mysql_error和拼写错误提示submittion等问题。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
[诊断记录一：合法正整数基线]
输入类别：id=1
计数器变化：1 of 14 attempts
响应特征：HTTP 200，返回Dumb账户的用户名与密码原值

[诊断记录二：合法但无记录的整型边界]
输入类别：id=0或id=999
计数器变化：递增至2与3 of 14 attempts
响应特征：HTTP 200，结果区域为空，无任何错误栈输出

[诊断记录三：圆括号不平衡语法干扰对照]
输入类别：包含额外右括号的受控异常值
计数器变化：递增至4 of 14 attempts
响应特征：HTTP 200，结果区域为空，符合第115行注释报错后的预期
对比分析：与第54关单引号干扰表现相似，但在白盒源码中确认失败源于括号失衡而非引号失衡

[诊断记录四：引号非敏感性特征核查]
输入类别：纯字母或包含单双引号的受控测试串
计数器变化：正常递增
响应特征：MySQL在无引号数值槽位解析失败返回空结果，进一步提示不能把引号转义当作数字型防线

[诊断记录五：超限跳转延时差异核查]
输入类别：计数器到达15次阈值
响应特征：HTTP头显示Refresh 4秒后跳转setup-db-challenge.php，比其余11关多1秒
控制流缺陷：因缺少exit语句，第15次超限响应体仍旧返回了第99行SQL查询结果

[跨关差异摘要]
闭合形态：单层括号整型，区别于Less-54单引号，Less-56单引号括号，Less-57双引号以及Less-64双层括号
```

5、工程级修复与安全加固。最直接的根治方案是对GET参数id执行严格的服务端类型校验与参数化查询：先用filter_var配合FILTER_VALIDATE_INT以及正整数范围断言（例如min_range为1）拒绝一切非数字，浮点，科学计数法或括号字符，再通过PDO预处理语句绑定PDO::PARAM_INT执行SELECT查询，彻底摆脱mysql扩展与括号拼接习惯。对于历史遗留的通用统计或查询函数，应禁止用字符串拼接组装WHERE条件，哪怕字段看似纯整数也不例外。同时统一修正第87行超限逻辑，把限流判断前置到查询之前并补齐exit，修正answer_key分支的双重转义与错误泄露，清理Web目录下的result.txt日志写入。

6、修复后回归验证。回归测试应重点验证类型边界与控制流完整性：第一，输入id=1正常返回预期数据；第二，输入带括号表达式，前导空格加数字，十六进制样式字符串或数组形式id参数（如id[]形式）时，服务端均能在进入数据库层之前以HTTP 400拒绝，不再触发SQL解析或PHP警告；第三，确认尝试次数到达15次时立即截断响应并强制跳转到重置逻辑，响应体零业务数据泄露；第四，核查代码库中所有refresh跳转后均已补充exit，且静态审计确认不含mysql_query，addslashes或未校验的PHP_SELF反射。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误用字符串转义函数防御括号数字型参数。

- 现象：开发团队在评审时尝试给第99行的$id外层包上addslashes或mysql_real_escape_string，复测仍发现存在逻辑改写风险。
- 原因：本关SQL模板id=($id)根本没有单引号或双引号定界符，转义函数只处理引号和反斜杠，对括号，运算符，空白字符与关键字完全无能为力。
- 解决：数字型参数必须实施严格整数校验与PDO::PARAM_INT参数绑定，不能指望字符串转义替代类型约束。

2、忽略前端文案提示与后端实际校验脱节。

- 现象：看到页面提示输入numeric value便默认程序已限制输入只能为数字。
- 原因：提示文字仅输出在未传id参数的else分支中（第121行），实际接收id的第67行没有任何类型过滤或前端拦截，属于典型文档与实现不一致。
- 解决：安全审计必须以服务端实际执行路径与汇聚点为准，拒绝把前端说明文字或HTML输入框type=number视为有效安全边界。

3、忽视数组参数id[]引发的隐式字符串化行为。

- 现象：使用异常结构参数测试时页面显示空结果且没有暴露PHP Warning。
- 原因：第24行开启了error_reporting(0)，当GET参数以数组形式传入时，字符串拼接会将其转为字面量Array并触发已被静音的Array to string conversion通知。
- 解决：接收标量参数前必须先通过is_string检查，对非法数组或嵌套结构立即返回400错误，并在测试环境开启严格错误日志便于发现异常。

4、漏掉本关独有的refresh 4秒细节与超限未exit问题。

- 现象：在批量编写回归断言或自动化监控脚本时，按其他关卡的3秒经验等待重置完成，导致断言偶发命中旧表。
- 原因：源码第93行将超限重置延迟硬编码为4秒，且与全部Challenge关卡一样在header之后未调用exit。
- 解决：逐关比对真实源码以核准时间窗口，在工程修复中统一改为立即302跳转加exit，并使用服务端会话状态标记失效而非依赖前端meta或Refresh头延时。

## 六、问题与解答

**问：第55关的无引号圆括号与第59关裸数字型有什么实质区别？**

答：两者在SQL语法树上均属于数值表达式槽位，引号转义函数对它们都无效。区别在于第55关外层多了一对圆括号包裹，且尝试上限为14次，查询命中后直接输出数据库原值，MySQL报错被第115行屏蔽；而第59关没有圆括号，尝试上限大幅收紧至5次，页面改用静态数组回显，同时开放了print_r(mysql_error())直接暴露语法报错信息。

**问：如果将MySQL语句改为带括号的预处理占位符是否安全？**

答：如果使用PDO预处理写成WHERE id=(:id)并将参数以整数类型绑定，即使外层保留了圆括号，数据库驱动也会在协议层面将参数值与SQL语法树完全隔离，输入中的任何括号或运算符都不会被解析为SQL结构。不过从代码可读性与维护性出发，通常直接写成WHERE id=:id并配合服务端正整数校验更为简洁规范。

**问：为什么在第55关中开启了14次上限却仍无法阻断探测？**

答：首先14次对于有结果直接回显的查询接口而言仍留有充足观测空间；其次第87行在达到15次时仅发送Refresh 4秒跳转头而没有终止脚本，也未在服务端锁定来源IP或账号；更关键的是用户可以通过POST提交reset或等待自动重置后继续发起新一轮尝试，因此限次机制只能增加单轮操作成本，无法作为漏洞修复手段。

**问：源码中的result.txt在多线程或并发请求下会有什么问题？**

答：第71行至第73行使用fopen追加模式写入ID值但未调用flock加排他锁，并发请求同时写入时可能产生行交错，字节截断或数据丢失。同时，第71行没有对换行符和长度做限制，恶意请求可伪造多行日志条目或通过超大参数快速耗尽磁盘空间，形成日志伪造与局部拒绝服务风险。

**问：为什么说第155行answer_key的die错误输出需要优先处理？**

答：第155行在密钥核验查询异常时调用or die输出error in submittion of Key Solution以及mysql_error原始文本，这不仅将底层数据库错误细节直接暴露给外部调用者，而且一旦发生异常会直接中断HTML文档闭合，破坏前端交互一致性。生产环境应统一捕获数据库异常并写入受控内部日志，向客户端返回中性错误提示。

## 七、总结

- 第55关采用无引号单层圆括号数字型模板id=($id)，上限为14次且屏蔽了SQL报错，保留直接字段回显。
- 无引号上下文使单纯的引号转义函数彻底失效，必须依靠严格整数校验与PDO参数化绑定完成根治。
- 源码第93行超限跳转延时为4秒，是全部12个Challenge关卡中唯一不同于3秒设置的细节，且同样缺少exit。
- 审计数字型接口时须警惕文案提示与实现脱节，数组参数id[]静默异常以及answer_key分支的独立风险。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
