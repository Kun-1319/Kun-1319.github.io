---
layout: post
title: SQLi-Labs第65关双引号括号盲注限次挑战Writeup
date: "2026-12-23 14:40:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, challenge, double-quote, parentheses, blind, attempt-limit, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第65关双引号括号盲注限次挑战（目录：`Less-65/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-65`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater，浏览器DevTools，VS Code白盒审计，本地phpStudy与MySQL

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第65关
- 请求方式与参数：GET（查询参数）与POST（重置与答案提交表单），核心参数为GET参数id，POST参数reset，key与answer_key，以及Cookie参数challenge
- 核心关注点：security.users双引号加圆括号盲注查询与Challenge全系列架构收官审计
- 考点：Challenge系列收官关，双引号加圆括号盲注，130次上限，与第60关包装位置对照，双引号三联收官，全12关共性架构缺陷治理清单

## 三、解题思路

第65关对应Challenge-12，是SQLi-Labs全部65个实验关卡的最终收官关。本关在$times=130，静态$unames数组回显与报错屏蔽的基础上，完成了双引号定界符的三联闭环：第57关（纯双引号，14次，直出无报错），第60关（PHP层同时拼双引号和括号，5次，静态有报错），以及本关（PHP层拼双引号，SQL层写圆括号，130次，静态无报错）。借由收官关，我们也应完成对整套Challenge公共框架的系统性安全复盘。

源码第95行仅在$id外层拼接双引号，随后第97行将其代入带圆括号的SQL模板WHERE id=($id) LIMIT 0与1。与第60关相比，虽然两关最终抵达MySQL解析器的SQL语法树完全等价，但源码结构上第65关把圆括号显式留在了SQL行里，使得双引号的隐蔽包裹发生在第95行。命中时返回静态数组项Angelina与dhakkan，失败时第114行屏蔽了mysql_error，单凭黑盒正常基线极难与第62关至第64关区分。

作为全系列收官审计，本关应采取单点精查与全局治理相结合的策略：单点层面通过跨行数据流追踪确认第95行双引号与第97行圆括号组成的复合边界，核查默认sql_mode下双引号被视作字符串的行为以及ANSI_QUOTES切换风险；全局层面汇总核查贯穿Less-54至Less-65的八项共性架构缺陷——废弃mysql扩展，跨库高权凭证，弱随机数rand，GBK库表字符集与初始化泄密，PHP_SELF开放重定向，result.txt无锁日志，超限header缺exit，以及answer_key双重转义与缺CSRF。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-65/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-65/index.php?id=1 HTTP/1.1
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

基线响应显示1 of 130 attempts并输出静态项Angelina与dhakkan。观察全部盲注组四关（Less-62至Less-65）的正常基线响应可以发现，除了图片引用编号各异外，页面HTML结构，文案提示与计数器格式几乎完全相同，说明只依赖单次正常请求抓包根本无法识别底层四个截然不同的定界符形态（单引号括号，单引号，双括号数字，双引号括号）。

2、输入源与前置逻辑定位。源码第27行设定$times=130，前84行公共逻辑与第62关至第64关一致：加载sql-connect-1.php与functions.php，屏蔽PHP报错，处理POST reset与未校验PHP_SELF回跳，下发无安全属性的challenge Cookie，无锁记录原始GET参数id到result.txt并更新回显tryy计数。第85行超限判断到达131次时输出refresh 3秒跳转头且缺乏exit。第95行给$id拼上双引号后传入第97行带圆括号的mysql_query模板，第114行关闭mysql_error输出。

3、核心汇聚点白盒审计。汇聚点第95行至第97行是典型的分段式双引号加圆括号盲注漏洞。结合全系列12关横向复盘，可以看到作者通过改变定界符（单引号，双引号，数字，单双层括号），尝试上限（5，10，14，130）和输出渠道（直接字段，报错信息，盲注布尔）构造了完整的SQLi防御教学矩阵。但在真实生产代码中，无论属于哪一种组合形态，只要把未验证输入拼接进SQL，再叠加缺失的错误处理，弱会话管理与高权限数据库账户，最终都属于必须从架构层根治的系统性安全缺陷。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
[诊断记录一：正常基线响应]
输入类别：id=1
计数器变化：1 of 130 attempts
响应特征：HTTP 200，渲染静态映射项Angelina与dhakkan

[诊断记录二：布尔假与错误抑制]
输入类别：id=999对比包含单个双引号的受控测试值
计数器变化：2与3 of 130 attempts
响应特征：两者均返回HTTP 200且结果区为空白，无报错消息，证实盲注特征明显

[诊断记录三：双引号三联全系列对照]
Less-57：PHP层拼双引号，SQL无括号，14次，直出字段无报错
Less-60：PHP层同时拼双引号和括号，5次，静态输出暴露报错
Less-65：PHP层拼双引号，SQL有圆括号，130次，静态输出屏蔽报错

[诊断记录四：第三组盲注四关总览]
Less-62（单引号括号）/Less-63（单引号）/Less-64（双括号数字）/Less-65（双引号括号）
共性：均限130次，均屏蔽mysql_error，均采用静态$unames数组隐藏真实字段

[诊断记录五：全系列12关共性债务清单]
已定位共性风险：废弃mysql扩展，跨库高权凭证，rand弱随机源，GBK字符集，开放重定向，result.txt无锁日志，超限缺exit，answer_key双重转义且无CSRF
```

5、工程级修复与安全加固。在单点修复层面，彻底删除第95行手工双引号拼接及第97行多余圆括号，改为严格正整数校验配合PDO原生预处理语句（显式设置ATTR_EMULATE_PREPARES=false与charset=utf8mb4）。在Challenge全系列体系化治理层面，应统一落地六项工程基线：一，全面淘汰mysql_*扩展并清理所有addslashes双重转义；二，按业务库表拆分最小权限只读数据库账号，设置max_execution_time限制；三，将setup-db-challenge.php与functions.php中的rand替换为random_bytes与random_int，删除初始化调试回显并补齐column_name的table_schema条件；四，为Cookie补充HttpOnly，Secure与SameSite属性，为表单增加CSRF令牌与原子限流；五，所有重定向目标实施白名单校验且在header后立即exit；六，彻底移除Web根目录内的明文result.txt日志写入并配置display_errors=Off与log_errors=On。

6、修复后回归验证。作为全系列收官回归验收，应建立自动化验证矩阵统一覆盖Less-54至Less-65全部12个端点：一，正常id=1业务功能全部通过；二，对单引号，双引号，单双括号，纯字母，负数，浮点数及数组参数id[]全量执行边界测试，确认全部在校验层返回HTTP 400且响应体零SQL错误泄露；三，运行全仓SAST规则确认mysql_query，addslashes，print_r(mysql_error())，fopen明文请求日志及未校验PHP_SELF均已清零；四，核查数据库账号授权表证实前后台库权限彻底隔离且max_execution_time生效；五，并发测试验证限流原子递增且超限响应零数据输出；六，核查响应头Cookie安全属性与CSRF校验拦截全部到位。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、只按第60关的写法检索而漏掉第65关的分层包装。

- 现象：写好针对PHP层一次性包裹双引号和括号的正则后，以为已覆盖所有双引号括号变体，遗漏了第65关。
- 原因：第60关把括号和双引号都写在PHP第95行，而第65关把双引号写在PHP第95行却把括号留在SQL第97行，语法等效但文本形态迥异。
- 解决：彻底抛弃脆性正则排查，借助支持数据流追踪的SAST引擎统一覆盖所有到达数据库汇聚点的不可信变量。

2、忽略全系列盲注关在黑盒下的高度同质化表象。

- 现象：发现第62关至第65关的正常页面长得几乎一模一样，便只抽取其中一关做代码审计和修复。
- 原因：四关虽然在静态假数据与130次限额外观上高度一致，但底层SQL定界符完全不同，且分布在4个独立PHP脚本中，漏修任何一个都会留下完整漏洞。
- 解决：针对重复复制粘贴的遗留多入口项目，必须建立完整接口清单逐文件审计并提取公共安全数据访问层统一收敛。

3、仅修好主查询而遗漏全部12关共享的answer_key验证缺陷。

- 现象：修复12个页面的GET id查询后便宣布结项，忽略了POST answer_key提交分支。
- 原因：所有12关的answer_key分支均存在addslashes加mysql_real_escape_string双重转义，无CSRF保护，无尝试次数限制以及or die回显mysql_error和拼写错误submittion。
- 解决：安全整改范围必须涵盖同一页面上的所有输入入口与共享库文件，切忌只修最显眼的主功能参数。

4、将教学靶场的随机库表混淆误迁移到生产防御架构中。

- 现象：试图在生产系统中效仿Challenge系列，通过定期改表名，改列名或调低请求上限来替代代码修复。
- 原因：隐匿式安全做法会大幅推高运维复杂度和故障率，却根本无法消除SQL拼接根因，在自动化漏洞扫描与内部审计面前依然极易失守。
- 解决：生产环境应始终坚持标准防御基线：原生参数化预处理，严格输入白名单，最小数据库权限，脱敏错误处理以及可靠的会话与限流体系。

## 六、问题与解答

**问：第65关与第60关在SQL解析层面完全等价为什么还要拆成两关？**

答：一方面，两关展示了同一等效语法树在源代码里的两种典型拼接位置（全部在PHP层拼接对比拆分到PHP与SQL两层）；另一方面，两关位于完全不同的反馈分组中：第60关仅限5次但直接回显MySQL报错，第65关放宽至130次却屏蔽所有报错并进入盲注场景，便于对照评估报错回显对检测效率的影响。

**问：回顾全部12个Challenge关卡，最核心的统一修复原则是什么？**

答：最核心的原则是彻底分离代码指令与用户数据，即废弃mysql_*字符串拼接模式，统一采用严格输入白名单校验加原生PDO预处理参数绑定（关闭模拟预处理并使用utf8mb4字符集）。只要这一原则在公共数据访问层得到贯彻，单引号，双引号，括号嵌套，报错回显还是盲注差异都会在同一时刻从根源上被彻底消灭。

**问：如果必须保留旧版PHP遗留系统而暂时无法全面改写该怎么办？**

答：在过渡期可采取分层缓解措施：首先按页面建立参数台账，优先针对高危报错型与结果直出型接口封装统一的参数化查询网关函数；其次收紧数据库只读账号最小权限并设置max_execution_time；再次在生产环境强制关闭display_errors并移除result.txt类调试文件；同时部署WAF与异常高频告警监控，但仍须明确排期完成彻底重构。

**问：为什么sql-connections下的公共文件比单个关卡更需要优先审计？**

答：因为Less-54至Less-65全部12个页面都共同依赖db-creds.inc，sql-connect-1.php，functions.php和setup-db-challenge.php。公共文件中的任意一处缺陷（如弱随机源rand，缺失table_schema限制，GBK字符集设置，开放重定向或初始化打印表名）都会同时影响全系列12个端点，治理公共层的安全收益与ROI远高于零散修补。

**问：为什么Challenge系列不适合直接作为公网暴露环境部署？**

答：除了主动保留的高危SQL注入点外，本系列还默认启用高权限数据库凭证执行DROP DATABASE和CREATE DATABASE，在Web目录内明文写入result.txt请求日志，在跳转前打印表结构且缺乏CSRF与有效速率限制。此类靶场必须严格部署在隔离的本地虚拟机或内网安全演练网段中，绝不能映射至公网环境。

## 七、总结

- 第65关以双引号加圆括号盲注（130次上限，屏蔽报错）完成SQLi-Labs全部Challenge系列的最终闭环。
- 与第60关在SQL语法树上完全等价但拼接位置与反馈渠道迥异，再次印证了白盒数据流追踪的必要性。
- 全系列12关共有的八大底层债务（废弃mysql扩展，高权跨库，弱随机，GBK，开放重定向，明文日志，缺exit，answer_key瑕疵）需统一收口治理。
- 面对单引号，双引号，括号嵌套或盲注回显的任何排列组合，原生PDO参数化绑定，最小权限与统一脱敏异常处理始终是唯一可靠的工程答案。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
