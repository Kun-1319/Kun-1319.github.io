---
layout: post
title: SQLi-Labs第33关内置addslashes与宽字节错配审计Writeup
date: "2026-12-13 14:00:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, gbk, multibyte, addslashes, encoding, php, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第33关内置addslashes与宽字节错配审计（目录：`Less-33/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-33`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater，浏览器DevTools，源码diff对比工具

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第33关
- 请求方式与参数：GET，核心参数为URL查询参数id（GBK连接编码与单引号上下文）
- 核心关注点：index.php第36行SET NAMES gbk与第37行单引号SQL，以及第79至80行未转义Hint输出
- 考点：Less-32与Less-33唯一核心差异（addslashes替代preg_replace），内置addslashes为何同样不感知字符集，title误写Less-32

## 三、解题思路

Less-33与Less-32构成一组对照实验：开发者似乎意识到手写三条preg_replace正则太容易出错，于是在Less-33第19行改用了PHP内置的addslashes($string)函数。然而第36行依然执行mysql_query("SET NAMES gbk")，所以底层宽字节编码错配风险纹丝未动。此外第5行HTML标题复制粘贴仍保留着Less-32字样，仅图片资源路径变为Less-33.jpg。

很多人误以为PHP内置的addslashes()比自定义正则安全，事实上addslashes()同样是一个完全不接收数据库连接句柄、不感知多字节编码的纯单字节函数，它只会按固定字节规则在单引号、双引号、反斜杠和NUL字节前插入0x5c。当第36行把MySQL会话切换为双字节GBK后，高位前导字节与0x5c合并吞噬的机制与Less-32完全一致，证明问题根源在于编码错配与缺少参数化，而非正则写得好不好。

对比Less-33与Less-32的diff可以快速锁定本质差异：check_addslashes()函数体从3条preg_replace缩减为1行addslashes($string)，第5行title漏改仍是Less-32，其余流程（写result.txt、SET NAMES gbk、单引号查询、print_r(mysql_error())与strToHex()未补零Hint）基本完全一致。审计真实项目时只要看到addslashes搭配非UTF-8编码或SET NAMES，即可直接标记为高风险编码错配模式。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-33/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-33/index.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Connection: close
```

基线请求id=1返回HTTP200，正常回显username与password，底部Hint显示转义字符串1和十六进制31，浏览器标签标题误显示Less-32 **Bypass addslashes()**。与Less-32一样，当输入触发SQL语法异常时，第52行print_r(mysql_error())会直接暴露底层报错细节。

2、输入源与前置逻辑定位。第17至21行check_addslashes()内部仅调用PHP内置addslashes($string)；第26行在执行任何MySQL语句之前就完成转义。第30至32行把转义后的$id写入result.txt，第36行执行mysql_query("SET NAMES gbk")将服务端连接字符集设为GBK，第37行拼接单引号SQL并交由mysql_query执行。第70至80行复用存在丢前导零问题的strToHex()函数并直接输出未编码的$id。

3、核心汇聚点白盒审计。汇聚点第36至37行保留了完整的宽字节注入根因：单字节addslashes()与服务端SET NAMES gbk之间的编码语义断裂。即使没有自定义正则缺陷，内置addslashes()也无法获知MySQL会话使用的GBK编码规则，依然无法防止0x5c被多字节前导字节吞噬。第52行开启报错回显加速了异常诊断，第79行直接echo $id缺乏HTML实体编码构成反射型XSS风险。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
# Less-32与Less-33逐行差异及共同根因对照
[核心差异] check_addslashes()实现
  Less-32第17至25行: 三条自定义preg_replace规则
  Less-33第17至21行: 直接调用PHP内置addslashes($string)

[元数据差异]
  Less-32第5行title: Less-32 **Bypass addslashes()**
  Less-33第5行title: 仍误写为Less-32（图片为Less-33.jpg）

[观测特征]
  正常基线id=1: HTTP200，Hint显示转义值1及十六进制31
  异常语法输入: 第52行print_r(mysql_error())直接回显报错

[完全相同的根因]
  1. 转义函数均按单字节插入0x5c，完全不感知数据库连接编码
  2. 查询前均调用mysql_query("SET NAMES gbk")切换到多字节GBK
  3. 均使用单引号字符串拼接SQL且启用print_r(mysql_error())
  4. 均保留strToHex()缺前导零与未转义Hint XSS风险
  5. 均将转义后的$id写入Web公开目录result.txt

[修复收敛方向]
  1. 统一表/列/连接字符集为utf8mb4
  2. 使用PDO原生预处理绑定并彻底淘汰addslashes()

[验证检查单]
  元数据修正: 将第5行title从Less-32更新为Less-33
  输出与日志: 将strToHex()替换为bin2hex()并转义Hint输出
```

5、工程级修复与安全加固。修复Less-33需彻底放弃addslashes()与SET NAMES gbk：第一，迁移至PDO或mysqli并显式设置utf8mb4字符集（PDO DSN指定charset=utf8mb4或调用mysqli_set_charset），从传输协议层面统一双端编码；第二，启用真实服务端预处理（PDO::ATTR_EMULATE_PREPARES设为false）并以占位符绑定id参数，配合正整数白名单校验；第三，修正第5行HTML标题为Less-33，屏蔽mysql_error()原始错误回显，将strToHex()替换为bin2hex()并对Hint输出执行htmlspecialchars编码，同时移除Web目录下的result.txt调试日志写入。

6、修复后回归验证。回归测试围绕五点验证：一是合法id=1与UTF-8中文业务字符查询结果准确无乱码；二是确认页面标题已修正为Less-33；三是验证连接字符集固定为utf8mb4且全局代码不再存在SET NAMES gbk与addslashes SQL调用；四是在多字节边界与引号测试输入下，预处理接口保持字面量安全匹配而不触发SQL语法错误；五是确认无mysql_error()泄露、Hint已转义、result.txt不可读取。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、迷信PHP内置addslashes()能够防御所有SQL注入。

- 现象：在代码评审中看到addslashes()而非自定义正则，就降低警惕放行了代码。
- 原因：addslashes()不感知数据库连接字符集，面对SET NAMES gbk等宽字节环境与自定义单字节正则同样失效。
- 解决：在SAST规则中同样将addslashes()用于SQL拼接列为高危告警，一律改用真实预处理绑定。

2、把Less-33误认作Less-32导致报告与排查混乱。

- 现象：查看浏览器标签标题发现显示Less-32，截图整理时发生混淆。
- 原因：Less-33 index.php第5行直接沿用了Less-32的HTML标题未更新。
- 解决：排查与归档时核对URL路径、图片资源与函数体实现，并在修复时更正title。

3、忽视遗留代码中对magic_quotes_gpc的历史依赖。

- 现象：老旧PHP项目常把addslashes()与已移除的magic_quotes_gpc习惯混为一谈。
- 原因：早期教材曾鼓励用addslashes做通用防注入，但在现代PHP与多字节数据库环境下早已过时且有害。
- 解决：全面清理addslashes SQL防注入写法，统一升级到现代PHP版本与PDO预处理体系。

4、只修编码却忘记关闭报错与未转义诊断回显。

- 现象：替换掉SET NAMES gbk后仍保留了第52行mysql_error()和第79行直接echo $id。
- 原因：宽字节问题最显眼，容易让人忽略同一文件中的信息泄露与反射型XSS隐患。
- 解决：修复单关时同步执行SQL、编码、XSS、错误回显与日志安全五项核查清单。

## 六、问题与解答

**问：把自定义正则换成内置addslashes()为何仍无法防宽字节注入？**

答：因为二者共享完全相同的根本缺陷：都只是在PHP侧按单字节规则往特定标点前插入0x5c反斜杠，而不接受数据库连接句柄也不感知当前会话的GBK字符集规则。只要第36行仍把MySQL会话设为GBK，反斜杠字节就仍可能与前方的合法前导字节合并成一个双字节字符。改变单字节转义函数的写法并不会改变这一编码错配本质。

**问：如果旧系统暂时无法立即迁移PDO，mysqli中应该注意什么？**

答：若因历史包袱必须短期使用mysqli过渡，绝不能用addslashes()或SET NAMES，而应调用mysqli_set_charset并传入utf8mb4确保客户端库与服务端同步字符集，并优先使用mysqli_prepare与mysqli_stmt_bind_param执行参数化查询。这既能避免编码错配也能消除字符串拼接风险，同时应排期彻底下线遗留mysql扩展。

**问：为什么现代安全规范不再建议把addslashes()用于数据库查询转义？**

答：除了宽字节编码错配之外，addslashes()还存在三处问题：一是它只保护引号包裹的字符型上下文，对无引号整型和反斜杠标识符上下文无效；二是它容易导致双重转义并把多余的反斜杠直接存入数据库破坏业务数据；三是它无法像预处理语句那样从协议层面隔离SQL结构与用户输入。因此addslashes()在现代Web开发中已被明确淘汰。

**问：回顾Less-32和Less-33，在项目上线前应如何排查类似的编码错配？**

答：可在代码库与部署配置中执行四项基线扫描：一是检索全局代码中的SET NAMES、GBK、GB2312以及addslashes关键字；二是检查数据库、表、列以及应用连接DSN是否统一为utf8mb4；三是确认PDO显式禁用了模拟预处理；四是审查所有底层mysql扩展调用并制定向PDO/mysqli预处理的迁移清单。

## 七、总结

- Less-33虽将三条正则简化为内置addslashes()，但因保留了SET NAMES gbk，宽字节根因丝毫未变。
- addslashes()是纯单字节函数且不感知连接字符集，在多字节环境及无引号上下文中均不可靠。
- Less-33第5行标题仍误写为Less-32，且保留了mysql_error()、未转义Hint与strToHex()缺零缺陷。
- 终极方案是统一utf8mb4编码、使用真实服务端预处理参数绑定，并同步清理遗留转义函数。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
