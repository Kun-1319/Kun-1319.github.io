---
layout: post
title: SQLi-Labs第62关单引号括号盲注限次挑战Writeup
date: "2026-12-22 14:40:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, challenge, single-quote, parentheses, blind, attempt-limit, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第62关单引号括号盲注限次挑战（目录：`Less-62/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-62`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater，浏览器DevTools网络面板，VS Code白盒审计，本地phpStudy与MySQL

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第62关
- 请求方式与参数：GET（查询参数）与POST（重置与答案提交表单），核心参数为GET参数id，POST参数reset，key与answer_key，以及Cookie参数challenge
- 核心关注点：security.users单引号加括号盲注查询与会话限次计数设计缺陷
- 考点：Challenge第三组盲注限次转折点，130次请求预算，静态数组加报错屏蔽，与第56关同模板对比，challenge会话未绑定与tryy计数竞争风险

## 三、解题思路

第62关对应Challenge-9，标志着Challenge系列进入第三组无报错盲注限次阶段。本关将尝试上限从第二组的5次骤然拉升26倍至$times=130，同时关闭了第114行的mysql_error输出并继续沿用静态$unames数组掩盖真实字段。在真实Web业务中，这类既没有数据直出也没有报错堆栈的接口往往最容易被忽视，但只要存在真假响应差异或可观测时延差异，高预算与薄弱的会话限流就仍会暴露出盲注风险。

源码第97行的SQL模板与第56关完全一致，都是WHERE id=(单引号$id单引号) LIMIT 0与1。不同之处在于：第56关直接输出数据库username和password且上限仅14次；第62关改用静态数组$unames[$row[id]]与$pass[$row[id]]渲染，并注释了第114行mysql_error，把预算放宽至130次。从会话安全视角审视，本关虽然试图借助challenge Cookie和数据库tryy字段维持单轮尝试状态，但Cookie既未参与任何服务端归属校验也缺少HttpOnly，Secure与SameSite标志，且tryy计数读取与更新并非原子事务，重置操作也允许匿名POST随时刷新计数。

审计盲注限次关卡时需双线并进：一方面审查第97行SQL注入根因与第101行真假分支在DOM结构和HTTP响应长度上的布尔差异；另一方面重点审查会话与限流控制设计——核查challenge Cookie如何生成（低熵md5(rand(0与100000))）及为何读取后未做校验，核查next_tryy与view_attempts之间是否存在并发竞争条件（TOCTOU），核查reset接口与answer_key接口是否缺失CSRF令牌和独立限流。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-62/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-62/index.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8
Accept-Language: zh-CN,zh;q=0.9,en;q=0.8
Cookie: challenge=<32位随机MD5会话值>
Connection: close

HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8

You have made : 1 of 130 attempts
Your Login name : Angelina
Your Password : dhakkan
```

基线响应显示1 of 130 attempts并输出静态数组映射项Angelina与dhakkan。当输入不存在的id或语法出错时，页面完全不渲染Login name和Password两行，且无任何报错文本。这种存在与否的布尔呈现差异构成了盲注观测基面，同时130次的高额度暴露了服务端试图用盲注门槛而非根本修复来维持安全的错误设计。

2、输入源与前置逻辑定位。脚本第27行设定$times=130。第49行至第60行管理challenge Cookie：仅当Cookie不存在时从数据库查询sessid并下发30天Cookie，存在时仅仅赋值给未使用的$sessid变量。第70行至第72行无锁记录原始GET参数id至result.txt，第76行调用next_tryy执行UPDATE自增，第79行另开数据库连接调用view_attempts读取tryy。第85行判断$tryyy大于等于131时发出refresh 3秒重置头但无exit。第97行执行单引号加括号拼接查询，第114行错误打印被注释。

3、核心汇聚点白盒审计。本关揭示了盲注接口常伴随的三重系统性隐患：一是第97行的SQL拼接根因仍未修复，布尔状态差异与数据库执行耗时均可能成为信息泄露侧信道；二是会话与限流机制名存实亡——challenge Cookie熵值极低且从不验签，tryy计数靠全局唯一行id=1共享，所有并发访客互相污染计数器且next_tryy与view_attempts分离存在TOCTOU竞态；三是第148行至第154行的answer_key提交接口完全独立于tryy计数之外，既无CSRF防护也无速率限制。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
[诊断记录一：布尔真分支基线]
输入类别：id=1
计数器变化：1 of 130 attempts
响应特征：HTTP 200，HTML包含Login name与Password两行静态节点（Angelina与dhakkan）

[诊断记录二：布尔假分支对照]
输入类别：id=999（合法但无匹配记录）
计数器变化：2 of 130 attempts
响应特征：HTTP 200，两行静态节点消失，无任何报错输出，响应字节长度明显缩短

[诊断记录三：单引号干扰与假分支相似性]
输入类别：包含单个单引号的受控测试值
计数器变化：3 of 130 attempts
响应特征：HTTP 200，同样无静态节点且无报错文本，说明纯报错观察渠道已彻底关闭

[诊断记录四：会话Cookie与计数绑定审计]
核查项：伪造或删除challenge Cookie再次请求id=1
观测结论：删除Cookie会重新下发同一数据库sessid值且tryy继续累加，证实Cookie未绑定独立用户会话

[诊断记录五：并发计数原子性风险评估]
代码模式：next_tryy更新语句与view_attempts查询语句分属两次独立mysql_query与连接
并发隐患：高并发场景下多个请求可能同时读到同一计数值或绕过第85行阈值判定

[跨关差异摘要]
对照Less-56：SQL模板完全一致，但Less-62屏蔽字段直出并把预算从14次放宽到130次，进入盲注阶段
```

5、工程级修复与安全加固。核心修复是使用PDO原生预处理语句重构第97行查询并强校验id为正整数，从根源消灭布尔盲注与时延盲注。在会话与限流架构层面：第一，改用random_bytes生成至少128位强随机令牌作为会话ID，通过session_set_cookie_params统一设置HttpOnly，Secure与SameSite=Lax属性，每次登录或权限变更后轮换会话ID；第二，把全局共享的tryy计数器改造为按会话或账号隔离的原子限流机制（例如Redis滑动窗口或数据库原子条件更新）；第三，为reset与answer_key表单增加CSRF令牌与独立频控，并在所有超限跳转头后补充exit。

6、修复后回归验证。回归测试应涵盖功能，安全与并发三个维度：一，正常id=1返回预期内容，异常引号与括号输入统一被前置校验拒绝；二，审查响应头Set-Cookie确保包含HttpOnly，Secure与SameSite属性，且未认证或跨站伪造Cookie会被拒绝并重新签发高熵令牌；三，进行小规模并发压测验证限流计数严格原子递增且超限请求立即返回HTTP 429并中断SQL执行；四，在MySQL慢查询日志与统一响应基线中确认不存在由用户可控条件引起的异常执行时延波动；五，验证POST reset和answer_key缺乏CSRF令牌时均被拦截。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误以为同时屏蔽数据直出和SQL报错就消除了漏洞。

- 现象：验收时看到既不返回真实表字段也不打印mysql_error，认为盲注环境已足够安全可延期修复。
- 原因：只要存在真分支与假分支的DOM差异（有静态姓名行与无姓名行）或数据库执行耗时差异，盲注通道依然存在，而且第62关高达130次的预算也说明仅靠模糊输出不能解决根本风险。
- 解决：将盲注SQL注入与回显型注入同等列为高危根因漏洞，坚持用预处理绑定与输入白名单彻底消除。

2、把客户端challenge Cookie当作可信的会话隔离凭证。

- 现象：误以为不同访问者持有各自的独立尝试配额且Cookie能防伪造。
- 原因：源码第57行从同一数据库行读取同一个MD5哈希下发给所有访问者，且存在Cookie时根本不校验其合法性，更缺少HttpOnly，Secure与SameSite保护。
- 解决：遵循OWASP会话管理指南，使用服务端随机生成的强会话ID绑定用户状态，并在每次状态敏感操作时校验会话一致性与CSRF令牌。

3、忽视next_tryy与view_attempts分离造成的并发竞态。

- 现象：在单线程手工测试时计数准确，误判线上高并发环境也严格遵守130次阈值。
- 原因：functions.php第73行与第83行分别建立独立数据库连接执行UPDATE和SELECT，缺乏事务或原子返回机制，并发请求可产生竞态窗口。
- 解决：在关系型数据库中采用带事务的行锁更新或迁移至Redis原子INCR配合过期策略实现可靠限流。

4、忽视低熵md5(rand(0与100000))带来的会话可预测风险。

- 现象：看到32位十六进制MD5外观就误判会话标识具有足够随机强度。
- 原因：setup-db-challenge.php第60行只对0到100000之间的伪随机整数做MD5，有效熵空间不足17比特，在安全工程中属于极弱令牌。
- 解决：禁止用rand配合MD5生成会话令牌或密钥，统一改用PHP的random_bytes或bin2hex(random_bytes(32))。

## 六、问题与解答

**问：为什么第62关的尝试上限突然从5次大幅增加到130次？**

答：第58关至第61关开放了mysql_error直接回显，信息带宽较高所以只给5次机会。从第62关开始，作者同时屏蔽了真实数据库字段和SQL报错文本，仅保留有记录与无记录的布尔状态差异，单次请求能观测到的信息量大幅下降，因此把上限放宽到130次以形成典型的限次盲注分析场景。

**问：本关中challenge Cookie如果被外部篡改会产生什么影响？**

答：在当前实现中，第51行读取$_COOKIE[challenge]赋给$sessid后从未把它用于SQL查询或鉴权判断，因此篡改值不会直接引发Cookie型SQL注入。然而，如果未来开发误以为该Cookie已通过校验而将其拼入日志或新SQL语句，或者利用缺失HttpOnly与Secure属性发起会话固定与跨站劫持，就会立刻演化为真实的会话安全漏洞。

**问：为什么把布尔差异接口视为高危漏洞而不是低危信息泄露？**

答：因为布尔差异本身只是信号载体，背后真正存在的是第97行未参数化的SQL拼接缺陷。只要数据库执行上下文完全可控，借助并发请求，分布式来源或时间侧信道就可以逐位还原数据库中的敏感信息。因此绝不能依据回显不便而降低漏洞修复优先级，必须优先落实参数化改造。

**问：为什么next_tryy每次调用都重新include连接文件很危险？**

答：functions.php的每个函数内部都反复include db-creds.inc与sql-connect-1.php，不仅造成高并发下数据库连接数骤增和性能雪崩，还可能使每个步骤处于不同的数据库连接会话中，破坏事务一致性与LAST_INSERT_ID等会话级状态依赖。生产工程应使用统一的单例连接池或依赖注入管理数据库连接。

**问：在防御盲注时数据库查询超时和慢查询监控有什么作用？**

答：在根因尚未完成全量参数化改造前的过渡阶段，为数据库应用账号设置合理的语句最大执行时间（例如max_execution_time），并结合慢查询日志与WAF对异常高频布尔探测及长耗时请求实施实时告警，能够有效压缩时间侧信道带宽。但这些监控策略只能作为纵深防线，不能替代代码层预处理改造。

## 七、总结

- 第62关开启Challenge第三组盲注限次阶段，SQL模板同第56关但上限增至130次且同时屏蔽报错与字段直出。
- 即使无数据直出和无报错，只要保留布尔真假节点差异或执行时延差异，盲注风险依然处于高危等级。
- challenge Cookie使用低熵md5(rand(0与100000))且读取后从不验签，还缺失HttpOnly，Secure与SameSite属性。
- 应通过PDO预处理根治注入，配合强随机CSPRNG会话，原子限流器，CSRF防护与max_execution_time完成纵深加固。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP会话管理指南](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
