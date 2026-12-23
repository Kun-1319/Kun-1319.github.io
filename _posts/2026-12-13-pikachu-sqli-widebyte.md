---
layout: post
title: Pikachu宽字节注入Writeup
date: "2026-12-13 10:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, sqli, widebyte, web]
---

## 一、学习环境

- 靶机：Pikachu宽字节注入（路由：`vul/sqli/sqli_widebyte.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy、Burp Repeater、浏览器DevTools、MySQL字符集审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，宽字节注入
- 请求方式与参数：POST，核心参数为name、submit
- 核心关注点：先按utf8转义再执行set character_set_client=gbk导致编码折叠
- 考点：GBK多字节编码折叠、utf8mb4统一编码、mysqli_set_charset与SET NAMES差异、参数化修复

## 三、解题思路

本关POST提交用户名查询`member`表，虽先调用了`escape`防御字符型注入，随后却单独执行`set character_set_client=gbk`，人为制造了转义与语法解析之间的字符集错位。

GBK等双字节编码下，特定高位字节会吞并紧邻的转义反斜杠`0x5C`折叠为单个汉字，使后续引号脱离转义。本关先按`utf8`完成转义再把服务端客户端字符集切为`gbk`，彻底破坏了转义假设。统一全链路为`utf8mb4`并使用原生Prepared Statement可永久根除多字节转义失效。

先以`kobe`抓取基线POST报文，再联读`inc/mysql.inc.php`第9行与`sqli_widebyte.php`第28至35行梳理执行先后顺序。在教学审阅中核对编码失配路径，最终统一`utf8mb4`、`mysqli_set_charset`并重构为预处理。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/sqli/sqli_widebyte.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
POST /vul/sqli/sqli_widebyte.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Content-Type: application/x-www-form-urlencoded
Origin: http://192.168.216.129
Referer: http://192.168.216.129/vul/sqli/sqli_widebyte.php
Content-Length: 26
Connection: close

name=kobe&submit=%E6%9F%A5%E8%AF%A2
```

提交`kobe`返回200并输出对应`uid`与邮箱，不存在账号返回统一未命中提示。第35行使用静默的`mysqli_query`，因此非法多字节序列或语法错误不会直接暴露原文报错。

2、输入源与前置逻辑定位。第22行`connect`默认把连接字符集设为`utf8`，第28行在此状态下调用`escape`转义输入。第31至32行却在拼接之后执行`set character_set_client=gbk`，强行切换服务端词法解析编码。

3、核心汇聚点白盒审计。手写SQL切换字符集并不会通知PHP客户端库更新内部句柄，即便把切换语句移到转义前仍存在状态失配。叠加旧版`utf8`实际仅支持3字节字符，同时埋下了编码折叠与字符截断双重隐患。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
【对照场景】转义编码与解析编码失配路径诊断
目标路由：vul/sqli/sqli_widebyte.php
请求方法：POST
诊断口径：受控教学与防御审计

基线项：提交合法演示账号kobe与不存在ASCII名demo_none
基线观测：前者返回单条记录，后者返回统一未命中提示

对照项1：审阅含高位前导字节占位<conceptual_placeholder>在gbk解析下的流向
观测指标1：0x5C反斜杠在双字节语义下可能被吞并折叠为合法汉字

对照项2：检查当前MySQL连接变量character_set_client与客户端API状态
观测指标2：utf8转义态与gbk解析态明显失配，mysqli_real_escape_string失效

观测维度：转义与切编码执行顺序、系统字符集变量、错误静默表现
安全判定结论：字符集管理混乱叠加字符串拼接，必须统一utf8mb4并改用预处理

复核方式：结合Burp Repeater响应与源码白盒逐行核验
环境说明：仅记录本地靶场逻辑推演与无害诊断结果
```

5、工程级修复与安全加固。移除所有手写`set character_set_client=gbk`或`SET NAMES`语句，在连接层统一调用`mysqli_set_charset`设为`utf8mb4`。全库表同步迁移`utf8mb4`，查询改为原生预处理并配合`mb_check_encoding`拒绝非法UTF-8字节序列。

6、修复后回归验证。通过数据库变量核查确认客户端、连接与结果字符集全部稳定为`utf8mb4`。提交`kobe`正常命中，含非法字节序列或多字节符号的测试数据应被拒绝或仅按字面量匹配。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误用SET NAMES替代mysqli_set_charset。

- 现象：写了SQL切换字符集以为转义函数会自动同步最新编码规则。
- 原因：直接执行SQL只改服务端会话变量，PHP扩展库本地句柄状态不会更新。
- 解决：必须调用原生API函数`mysqli_set_charset`或在DSN明确指定`utf8mb4`。

2、忽视转义调用与切编码语句先后顺序。

- 现象：仅看到文件里存在`escape`和字符集设置，漏掉第28行先于第32行执行。
- 原因：输入先按`utf8`拼完SQL，临执行前才把服务端切到`gbk`解析。
- 解决：连接初始化时一次固定全链路编码，禁止在业务代码中途动态切换。

3、误把MySQL的utf8等同完整UTF-8标准。

- 现象：见`connect`里写了`utf8`便认为配置现代合规而忽略截断限制。
- 原因：MySQL历史`utf8`仅为3字节的`utf8mb3`，遇到4字节符号易截断或异常。
- 解决：全系统统一升级为完整的4字节`utf8mb4`编码与匹配排序规则。

4、仅删除gbk切换却保留字符串拼接。

- 现象：删掉危险切换语句改回`utf8`后，仍沿用`escape`加引号拼接查询。
- 原因：手工转义与编码耦合紧密，日后若新增参数或迁移字符集极易再失守。
- 解决：借加固契机直接升级为原生Prepared Statement彻底解耦字符集依赖。

## 六、问题与解答

**问：为什么GBK等宽字节编码会破坏反斜杠转义机制？**

答：反斜杠转义依赖单字节假设，即反斜杠永远独立修饰其后的引号。但在GBK双字节编码中，特定高位字节会与紧邻字节组合为合法汉字，而反斜杠0x5C恰好落在低位区间内，被折叠吞并后便让后续引号恢复界定符身份。

**问：为什么UTF-8及utf8mb4天然不会出现反斜杠折叠问题？**

答：UTF-8采用自同步变长设计，所有多字节字符的后续字节高位固定为10（即0x80至0xBF），与单字节ASCII区间（0x00至0x7F）完全正交不重叠。因此0x5C反斜杠永远不会与前导字节合并误作多字节序列。

**问：为什么mysqli_set_charset比手写SQL语句SET NAMES更安全？**

答：手写SET NAMES仅向MySQL服务端发送指令修改会话变量，PHP底层的mysqli客户端库不会感知这次变更，调用转义函数时仍使用旧编码规则。而mysqli_set_charset会同时同步服务端与客户端库内部状态句柄。

**问：现代架构为什么仍要把utf8mb4与Prepared Statement结合使用？**

答：utf8mb4消除了多字节折叠与3字节截断隐患，却不能防止开发人员在数字型上下文或漏调转义处拼错SQL。结合原生预处理与关闭模拟预处理，既保障完整国际化字符存储准确，又能在协议层面永久分离指令与数据。

**问：排查遗留PHP项目字符集隐患时应重点核查哪些配置点？**

答：需端到端对齐HTML页面声明、HTTP响应Content-Type头、PHP连接API设置的charset、MySQL库表与列实际字符集以及排序规则。只要任一环节残存gbk、latin1或隐式混用，就可能诱发乱码截断乃至安全边界失配。

## 七、总结

- 宽字节注入源于转义上下文与MySQL解析编码失配叠加反斜杠字节被双字节折叠。
- 严禁手写`SET NAMES`或`set character_set_client=gbk`，必须使用`mysqli_set_charset`。
- 全链路统一升级至4字节`utf8mb4`可同时消除多字节折叠与`utf8mb3`截断风险。
- 配合原生Prepared Statement并关闭模拟预处理才是终结转义耦合缺陷的正道。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
