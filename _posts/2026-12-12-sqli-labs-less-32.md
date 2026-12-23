---
layout: post
title: SQLi-Labs第32关宽字节注入与自定义转义函数审计Writeup
date: "2026-12-12 14:40:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, gbk, multibyte, addslashes, encoding, php, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第32关宽字节注入与自定义转义函数审计（目录：`Less-32/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-32`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater，浏览器DevTools，编码字节十六进制对照工具

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第32关
- 请求方式与参数：GET，核心参数为URL查询参数id（GBK连接编码与单引号上下文）
- 核心关注点：index.php第40行SET NAMES gbk与第41行单引号SQL，以及第84至85行未转义Hint输出
- 考点：宽字节注入根本原理，check_addslashes()三条preg_replace缺陷，SET NAMES gbk编码错配，strToHex()前导零缺失与XSS

## 三、解题思路

Less-32标题为Bypass addslashes()，把视角从黑名单和WAF转向字符编码错配引发的宽字节注入。虽然代码中自定义了check_addslashes()函数对反斜杠、单引号和双引号进行转义，但随后在第40行又执行了mysql_query("SET NAMES gbk")将数据库连接字符集切换为双字节GBK，导致PHP侧按单字节插入的转义反斜杠在MySQL词法解析时失去了预期的保护边界。

宽字节注入的核心原因在于客户端转义层与数据库解析层对多字节编码边界的理解不一致。PHP中的自定义preg_replace转义函数完全按单字节处理输入，在特定标点前机械插入反斜杠字节（0x5c）；而mysql_query("SET NAMES gbk")把连接字符集改为GBK后，MySQL会把落在0x81至0xfe区间的高位字节连同紧随其后的低位字节（包含0x5c本身）合并解释为一个双字节汉字，从而可能把单字节转义符吞噬进前一个多字节字符里，使原本被转义的定界符重新暴露给SQL词法分析器。

白盒审计字符转义类防御时，必须同时检查三处关键点：一是转义函数是否感知数据库连接句柄的真实字符集（如mysqli_real_escape_string对比无句柄的addslashes/preg_replace）；二是代码中是否存在SET NAMES gbk或SET CHARACTER SET这类运行时修改连接编码的语句；三是是否在转义前而非转义后同步了字符集。此外还需审计Hint回显是否泄露编码后文本与XSS风险。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-32/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-32/index.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Connection: close
```

基线请求id=1时返回HTTP200，正常回显username与password。页面底部青色Hint区有两行诊断信息：第一行显示经过check_addslashes()转义后的字符串1，第二行调用strToHex()显示对应字节的十六进制编码31。由于基线字符属于纯ASCII数字，不含高位字节或引号，单字节转义层与GBK解析层行为完全一致。

2、输入源与前置逻辑定位。第17至25行定义自定义check_addslashes($string)，使用三条preg_replace规则分别转义反斜杠、单引号（冗余地加了/i修饰符）和双引号，其中第19行反斜杠替换串写成\\\（六反斜杠PHP双引号字符串），非常容易出错。第30行在连接尚未切换为gbk之前就完成转义，第34至36行将转义后的$id写入result.txt，第40行才突然执行SET NAMES gbk。

3、核心汇聚点白盒审计。核心汇聚点在于第40行SET NAMES gbk与第41行WHERE id=单引号包裹$id（限制首行返回）的组合。这种PHP单字节正则转义搭配MySQL服务端GBK解析的错配结构，使转义反斜杠0x5c在遇到合法GBK前导字节时面临被合并吞噬的风险。第56行启用print_r(mysql_error())直接泄露语法报错。另外第75至85行strToHex()使用dechex与ord转换未补足两位数，遇到小于0x10的字节会丢失前导零，且第84行直接echo未做HTML转义。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
# Less-32编码错配链路与源码缺陷审计表
[转义阶段] index.php第17至25行check_addslashes()
  处理方式: 三条preg_replace按单字节插入反斜杠（0x5c）
  编码感知: 完全不感知MySQL数据库连接字符集
  第19行隐患: 反斜杠正则替换串写作六反斜杠极难维护
  第20行瑕疵: 对无大小写之分的单引号标点误加/i修饰符
  第21行处理: 仅对双引号做单字节反斜杠转义

[解析阶段] index.php第40至41行
  编码切换: mysql_query("SET NAMES gbk")将连接设为多字节GBK
  关键错配: 反斜杠字节0x5c处于GBK合法低位字节区间
  合并风险: 高位前导字节（0x81至0xfe）可与0x5c合并解释为汉字
  SQL模板: WHERE id=单引号包裹$id（仅取首行记录）

[观测辅助] index.php第75至85行
  正常基线id=1: HTTP200，Hint显示转义值1及十六进制31
  Hint输出: 未经htmlspecialchars直接echo $id，存在反射型XSS风险
  十六进制: strToHex()调用dechex与ord缺少补零，小于0x10显示为1位

[修复目标]
  编码统一: PDO DSN指定charset=utf8mb4，禁止SET NAMES gbk
  预处理设置: ATTR_EMULATE_PREPARES设为false启用原生预处理

[验证检查单]
  编码验证: 客户端与服务端连接字符集均固定为utf8mb4
  输出与日志: 将strToHex()替换为bin2hex()并转义Hint输出
```

5、工程级修复与安全加固。根除宽字节注入应当遵循编码统一与参数化优先原则。首先废除自定义check_addslashes()和旧式mysql扩展，全面迁移至PDO或mysqli；其次将数据库表、字段与连接字符集统一配置为UTF-8mb4（通过PDO DSN参数charset=utf8mb4或调用mysqli_set_charset），绝对禁止使用mysql_query("SET NAMES gbk")在业务语句前动态切编码，因为SET NAMES只通知服务端而不更新客户端驱动库的字符集状态；第三在所有SQL中使用真正预处理（PDO::ATTR_EMULATE_PREPARES设为false）绑定参数；最后关闭mysql_error()回显，修复strToHex()缺少前导零的问题并对第84行Hint执行htmlspecialchars编码，移除result.txt日志写入。

6、修复后回归验证。回归测试应核查四项指标：一是合法ASCII数字id=1与正常UTF-8中文业务文本均能准确查询且无乱码；二是确认数据库连接charset已固定为utf8mb4且不再执行SET NAMES gbk；三是在包含高位多字节编码特征与引号的边界测试中，真实预处理语句将其严格作为纯字面量处理而不引发SQL语法错误；四是检查错误响应无MySQL细节泄露、Hint已做HTML转义且result.txt不可读取。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、以为自己手写正则转义比内置转义函数更可靠。

- 现象：用三条preg_replace编写check_addslashes()以为完整覆盖了反斜杠、单引号和双引号。
- 原因：手工正则不仅极易写错反斜杠逃逸层级（如第19行），而且完全不感知数据库真实多字节字符集。
- 解决：禁止手写SQL转义函数，统一使用PDO或mysqli真实预处理语句绑定参数。

2、混淆SET NAMES与客户端字符集API的差异。

- 现象：看到第40行执行了SET NAMES gbk就以为客户端和服务端已完全同步字符集。
- 原因：SET NAMES作为普通SQL语句只改变MySQL服务端会话设置，客户端驱动函数并不感知这一变更。
- 解决：改用PDO DSN中的charset=utf8mb4或mysqli_set_charset()，确保双端字符集一致。

3、忽视PDO模拟预处理在错误编码配置下的隐患。

- 现象：迁移到PDO后仍保留默认模拟预处理且未关闭ATTR_EMULATE_PREPARES。
- 原因：模拟预处理本质上仍在PHP客户端做字符转义拼接，如果编码未正确对齐仍可能暴露类似隐患。
- 解决：显式设置PDO::ATTR_EMULATE_PREPARES => false并结合charset=utf8mb4启用真实服务端预处理。

4、忽略strToHex()丢前导零与未转义Hint输出。

- 现象：排查字节序列时出现奇数位十六进制字符串导致人工解码出错，且页面存在XSS面。
- 原因：dechex(ord())对0x00至0x0f仅输出1位字符，且第84行直接echo $id未做HTML编码。
- 解决：调试字节输出统一使用bin2hex()，面向页面的文本统一使用htmlspecialchars()。

## 六、问题与解答

**问：为什么GBK字符集搭配单字节反斜杠转义会产生宽字节注入风险？**

答：GBK是双字节变长编码，合法汉字的前导字节范围为0x81至0xfe，低位字节区间恰好包含了ASCII反斜杠对应的0x5c。当PHP转义函数按单字节视角在敏感标点前插入0x5c时，若其前方紧邻一个合法的GBK前导字节，MySQL服务端按GBK解析时就会把这两个字节合并解释为一个双字节字符，原本起转义作用的反斜杠因此失效，导致后续定界符恢复SQL语法语义。

**问：为什么说UTF-8编码环境通常不会出现相同的反斜杠吞噬现象？**

答：UTF-8编码具有严格的字节前缀自同步设计：所有多字节字符的后续字节高位都固定为10（即范围0x80至0xbf），与ASCII字节范围（0x00至0x7f）完全不相交。因此反斜杠0x5c绝不可能被UTF-8解析器当作多字节字符的后续字节合并吞噬。不过这不代表UTF-8下可以依赖手工转义，工程上仍应配合真实预处理语句。

**问：Less-32中第19行反斜杠preg_replace与第20行/i标志有什么代码缺陷？**

答：第19行在preg_replace中叠加了preg_quote、单引号和双引号六反斜杠替换串，语义极度晦涩，极易在不同PHP版本或维护改动中引入转义数量错误。第20行匹配单引号标点却附带了/i（大小写不敏感）修饰符，对无大小写之分的标点符号毫无作用。这些细节表明自定义SQL转义函数既脆弱又难以审查。

**问：使用PDO修复宽字节注入时为什么强调必须配置两项关键参数？**

答：仅使用PDO占位符并不足以高枕无忧，需要同时配置charset=utf8mb4和PDO::ATTR_EMULATE_PREPARES => false。前者确保客户端与服务端全程使用安全的utf8mb4编码通信且杜绝SET NAMES错配；后者强制启用MySQL原生协议的真实预处理，使SQL结构与数据参数分两次传输，彻底绕开客户端字符串转义逻辑。

## 七、总结

- 宽字节注入源自单字节转义层与多字节GBK解析层的边界错配，0x5c落在了GBK合法低位字节区间。
- Less-32自定义check_addslashes()的三条preg_replace与SET NAMES gbk组合构成了典型反模式。
- 迁移至PDO/mysqli时务必同时设置charset=utf8mb4并禁用模拟预处理（ATTR_EMULATE_PREPARES=false）。
- 同时修复mysql_error()回显、未转义Hint XSS风险以及strToHex()丢失前导零的小缺陷。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
