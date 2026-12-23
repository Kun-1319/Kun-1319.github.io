---
layout: post
title: SQLi-Labs第30关双引号WAF参数污染与误差异审计Writeup
date: "2026-12-12 14:00:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, waf, hpp, double-quote, whitelist, php, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第30关双引号WAF参数污染与误差异审计（目录：`Less-30/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-30`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater，浏览器DevTools，源码diff对比工具

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第30关
- 请求方式与参数：GET，核心参数为URL查询参数id（双引号包裹上下文与HPP模拟）
- 核心关注点：login.php第39行双引号包裹$_GET["id"]的SELECT语句，及第79行跳转后缺少exit
- 考点：Less-29与Less-30双引号差异，index.php与login.php报错策略不一致，HPP解析差异，302响应穿透

## 三、解题思路

Less-30延续了Less-29的前置模拟WAF与HPP教学场景，同样包含index.php、login.php和hacked.php三个文件。核心变化在于SQL字面量定界符从单引号改为双引号包裹；此外通过逐行对比本地源码还能发现一处隐蔽的不一致：无WAF的index.php注释掉了mysql_error()输出，而带WAF的login.php第53行却依然开启着报错回显。

在login.php第22至28行，程序先从$_SERVER["QUERY_STRING"]调用java_implimentation()取首个id片段并用/^\d+$/校验，再读取PHP $_GET["id"]并手动在两侧拼接双引号代入第39行SQL。与Less-29完全相同，校验与使用两套参数解析分离、固定30字符截断与未校验等号边界、以及whitelist()第79行header跳转缺少exit这三处缺陷原样保留。在MySQL默认模式下双引号同样充当字符串定界符，因此风险等级与单引号完全一致。

对比Less-30与Less-29时应分别核查index.php与login.php两个文件。重点确认：第28行和第31行双引号拼接变化；index.php第48行报错被注释但login.php第53行报错仍启用的策略不一致；Hint在第23行记录原始QUERY_STRING的未转义回显；以及hacked.php跳转链路。不要因为双引号或index.php静音报错而忽略login.php的显错面。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-30/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-30/login.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Connection: close
```

向login.php传入id=1时返回HTTP200，正常回显查询结果，Hint区展示原始QUERY_STRING。对比两个入口可见行为差异：在index.php传入畸形双引号语法时主区域为空白（第48行已注释报错）；在login.php传入单值非法参数时，虽然响应头返回302 Location: hacked.php，但关闭自动重定向后可在响应体中观察到第53行仍启用的mysql_error()输出或查询结果。

2、输入源与前置逻辑定位。index.php第29至34行把$_GET["id"]两侧加上双引号后拼入SELECT语句，未调用whitelist()且第48行屏蔽了错误输出。login.php第22至28行保留了java_implimentation()和whitelist()逻辑，并在第28行给$id拼双引号、第31至33行把带双引号的$id写入result.txt日志（注意日志值已含外层双引号），第53行仍直接print_r(mysql_error())。

3、核心汇聚点白盒审计。login.php第39行SQL采用WHERE id=$id（限制首行返回）结构，其中$id已被两侧双引号包裹。由于java_implimentation()取首值（未校验等号、限长30字符）而$_GET取末值解码结果，多值同名参数场景下校验与查询对象完全分离。whitelist()缺少exit使拒绝逻辑彻底穿透，而login.php第119行直接echo原始QUERY_STRING还带来了反射型XSS风险。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
# Less-29与Less-30关键差异及双入口对比
[SQL定界符]
  Less-29: 单引号包裹$id（仅取首行）
  Less-30: index.php第31行与login.php第28行均改为双引号包裹$id

[报错输出策略不一致]
  Less-30的index.php第48行: print_r(mysql_error())已被注释关闭
  Less-30的login.php第53行: print_r(mysql_error())仍然开启

[日志写入顺序差异]
  Less-30的index.php第26行: 先写入未加引号的$id，第31行再加双引号
  Less-30的login.php第28行: 先拼接双引号，第32行再写入result.txt

[共同未修缺陷]
  1. HPP首值与末值解析差异（QUERY_STRING与$_GET分离）
  2. substr从第3位起截断30字符且未校验第3位是否为等号
  3. whitelist()第79行header跳转缺少exit导致SQL继续执行
  4. index.php作为无WAF旁路入口暴露同一张users表
  5. QUERY_STRING未做HTML编码直接回显（反射型XSS面）

[修复收敛方向]
  统一收口到共享校验中间件与PDO预处理，关闭报错并清理日志

[验证检查单]
  策略一致: 两个入口统一关闭mysql_error()并返回规范错误
  HPP验证: 提交重复同名参数时直接返回HTTP400拒绝
```

5、工程级修复与安全加固。修复方案需统一覆盖index.php与login.php两个入口：首先彻底移除手工拼接双引号与字符串SQL，改用PDO或mysqli预处理绑定参数；其次统一参数解析逻辑并拒绝重复同名参数请求，确保安全白名单直接校验后端实际消费的变量；第三在whitelist()拒绝分支返回HTTP400并立即exit，避免302响应体泄露后续执行结果；第四统一关闭index.php和login.php的mysql_error()回显，对Hint输出执行htmlspecialchars编码，并移除Web目录中的result.txt调试日志写入。

6、修复后回归验证。回归测试应分别针对index.php和login.php验证五项结果：一是合法单值id=1均返回正确记录；二是提交双引号或非数字单值参数均返回HTTP400且响应体不含SQL执行结果或MySQL报错；三是提交重复同名id参数直接被拒绝并返回400；四是检查两个入口错误响应策略完全一致，不存在一个静音而另一个显错的落差；五是验证Hint已转义且result.txt不再暴露。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、以为所有入口的错误处理策略都保持一致。

- 现象：先测index.php发现无MySQL报错，便误以为login.php也处于静音盲注状态。
- 原因：Less-30 index.php第48行注释了mysql_error()，而login.php第53行依然启用了报错输出。
- 解决：对同一模块的每一个入口文件单独核查错误处理配置，并在框架层面统一异常响应。

2、忽略result.txt写入时机在双引号拼接之后。

- 现象：对照日志排查问题时误以为用户请求原文就带有两侧双引号。
- 原因：login.php第28行先给$id加了双引号，第32行才写入result.txt，与index.php（先写日志后加引号）顺序相反。
- 解决：统一日志记录位置与规范，避免污染原始参数审计数据，并禁止日志落入Web目录。

3、在302跳转表象下遗漏SQL继续执行缺陷。

- 现象：浏览器测试非法请求看到跳向hacked.php便误以为WAF阻断生效。
- 原因：whitelist()第79行后缺少exit，PHP继续执行第39行双引号SQL并将结果输出到302报文体。
- 解决：所有拦截逻辑必须显式调用exit终止，并在无自动重定向条件下完成回归验证。

4、忽视login.php第119行原始QUERY_STRING反射。

- 现象：仅修好SQL和HPP问题后遗漏了页面底部直接echo原始查询串的XSS面。
- 原因：$hint保存的是未解码也未编码的$_SERVER["QUERY_STRING"]，直接输出至HTML存在脚本执行风险。
- 解决：对任何需要展示的调试参数一律先执行htmlspecialchars编码。

## 六、问题与解答

**问：Less-30中index.php和login.php在错误处理和日志时机上有何区别？**

答：两处存在明显实现不一致：第一，在错误处理上，index.php第48行注释掉了print_r(mysql_error())，而login.php第53行却仍然开启着报错回显；第二，在日志时机上，index.php先于第26行把未加引号的$id写入result.txt再于第31行加双引号，login.php却先于第28行加双引号再于第32行写日志。这说明复制维护多文件入口极易产生配置漂移。

**问：为什么双引号包裹参数在默认MySQL配置下无法缓解HPP导致的SQL注入？**

答：在默认sql_mode中，双引号与单引号完全等价，都作为字符串字面量定界符使用。当login.php因HPP解析差异导致校验与业务使用分离，且whitelist()缺少exit时，攻击面依然可以直达第39行双引号SQL拼接点并改写查询结构。真正能缓解该风险的是统一参数解析、拒绝重复参数并改用预处理绑定。

**问：在真实项目中为什么不应给不同页面分别复制粘贴WAF校验函数？**

答：Less-29和Less-30都把java_implimentation()与whitelist()整段复制在login.php里，结果不仅导致index.php完全漏掉保护，还让报错回显开关、日志顺序和校验细节在文件间出现漂移。企业架构中应把统一校验放到前置中间件或共享入口守卫中，并将参数化查询收敛到单一数据访问层。

**问：当接口必须记录请求参数用于排障时应该遵循哪些安全原则？**

答：首先绝不能把日志直接写入Web服务器可公开访问的目录（如本关result.txt），应输出到受权限保护的专门日志路径或日志系统；其次应记录清晰的原始元数据与脱敏后的参数值，避免二次拼接污染；最后在后台页面检索查看日志时必须做严格的HTML输出编码，防止存储型XSS。

## 七、总结

- Less-30将SQL定界符改为双引号，且index.php静音报错而login.php开启报错，暴露出多文件配置漂移。
- login.php第28行先加双引号再写入result.txt，与index.php日志时机不一致，排查时需留意源码顺序。
- HPP解析差异、substr截断、302跳转缺exit和未转义QUERY_STRING四项缺陷与Less-29完全一致。
- 应通过统一共享中间件与PDO预处理层替代多文件复制粘贴的外挂式校验函数。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASP注入漏洞防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Injection_Prevention_Cheat_Sheet.html)
